import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { WorkerReply, WorkerRequest } from "../../archiver/protocol";

class WorkerScope extends EventTarget {
  readonly replies: WorkerReply[] = [];
  readonly transferred: Transferable[] = [];

  postMessage(reply: WorkerReply, { transfer }: { transfer: Transferable[] }): void {
    this.replies.push(reply);
    this.transferred.push(...transfer);
  }

  receive(data: WorkerRequest): void {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
}

let scope: WorkerScope;

beforeEach(async () => {
  scope = new WorkerScope();
  vi.stubGlobal("self", scope);
  vi.resetModules();
  await import("../../archiver/samples.worker");
});

afterEach(() => vi.unstubAllGlobals());

const answerWith = (answer: typeof fetch): void => void vi.stubGlobal("fetch", answer);
const request = (job: number): WorkerRequest => ({ kind: "load", job, url: "/data" });

test("samples are handed over without a copy", async () => {
  const data = [{ secs: 1, nanos: 0, val: 5, severity: 0, status: 0 }];
  answerWith(() => Promise.resolve(new Response(JSON.stringify([{ meta: {}, data }]))));
  scope.receive(request(7));
  await vi.waitFor(() => expect(scope.replies).toHaveLength(1));
  const [reply] = scope.replies;
  expect(reply).toMatchObject({ kind: "loaded", job: 7 });
  expect(reply.kind === "loaded" && reply.samples?.values[0]).toBe(5);
  expect(scope.transferred.length).toBeGreaterThanOrEqual(3);
});

test("a reply without a series has nothing to hand over", async () => {
  answerWith(() => Promise.resolve(new Response("[]")));
  scope.receive(request(1));
  await vi.waitFor(() => expect(scope.replies).toEqual([{ kind: "loaded", job: 1, samples: null }]));
  expect(scope.transferred).toEqual([]);
});

test("a failed request is reported with its kind", async () => {
  answerWith(() => Promise.resolve(new Response("", { status: 500 })));
  scope.receive(request(2));
  await vi.waitFor(() => expect(scope.replies).toEqual([{ kind: "failed", job: 2, failure: "status", status: 500 }]));
});

test("a cancelled job stops its request", async () => {
  let isStopped = false;
  answerWith(
    (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          isStopped = true;
          reject(new Error("stopped"));
        });
      })
  );
  scope.receive(request(3));
  scope.receive({ kind: "cancel", job: 3 });
  scope.receive({ kind: "cancel", job: 99 });
  await vi.waitFor(() => expect(scope.replies).toEqual([{ kind: "failed", job: 3, failure: "network" }]));
  expect(isStopped).toBe(true);
});
