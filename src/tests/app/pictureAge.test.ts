import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { describePicture } from "../../app/pictureAge";
import { followLive, openLive, pass, SECOND, setClocks } from "./liveArchive";

const A = "FAKE:Demo-Beam:Current";
const B = "FAKE:Demo-Beam:Energy";

beforeEach(setClocks);
afterEach(() => void vi.useRealTimers());

const pictureOf = (app: Awaited<ReturnType<typeof openLive>>) => describePicture(app.state(), Date.now());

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
    expect(pictureOf(app)).toEqual({ text: "", warning: "2 of 2 PVs not loaded" });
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

describe("an archiver that answers but stores nothing", () => {
  test("it is said when no variable has a new sample", async () => {
    const app = await followLive([A, B]);
    app.archive.stoppedAt = Date.now();
    await pass(50);
    expect(pictureOf(app)?.warning).toBeNull();
    await pass(600);
    expect(pictureOf(app)?.warning).toMatch(/^No PV has a new sample since \d\d:00:20$/);
    app.archive.stoppedAt = Infinity;
    await pass(6);
    expect(pictureOf(app)?.warning).toBeNull();
  });

  test("averages are watched as well", async () => {
    const app = await followLive([`optimized_800(${A})`]);
    app.archive.stoppedAt = Date.now();
    await pass(300);
    expect(pictureOf(app)?.warning).toContain("No PV has a new sample");
  });

  test("a variable that rarely changes gives no warning", async () => {
    const app = await followLive([A], { prepare: (archive) => (archive.period = 300 * SECOND) });
    await pass(1200);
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
