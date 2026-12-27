import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { viewOf } from "../../app/state";
import { lengthOf } from "../../core/timeWindow";
import { NOW } from "./fakes";
import { followLive, openLive, pass, SECOND, setClocks } from "./liveArchive";

const A = "FAKE:Demo-Beam:Current";
const B = "FAKE:Demo-Beam:Energy";
const C = "FAKE:Demo-Beam:Lifetime";

beforeEach(setClocks);
afterEach(() => void vi.useRealTimers());

describe("a request without an answer", () => {
  test("following goes on once the archiver answers again", async () => {
    const app = await followLive([A]);
    app.archive.samplesAnswer = () => "hangs";
    await pass(6);
    app.archive.samplesAnswer = () => "answers";
    await pass(75);
    expect(app.state().isAutoScrolling).toBe(true);
    expect(app.secondsBehind()).toBeLessThan(6);
    expect(app.ageOf(A)).toBeLessThan(7);
    expect(app.missing(A)).toEqual([]);
  });

  test("it is reported", async () => {
    const app = await followLive([A]);
    app.archive.samplesAnswer = () => "hangs";
    await pass(120);
    expect(app.alerts().join()).toContain(`Failed to fetch ${A} data`);
    expect(app.alerts().join()).toContain("did not answer");
  });

  test("the other variables are updated as before", async () => {
    const app = await followLive([A, B]);
    app.archive.samplesAnswer = (name) => (name === B ? "hangs" : "answers");
    for (let tick = 0; tick < 60; tick++) {
      await pass(5);
      expect(app.ageOf(A)).toBeLessThan(7);
    }
  });

  test("neither is any other held back by metadata that never comes", async () => {
    const app = await followLive([A]);
    app.archive.metadataAnswer = () => "hangs";
    void app.viewer.plot([{ name: B, optimized: false, difference: false }]);
    await pass(120);
    expect(app.ageOf(A)).toBeLessThan(7);
    expect(app.series(B).status).toBe("failed");
  });

  test("a first load is given up as well", async () => {
    const app = await openLive([A], { prepare: (archive) => (archive.samplesAnswer = () => "hangs") });
    await pass(125);
    expect(app.series(A).status).toBe("failed");
    expect(app.state().pendingRequests).toBe(0);
  });

  test("it is cancelled when the other part of the same load fails", async () => {
    const app = await followLive([A], { prepare: (archive) => (archive.period = 10 * SECOND) });
    const { end } = app.window();
    app.archive.samplesAnswer = (_name, period) => (period.end < end ? "hangs" : 503);
    void app.viewer.chooseInterval(30 * 60 * SECOND);
    await pass(30);
    expect(app.series(A).updates).toBe("failed");
    app.archive.samplesAnswer = () => "answers";
    await pass(30);
    expect(app.archive.openRequests).toBe(0);
    expect(app.state().pendingRequests).toBe(0);
    expect(app.missing(A)).toEqual([]);
  });

  test("a worker that stopped answering is replaced", async () => {
    const app = await followLive([A]);
    app.workers.forEach((worker) => (worker.isSilent = true));
    await pass(90);
    expect(app.ageOf(A)).toBeLessThan(7);
  });
});

