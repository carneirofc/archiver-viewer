import { DAY, MINUTE, plus, SECOND } from "../support/time";
import type { Viewer } from "../support/viewer";
import {
  COIL,
  CURRENT,
  NOT_FINITE,
  REFUSAL,
  REMARK,
  SET_POINT,
  SHUTTER,
  SHUTTER_TEXT,
  TURN_COUNT,
  UNKNOWN,
  WAVEFORM,
} from "./archivedVariables";
import { expectedRows, stampOf } from "./expectedRows";
import { type ArchivedSample, type Period, type RealArchiver, timeOf } from "./realArchiver";
import { expect, linkTo, test } from "./test";

const BINS = 10;
const VALUES_OF_AN_AVERAGE = 5;

const optimized = (name: string, bins = BINS): string => `optimized_${bins}(${name})`;

const alarmsIn = (samples: ArchivedSample[]): string[] =>
  [...new Set(samples.map(({ severity, status }) => `severity ${severity}, status ${status}`))].sort();

/** Compares View Data with the reply of the archiver to the same request, and returns that reply. */
async function expectSamplesOf(
  viewer: Viewer,
  archiver: RealArchiver,
  name: string,
  period: Period,
  series = name
): Promise<ArchivedSample[]> {
  const archived = await archiver.samples(series, period);
  const { PREC } = await archiver.metadata(name);
  expect(archived.length, `samples of ${series} in the archiver`).toBeGreaterThan(0);
  expect(await viewer.samples({ name })).toEqual(
    expectedRows(archived, period, PREC, { isOptimized: series !== name })
  );
  return archived;
}

const TYPES = [
  { type: "a double", name: CURRENT, dbrType: "DBR_SCALAR_DOUBLE", isLine: true },
  { type: "a long", name: TURN_COUNT, dbrType: "DBR_SCALAR_INT", isLine: true },
  { type: "an enum", name: SHUTTER, dbrType: "DBR_SCALAR_ENUM", isLine: true },
  { type: "a text that changes", name: SHUTTER_TEXT, dbrType: "DBR_SCALAR_STRING", isLine: false },
  { type: "a text with quotes and NaN", name: REMARK, dbrType: "DBR_SCALAR_STRING", isLine: false },
  { type: "a waveform, by its first element", name: WAVEFORM, dbrType: "DBR_WAVEFORM_DOUBLE", isLine: true },
  { type: "NaN and Infinity", name: NOT_FINITE, dbrType: "DBR_SCALAR_DOUBLE", isLine: true },
  { type: "a name with #", name: COIL, dbrType: "DBR_SCALAR_DOUBLE", isLine: true },
];

for (const { type, name, dbrType, isLine } of TYPES) {
  test(`the raw samples of the archiver are shown for ${type}`, async ({ viewer, archiver, period }) => {
    expect(await archiver.metadata(name)).toMatchObject({ DBRType: dbrType });
    await viewer.open(linkTo(period, name));

    await expectSamplesOf(viewer, archiver, name, period);
    await expect(viewer.latestAlert).toHaveText("No alerts");
    await expect.poll(() => viewer.plottedColors()).toHaveLength(isLine ? 1 : 0);
  });
}

test("a constant is shown with its only sample, from before the window", async ({ viewer, archiver, period }) => {
  await viewer.open(linkTo(period, SET_POINT));

  const [sample, ...others] = await expectSamplesOf(viewer, archiver, SET_POINT, period);
  expect(others).toEqual([]);
  expect(timeOf(sample) < period.start).toBe(true);
  await viewer.expectEntries([{ name: SET_POINT, unit: "A" }]);
  await expect(viewer.latestAlert).toHaveText("No alerts");
});

test("samples have the severity and the status of their alarm", async ({ viewer, archiver, period }) => {
  await viewer.open(linkTo(period, CURRENT, NOT_FINITE));

  const current = await expectSamplesOf(viewer, archiver, CURRENT, period);
  expect(alarmsIn(current)).toEqual(["severity 0, status 0", "severity 1, status 4", "severity 2, status 3"]);
  const notFinite = await expectSamplesOf(viewer, archiver, NOT_FINITE, period);
  expect(alarmsIn(notFinite)).toEqual(["severity 0, status 0", "severity 3, status 17"]);
});

