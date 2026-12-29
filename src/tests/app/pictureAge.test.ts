import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CLOCKS_AGREE, type ClockState } from "../../app/clockCheck";
import { describePicture } from "../../app/pictureAge";
import { silentVariables } from "../../app/silence";
import { viewOf } from "../../app/state";
import { NOW } from "./fakes";
import { followLive, type LiveArchive, openLive, pass, SECOND, setClocks } from "./liveArchive";

const A = "FAKE:Demo-Beam:Current";
const B = "FAKE:Demo-Beam:Energy";

beforeEach(setClocks);
afterEach(() => void vi.useRealTimers());

type App = Awaited<ReturnType<typeof openLive>>;

const pictureOf = (app: App, clocks: ClockState = CLOCKS_AGREE) => describePicture(app.state(), Date.now(), clocks);

async function countSilentLooks(app: App, seconds: number, step = 5): Promise<number> {
  let silent = 0;
  for (let passed = 0; passed < seconds; passed += step) {
    await pass(step);
    silent += pictureOf(app)?.warning?.includes("No new sample") === true ? 1 : 0;
  }
  return silent;
}

describe("how old the picture is", () => {
  test("it says until when the archiver answered, and how long ago that is", async () => {
    const app = await openLive([A]);
    await pass(90);
    expect(pictureOf(app)?.text).toMatch(/^Data until \d\d\/03\/2024 \d\d:00:00, 1 min ago$/);
  });

  test("while it follows, the text says that the data is recent", async () => {
    const app = await followLive([A]);
    await pass(63);
    expect(pictureOf(app)?.text).toMatch(/, less than 10 s ago$/);
    expect(pictureOf(app)?.warning).toBeNull();
  });

  test("the variable that is furthest behind counts, and the others are not named", async () => {
    const app = await followLive([A, B]);
    app.archive.samplesAnswer = (name) => (name === B ? 503 : "answers");
    await pass(600);
    expect(pictureOf(app)).toMatchObject({
      text: expect.stringMatching(/, 10 min ago$/) as string,
      warning: "1 of 2 PVs not updated",
    });
  });

  test("a variable that was never loaded is counted", async () => {
    const app = await openLive([A, B], { prepare: (archive) => (archive.samplesAnswer = () => 503) });
    expect(pictureOf(app)).toEqual({ text: "", warning: "2 of 2 PVs not loaded", note: null });
  });

  test("it is not counted as not updated as well", async () => {
    const app = await followLive([A, B], {
      prepare: (archive) => (archive.samplesAnswer = (name) => (name === B ? "hangs" : "answers")),
    });
    expect(pictureOf(app)?.warning).toBeNull();
    await pass(300);
    expect(pictureOf(app)?.warning).toBe("1 of 2 PVs not loaded");
  });

  test("nothing is said without variables", async () => {
    expect(pictureOf(await openLive([]))).toBeNull();
  });

  test.each([
    [9, "less than 10 s"],
    [10, "10 s"],
    [59, "59 s"],
    [60, "1 min"],
    [3599, "59 min"],
    [7200, "2 h"],
    [3 * 86_400, "3 d"],
  ])("%i seconds are written as %s", async (seconds, text) => {
    const app = await openLive([A]);
    await pass(seconds);
    expect(pictureOf(app)?.text).toContain(`, ${text} ago`);
  });
});

describe("a clock that cannot be trusted", () => {
  test("the age is not told while the time of the server is not known", async () => {
    const app = await openLive([A]);
    expect(pictureOf(app, null)).toMatchObject({
      text: expect.stringMatching(/^Data until \d\d\/03\/2024 \d\d:00:00$/) as string,
      warning: null,
    });
  });

  test.each([
    [61 * SECOND, "1 min"],
    [(3 * 3600 - 1) * SECOND, "3 h"],
    [1033 * 86_400 * SECOND, "1033 d"],
  ])("with a difference of %d ms the age is not told, and a warning says so", async (difference, written) => {
    const app = await openLive([A]);
    expect(pictureOf(app, { difference })).toMatchObject({
      text: expect.stringMatching(/:00:00$/) as string,
      warning: `The clocks of this computer and of the server differ by about ${written}`,
    });
  });
});

