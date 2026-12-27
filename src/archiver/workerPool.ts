import type { Samples } from "../core/samples";
import { ArchiverError } from "./errors";
import type { WorkerReply, WorkerRequest } from "./protocol";

export interface SampleWorker {
  postMessage(message: WorkerRequest): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<WorkerReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

interface Job {
  readonly url: string;
  readonly resolve: (samples: Samples | null) => void;
  readonly reject: (error: Error) => void;
}

interface Member {
  readonly worker: SampleWorker;
  readonly jobs: Map<number, Job>;
}

export type LoadSamples = (url: string, signal: AbortSignal) => Promise<Samples | null>;

export function createWorkerPool(size: number, startWorker: () => SampleWorker): LoadSamples {
  const members: Member[] = [];
  let lastJob = 0;

  const settle = ({ jobs }: Member, reply: WorkerReply): void => {
    const job = jobs.get(reply.job);
    jobs.delete(reply.job);
    if (reply.kind === "loaded") {
      job?.resolve(reply.samples);
    } else {
      job?.reject(new ArchiverError(reply.failure, job.url));
    }
  };

  const discard = (member: Member): void => {
    members.splice(members.indexOf(member), 1);
    member.worker.terminate();
    for (const { reject, url } of member.jobs.values()) {
      reject(new ArchiverError("worker", url));
    }
  };

  const startMember = (): Member => {
    const member: Member = { worker: startWorker(), jobs: new Map() };
    member.worker.onmessage = ({ data }) => settle(member, data);
    member.worker.onerror = () => discard(member);
    members.push(member);
    return member;
  };

  const leastBusy = (): Member => {
    const idle = members.find(({ jobs }) => jobs.size === 0);
    if (idle !== undefined) {
      return idle;
    }
    return members.length < size
      ? startMember()
      : members.reduce((one, other) => (other.jobs.size < one.jobs.size ? other : one));
  };

  return (url, signal) =>
    new Promise((resolve, reject) => {
      signal.throwIfAborted();
      const { worker, jobs } = leastBusy();
      const job = ++lastJob;
      const cancel = (): void => {
        jobs.delete(job);
        worker.postMessage({ kind: "cancel", job });
        reject(signal.reason as Error);
      };
      const finish =
        <Result>(settleWith: (result: Result) => void) =>
        (result: Result): void => {
          signal.removeEventListener("abort", cancel);
          settleWith(result);
        };
      jobs.set(job, { url, resolve: finish(resolve), reject: finish(reject) });
      signal.addEventListener("abort", cancel, { once: true });
      worker.postMessage({ kind: "load", job, url });
    });
}
