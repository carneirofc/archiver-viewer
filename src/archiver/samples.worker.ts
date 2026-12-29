import type { Samples } from "../core/samples";
import { ArchiverError } from "./errors";
import { loadSamples } from "./loadSamples";
import type { WorkerReply, WorkerRequest } from "./protocol";

const running = new Map<number, AbortController>();

const buffersOf = (samples: Samples | null): Transferable[] => {
  if (samples === null) {
    return [];
  }
  const { times, severities, statuses, pyramid } = samples;
  const levels = pyramid.flatMap(({ lows, highs }) => [lows.buffer, highs.buffer]);
  return [...new Set([times.buffer, severities.buffer, statuses.buffer, ...levels])] as ArrayBuffer[];
};

const reply = (message: WorkerReply, transfer: Transferable[] = []): void => self.postMessage(message, { transfer });

async function load(job: number, url: string): Promise<void> {
  const controller = new AbortController();
  running.set(job, controller);
  try {
    const samples = await loadSamples(url, controller.signal, fetch);
    reply({ kind: "loaded", job, samples }, buffersOf(samples));
  } catch (error) {
    const { failure, status } = error instanceof ArchiverError ? error : { failure: "worker" as const };
    reply({ kind: "failed", job, failure, status });
  } finally {
    running.delete(job);
  }
}

self.addEventListener("message", ({ data }: MessageEvent<WorkerRequest>) => {
  if (data.kind === "cancel") {
    running.get(data.job)?.abort();
  } else {
    void load(data.job, data.url);
  }
});