describe("an archiver that answers but stores nothing", () => {
  test("it is said when no variable has a new sample", async () => {
    const app = await followLive([A, B]);
    app.archive.stoppedAt = Date.now();
    await pass(50);
    expect(pictureOf(app)?.warning).toBeNull();
    await pass(600);
    expect(pictureOf(app)?.warning).toMatch(/^No new sample since \d\d:00:20$/);
    app.archive.stoppedAt = Infinity;
    await pass(6);
    expect(pictureOf(app)?.warning).toBeNull();
  });

  test.each([0.01, 0.001, 0])("it is said although another variable has only %d samples a second", async (rate) => {
    const app = await followLive([A, B], {
      prepare: (archive) => (archive.periodOf = (name) => (name === B ? SECOND / rate : SECOND)),
    });
    app.archive.stoppedAt = Date.now();
    await pass(600);
    expect(pictureOf(app)?.warning).toMatch(/^No new sample since \d\d:00:20$/);
  });

  test.each([
    ["was changed once, five minutes before", NOW - 300 * SECOND],
    ["was changed once, just before", NOW],
    ["has a sample every ten minutes", 600 * SECOND],
    ["has a sample every half hour", 1800 * SECOND],
  ])("it is said within seven minutes although another variable %s", async (_what, period) => {
    const app = await followLive([A, B], {
      prepare: (archive) => (archive.periodOf = (name) => (name === B ? period : SECOND)),
      minutes: 60,
    });
    app.archive.stoppedAt = Date.now();
    await pass(420);
    expect(pictureOf(app)?.warning).toContain("No new sample since");
  });

  test("it is said although another variable was never loaded", async () => {
    const app = await followLive([A, B], {
      prepare: (archive) => (archive.samplesAnswer = (name) => (name === B ? 503 : "answers")),
    });
    app.archive.stoppedAt = Date.now();
    await pass(600);
    expect(pictureOf(app)?.warning).toMatch(/^1 of 2 PVs not loaded\. No new sample since \d\d:00:20$/);
  });

  test("a variable that is not updated does not count as silent", async () => {
    const app = await followLive([A, B]);
    app.archive.samplesAnswer = (name) => (name === B ? 503 : "answers");
    await pass(600);
    expect(pictureOf(app)?.warning).toBe("1 of 2 PVs not updated");
  });

  test.each([8, 12, 25])("it is said although every answer takes %i seconds", async (seconds) => {
    const app = await followLive([A, B]);
    app.archive.delay = () => seconds * SECOND;
    await pass(60);
    app.archive.stoppedAt = Date.now();
    await pass(600);
    expect(pictureOf(app)?.warning).toContain("No new sample since");
  });

  const quietB = (archive: App["archive"]): void => {
    archive.stopOf = (name) => (name === B ? Date.now() - 5 * 3600 * SECOND : Infinity);
  };

  const quietBWithFewSamples = (archive: App["archive"]): void => {
    quietB(archive);
    archive.periodOf = (name) => (name === B ? 60 * SECOND : SECOND);
    archive.rateOf = () => 1;
  };

  test.each([12, 25])("not while a variable that takes %i seconds has new ones", async (seconds) => {
    const app = await followLive([A, B], { prepare: quietB });
    app.archive.delay = (name) => (name === A ? seconds * SECOND : 0);
    expect(await countSilentLooks(app, 300, 1)).toBe(0);
  });

  test("not while a variable without an answer may have new ones", async () => {
    const app = await followLive([A, B], { prepare: quietB });
    app.archive.samplesAnswer = (name) => (name === A ? "hangs" : "answers");
    expect(await countSilentLooks(app, 1500)).toBe(0);
  });

  test.each(["hangs", 503] as const)(
    "not while a variable that rarely changes may have changed: %s",
    async (answer) => {
      const app = await followLive([A, B], {
        prepare: (archive) => {
          archive.stopOf = (name) => (name === B ? NOW - 5 * 3600 * SECOND : Infinity);
          archive.rateOf = (name) => (name === A ? 1 / 86_400 : 1);
        },
      });
      app.archive.samplesAnswer = (name) => (name === A ? answer : "answers");
      expect(await countSilentLooks(app, 3000)).toBe(0);
      expect(pictureOf(app)?.warning).toBe("1 of 2 PVs not updated");
    }
  );

  test("not while one hangs and the other stopped at the same time", async () => {
    const app = await followLive([A, B]);
    const stop = Date.now();
    app.archive.samplesAnswer = (name) => (name === A ? "hangs" : "answers");
    app.archive.stopOf = (name) => (name === B ? stop : Infinity);
    expect(await countSilentLooks(app, 600)).toBe(0);
  });

  test.each([
    [25, 20],
    [35, 5],
    [35, 20],
  ])("not while one goes on that takes %i seconds and whose samples come %i seconds late", async (seconds, late) => {
    const app = await followLive([A, B], {
      prepare: (archive) => (archive.lateness = (_time, name) => (name === A ? (seconds + late) * SECOND : 0)),
    });
    app.archive.delay = (name) => (name === A ? seconds * SECOND : 0);
    for (let shift = 0; shift < 5; shift++) {
      await pass(300 + 7 * shift);
      const stop = Date.now();
      app.archive.stopOf = (name) => (name === B ? stop : Infinity);
      expect(await countSilentLooks(app, 200, 1)).toBe(0);
      app.archive.stopOf = () => Infinity;
    }
  });

  test("not while an averaged variable without an answer may have new ones", async () => {
    const app = await followLive([`optimized_800(${A})`, B], { prepare: quietBWithFewSamples, minutes: 7 * 24 * 60 });
    app.archive.samplesAnswer = (name) => (name === A ? 503 : "answers");
    expect(await countSilentLooks(app, 3000, 20)).toBe(0);
  });

  test("not while a variable of unknown rate answers slowly", async () => {
    const app = await followLive([A, B], {
      prepare: (archive) => {
        archive.stopOf = (name) => (name === B ? NOW - 5 * 3600 * SECOND : Infinity);
        archive.rateOf = (name) => (name === A ? 0 : 1);
        archive.periodOf = (name) => (name === A ? 10 * SECOND : SECOND);
      },
    });
    app.archive.delay = (name) => (name === A ? 40 * SECOND : 0);
    expect(await countSilentLooks(app, 900, 1)).toBe(0);
  });

  test("not while the present is loaded after an old period", async () => {
    const app = await openLive([A, B], { prepare: quietB });
    await pass(1800);
    app.archive.delay = (name) => (name === A ? 3 * SECOND : 0);
    void app.viewer.goToPresent();
    for (let step = 0; step < 50; step++) {
      await pass(0.1);
      expect(pictureOf(app)?.warning ?? "").not.toContain("No new sample");
    }
  });

  test("not while a variable is loaded for the first time", async () => {
    const app = await followLive([A], {
      prepare: (archive) => (archive.stopOf = (name) => (name === A ? NOW : Infinity)),
    });
    await pass(600);
    expect(pictureOf(app)?.warning).toContain("No new sample");
    app.archive.delay = (name, isMetadata) => (name === B && !isMetadata ? 3 * SECOND : 0);
    void app.viewer.plot([{ name: B, optimized: false, difference: false }]);
    await pass(1);
    expect(pictureOf(app)?.warning).toBeNull();
    await pass(4);
    expect(pictureOf(app)?.warning).toBeNull();
  });

  test("not between two samples of a variable that has one every 100 seconds", async () => {
    const app = await followLive([A, B], {
      prepare: (archive) => {
        archive.periodOf = (name) => (name === B ? 100 * SECOND : SECOND);
        archive.stopOf = (name) => (name === A ? NOW - 3600 * SECOND : Infinity);
      },
    });
    expect(await countSilentLooks(app, 600, 1)).toBe(0);
  });

  test.each([
    [10, 10],
    [15, 10],
    [30, 10],
    [30, 120],
  ])("nor of one that has a sample every %i minutes, in a window of %i", async (minutes, windowMinutes) => {
    const app = await followLive([A, B], {
      prepare: (archive) => {
        archive.periodOf = (name) => (name === B ? minutes * 60 * SECOND : SECOND);
        archive.stopOf = (name) => (name === A ? NOW - 5 * 3600 * SECOND : Infinity);
      },
      minutes: windowMinutes,
    });
    expect(await countSilentLooks(app, 7200, 10)).toBe(0);
  });

  test("nor of one whose rate is wrong while its last gaps were as long", async () => {
    const app = await followLive([A], {
      prepare: (archive) => {
        archive.period = 120 * SECOND;
        archive.rateOf = () => 1;
        archive.lateness = (time) => ([0, 5, 10, 15, 20].includes((time / (120 * SECOND)) % 29) ? 0 : Infinity);
      },
      minutes: 120,
    });
    expect(await countSilentLooks(app, 7200, 10)).toBe(0);
  });

  test("but an hour is allowed at most", async () => {
    const app = await followLive([A], {
      prepare: (archive) => {
        archive.period = 3 * 3600 * SECOND;
        archive.rateOf = () => 1;
      },
      minutes: 600,
    });
    const last = (Date.now() - (app.held(A)?.samples.times.at(-1) ?? 0)) / SECOND;
    expect(await countSilentLooks(app, 3600 - last, 10)).toBe(0);
    await pass(90);
    expect(pictureOf(app)?.warning).toContain("No new sample");
  });

  test("not while a longer period is loaded", async () => {
    const app = await followLive([A, B]);
    app.archive.stoppedAt = Date.now();
    await pass(600);
    expect(pictureOf(app)?.warning).toContain("No new sample");
    app.archive.delay = () => 8 * SECOND;
    void app.viewer.chooseInterval(3 * 3600 * SECOND);
    expect(await countSilentLooks(app, 7, 1)).toBe(0);
    await pass(5);
    expect(pictureOf(app)?.warning).toContain("No new sample");
  });

  test("it stays while answers take 25 seconds", async () => {
    const app = await followLive([A, B]);
    app.archive.delay = () => 25 * SECOND;
    await pass(60);
    app.archive.stoppedAt = Date.now();
    await pass(300);
    expect(await countSilentLooks(app, 300, 1)).toBe(300);
  });

  test("not while a loaded variable is loaded again", async () => {
    const app = await followLive([A, B], { prepare: quietB });
    app.archive.delay = (name) => (name === A ? 8 * SECOND : 0);
    void app.viewer.step(-1);
    void app.viewer.step(-1);
    await pass(1);
    expect(app.series(A).updates).toBe("loading");
    expect(await countSilentLooks(app, 6, 1)).toBe(0);
  });

  test("not for a period that ended in a pause when newer samples are held", async () => {
    const pause = { start: NOW - 1800 * SECOND, end: NOW - 1620 * SECOND };
    const app = await openLive([A], {
      minutes: 60,
      prepare: (archive) => (archive.lateness = (time) => (time > pause.start && time < pause.end ? Infinity : 0)),
    });
    await pass(5);
    await app.viewer.zoomTo({ start: NOW - 2200 * SECOND, end: pause.end - SECOND });
    expect(app.window().end).toBeLessThan(pause.end);
    expect(app.held(A)?.samples.times.at(-1)).toBeGreaterThan(pause.end);
    expect(pictureOf(app)?.warning).toBeNull();
  });

  test.each([
    [1, 63],
    [10, 230],
    [100, 2300],
  ])("one sample every %i s: it is said %i s after the last", async (period, expected) => {
    const app = await followLive([A], { prepare: (archive) => (archive.period = period * SECOND) });
    app.archive.stoppedAt = Math.floor(Date.now() / (period * SECOND)) * period * SECOND;
    const last = (Date.now() - app.archive.stoppedAt) / SECOND;
    expect(await countSilentLooks(app, expected - last - 5, 1)).toBe(0);
    await pass(16);
    expect(pictureOf(app)?.warning).toContain("No new sample");
  });

  test("a rate that does not fit the samples delays it by five minutes at most", async () => {
    const app = await followLive([A, B], {
      prepare: (archive) => {
        archive.rateOf = (name) => (name === B ? 1 / 86_400 : 1);
        archive.lateness = (time) => (time > NOW - 500 * SECOND && time < NOW - 100 * SECOND ? Infinity : 0);
      },
    });
    app.archive.stoppedAt = Date.now();
    expect(await countSilentLooks(app, 355)).toBe(0);
    await pass(16);
    expect(pictureOf(app)?.warning).toContain("No new sample");
  });

  test("nothing is said when no rate is known", async () => {
    const app = await followLive([A, B], { prepare: (archive) => (archive.rateOf = () => 0) });
    app.archive.stoppedAt = Date.now();
    expect(await countSilentLooks(app, 3000)).toBe(0);
  });

  test.each([24, 168])("not while averages over %i hours are not complete yet", async (hours) => {
    const app = await followLive([`optimized_800(${A})`, B], { prepare: quietBWithFewSamples, minutes: hours * 60 });
    expect(await countSilentLooks(app, 600)).toBe(0);
  });

  test("averages are watched as well", async () => {
    const app = await followLive([`optimized_800(${A})`]);
    app.archive.stoppedAt = Date.now();
    await pass(300);
    expect(pictureOf(app)?.warning).toContain("No new sample");
  });

  test("a variable that rarely changes gives no warning", async () => {
    const app = await followLive([A], { prepare: (archive) => (archive.period = 300 * SECOND) });
    await pass(1200);
    expect(pictureOf(app)?.warning).toBeNull();
  });

  test("neither does a picture that was not updated for minutes", async () => {
    const app = await openLive([A], { prepare: (archive) => (archive.stoppedAt = Date.now() - 400 * SECOND) });
    expect(pictureOf(app)?.warning).toContain("No new sample");
    await pass(130);
    expect(pictureOf(app)?.warning).toBeNull();
  });

  test("neither does a period that ended long ago", async () => {
    const app = await openLive([A], { prepare: (archive) => (archive.stoppedAt = Date.now() - 400 * SECOND) });
    await pass(7200);
    expect(pictureOf(app)?.warning).toBeNull();
  });
});