for (const { type, name } of TYPES.filter(({ isLine }) => isLine)) {
  test(`the averages of the archiver are shown for ${type}`, async ({ viewer, archiver, period }) => {
    await viewer.open(linkTo(period, optimized(name)));

    await viewer.expectEntries([{ name, optimised: true, bins: String(BINS) }]);
    const averages = await expectSamplesOf(viewer, archiver, name, period, optimized(name));
    expect(averages.every(({ val }) => Array.isArray(val) && val.length === VALUES_OF_AN_AVERAGE)).toBe(true);
    await expect(viewer.latestAlert).toContainText("Data is being optimized");
  });
}

test("the newest average is listed, whose time is after the end of the window", async ({
  viewer,
  archiver,
  period,
}) => {
  const width = (period.end.getTime() - period.start.getTime()) / BINS;
  const end = new Date(Math.floor(period.end.getTime() / width - 1) * width + 2 * SECOND);
  const shifted = { start: plus(end, -BINS * width), end };
  await viewer.open(linkTo(shifted, optimized(CURRENT)));

  const averages = await expectSamplesOf(viewer, archiver, CURRENT, shifted, optimized(CURRENT));
  expect(timeOf(averages[averages.length - 1]) > end).toBe(true);
});

test("an optimised variable with few samples is shown with raw ones", async ({ viewer, archiver, period }) => {
  await viewer.open(linkTo(period, optimized(CURRENT, 800)));

  await viewer.expectEntries([{ name: CURRENT, optimised: true, bins: "800" }]);
  const samples = await expectSamplesOf(viewer, archiver, CURRENT, period, optimized(CURRENT, 800));
  expect(samples.every(({ val }) => typeof val === "number")).toBe(true);
});

test("a text has no averages, so its raw samples are shown", async ({ viewer, archiver, period }) => {
  expect(await archiver.samples(optimized(SHUTTER_TEXT), period)).toEqual([]);
  await viewer.open(linkTo(period, optimized(SHUTTER_TEXT)));

  await expect(viewer.latestAlert).toContainText(`Failed to retrieve optimized data for ${SHUTTER_TEXT}`);
  await viewer.expectEntries([{ name: SHUTTER_TEXT, optimised: false }]);
  await expectSamplesOf(viewer, archiver, SHUTTER_TEXT, period);
});

test("an unknown variable is reported while the others are shown", async ({ viewer, archiver, period }) => {
  const parameters = { pv: UNKNOWN, from: period.start.toJSON(), to: period.end.toJSON() };
  expect(await archiver.statusOf("data/getData.json", parameters)).toBe(404);
  await viewer.open(linkTo(period, UNKNOWN, CURRENT));

  await expect(viewer.latestAlert).toContainText(`Failed to retrieve data for ${UNKNOWN}`);
  await expect(viewer.channel(UNKNOWN)).toContainText("Not loaded");
  await expectSamplesOf(viewer, archiver, CURRENT, period);
});

test("a window from before the first sample starts with a copy of it", async ({ viewer, archiver }) => {
  const now = new Date();
  const [first] = await archiver.samples(CURRENT, { start: plus(now, -DAY), end: now });
  const start = new Date(Math.floor(timeOf(first).getTime() / SECOND) * SECOND - MINUTE);
  const period = { start, end: plus(start, MINUTE + 20 * SECOND) };
  const archived = await archiver.samples(CURRENT, period);
  expect(archived[0], "the reply has nothing from before the first sample").toEqual(first);
  await viewer.open(linkTo(period, CURRENT));

  const rows = expectedRows(archived, period);
  expect(await viewer.samples({ name: CURRENT })).toEqual([{ ...rows[0], time: stampOf(start) }, ...rows]);
});

test("a text with the words Bad Request is shown", async ({ viewer, archiver, period }) => {
  await viewer.open(linkTo(period, REFUSAL));

  const archived = await expectSamplesOf(viewer, archiver, REFUSAL, period);
  expect(archived.map(({ val }) => val)).toEqual(["Bad Request"]);
  await expect(viewer.latestAlert).toHaveText("No alerts");
});

test("a paused variable is shown with the samples it has", async ({ viewer, archiver, period }) => {
  await archiver.whilePaused(COIL, async () => {
    await viewer.open(linkTo(period, COIL));

    const archived = await archiver.samples(COIL, period);
    expect(archived.length).toBeGreaterThan(1);
    expect(await viewer.samples({ name: COIL })).toEqual(expectedRows(archived, period));
    await expect(viewer.latestAlert).toHaveText("No alerts");
    await expect.poll(() => viewer.plottedColors()).toHaveLength(1);
  });
});