describe("the rhythm", () => {
  test("a slow variable does not slow the others down and gets its answers", async () => {
    const app = await followLive([A, B]);
    app.archive.delay = (name) => (name === B ? 23 * SECOND : 0);
    const since = Date.now();
    await pass(300);
    expect(app.archive.askedFor(A, since)).toHaveLength(60);
    expect(app.archive.askedFor(B, since)).toHaveLength(12);
    expect(app.ageOf(B)).toBeLessThan(60);
  });

  test("a first load that takes eight seconds is not started again", async () => {
    const app = await followLive([A]);
    app.archive.delay = (name) => (name === C ? 8000 : 0);
    void app.viewer.plot([{ name: C, optimized: false, difference: false }]);
    await pass(20);
    expect(app.series(C).status).toBe("plotted");
  });

  test("an exception in one round does not end it", async () => {
    const app = await followLive([A]);
    const replace = app.address.replace.bind(app.address);
    app.address.replace = () => {
      app.address.replace = replace;
      throw new DOMException("The operation is insecure.", "SecurityError");
    };
    await pass(60);
    expect(app.secondsBehind()).toBeLessThan(6);
    expect(app.ageOf(A)).toBeLessThan(7);
  });

  test("pressing the button many times leaves one loop", async () => {
    const app = await followLive([A]);
    app.archive.delay = () => 300;
    for (let press = 0; press < 20; press++) {
      app.viewer.toggleAutoScroll();
      await pass(0.1);
    }
    expect(app.state().isAutoScrolling).toBe(true);
    await pass(10);
    const since = Date.now();
    await pass(50);
    expect(app.archive.askedFor(A, since)).toHaveLength(10);
  });

  test("nothing keeps running after an undo", async () => {
    const app = await followLive([A]);
    void app.viewer.change(A, { difference: true });
    await pass(1);
    void app.viewer.undo();
    await pass(1);
    const since = Date.now();
    await pass(60);
    expect(app.state().isAutoScrolling).toBe(false);
    expect(app.archive.askedFor(A, since)).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("a new interval, a reference and a difference are taken in while it runs", async () => {
    const app = await followLive([A, B]);
    app.archive.delay = () => 700;
    await pass(5.2);
    void app.viewer.chooseInterval(7_200_000);
    await pass(0.1);
    void app.viewer.setReference(NOW - 60_000);
    void app.viewer.change(B, { difference: true });
    await pass(30);
    expect(app.state().isAutoScrolling).toBe(true);
    expect(lengthOf(app.window())).toBe(7_200_000);
    expect(app.ageOf(A)).toBeLessThan(12);
    expect(Math.abs((app.held(B)?.offset ?? 0) - (NOW - 60_000) / SECOND)).toBeLessThan(10);
  });

  test("days of following leave one timer and a bounded memory", async () => {
    const app = await followLive([A, B, C], { minutes: 1, prepare: (archive) => (archive.period = 5000) });
    app.archive.samplesAnswer = (name) => (name === C && Date.now() % 7 === 0 ? 503 : "answers");
    for (let round = 0; round < 1000; round++) {
      await pass(5);
    }
    expect(vi.getTimerCount()).toBe(1);
    expect(app.held(A)?.samples.length).toBeLessThan(60);
    expect(app.state().history.past).toEqual([]);
    expect(app.state().pendingRequests).toBe(0);
    expect(app.workers.length).toBeLessThanOrEqual(4);
  }, 30_000);
});

describe("an archiver that is away for a while", () => {
  test.each([503, "refuses"] as const)("after %s nothing is missing", async (failure) => {
    const app = await followLive([A, B]);
    app.archive.samplesAnswer = () => failure;
    await pass(300);
    app.archive.samplesAnswer = () => "answers";
    await pass(6);
    expect([app.missing(A), app.missing(B)]).toEqual([[], []]);
  });

  test("neither when it was away for longer than the window", async () => {
    const app = await followLive([A], { minutes: 1 });
    app.archive.samplesAnswer = () => 503;
    await pass(300);
    app.archive.samplesAnswer = () => "answers";
    await pass(6);
    expect(app.missing(A)).toEqual([]);
  });

  test("averages stay while updates fail and go on afterwards", async () => {
    const app = await followLive([`optimized_800(${A})`]);
    app.archive.samplesAnswer = () => 503;
    await pass(300);
    expect(app.held(A)?.samples.length).toBeGreaterThan(500);
    app.archive.samplesAnswer = () => "answers";
    await pass(6);
    expect(app.ageOf(A)).toBeLessThan(8);
    expect(viewOf(app.state()).variables[0].optimized).toBe(true);
  });

  test("one failure is reported once, however long it lasts", async () => {
    const app = await followLive([A]);
    app.archive.samplesAnswer = () => 503;
    await pass(300);
    expect(app.alerts()).toHaveLength(1);
    app.archive.samplesAnswer = () => "answers";
    await pass(10);
    app.archive.samplesAnswer = () => 503;
    await pass(10);
    expect(app.alerts()).toHaveLength(2);
  });

  test("workers that crash are replaced", async () => {
    const app = await followLive([A, B]);
    app.archive.delay = () => 500;
    await pass(5.2);
    app.workers.forEach((worker) => worker.crash());
    await pass(12);
    expect(app.missing(A).filter((time) => time < app.window().end - 7 * SECOND)).toEqual([]);
    expect(app.ageOf(A)).toBeLessThan(8);
  });
});

describe("replies without a series", () => {
  test("they are reported and leave no hole", async () => {
    const app = await followLive([A]);
    app.archive.body = () => [];
    await pass(60);
    expect(app.alerts().join()).toContain(`Failed to fetch ${A} data`);
    app.archive.body = null;
    await pass(6);
    expect(app.missing(A)).toEqual([]);
  });

  test("a variable that is silent for longer than the window keeps its value", async () => {
    const app = await followLive([A], { prepare: (archive) => (archive.stoppedAt = NOW - 60_000) });
    app.archive.body = () => [{ meta: {}, data: [] }];
    await pass(900);
    expect(app.series(A).updates).toBe("current");
    expect(app.held(A)?.samples.times.at(-1)).toBe(NOW - 60_000);
    expect(app.held(A)?.samples.length).toBe(1);
  });

  test("one of them does not switch averages off for good", async () => {
    const app = await followLive([`optimized_800(${A})`]);
    app.archive.body = (_name, isAveraged) => (isAveraged ? [] : [{ meta: {}, data: [] }]);
    await pass(5);
    app.archive.body = null;
    await pass(10);
    expect(viewOf(app.state()).variables[0].optimized).toBe(true);
    expect(app.ageOf(A)).toBeLessThan(8);
  });
});

describe("samples that arrive late", () => {
  const random = (time: number): number => {
    const share = Math.sin(time) * 10_000;
    return share - Math.floor(share);
  };

  test.each([
    ["two seconds", (): number => 2000],
    ["up to five seconds", (time: number): number => random(time) * 5000],
    ["thirty seconds, as from a slow clock", (): number => 30_000],
  ])("%s late, they are all shown", async (_description, lateness) => {
    const app = await followLive([A], {
      prepare: (archive) => {
        archive.lateness = lateness;
        archive.period = 500;
      },
    });
    await pass(300);
    expect(app.missing(A)).toEqual([]);
  });

  test("a peak of one second is shown once it arrives", async () => {
    const peak = NOW + 59_000;
    const app = await followLive([A], {
      prepare: (archive) => {
        archive.lateness = () => 1500;
        archive.value = (time) => (time === peak ? 999 : 1);
      },
    });
    await pass(120);
    expect(Math.max(...(app.held(A)?.samples.values ?? []))).toBe(999);
  });

  test("a sample that comes minutes late appears with Now, a period, Diff and Auto scroll", async () => {
    const missed = NOW + 10_000;
    const actions = [
      ({ viewer }: Awaited<ReturnType<typeof followLive>>) => viewer.goToPresent(),
      ({ viewer }: Awaited<ReturnType<typeof followLive>>) => viewer.choosePreset(300_000),
      ({ viewer }: Awaited<ReturnType<typeof followLive>>) => viewer.change(A, { difference: true }),
      ({ viewer }: Awaited<ReturnType<typeof followLive>>) => viewer.setReference(NOW),
    ];
    for (const act of actions) {
      vi.setSystemTime(NOW);
      const app = await followLive([A], {
        prepare: (archive) => (archive.lateness = (time) => (time === missed ? 150_000 : 0)),
      });
      await pass(180);
      expect(app.missing(A)).toEqual([missed]);
      app.viewer.leavePresent();
      if (act === actions[3]) {
        void app.viewer.change(A, { difference: true });
      }
      void act(app);
      await pass(1);
      expect(app.missing(A)).toEqual([]);
    }
  });
});

test.each([
  ["Now", 1, ({ viewer }: Awaited<ReturnType<typeof openLive>>) => viewer.goToPresent()],
  ["the same period", 240, ({ viewer }: Awaited<ReturnType<typeof openLive>>) => viewer.choosePreset(600_000)],
])("%s loads the window again, also when it does not move", async (_name, seconds, act) => {
  const late = NOW - 30_000;
  const app = await openLive([A], {
    prepare: (archive) => (archive.lateness = (time) => (time === late ? 30_500 : 0)),
  });
  await pass(seconds);
  expect(app.missing(A)).toEqual([late]);
  void act(app);
  await pass(0.5);
  expect(app.missing(A)).toEqual([]);
});

describe("the clock of the computer", () => {
  test.each([1, 10, 120])("%i seconds ahead, no sample is lost", async (seconds) => {
    const app = await followLive([A], {
      prepare: (archive) => {
        archive.clockError = -seconds * SECOND;
        archive.period = 500;
      },
    });
    await pass(300);
    expect(app.missing(A)).toEqual([]);
  });

  test.each([300, 1800, 10_800])("set back by %i seconds, the newest samples come at once", async (seconds) => {
    const app = await followLive([A], { prepare: (archive) => (archive.clockError = -seconds * SECOND) });
    vi.setSystemTime(Date.now() - seconds * SECOND);
    app.archive.clockError = 0;
    await pass(6);
    expect(app.ageOf(A)).toBeLessThan(7);
    await pass(60);
    expect(app.missing(A)).toEqual([]);
  });

  test.each([300, 3600])("after %i seconds of sleep nothing is missing", async (seconds) => {
    const app = await followLive([A]);
    vi.setSystemTime(Date.now() + seconds * SECOND);
    await pass(6);
    expect(app.secondsBehind()).toBeLessThan(6);
    expect(app.missing(A)).toEqual([]);
  });

  test("two minutes behind, the window it shows is complete", async () => {
    const app = await followLive([A], { prepare: (archive) => (archive.clockError = 120_000) });
    await pass(120);
    expect(app.missing(A)).toEqual([]);
  });
});
