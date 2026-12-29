import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CLOCKS_AGREE } from "../../app/clockCheck";
import { describePicture } from "../../app/pictureAge";
import { describeUpdates } from "../../app/updates";
import { lengthOf } from "../../core/timeWindow";
import { followLive, pass, SECOND, setClocks } from "./liveArchive";

const A = "FAKE:Demo-Beam:Current";
const B = "FAKE:Demo-Beam:Energy";
const AVERAGED = `optimized_800(${A})`;
const HOUR = 60;
const DAY = 24 * HOUR;
const YEAR = 365 * DAY;
const TICK = 5;

beforeEach(setClocks);
afterEach(() => void vi.useRealTimers());

type App = Awaited<ReturnType<typeof followLive>>;

const slowly =
  (seconds: number) =>
  (archive: App["archive"]): void => {
    archive.delay = (_name, isMetadata) => (isMetadata ? 0 : seconds * SECOND);
    archive.rateOf = () => 1;
  };

const readsWithin = async (app: App, seconds: number, name = A): Promise<number> => {
  const since = Date.now();
  await pass(seconds);
  return app.archive.askedFor(name, since).length;
};

/** Looks every second, and gives everything that was said about PVs that are not up to date, and the longest lag. */
async function watch(app: App, seconds: number) {
  const said = new Set<string>();
  let longestLag = 0;
  for (let second = 0; second < seconds; second++) {
    await pass(1);
    said.add(describePicture(app.state(), Date.now(), CLOCKS_AGREE)?.warning ?? "");
    said.add(describeUpdates(app.series(A), Date.now()));
    longestLag = Math.max(longestLag, app.secondsSinceAnswer(A));
  }
  said.delete("");
  return { said: [...said], longestLag };
}

describe("averages of a PV whose replies are slow", () => {
  test.each([
    [1, 30 * DAY, 60],
    [3, 30 * DAY, 20],
    [7, YEAR, 14],
    [15, YEAR, 18],
    [25, YEAR, 12],
  ])("taking %i seconds are read again less often", async (seconds, minutes, mostReads) => {
    const app = await followLive([AVERAGED], { prepare: slowly(seconds), minutes });
    await pass(60);
    const reads = await readsWithin(app, 600);
    expect(reads).toBeLessThanOrEqual(mostReads);
    expect(reads).toBeGreaterThanOrEqual(600 / 65 - 1);
  });

  test.each([
    [1, 30 * DAY],
    [3, 30 * DAY],
    [7, YEAR],
    [9, YEAR],
  ])("taking %i seconds never look as if they were not updated", async (seconds, minutes) => {
    const app = await followLive([AVERAGED], { prepare: slowly(seconds), minutes });
    await pass(60);
    const { said, longestLag } = await watch(app, 900);
    expect(said).toEqual([]);
    expect(longestLag).toBeLessThanOrEqual(60);
    expect(app.alerts().filter((alert) => alert.includes("Failed"))).toEqual([]);
  });

  test.each([15, 25])("taking %i seconds are late only while the archiver works on them", async (seconds) => {
    const app = await followLive([AVERAGED], { prepare: slowly(seconds), minutes: YEAR });
    await pass(60);
    let late = 0;
    for (let second = 0; second < 600; second++) {
      await pass(1);
      if (describeUpdates(app.series(A), Date.now()) !== "") {
        late++;
        expect(app.archive.openRequests).toBe(1);
      }
    }
    expect(late).toBeLessThan(600 / 2);
    expect(app.alerts().filter((alert) => alert.includes("Failed"))).toEqual([]);
  });

  test("the window follows the present although they are not read", async () => {
    const app = await followLive([AVERAGED], { prepare: slowly(7), minutes: YEAR });
    await pass(60);
    for (let tick = 0; tick < 30; tick++) {
      await pass(TICK);
      expect(app.secondsBehind()).toBeLessThan(TICK + 1);
      expect(lengthOf(app.window())).toBe(YEAR * 60 * SECOND);
    }
  });

  test("they are never further behind than one average and a reply", async () => {
    const app = await followLive([AVERAGED], { prepare: slowly(3), minutes: 3 * HOUR });
    await pass(60);
    const { longestLag } = await watch(app, 300);
    expect(longestLag).toBeLessThanOrEqual((3 * 3600) / 800 + 2 * TICK + 3);
  });
});

