import { expect, test } from "vitest";
import { NoAnswerError, queueRequests } from "../../app/requestQueue";
import type { SampleRequest } from "../../archiver/addresses";
import type { Archiver } from "../../archiver/archiver";
import { NO_SAMPLES, type Samples } from "../../core/samples";
import { FakeClock, NOW, settled } from "./fakes";

const SECOND = 1000;
const PATIENCE = 60 * SECOND;
const LONG_PATIENCE = 120 * SECOND;
const LIMITS = { overdueAfter: 10 * SECOND, patience: PATIENCE };

interface OpenRequest {
  readonly name: string;
  readonly signal: AbortSignal;
  readonly answer: () => Promise<void>;
}

function openQueue() {
  const sent: OpenRequest[] = [];
  const respond = <Result>(name: string, signal: AbortSignal, result: Result): Promise<Result> =>
    new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason as Error));
      sent.push({
        name,
        signal,
        answer: () => {
          resolve(result);
          return settled();
        },
      });
    });
  const archiver: Archiver = {
    searchNames: (text, signal) => respond(`search ${text}`, signal, []),
    metadata: (name, signal) => respond(`metadata ${name}`, signal, { kind: "missing" }),
    samples: ({ name }, signal) => respond(name, signal, NO_SAMPLES),
  };
  const clock = new FakeClock(NOW);
  const queue = queueRequests(archiver, clock);
  const request = (name: string): SampleRequest => ({
    name,
    window: { start: NOW - PATIENCE, end: NOW },
    source: { optimized: false, bins: 0 },
  });
  const open = (): readonly OpenRequest[] => sent.filter(({ signal }) => !signal.aborted);
  const load = (name: string, signal = new AbortController().signal): Promise<Samples | null | Error> =>
    queue.samples(request(name), signal, LIMITS).catch((error: Error) => error);
  const answer = async (name: string): Promise<void> => {
    const index = sent.map((one) => one.name).lastIndexOf(name);
    const [answered] = sent.splice(index, 1);
    await answered.answer();
  };
  return {
    clock,
    queue,
    names: () => sent.map(({ name }) => name),
    openNames: () => open().map(({ name }) => name),
    load,
    answer,
    async loadAll(names: readonly string[]): Promise<void> {
      for (const name of names) {
        void load(name);
      }
      await settled();
    },
    async learn(names: readonly string[], reply: number): Promise<void> {
      for (const name of names) {
        void load(name);
        await settled();
        await clock.pass(reply);
        await answer(name);
      }
    },
    async silence(names: readonly string[]): Promise<void> {
      for (const name of names) {
        void load(name);
        await settled();
        await clock.pass(PATIENCE);
      }
    },
  };
}

const numbered = (count: number, prefix = "PV"): readonly string[] =>
  Array.from({ length: count }, (_, index) => `${prefix}${index}`);

test("samples leave one connection to a search and to details", async () => {
  const app = openQueue();
  await app.loadAll(numbered(8));
  expect(app.names()).toEqual(numbered(5));
  void app.queue.searchNames("FAKE", new AbortController().signal);
  expect(app.names()).toEqual([...numbered(5), "search FAKE"]);
});

test("details may take every connection until samples wait for one", async () => {
  const app = openQueue();
  const { signal } = new AbortController();
  for (const name of numbered(9)) {
    void app.queue.metadata(name, signal);
  }
  expect(app.names()).toEqual(numbered(6, "metadata PV"));
  await app.loadAll(numbered(4));
  for (const done of numbered(4)) {
    await app.answer(`metadata ${done}`);
  }
  expect(app.openNames()).toEqual(["metadata PV4", "metadata PV5", "PV0", "PV1", "PV2", "metadata PV6"]);
});

test("a search goes before details that wait", async () => {
  const app = openQueue();
  const { signal } = new AbortController();
  for (const name of numbered(8)) {
    void app.queue.metadata(name, signal);
  }
  void app.queue.searchNames("FAKE", signal);
  await app.answer("metadata PV0");
  expect(app.names().at(-1)).toBe("search FAKE");
});

