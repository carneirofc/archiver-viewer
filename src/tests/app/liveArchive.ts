import { vi } from "vitest";
import { systemClock } from "../../app/clock";
import { seriesOf, viewOf } from "../../app/state";
import { createViewer } from "../../app/viewer";
import { originalArchiver } from "../../archiver/addresses";
import { createArchiver } from "../../archiver/archiver";
import { ArchiverError } from "../../archiver/errors";
import { loadSamples } from "../../archiver/loadSamples";
import type { WorkerReply, WorkerRequest } from "../../archiver/protocol";
import { createWorkerPool, type SampleWorker } from "../../archiver/workerPool";
import type { TimeWindow } from "../../core/timeWindow";
import { FakeAddress, FakePreferences, NOW } from "./fakes";

export const SECOND = 1000;
const BROWSER_CONNECTIONS = 6;

type Answer = "answers" | "hangs" | "refuses" | "nothing" | number;

const requestedPeriod = ({ searchParams }: URL): TimeWindow => ({
  start: Date.parse(searchParams.get("from") ?? ""),
  end: Date.parse(searchParams.get("to") ?? ""),
});

export class LiveArchive {
  period = SECOND;
  periodOf: (name: string) => number = () => this.period;
  rateOf: (name: string) => number = (name) => SECOND / this.periodOf(name);
  clockError = 0;
  lateness: (time: number, name: string) => number = () => 0;
  value: (time: number) => number = (time) => time / SECOND;
  stoppedAt = Infinity;
  /** The real archiver repeats the last average for each bin without samples. */
  repeatsAverages = false;
  stopOf: (name: string) => number = () => this.stoppedAt;
  samplesAnswer: (name: string, period: TimeWindow) => Answer = () => "answers";
  metadataAnswer: (name: string) => Answer = () => "answers";
  delay: (name: string, isMetadata: boolean) => number = () => 0;
  body: ((name: string, isAveraged: boolean) => unknown) | null = null;
  readonly asked: { readonly at: number; readonly url: string }[] = [];
  openRequests = 0;
  mostOpenRequests = 0;
  private freeConnections = BROWSER_CONNECTIONS;
  private readonly waitingForConnection = new Set<() => void>();

  readonly request: typeof fetch = (input, init) => {
    this.openRequests++;
    this.mostOpenRequests = Math.max(this.mostOpenRequests, this.openRequests);
    return this.connect(init?.signal)
      .then(() => this.respond(input, init).finally(() => this.disconnect()))
      .finally(() => this.openRequests--);
  };

  private connect(signal?: AbortSignal | null): Promise<void> {
    if (this.freeConnections > 0) {
      this.freeConnections--;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      this.waitingForConnection.add(resolve);
      signal?.addEventListener("abort", () => {
        if (this.waitingForConnection.delete(resolve)) {
          reject(new Error("cancelled"));
        }
      });
    });
  }

  private disconnect(): void {
    const [next] = this.waitingForConnection;
    if (next === undefined) {
      this.freeConnections++;
    } else {
      this.waitingForConnection.delete(next);
      next();
    }
  }

  private readonly respond: typeof fetch = (input, init) =>
    new Promise((resolve, reject) => {
      const address = input as string;
      init?.signal?.throwIfAborted();
      init?.signal?.addEventListener("abort", () => reject(new Error("cancelled")));
      this.asked.push({ at: Date.now(), url: address });
      const url = new URL(address);
      const asked = url.searchParams.get("pv") ?? "";
      const averaged = /^optimized_(\d+)\((.*)\)$/.exec(asked);
      const name = averaged?.[2] ?? asked;
      const isMetadata = url.pathname.endsWith("getMetadata");
      const answer = isMetadata ? this.metadataAnswer(name) : this.samplesAnswer(name, requestedPeriod(url));
      if (answer === "hangs") {
        return;
      }
      const reply = (): void => {
        if (answer === "refuses") {
          reject(new TypeError("Failed to fetch"));
        } else if (answer === "nothing") {
          resolve(new Response("[]"));
        } else if (answer === "answers") {
          const body = isMetadata ? this.metadata(name) : this.samples(url, name, Number(averaged?.[1] ?? 0));
          resolve(new Response(JSON.stringify(body)));
        } else {
          resolve(new Response("error", { status: answer }));
        }
      };
      const wait = this.delay(name, isMetadata);
      if (wait === 0) {
        reply();
      } else {
        setTimeout(reply, wait);
      }
    });

  askedFor(name: string, since = 0): readonly { readonly at: number; readonly url: string }[] {
    return this.asked.filter(({ at, url }) => at > since && url.includes(name) && url.includes("getData"));
  }

  readableTimes(name: string, start: number, end: number, step = this.periodOf(name)): readonly number[] {
    const stop = this.stopOf(name);
    const now = Date.now() + this.clockError;
    const first = Math.floor(Math.min(start, stop) / step) * step;
    const last = Math.min(end, now, stop);
    const times = Array.from(
      { length: Math.max(0, Math.floor((last - first) / step) + 1) },
      (_, i) => first + i * step
    );
    return times.filter((time) => time + this.lateness(time, name) <= now);
  }

  private metadata(name: string): unknown {
    return {
      pvName: name,
      DBRType: "DBR_SCALAR_DOUBLE",
      elementCount: "1",
      PREC: "3",
      EGU: "mA",
      scalar: "true",
      computedEventRate: String(this.rateOf(name)),
    };
  }

  private samples(url: URL, name: string, bins: number): unknown {
    if (this.body !== null) {
      return this.body(name, bins > 0);
    }
    const { start, end } = requestedPeriod(url);
    const period = this.periodOf(name);
    const step = bins > 0 ? Math.max(period, Math.round((end - start) / bins)) : period;
    const known = this.readableTimes(name, start, end, step);
    const repeated: number[] = [];
    if (this.repeatsAverages && bins > 0 && known.length > 0) {
      for (let time = known[known.length - 1] + step; time <= Math.min(end, Date.now()); time += step) {
        repeated.push(time);
      }
    }
    const data = [...known, ...repeated].map((time) => ({
      secs: Math.floor(time / SECOND),
      nanos: (time % SECOND) * 1e6,
      val: this.value(Math.min(time, known[known.length - 1])),
      severity: 0,
      status: 0,
    }));
    return [{ meta: {}, data }];
  }
}

