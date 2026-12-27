import { expect, test } from "vitest";
import { type Attempt, createRunningLoads } from "../../app/runningLoads";
import type { LoadCause } from "../../domain/loadPlan";
import { FakeClock, NOW, settled } from "./fakes";

const PV = "FAKE:A";
const LATE_AFTER = 10_000;

interface Started extends Attempt {
  readonly end: () => Promise<void>;
}

function openLoads() {
  const clock = new FakeClock(NOW);
  const wanted = { request: "first" };
  const late: string[] = [];
  const started: Started[] = [];
  const loads = createRunningLoads(
    clock,
    () => wanted.request,
    (name) => late.push(name)
  );
  const load = (cause: LoadCause, name = PV): Promise<void> =>
    loads.startOrJoin(
      name,
      cause,
      (attempt) =>
        new Promise((resolve) => {
          const end = (): Promise<void> => {
            resolve();
            return settled();
          };
          started.push({ ...attempt, end });
        })
    );
  return { clock, wanted, late, started, loads, load };
}

test.each<[LoadCause, LoadCause, number]>([
  ["move", "move", 1],
  ["reload", "move", 1],
  ["reload", "reload", 1],
  ["move", "reload", 2],
  ["follow", "reload", 2],
  ["move", "follow", 1],
])("the same request, first to %s and then to %s, runs %i times", (first, second, times) => {
  const { started, load } = openLoads();
  void load(first);
  void load(second);
  expect(started).toHaveLength(times);
  expect(started[0].signal.aborted).toBe(times === 2);
});

test("another request replaces the one that runs, but an update waits for it", () => {
  const { started, wanted, load } = openLoads();
  void load("move");
  wanted.request = "second";
  void load("follow");
  expect(started).toHaveLength(1);
  void load("move");
  expect(started.map(({ signal }) => signal.aborted)).toEqual([true, false]);
});

test("a request that the load itself corrected is still the same", () => {
  const { started, wanted, loads, load } = openLoads();
  void load("move");
  wanted.request = "corrected";
  loads.requestChanged(PV);
  loads.requestChanged("FAKE:Unknown");
  void load("move");
  expect(started).toHaveLength(1);
});

test("whatever is still open is cancelled when a load ends, and the next one starts anew", async () => {
  const { started, load } = openLoads();
  const done = load("move");
  await started[0].end();
  await done;
  expect(started[0].signal.aborted).toBe(true);
  void load("move");
  expect(started).toHaveLength(2);
});

test("a replaced load that ends late does not end the one after it", async () => {
  const { started, load } = openLoads();
  void load("move");
  void load("reload");
  await started[0].end();
  void load("reload");
  expect(started).toHaveLength(2);
});

test("an update is late after ten seconds, and another load once an update waits for it", async () => {
  const { clock, late, started, load } = openLoads();
  void load("follow");
  void load("move", "FAKE:B");
  await clock.pass(LATE_AFTER - 1);
  void load("follow", "FAKE:B");
  expect(late).toEqual([]);
  await clock.pass(1);
  expect(late).toEqual([PV]);
  expect(started.map(({ isLate }) => isLate())).toEqual([true, true]);
  void load("follow", "FAKE:B");
  expect(late).toEqual([PV, "FAKE:B"]);
});

test("loads of removed variables are cancelled and never joined", () => {
  const { started, loads, load } = openLoads();
  void load("move");
  void load("move", "FAKE:B");
  loads.keepOnly(new Set(["FAKE:B"]));
  expect(started.map(({ signal }) => signal.aborted)).toEqual([true, false]);
  void load("move");
  expect(started).toHaveLength(3);
  expect(started[2].signal.aborted).toBe(false);
});

test("all is finished when no load is left, except updates that started meanwhile", async () => {
  const { started, loads, load } = openLoads();
  let isFinished = false;
  void load("move");
  void loads.finished().then(() => (isFinished = true));
  void load("move", "FAKE:B");
  void load("follow", "FAKE:C");
  await started[0].end();
  expect(isFinished).toBe(false);
  await started[1].end();
  expect(isFinished).toBe(true);
});