test("details that wait are asked for, however long the ones before them took", async () => {
  const app = openQueue();
  const { signal } = new AbortController();
  const replies = numbered(30).map((name) => app.queue.metadata(name, signal));
  for (let round = 0; round < 5; round++) {
    await app.clock.pass(20 * SECOND);
    for (const name of app.openNames()) {
      await app.answer(name);
    }
  }
  expect(await Promise.all(replies)).toHaveLength(30);
});

test("the time that a request waits for its turn does not count", async () => {
  const app = openQueue();
  await app.learn(numbered(6), 45 * SECOND);
  const results = numbered(6).map((name) => app.load(name));
  await settled();
  await app.clock.pass(LONG_PATIENCE - SECOND);
  await app.answer("PV0");
  await app.clock.pass(LONG_PATIENCE - SECOND);
  await app.answer("PV5");
  expect(await results[5]).toBe(NO_SAMPLES);
  expect(await results[1]).toBeInstanceOf(NoAnswerError);
});

test("a request without an answer is cancelled", async () => {
  const app = openQueue();
  const result = app.load("PV");
  await settled();
  await app.clock.pass(PATIENCE);
  expect(await result).toEqual(new NoAnswerError(PATIENCE));
  expect(app.openNames()).toEqual([]);
});

test("a variable has more time while its last answer was slow", async () => {
  const app = openQueue();
  await app.learn(["PV"], 20 * SECOND);
  await app.loadAll(["PV"]);
  await app.clock.pass(PATIENCE);
  expect(app.openNames()).toEqual(["PV"]);
  await app.answer("PV");
  await app.learn(["PV"], SECOND);
  await app.loadAll(["PV"]);
  await app.clock.pass(PATIENCE);
  expect(app.openNames()).toEqual([]);
});

test("requests that wait are given up after five in a row had no answer", async () => {
  const app = openQueue();
  let failed = 0;
  for (const name of numbered(30)) {
    void app.load(name).then(() => failed++);
  }
  await settled();
  for (let step = 0; step < 24 && failed === 0; step++) {
    await app.clock.pass(5 * SECOND);
  }
  expect(failed).toBeLessThan(5);
  for (let step = 0; step < 24; step++) {
    await app.clock.pass(5 * SECOND);
  }
  expect(failed).toBe(30);
});

test("they stay when one was answered in between", async () => {
  const app = openQueue();
  await app.learn(numbered(16), 45 * SECOND);
  await app.silence(["Silent"]);
  await app.loadAll(numbered(15));
  const last = app.load("PV15");
  await app.clock.pass(LONG_PATIENCE - SECOND);
  await app.answer("PV0");
  await app.clock.pass(SECOND);
  for (const name of numbered(15).slice(5)) {
    await app.answer(name);
  }
  await app.answer("PV15");
  expect(await last).toBe(NO_SAMPLES);
});

test("requests that are cancelled are not sent, or make room", async () => {
  const app = openQueue();
  const [first, second] = [new AbortController(), new AbortController()];
  void app.load("PV0", first.signal);
  for (const name of numbered(4, "Other")) {
    void app.load(name);
  }
  const waiting = app.load("PV1", second.signal);
  void app.load("PV2");
  await settled();
  second.abort(new Error("cancelled"));
  expect(await waiting).toEqual(new Error("cancelled"));
  first.abort(new Error("cancelled"));
  await settled();
  expect(app.openNames()).toEqual([...numbered(4, "Other"), "PV2"]);
});

test("quick variables go before all others except two, wherever they are in the list", async () => {
  const app = openQueue();
  await app.learn(numbered(2, "Quick"), 0);
  await app.loadAll([...numbered(8), ...numbered(2, "Quick")]);
  expect(app.openNames()).toEqual(["PV0", "PV1", "Quick0", "Quick1", "PV2"]);
});