describe("what is read as often as before", () => {
  test.each([
    ["averages over ten minutes, with slow replies", AVERAGED, 10, 3],
    ["averages over an hour, with slow replies", AVERAGED, HOUR, 3],
    ["averages over a year, with quick replies", AVERAGED, YEAR, 0.4],
    ["raw samples, with slow replies", A, HOUR, 3],
  ])("%s", async (_what, name, minutes, seconds) => {
    const app = await followLive([name], { prepare: slowly(seconds), minutes });
    await pass(60);
    expect(await readsWithin(app, 100)).toBe(100 / TICK);
  });

  test("averages after a failed update, which is reported and tried again at once", async () => {
    const app = await followLive([AVERAGED], { prepare: slowly(3), minutes: YEAR });
    await pass(60);
    app.archive.samplesAnswer = () => 503;
    await pass(60);
    expect(app.series(A).updates).toBe("failed");
    expect(await readsWithin(app, 100)).toBe(100 / TICK);
    app.archive.samplesAnswer = () => "answers";
    await pass(10);
    expect(app.series(A).updates).toBe("current");
  });

  test("averages that somebody asks for", async () => {
    const app = await followLive([AVERAGED], { prepare: slowly(3), minutes: YEAR });
    await pass(60);
    for (const act of [
      () => app.viewer.goToPresent(),
      () => app.viewer.retry(A),
      () => app.viewer.change(A, { bins: 400 }),
    ]) {
      const since = Date.now();
      await pass(1);
      void act();
      await pass(1);
      expect(app.archive.askedFor(A, since)).toHaveLength(1);
      await pass(8);
    }
  });

  test("averages after the clock of the computer was set back", async () => {
    const app = await followLive([AVERAGED], { prepare: slowly(1), minutes: YEAR });
    await pass(60);
    vi.setSystemTime(Date.now() - 3600 * SECOND);
    expect(await readsWithin(app, 60)).toBeGreaterThanOrEqual(5);
  });
});

test("the time that a request waits for its turn does not count as slow", async () => {
  const names = Array.from({ length: 60 }, (_, index) => `FAKE:PV${index}:Mon`);
  const app = await followLive(
    names.map((name) => `optimized_800(${name})`),
    { prepare: slowly(0.3), minutes: YEAR }
  );
  await pass(60);
  expect(await readsWithin(app, 100, "FAKE:PV59:Mon")).toBeGreaterThanOrEqual(100 / TICK - 1);
});

test("a difference to a time outside of the window does not hide how slow the averages are", async () => {
  const app = await followLive([`${AVERAGED}_diff`], { prepare: slowly(3), minutes: YEAR });
  void app.viewer.setReference(Date.now() - 2 * YEAR * 60 * SECOND);
  await pass(60);
  const since = Date.now();
  await pass(600);
  const ofTheWindow = app.archive.askedFor(A, since).filter(({ url }) => url.includes("optimized_"));
  expect(ofTheWindow.length).toBeLessThanOrEqual(20);
});

test("a PV that stopped is still noticed beside averages that rest", async () => {
  const app = await followLive([AVERAGED, B], { prepare: slowly(3), minutes: 12 * HOUR });
  await pass(60);
  app.archive.stoppedAt = Date.now();
  await pass(600);
  const { said } = await watch(app, 300);
  expect(said).toEqual([expect.stringMatching(/^No new sample since/)]);
  expect(describePicture(app.state(), Date.now(), CLOCKS_AGREE)?.warning).toContain("No new sample since");
});
