import { DAY, plus, SECOND } from "../support/time";
import type { Viewer } from "../support/viewer";
import { COIL, CURRENT, SET_POINT } from "./archivedVariables";
import { stampOf } from "./expectedRows";
import { type ArchivedSample, type Period, timeOf } from "./realArchiver";
import { expect, linkTo, test } from "./test";

const BINS = 10;
const WIDTH = 6 * SECOND;
const UPDATES = 6;
const PRECISION = 3;
const OPTIMIZED = `optimized_${BINS}(${CURRENT})`;

const averageOf = ({ val }: ArchivedSample): number => Number(Array.isArray(val) ? val[0] : val);

/** A period that ends two seconds after a bin begins, so the middle of that bin is after the end. */
function endingInBin({ end: latest }: Period): Period {
  const end = new Date(Math.floor(latest.getTime() / WIDTH - 1) * WIDTH + 2 * SECOND);
  return { start: plus(end, -BINS * WIDTH), end };
}

const cellOf = (viewer: Viewer, kind: "value" | "time") =>
  viewer.channel(CURRENT).locator(kind === "value" ? "td.number" : ".sample-time");

/** The value at the height of the number beside the right end of the only line, read from the labels of its axis. */
async function valueAtEndOfLine(viewer: Viewer): Promise<number> {
  const texts = await viewer.axisDrawing();
  const tag = texts.filter(({ text }) => text === "1").sort((one, other) => other.x - one.x)[0];
  const labels = texts.filter(({ text }) => /^-?\d+\.\d+$/.test(text)).sort((one, other) => one.y - other.y);
  const [top, bottom] = [labels[0], labels[labels.length - 1]];
  const share = (tag.y - top.y) / (bottom.y - top.y);
  return Number(top.text) + share * (Number(bottom.text) - Number(top.text));
}

test("the chart and the table end with the newest average, whose time is after the end", async ({
  viewer,
  archiver,
  period,
}) => {
  const window = endingInBin(period);
  const averages = await archiver.samples(OPTIMIZED, window);
  const [previous, newest] = averages.slice(-2);
  expect(timeOf(newest) > window.end).toBe(true);
  expect(averageOf(newest)).not.toBe(averageOf(previous));

  await viewer.open(linkTo(window, OPTIMIZED));

  await expect(cellOf(viewer, "value")).toHaveText(`${averageOf(newest).toFixed(PRECISION)} mA`);
  await expect(cellOf(viewer, "time")).toHaveText(/^until \d\d\/\d\d \d\d:\d\d:\d\d$/);
  expect(await timeShown(viewer)).toBe(window.end.getTime());
  expect(Math.abs((await valueAtEndOfLine(viewer)) - averageOf(newest))).toBeLessThan(0.5);
});

test("a window that ends in the future shows the average of now", async ({ viewer }) => {
  const now = Math.floor(Date.now() / SECOND);
  const widths = Array.from({ length: 60 }, (_, index) => 60 + index);
  const width = widths.find((seconds) => now % seconds >= 2 && now % seconds < seconds / 2 - 15) ?? NaN;
  const start = new Date((now - 60) * SECOND);
  await viewer.open(linkTo({ start, end: plus(start, BINS * width * SECOND) }, OPTIMIZED));

  await expect(cellOf(viewer, "time")).toContainText("until");
  expect(Math.abs((await timeShown(viewer)) - now * SECOND), "the time of the request").toBeLessThan(10 * SECOND);
  const middle = new Date((Math.floor(now / width) + 0.5) * width * SECOND);
  const listed = await viewer.samples({ name: CURRENT });
  expect(listed[listed.length - 1].time).toBe(stampOf(middle));
});

test("raw samples in place of averages keep their time", async ({ viewer, archiver, period }) => {
  const window = { start: plus(period.start, 300), end: plus(period.end, 20) };
  const few = `optimized_800(${CURRENT})`;
  await viewer.open(linkTo(window, few));

  const samples = (await archiver.samples(few, window)).filter((sample) => timeOf(sample) <= window.end);
  const last = samples[samples.length - 1];
  await expect(cellOf(viewer, "value")).toHaveText(`${averageOf(last).toFixed(PRECISION)} mA`);
  await expect(cellOf(viewer, "time")).not.toContainText("until");
  expect(await timeShown(viewer)).toBe(timeOf(last).getTime());
});

test("the newest average does not jump back or past the end during auto scroll", async ({ viewer, period }) => {
  const now = Date.now();
  expect(period.end.getTime()).toBeLessThan(now);
  await viewer.open(linkTo({ start: new Date(now - BINS * WIDTH), end: new Date(now) }, OPTIMIZED, SET_POINT));
  await viewer.press("Auto scroll");

  const seen: { time: number; text: string }[] = [];
  for (let update = 0; update < UPDATES; update++) {
    await expect(cellOf(viewer, "time")).not.toHaveText(seen.at(-1)?.text ?? "", { timeout: 15 * SECOND });
    const text = await cellOf(viewer, "time").innerText();
    seen.push({ time: await timeShown(viewer, text), text });
    expect(seen[update].time).toBeLessThanOrEqual(Date.now());
    expect(Date.now() - seen[update].time, "the newest average is never one bin old").toBeLessThan(WIDTH + 5 * SECOND);
  }
  await viewer.press("Auto scroll");

  const times = seen.map(({ time }) => time);
  expect([...times].sort((one, other) => one - other)).toEqual(times);
});

test("averages over a day are not read again and again when the answers are slow", async ({ page, viewer }) => {
  const answered: number[] = [];
  await page.context().route(/getData\.json\?pv=optimized_/, async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 3 * SECOND));
    await route.fulfill({ response });
    answered.push(Date.now());
  });
  const now = new Date();
  await viewer.open(linkTo({ start: plus(now, -DAY), end: now }, `optimized_800(${CURRENT})`, COIL));
  await viewer.press("Auto scroll");
  await expect.poll(() => answered.length).toBe(2);
  const before = await timeShown(viewer);

  const newestOfCoil = viewer.channel(COIL).locator(".sample-time");
  const first = await newestOfCoil.innerText();
  await page.waitForTimeout(20 * SECOND);

  expect(answered, "without the rest, there are four more").toHaveLength(2);
  expect(await timeShown(viewer)).toBe(before);
  expect(await newestOfCoil.innerText(), "a PV that answers quickly goes on").not.toBe(first);
  await expect(page.getByText(/not updated|No new sample/i)).toHaveCount(0);

  await expect.poll(() => answered.length, { timeout: 25 * SECOND }).toBe(3);
  await expect.poll(() => timeShown(viewer)).toBeGreaterThan(before);
});

async function timeShown(viewer: Viewer, text?: string): Promise<number> {
  const shown = text ?? (await cellOf(viewer, "time").innerText());
  const thisYear = String(new Date().getFullYear());
  const [, day, month, year = thisYear, clock] = /(\d\d)\/(\d\d)(?:\/(\d{4}))? (\S+)$/.exec(shown) ?? [];
  return Date.parse(`${year}-${month}-${day}T${clock}-03:00`);
}