test("while nothing is answered, one request gives way, then two at a time", async () => {
  const app = openQueue();
  await app.loadAll(numbered(14));
  await app.clock.pass(9 * SECOND);
  expect(app.openNames()).toEqual(numbered(5));
  await app.clock.pass(SECOND);
  expect(app.openNames()).toEqual([...numbered(4), "PV5"]);
  await app.clock.pass(9 * SECOND);
  expect(app.openNames()).toEqual([...numbered(4), "PV5"]);
  await app.clock.pass(SECOND);
  expect(app.openNames()).toEqual([...numbered(3), "PV6", "PV7"]);
  await app.clock.pass(10 * SECOND);
  expect(app.openNames()).toEqual([...numbered(3), "PV8", "PV9"]);
});

test("after an answer it is one again", async () => {
  const app = openQueue();
  await app.learn(["Slow"], 12 * SECOND);
  await app.loadAll([...numbered(5), "Slow", ...numbered(6, "Other")]);
  await app.clock.pass(10 * SECOND);
  expect(app.openNames()).toEqual([...numbered(4), "Slow"]);
  await app.clock.pass(15 * SECOND);
  await app.answer("Slow");
  expect(app.openNames()).toEqual([...numbered(4), "Other0"]);
  await app.clock.pass(10 * SECOND);
  expect(app.openNames()).toEqual([...numbered(4), "Other1"]);
});

test("requests give way, except two, once later ones were answered in a third of the time", async () => {
  const app = openQueue();
  await app.loadAll(numbered(12));
  await app.clock.pass(10 * SECOND);
  await app.clock.pass(3 * SECOND);
  await app.answer("PV5");
  expect(app.openNames()).toEqual(["PV0", "PV1", "PV6", "PV7", "PV8"]);
});

test("they stay when the others are just as slow", async () => {
  const app = openQueue();
  await app.loadAll(numbered(12));
  await app.clock.pass(10 * SECOND);
  await app.clock.pass(8 * SECOND);
  await app.answer("PV5");
  expect(app.openNames()).toEqual([...numbered(4), "PV6"]);
});

test("a request that gave way is sent again and settles once", async () => {
  const app = openQueue();
  const results = numbered(6).map((name) => app.load(name));
  await settled();
  await app.clock.pass(10 * SECOND);
  expect(app.openNames()).toEqual([...numbered(4), "PV5"]);
  await app.answer("PV5");
  await app.answer("PV0");
  await app.answer("PV1");
  expect(app.openNames()).toEqual(["PV2", "PV3", "PV4"]);
  await app.answer("PV4");
  expect(await results[4]).toBe(NO_SAMPLES);
});

test("a slow variable may take three times as long as usual before it gives way", async () => {
  const app = openQueue();
  await app.learn(numbered(8), 12 * SECOND);
  await app.loadAll(numbered(8));
  await app.clock.pass(35 * SECOND);
  expect(app.openNames()).toEqual(numbered(5));
  await app.clock.pass(SECOND);
  expect(app.openNames()).toEqual([...numbered(4), "PV5"]);
});

test("a variable known for giving no answer gives way first", async () => {
  const app = openQueue();
  await app.silence(["Silent"]);
  await app.loadAll(["Silent", ...numbered(8)]);
  await app.clock.pass(10 * SECOND);
  expect(app.openNames()).toEqual(["Silent", "PV0", "PV1", "PV2", "PV4"]);
  await app.answer("PV4");
  expect(app.openNames()).not.toContain("Silent");
});

test("one place stays free for quick variables while they are asked for", async () => {
  const app = openQueue();
  await app.learn(numbered(5, "Slow"), 12 * SECOND);
  await app.learn(["Quick"], 0);
  await app.loadAll(numbered(5, "Slow"));
  expect(app.openNames()).toEqual(numbered(4, "Slow"));
  await app.loadAll(["Quick"]);
  expect(app.openNames()).toEqual([...numbered(4, "Slow"), "Quick"]);
});

test("nothing gives way to variables that are known for giving no answer", async () => {
  const app = openQueue();
  await app.silence(numbered(7));
  await app.loadAll(numbered(7));
  await app.clock.pass(10 * SECOND);
  expect(app.openNames()).toEqual(numbered(5));
});

