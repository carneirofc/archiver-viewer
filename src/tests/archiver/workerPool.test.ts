import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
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
    this.onerror?.(Object.assign(new Event("error"), { message: "Broken" }) as ErrorEvent);
  }

  missItsFile(): void {
    this.onerror?.(new Event("error") as ErrorEvent);
  }
}

function startPool(size: number) {
  const workers: FakeWorker[] = [];
  const onMissingFile = vi.fn();
  const load = createWorkerPool(
    size,
    () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
    onMissingFile
  );
  return { workers, load, onMissingFile };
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
  workers[0].reply({ kind: "failed", job: 1, failure: "status", status: 502 });
  await expect(request).rejects.toMatchObject({ failure: "status", status: 502, url: "/first" });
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
  await expect(load("/first", AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
  expect(workers).toHaveLength(0);
});

test("a worker that crashes fails its requests and is replaced", async () => {
  const { workers, load, onMissingFile } = startPool(1);
  const lost = load("/first", open());
  workers[0].crash();
  await expect(lost).rejects.toMatchObject({ failure: "worker" });
  expect(onMissingFile).not.toHaveBeenCalled();
  expect(workers[0].isTerminated).toBe(true);
  const next = load("/second", open());
  workers[1].reply({ kind: "loaded", job: 2, samples });
  await expect(next).resolves.toBe(samples);
});

test("a worker whose file is missing is told apart from one that crashes", async () => {
  const { workers, load, onMissingFile } = startPool(1);
  const lost = load("/first", open());
  workers[0].missItsFile();
  await expect(lost).rejects.toMatchObject({ failure: "missingFile" });
  expect(onMissingFile).toHaveBeenCalledOnce();
});

describe("a worker that no longer answers", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const giveUp = async (request: Promise<unknown>, controller: AbortController) => {
    controller.abort();
    await expect(request).rejects.toMatchObject({ name: "AbortError" });
  };

  test("it gets no new request while another one is free", async () => {
    const { workers, load } = startPool(2);
    const controller = new AbortController();
    await giveUp(load("/first", controller.signal), controller);
    void load("/second", open());
    expect(workers.map(({ received }) => received.length)).toEqual([2, 1]);
  });

  test("it is replaced when it does not confirm that it stopped, and its other requests are sent again", async () => {
    const { workers, load } = startPool(1);
    const controller = new AbortController();
    const lost = load("/first", controller.signal);
    const other = load("/second", open());
    await giveUp(lost, controller);
    vi.advanceTimersByTime(10_000);
    expect(workers.map(({ isTerminated }) => isTerminated)).toEqual([true, false]);
    expect(workers[1].received).toEqual([{ kind: "load", job: 2, url: "/second" }]);
    workers[1].reply({ kind: "loaded", job: 2, samples });
    await expect(other).resolves.toBe(samples);
  });

  test("one that confirms stays", async () => {
    const { workers, load } = startPool(1);
    const controller = new AbortController();
    await giveUp(load("/first", controller.signal), controller);
    workers[0].reply({ kind: "failed", job: 1, failure: "network" });
    vi.advanceTimersByTime(60_000);
    void load("/second", open());
    expect(workers.map(({ isTerminated }) => isTerminated)).toEqual([false]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
