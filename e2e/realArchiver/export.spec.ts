import { CURRENT, HISTOGRAM } from "./archivedVariables";
import { timeOf } from "./realArchiver";
import { expect, linkTo, test } from "./test";

const LONGEST_CELL = 32_767;
const WRITTEN_TIME = /^(\d\d)\/(\d\d)\/(\d{4}), ([\d:.]{12}) ([+-]\d\d:\d\d)$/;

test.describe("in a time zone with a half hour", () => {
  test.use({ timezoneId: "Asia/Kolkata" });

  test("the times in the file are those of the archiver", async ({ viewer, archiver, period }, testInfo) => {
    const archived = (await archiver.samples(CURRENT, period)).map(timeOf).filter((time) => time > period.start);
    await viewer.open(linkTo(period, CURRENT));

    const sheets = await viewer.exportedSheets(testInfo.outputPath("times.xlsx"));

    const rows = sheets["FAKE_Demo-Beam_Current"] as { x: string }[];
    expect(rows[0].x).toMatch(/ \+05:30$/);
    const times = rows.map(({ x }) => new Date(x.replace(WRITTEN_TIME, "$3-$2-$1T$4$5")));
    expect(times.slice(1, -1)).toEqual(archived.filter((time) => time < period.end));
  });
});

test("a text that is too long for a cell is cut, and an alert names its variable", async ({
  viewer,
  archiver,
  period,
}, testInfo) => {
  const [{ val }] = await archiver.samples(HISTOGRAM, period);
  const text = JSON.stringify(val);
  expect(text.length).toBeGreaterThan(LONGEST_CELL);
  await viewer.open(linkTo(period, HISTOGRAM));

  const sheets = await viewer.exportedSheets(testInfo.outputPath("long-text.xlsx"));

  const [{ y }] = sheets["FAKE_Demo-Spectrum_Histogram"] as { y: string }[];
  const [start, mark] = y.split(" [cut");
  expect(y.length).toBe(LONGEST_CELL);
  expect(text.startsWith(start)).toBe(true);
  expect(mark).toBe(`, the text has ${text.length.toLocaleString("en-US")} characters]`);
  await expect(viewer.latestAlert).toContainText(`${HISTOGRAM} has a text that is cut in export.xlsx`);
  expect((await viewer.samples({ name: HISTOGRAM }))[0].value, "View Data has the whole text").toBe(text);
});