test("the answer to an earlier request says nothing about later ones", async () => {
  const app = openQueue();
  await app.loadAll(numbered(10));
  await app.clock.pass(SECOND);
  await app.answer("PV0");
  await app.clock.pass(9 * SECOND);
  expect(app.openNames()).toEqual(["PV1", "PV2", "PV5", "PV6", "PV7"]);
  await app.clock.pass(SECOND);
  expect(app.openNames()).toEqual(["PV1", "PV2", "PV5", "PV6", "PV7"]);
});

test("details that are cancelled while they wait are never asked for", async () => {
  const app = openQueue();
  const controller = new AbortController();
  for (const name of numbered(6)) {
    void app.queue.metadata(name, new AbortController().signal);
  }
  const cancelled = app.queue.metadata("Cancelled", controller.signal);
  controller.abort(new Error("cancelled"));
  await expect(cancelled).rejects.toThrow("cancelled");
  for (const name of numbered(6)) {
    await app.answer(`metadata ${name}`);
  }
  expect(app.names()).toEqual([]);
});

test("a place stays free for thirty seconds after a quick answer", async () => {
  const app = openQueue();
  await app.learn(numbered(6, "Slow"), 12 * SECOND);
  await app.learn(["Quick"], 0);
  await app.clock.pass(20 * SECOND);
  await app.loadAll(numbered(6, "Slow"));
  expect(app.openNames()).toHaveLength(4);
  await app.clock.pass(12 * SECOND);
  await app.answer("Slow0");
  expect(app.openNames()).toHaveLength(5);
});

test("slow variables take every place when no quick one is asked for", async () => {
  const app = openQueue();
  await app.learn(["Quick"], 0);
  await app.learn(numbered(5, "Slow"), 12 * SECOND);
  await app.loadAll(numbered(5, "Slow"));
  expect(app.openNames()).toEqual(numbered(5, "Slow"));
});

test("variables without an answer take three places at most beside quick ones", async () => {
  const app = openQueue();
  await app.silence(numbered(5, "Silent"));
  await app.learn(["Quick"], 0);
  await app.loadAll(numbered(5, "Silent"));
  expect(app.openNames()).toEqual(numbered(3, "Silent"));
});

test.each([
  [9, ["Again0", "Again1", "Again2", "Again3", "Again4"]],
  [10, ["Again0", "Again1", "PV0", "PV1", "PV2"]],
])("variables that were interrupted after %i seconds", async (seconds, expected) => {
  const app = openQueue();
  const controller = new AbortController();
  for (const name of numbered(5, "Again")) {
    void app.load(name, controller.signal);
  }
  await settled();
  await app.clock.pass(seconds * SECOND);
  controller.abort(new Error("cancelled"));
  await app.loadAll([...numbered(5, "Again"), ...numbered(5)]);
  expect(app.openNames()).toEqual(expected);
});

const answerQuickOnes = async (app: ReturnType<typeof openQueue>): Promise<void> => {
  for (const name of app.openNames().filter((one) => one.startsWith("Quick"))) {
    await app.answer(name);
    await app.loadAll([name]);
  }
};

test("a slow variable does not wait for ever behind quick ones", async () => {
  const app = openQueue();
  await app.learn(numbered(3, "Slow"), 12 * SECOND);
  await app.learn(numbered(9, "Quick"), 0);
  await app.loadAll([...numbered(2, "Slow"), ...numbered(9, "Quick"), "Slow2"]);
  await app.answer("Quick0");
  await app.answer("Quick1");
  for (let second = 0; second < 30; second += 5) {
    expect(app.openNames()).not.toContain("Slow2");
    await app.clock.pass(5 * SECOND);
    await answerQuickOnes(app);
  }
  expect(app.openNames()).toContain("Slow2");
});

test("neither does one that gave no answer once", async () => {
  const app = openQueue();
  await app.silence(["Silent"]);
  await app.learn(numbered(20), 12 * SECOND);
  await app.loadAll([...numbered(20), "Silent"]);
  let waited = 0;
  while (!app.openNames().includes("Silent") && waited < 600) {
    await app.clock.pass(12 * SECOND);
    waited += 12;
    for (const name of app.openNames()) {
      await app.answer(name);
      await app.loadAll([name]);
    }
  }
  expect(waited).toBeGreaterThanOrEqual(120);
  expect(waited).toBeLessThanOrEqual(252);
});