class InPageWorker implements SampleWorker {
  onmessage: SampleWorker["onmessage"] = null;
  onerror: SampleWorker["onerror"] = null;
  isSilent = false;
  private readonly jobs = new Map<number, AbortController>();

  constructor(private readonly archive: LiveArchive) {}

  postMessage(message: WorkerRequest): void {
    if (this.isSilent) {
      return;
    }
    if (message.kind === "cancel") {
      this.jobs.get(message.job)?.abort();
      return;
    }
    const controller = new AbortController();
    const { job, url } = message;
    this.jobs.set(job, controller);
    loadSamples(url, controller.signal, this.archive.request).then(
      (samples) => this.reply({ kind: "loaded", job, samples }),
      (error: unknown) => {
        const { failure, status } = error instanceof ArchiverError ? error : { failure: "worker" as const };
        this.reply({ kind: "failed", job, failure, status });
      }
    );
  }

  terminate(): void {
    this.isSilent = true;
  }

  crash(): void {
    this.isSilent = true;
    this.onerror?.(new Event("error") as ErrorEvent);
  }

  private reply(data: WorkerReply): void {
    this.jobs.delete(data.job);
    if (!this.isSilent) {
      this.onmessage?.(new MessageEvent("message", { data }));
    }
  }
}

export const pass = (seconds: number): Promise<unknown> => vi.advanceTimersByTimeAsync(seconds * SECOND);

interface Opening {
  readonly prepare?: (archive: LiveArchive) => void;
  readonly minutes?: number;
}

export async function openLive(names: readonly string[], { prepare, minutes = 10 }: Opening = {}) {
  const archive = new LiveArchive();
  prepare?.(archive);
  const workers: InPageWorker[] = [];
  const startWorker = () => {
    const worker = new InPageWorker(archive);
    workers.push(worker);
    return worker;
  };
  const pool = createWorkerPool(4, startWorker, () => undefined);
  const [from, to] = [Date.now() - minutes * 60 * SECOND, Date.now()].map((time) => new Date(time).toJSON());
  const address = new FakeAddress(`?${names.map((name) => `pv=${name}&`).join("")}from=${from}&to=${to}`);
  const viewer = createViewer({
    archiver: createArchiver(originalArchiver("http:"), pool, archive.request),
    clock: systemClock,
    address,
    preferences: new FakePreferences(),
  });
  void viewer.open();
  await pass(0.001);
  const state = () => viewer.state.get();
  const held = (name: string) => seriesOf(state(), name).held;
  const window = () => viewOf(state()).window;
  return {
    archive,
    workers,
    viewer,
    address,
    state,
    held,
    window,
    series: (name: string) => seriesOf(state(), name),
    secondsBehind: () => (Date.now() - window().end) / SECOND,
    ageOf: (name: string) => (Date.now() - (held(name)?.samples.times.at(-1) ?? 0)) / SECOND,
    secondsSinceAnswer: (name: string) => (Date.now() - (held(name)?.coverage.end ?? 0)) / SECOND,
    alerts: () => state().alerts.map(({ title, message }) => `${title}: ${message}`),
    missing: (name: string) => {
      const known = new Set(held(name)?.samples.times);
      const { start, end } = window();
      return archive.readableTimes(name, start, end).filter((time) => time >= start && !known.has(time));
    },
  };
}

export async function followLive(names: readonly string[], opening?: Opening) {
  const app = await openLive(names, opening);
  app.viewer.toggleAutoScroll();
  await pass(20);
  return app;
}

export const setClocks = (): void => void vi.useFakeTimers({ now: NOW });
