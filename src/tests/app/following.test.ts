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
    expect(app.series(B).status).toBe("plotted");
    expect(app.ageOf(B)).toBeLessThan(7);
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

  test("it is marked although the clock of the computer is set back meanwhile", async () => {
    const app = await followLive([A, B]);
    app.archive.samplesAnswer = (name) => (name === B ? "hangs" : "answers");
    await pass(6);
    vi.setSystemTime(Date.now() - 1800 * SECOND);
    await pass(20);
    expect(app.series(B).updates).toBe("late");
  });

  test("a worker that stopped answering is replaced", async () => {
    const app = await followLive([A]);
    for (const worker of app.workers) {
      worker.isSilent = true;
    }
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

describe("many variables", () => {
  const manyNames = (count: number): readonly string[] => Array.from({ length: count }, (_, i) => `FAKE:PV${i}:Mon`);

  test("a slow archiver updates all of them, and none is given up", async () => {
    const names = manyNames(30);
    const app = await followLive(names.map((name) => `optimized_800(${name})`));
    app.archive.delay = () => 13 * SECOND;
    await pass(600);
    for (const name of names) {
      expect(app.secondsSinceAnswer(name)).toBeLessThan(180);
    }
    expect(app.alerts().join()).not.toContain("did not answer");
    expect(app.archive.mostOpenRequests).toBeLessThanOrEqual(6);
  });

  test("a link with many of them loads completely, however long it takes", async () => {
    const names = manyNames(50);
    const app = await openLive(names, {
      prepare: (archive) => (archive.delay = (_name, isMetadata) => (isMetadata ? 0 : 20 * SECOND)),
    });
    await pass(600);
    expect(names.filter((name) => app.series(name).status !== "plotted")).toEqual([]);
  });

  test.each([
    [5, 30],
    [6, 30],
    [10, 45],
  ])("%i without an answer hold back the others for less than %i seconds", async (count, seconds) => {
    const names = manyNames(30);
    const app = await followLive(names);
    const hanging = new Set(names.slice(3, 3 + count));
    app.archive.samplesAnswer = (name) => (hanging.has(name) ? "hangs" : "answers");
    for (let tick = 0; tick < 60; tick++) {
      await pass(5);
      for (const name of names.filter((one) => !hanging.has(one))) {
        expect(app.secondsSinceAnswer(name)).toBeLessThan(seconds);
      }
    }
    app.archive.samplesAnswer = () => "answers";
    await pass(70);
    expect(names.filter((name) => app.missing(name).length > 0)).toEqual([]);
  });

  test("slow ones are updated in turn, and quick ones do not wait for them", async () => {
    const names = manyNames(30);
    const isSlow = (name: string): boolean => names.indexOf(name) < 10;
    const app = await followLive(names);
    app.archive.delay = (name) => (isSlow(name) ? 20 * SECOND : 100);
    await pass(300);
    for (let tick = 0; tick < 240; tick++) {
      await pass(5);
      for (const name of names) {
        expect(app.secondsSinceAnswer(name)).toBeLessThan(isSlow(name) ? 130 : 11);
      }
    }
  });

  test("a longer period is complete after each was asked once", async () => {
    const names = manyNames(20);
    const app = await followLive(names);
    app.archive.delay = () => 15 * SECOND;
    const since = Date.now();
    void app.viewer.chooseInterval(7 * 24 * 3600 * SECOND);
    await pass(75);
    expect(names.filter((name) => app.series(name).updates === "loading")).toEqual([]);
    expect(names.filter((name) => app.archive.askedFor(name, since).length > 2)).toEqual([]);
  });

  test.each([5, 6])("a link whose first %i have no answer shows the others", async (count) => {
    const names = manyNames(25);
    const isHanging = (name: string): boolean => names.indexOf(name) < count;
    const app = await openLive(names, {
      prepare: (archive) => (archive.samplesAnswer = (name) => (isHanging(name) ? "hangs" : "answers")),
    });
    await pass(45);
    expect(names.filter((name) => !isHanging(name) && app.series(name).status !== "plotted")).toEqual([]);
  });

  test("two without an answer in front do not make healthy ones fail that take 35 seconds", async () => {
    const names = manyNames(12);
    const [first, second, ...healthy] = names;
    const app = await openLive(names, {
      prepare: (archive) => {
        archive.delay = (_name, isMetadata) => (isMetadata ? 0 : 35 * SECOND);
        archive.samplesAnswer = (name) => (name === first || name === second ? "hangs" : "answers");
      },
    });
    await pass(40);
    expect(healthy.some((name) => app.series(name).status === "plotted")).toBe(true);
    await pass(130);
    expect(healthy.filter((name) => app.series(name).status !== "plotted")).toEqual([]);
  });

  test("ten that take 35 seconds are loaded with hardly a request too many", async () => {
    const names = manyNames(10);
    const app = await openLive(names, {
      prepare: (archive) => (archive.delay = (_name, isMetadata) => (isMetadata ? 0 : 35 * SECOND)),
    });
    await pass(100);
    expect(names.filter((name) => app.series(name).status !== "plotted")).toEqual([]);
    expect(names.flatMap((name) => app.archive.askedFor(name)).length).toBeLessThanOrEqual(13);
  });

  test("one that had no answer for minutes is updated again while the others keep the archiver busy", async () => {
    const names = manyNames(20);
    const [lost, ...others] = names;
    const app = await followLive(names.map((name) => `optimized_800(${name})`));
    app.archive.delay = () => 20 * SECOND;
    app.archive.samplesAnswer = (name) => (name === lost ? "hangs" : "answers");
    await pass(600);
    expect(app.series(lost).updates).toBe("failed");
    app.archive.samplesAnswer = () => "answers";
    await pass(300);
    for (let step = 0; step < 60; step++) {
      await pass(30);
      expect(app.secondsSinceAnswer(lost)).toBeLessThan(300);
      expect(Math.max(...others.map((name) => app.secondsSinceAnswer(name)))).toBeLessThan(200);
    }
  });

  test("when every answer turns slow, twelve are updated in turn", async () => {
    const names = manyNames(12);
    const app = await followLive(names);
    app.archive.delay = () => 15 * SECOND;
    for (let tick = 0; tick < 120; tick++) {
      await pass(5);
      for (const name of names) {
        expect(app.secondsSinceAnswer(name)).toBeLessThan(90);
      }
    }
  });

  test("pressing buttons does not stop the healthy ones behind six without an answer", async () => {
    const names = manyNames(20);
    const healthy = names.slice(6);
    const app = await openLive(names, {
      prepare: (archive) => (archive.samplesAnswer = (name) => (healthy.includes(name) ? "answers" : "hangs")),
    });
    await pass(45);
    app.viewer.toggleAutoScroll();
    for (let press = 0; press < 8; press++) {
      for (let tick = 0; tick < 5; tick++) {
        await pass(5);
        expect(Math.max(...healthy.map((name) => app.secondsSinceAnswer(name)))).toBeLessThan(12);
      }
      void app.viewer.goToPresent();
    }
  });

  test("a link is given up after minutes when the archiver answers nothing", async () => {
    const names = manyNames(30);
    const app = await openLive(names, { prepare: (archive) => (archive.samplesAnswer = () => "hangs") });
    await pass(340);
    expect(names.filter((name) => app.series(name).status !== "failed")).toEqual([]);
    expect(app.state().pendingRequests).toBe(0);
  });

  test("nor when it does not even answer with details", async () => {
    const names = manyNames(30);
    const app = await openLive(names, {
      prepare: (archive) => {
        archive.samplesAnswer = () => "hangs";
        archive.metadataAnswer = () => "hangs";
      },
    });
    await pass(600);
    expect(names.filter((name) => app.series(name).status !== "failed")).toEqual([]);
    expect(app.state().pendingRequests).toBe(0);
  });

  test("six whose details never come do not make the others fail", async () => {
    const names = manyNames(30);
    const isHanging = (name: string): boolean => names.indexOf(name) < 6;
    const app = await openLive(names, {
      prepare: (archive) => {
        archive.metadataAnswer = (name) => (isHanging(name) ? "hangs" : "answers");
        archive.samplesAnswer = archive.metadataAnswer;
        archive.delay = () => 200;
      },
    });
    await pass(60);
    expect(names.filter((name) => !isHanging(name) && app.series(name).status !== "plotted")).toEqual([]);
  });

  test("one that answers again in 20 seconds is updated soon, beside five that never answer", async () => {
    const nameOf = (kind: string, index: number): string => `FAKE:${kind}${index}:Current`;
    const names = [..."QQQDQLQDQDDDQQQQ"].map(nameOf);
    const lost = nameOf("L", 5);
    const app = await followLive(names.map((name) => `optimized_800(${name})`));
    app.archive.delay = (name) => (name === lost ? 20 * SECOND : 100);
    app.archive.samplesAnswer = (name) => (name.includes(":Q") ? "answers" : "hangs");
    await pass(180);
    app.archive.samplesAnswer = (name) => (name.includes(":D") ? "hangs" : "answers");
    await pass(240);
    expect(app.secondsSinceAnswer(lost)).toBeLessThan(240);
  });

  test("six without an answer do not hold back the others when the archiver is slow", async () => {
    const names = manyNames(12);
    const app = await followLive(names);
    const isHanging = (name: string): boolean => names.indexOf(name) < 6;
    app.archive.delay = () => 14 * SECOND;
    app.archive.samplesAnswer = (name) => (isHanging(name) ? "hangs" : "answers");
    await pass(300);
    for (let tick = 0; tick < 120; tick++) {
      await pass(5);
      for (const name of names.filter((one) => !isHanging(one))) {
        expect(app.secondsSinceAnswer(name)).toBeLessThan(70);
      }
    }
  });

  test("one that is added while they load is loaded too", async () => {
    const app = await followLive(manyNames(12));
    app.archive.delay = (name) => (name === A ? 100 : 15 * SECOND);
    void app.viewer.chooseInterval(20 * 60 * SECOND);
    await pass(1);
    void app.viewer.plot([{ name: A, optimized: false, difference: false }]);
    await pass(30);
    expect(app.series(A).status).toBe("plotted");
  });
});

test("a variable that always answers late stays marked", async () => {
  const app = await followLive([A, B]);
  app.archive.delay = (name) => (name === B ? 25 * SECOND : 0);
  await pass(60);
  for (let second = 0; second < 120; second++) {
    await pass(1);
    expect(app.series(B).updates).toBe("late");
  }
  app.archive.delay = () => 0;
  await pass(35);
  expect(app.series(B).updates).toBe("current");
});

test("an update that is late is marked without Auto scroll, until its answer shows the whole window", async () => {
  const app = await followLive([A]);
  app.archive.delay = () => 14 * SECOND;
  await pass(5);
  app.viewer.toggleAutoScroll();
  await pass(8);
  expect(app.series(A).updates).toBe("current");
  await pass(3);
  expect(app.series(A).updates).toBe("late");
  await pass(5);
  expect(app.held(A)?.coverage.end).toBeGreaterThanOrEqual(app.window().end);
  expect(app.series(A).updates).toBe("current");
});

test("a picture that shows all it can is not marked while Diff Time is asked for again", async () => {
  const app = await openLive([A]);
  app.archive.body = () => [{ meta: {}, data: [] }];
  await app.viewer.setReference(NOW - 24 * 3600 * SECOND);
  await app.viewer.change(A, { difference: true });
  expect(app.held(A)?.offset).toBeNull();
  app.archive.delay = () => 15 * SECOND;
  void app.viewer.zoomTo({ start: NOW - 300 * SECOND, end: NOW - 100 * SECOND });
  await pass(1);
  expect(app.state().pendingRequests).toBe(1);
  expect(app.series(A).updates).toBe("current");
  await pass(11);
  expect(app.series(A).updates).toBe("current");
});

test("a variable whose answers take longer than a minute is still updated", async () => {
  const app = await openLive([A, B], {
    prepare: (archive) => (archive.delay = (name, isMetadata) => (name === B && !isMetadata ? 70 * SECOND : 0)),
  });
  await pass(75);
  expect(app.series(B).status).toBe("plotted");
  app.viewer.toggleAutoScroll();
  await pass(100);
  for (let tick = 0; tick < 100; tick++) {
    await pass(5);
    expect(app.secondsSinceAnswer(B)).toBeLessThan(160);
    expect(app.series(B).updates).not.toBe("current");
    expect(app.secondsSinceAnswer(A)).toBeLessThan(6);
  }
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
    for (const worker of [...app.workers]) {
      worker.crash();
    }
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

  test("the time before a variable was archived does not stop its updates", async () => {
    const archivedSince = NOW - 90 * 60 * SECOND;
    const app = await followLive([A], {
      minutes: 120,
      prepare: (archive) => {
        archive.period = 60 * SECOND;
        archive.samplesAnswer = (_name, { end }) => (end < archivedSince ? "nothing" : "answers");
      },
    });
    void app.viewer.chooseInterval(12 * 3600 * SECOND);
    await pass(60);
    expect(app.series(A).updates).toBe("current");
    expect(app.secondsSinceAnswer(A)).toBeLessThan(6);
    expect(app.alerts().join()).not.toContain("Failed");
  });

  test("Diff Time before a variable was archived leaves it without a reference, but updated", async () => {
    const app = await followLive([A]);
    const reference = NOW - 3600 * SECOND;
    app.archive.samplesAnswer = (_name, { end }) => (end < NOW - 1800 * SECOND ? "nothing" : "answers");
    void app.viewer.setReference(reference);
    void app.viewer.change(A, { difference: true });
    await pass(30);
    expect(app.held(A)).toMatchObject({ reference, offset: null });
    expect(app.series(A).updates).toBe("current");
    expect(app.secondsSinceAnswer(A)).toBeLessThan(6);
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
