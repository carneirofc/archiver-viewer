import { expect, test } from "vitest";
import type { WorkerReply, WorkerRequest } from "../../archiver/protocol";
import { createWorkerPool, type SampleWorker } from "../../archiver/workerPool";
import { samplesOf } from "../core/columns";

class FakeWorker implements SampleWorker {
  onmessage: SampleWorker["onmessage"] = null;
  onerror: SampleWorker["onerror"] = null;
  readonly received: WorkerRequest[] = [];
  isTerminated = false;

  postMessage(message: WorkerRequest): void {
    this.received.push(message);
  }

  terminate(): void {
    this.isTerminated = true;
  }

  reply(data: WorkerReply): void {
    this.onmessage?.(new MessageEvent("message", { data }));
  }

  crash(): void {
    this.onerror?.(new Event("error") as ErrorEvent);
  }
}

function startPool(size: number) {
  const workers: FakeWorker[] = [];
  const load = createWorkerPool(size, () => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  return { workers, load };
}

const open = () => new AbortController().signal;
const samples = samplesOf([1, 1]);

test("each reply reaches the request it answers", async () => {
  const { workers, load } = startPool(1);
  const first = load("/first", open());
  const second = load("/second", open());
  workers[0].reply({ kind: "loaded", job: 2, samples });
  workers[0].reply({ kind: "loaded", job: 1, samples: null });
  await expect(first).resolves.toBeNull();
  await expect(second).resolves.toBe(samples);
});

test("workers are started when needed and the least busy one gets the next request", () => {
  const { workers, load } = startPool(2);
  void load("/1", open());
  expect(workers).toHaveLength(1);
  void load("/2", open());
  void load("/3", open());
  workers[1].reply({ kind: "loaded", job: 2, samples });
  void load("/4", open());
  expect(workers.map(({ received }) => received.length)).toEqual([2, 2]);
});

test("a failure says why and for which address", async () => {
  const { workers, load } = startPool(1);
  const request = load("/first", open());
  workers[0].reply({ kind: "failed", job: 1, failure: "status" });
  await expect(request).rejects.toMatchObject({
    failure: "status",
    url: "/first",
  });
});

test("a cancelled request stops in the worker and ignores a late reply", async () => {
  const { workers, load } = startPool(1);
  const controller = new AbortController();
  const request = load("/first", controller.signal);
  controller.abort();
  await expect(request).rejects.toMatchObject({ name: "AbortError" });
  expect(workers[0].received.at(-1)).toEqual({ kind: "cancel", job: 1 });
  workers[0].reply({ kind: "failed", job: 1, failure: "network" });
});

test("a request cancelled before it starts reaches no worker", async () => {
  const { workers, load } = startPool(1);
  await expect(load("/first", AbortSignal.abort())).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(workers).toHaveLength(0);
});

test("a worker that crashes fails its requests and is replaced", async () => {
  const { workers, load } = startPool(1);
  const lost = load("/first", open());
  workers[0].crash();
  await expect(lost).rejects.toMatchObject({ failure: "worker" });
  expect(workers[0].isTerminated).toBe(true);
  const next = load("/second", open());
  workers[1].reply({ kind: "loaded", job: 2, samples });
  await expect(next).resolves.toBe(samples);
});
