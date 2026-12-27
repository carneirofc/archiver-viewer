import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { lengthOf } from "../../core/timeWindow";
import { followLive, pass, SECOND, setClocks } from "./liveArchive";

const A = "FAKE:Demo-Beam:Current";
const MINUTE = 60 * SECOND;

beforeEach(setClocks);
afterEach(() => void vi.useRealTimers());

async function requestsWhileFollowing(minutes: number) {
  setClocks();
  const app = await followLive([A], { minutes });
  const since = Date.now();
  await pass(60);
  await app.viewer.goToPresent();
  await pass(1);
  return app.archive.askedFor(A, since).map(({ at, url }) => {
    const { searchParams } = new URL(url);
    return ["from", "to"].map((edge) => Date.parse(searchParams.get(edge) ?? "") - at);
  });
}

test("a link of 90 minutes follows the present at its full length", async () => {
  const app = await followLive([A], { minutes: 90 });
  app.archive.lateness = (time) => (time % MINUTE === 0 ? 40 * SECOND : 0);
  for (let round = 0; round < 24; round++) {
    await pass(5);
    expect(lengthOf(app.window())).toBe(90 * MINUTE);
    expect(app.secondsBehind()).toBeLessThan(6);
    expect(app.ageOf(A)).toBeLessThan(7);
  }
  await pass(5);
  expect(app.missing(A).filter((time) => time < Date.now() - MINUTE)).toEqual([]);
});

test("its rounds and Now ask for recent samples again as those of 60 minutes do", async () => {
  const ofAnHour = await requestsWhileFollowing(60);
  const ofALongLink = await requestsWhileFollowing(90);
  expect(ofAnHour).toHaveLength(13);
  expect(ofALongLink.slice(0, -1)).toEqual(ofAnHour.slice(0, -1));
  expect(ofAnHour.at(-1)).toEqual([-60 * MINUTE, 0]);
  const [from, to] = ofALongLink.at(-1) ?? [];
  expect(to).toBe(0);
  expect(from).toBeLessThanOrEqual(-60 * MINUTE);
  expect(from).toBeGreaterThan(-63 * MINUTE);
});
