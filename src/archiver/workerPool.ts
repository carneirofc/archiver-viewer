import type { Samples } from "../core/samples";
import { isMissingFile } from "../core/workerFailure";
import { type ArchiverFailure, ArchiverError } from "./errors";
import type { WorkerReply, WorkerRequest } from "./protocol";

export interface SampleWorker {
  postMessage(message: WorkerRequest): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<WorkerReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

const LONGEST_SILENCE = 10_000;

interface Job {
  readonly url: string;
  readonly resolve: (samples: Samples | null) => void;
  readonly reject: (error: Error) => void;
}

interface Member {
  readonly worker: SampleWorker;
  readonly jobs: Map<number, Job>;
  readonly cancelled: Map<number, ReturnType<typeof setTimeout>>;
}

const loadOf = ({ jobs, cancelled }: Member): number => jobs.size + cancelled.size;

export type LoadSamples = (url: string, signal: AbortSignal) => Promise<Samples | null>;

export function createWorkerPool(
  size: number,
  startWorker: () => SampleWorker,
  onMissingFile: () => void
): LoadSamples {
  const members: Member[] = [];
  let lastJob = 0;

  const settle = ({ jobs, cancelled }: Member, reply: WorkerReply): void => {
    clearTimeout(cancelled.get(reply.job));
    cancelled.delete(reply.job);
    const job = jobs.get(reply.job);
    jobs.delete(reply.job);
    if (reply.kind === "loaded") {
      job?.resolve(reply.samples);
    } else {
      job?.reject(new ArchiverError(reply.failure, job.url, reply.status));
    }
  };

  const discard = (member: Member): void => {
    members.splice(members.indexOf(member), 1);
    member.worker.terminate();
    for (const timer of member.cancelled.values()) {
      clearTimeout(timer);
    }
  };

  const fail = (member: Member, failure: ArchiverFailure): void => {
    discard(member);
    for (const { reject, url } of member.jobs.values()) {
      reject(new ArchiverError(failure, url));
    }
  };

  const startMember = (): Member => {
    const member: Member = { worker: startWorker(), jobs: new Map(), cancelled: new Map() };
    member.worker.onmessage = ({ data }) => settle(member, data);
    member.worker.onerror = (event) => {
      if (isMissingFile(event)) {
        fail(member, "missingFile");
        onMissingFile();
      } else {
        fail(member, "worker");
      }
    };
    members.push(member);
    return member;
  };

  const leastBusy = (): Member => {
    const idle = members.find((member) => loadOf(member) === 0);
    if (idle !== undefined) {
      return idle;
    }
    return members.length < size
      ? startMember()
      : members.reduce((one, other) => (loadOf(other) < loadOf(one) ? other : one));
  };

  const send = (id: number, job: Job): void => {
    const { worker, jobs } = leastBusy();
    jobs.set(id, job);
    worker.postMessage({ kind: "load", job: id, url: job.url });
  };

  const replace = (member: Member): void => {
    discard(member);
    member.jobs.forEach((job, id) => send(id, job));
  };

  const cancel = (id: number): void => {
    const member = members.find(({ jobs }) => jobs.has(id));
    if (member === undefined) {
      return;
    }
    member.jobs.delete(id);
    member.cancelled.set(
      id,
      setTimeout(() => replace(member), LONGEST_SILENCE)
    );
    member.worker.postMessage({ kind: "cancel", job: id });
  };

  return (url, signal) =>
    new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const id = ++lastJob;
      const giveUp = (): void => {
        cancel(id);
        reject(signal.reason as Error);
      };
      const finish =
        <Result>(settleWith: (result: Result) => void) =>
        (result: Result): void => {
          signal.removeEventListener("abort", giveUp);
          settleWith(result);
        };
      signal.addEventListener("abort", giveUp, { once: true });
      send(id, { url, resolve: finish(resolve), reject: finish(reject) });
    });
}
