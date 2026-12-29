import { HISTOGRAM } from "./archivedVariables";
import { expect, linkTo, test } from "./test";

const LONGEST_CELL = 32_767;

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