test("a window that was hidden is updated when it is seen again", async () => {
  const app = await followLive([A]);
  vi.setSystemTime(Date.now() + 40 * SECOND);
  app.viewer.catchUp();
  await pass(0.1);
  expect(app.secondsBehind()).toBeLessThan(1);
  expect(app.ageOf(A)).toBeLessThan(2);
  const since = Date.now();
  await pass(4.8);
  expect(app.archive.askedFor(A, since)).toEqual([]);
  await pass(0.2);
  expect(app.archive.askedFor(A, since)).toHaveLength(1);
});

describe("one variable without new samples, while others have them", () => {
  const DAY = 86_400;
  const noteAfter = async (seconds: number, prepare?: (archive: LiveArchive) => void, stops = true, listed = B) => {
    const app = await followLive([A, listed], { prepare });
    const stopped = Date.now();
    if (stops) {
      app.archive.stopOf = (name) => (name === B ? stopped : Infinity);
    }
    await pass(seconds);
    const { variables, window } = viewOf(app.state());
    return { app, silent: [...silentVariables({ variables, window }, app.state().series, Date.now()).keys()] };
  };
  const everyOfB =
    (period: number, rate = SECOND / period) =>
    (archive: LiveArchive) => {
      archive.periodOf = (name) => (name === B ? period : SECOND);
      archive.rateOf = (name) => (name === B ? rate : 1);
    };

  test("a note says how many, and it is not a warning", async () => {
    const { app, silent } = await noteAfter(150);
    expect(silent).toEqual([B]);
    expect(pictureOf(app)).toMatchObject({ warning: null, note: "1 of 2 PVs without a new sample" });
    app.archive.stopOf = () => Infinity;
    await pass(6);
    expect(pictureOf(app)?.note).toBeNull();
  });

  test("it is not said within two minutes", async () => {
    expect((await noteAfter(110)).silent).toEqual([]);
  });

  test("it is still said when the last samples have left the window", async () => {
    expect((await noteAfter(2 * 3600)).silent).toEqual([B]);
  });

  test("averages that the archiver repeats are not new samples", async () => {
    const { app, silent } = await noteAfter(
      300,
      (archive) => (archive.repeatsAverages = true),
      true,
      `optimized_600(${B})`
    );
    expect(app.held(B)?.samples.times.at(-1)).toBeGreaterThan(Date.now() - 60 * SECOND);
    expect(silent).toEqual([B]);
  });

  test.each([
    ["changes every ten minutes", 600 * SECOND, 1 / 600],
    ["never changes, and was counted once by the archiver", DAY * SECOND, 1 / 60],
    ["has an unknown rate", 600 * SECOND, 0],
  ])("it is not said of a variable that %s", async (_what, period, rate) => {
    expect((await noteAfter(1100, everyOfB(period, rate), false)).silent).toEqual([]);
  });

  test("a slower variable gets it later", async () => {
    const prepare = everyOfB(20 * SECOND);
    expect((await noteAfter(300, prepare)).silent).toEqual([]);
    expect((await noteAfter(500, prepare)).silent).toEqual([B]);
  });
});
