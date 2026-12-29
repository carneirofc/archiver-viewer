import { readFile, utils } from "xlsx";
import { compressedLink, inTestWindow } from "./support/links";
import { CURRENT, FAST, MODE, PRESSURE } from "./support/processVariables";
import { expect, test } from "./support/test";
import { utc } from "./support/time";

test("the exported workbook has the plotted samples and the metadata", async ({ page, viewer }, testInfo) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name, PRESSURE.name, MODE.name)));

  const downloading = page.waitForEvent("download");
  await viewer.press("Export as xlsx");
  const download = await downloading;
  const file = testInfo.outputPath("export.xlsx");
  await download.saveAs(file);

  expect(download.suggestedFilename()).toBe("export.xlsx");
  const workbook = readFile(file);
  const sheetOf = (name: string) => utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[name]);
  expect(workbook.SheetNames).toEqual([
    "FAKE_Demo-Beam_Stored-Current",
    "FAKE_Toy-Vacuum_Pressure-Value",
    "3",
    "Sheet Info",
  ]);

  const current = sheetOf("FAKE_Demo-Beam_Stored-Current");
  expect(current).toHaveLength(61);
  expect(current[1]).toEqual({ x: "10/03/2024, 11:00:10.000 -03:00", y: 101.04, status: 0, severity: 0 });
  expect(sheetOf("3").map(({ y }) => y)).toEqual(
    Array.from({ length: 61 }, (_, index) => MODE.valueAt(Date.UTC(2024, 2, 10, 14) / 1000 + index * 10))
  );
  expect(sheetOf("Sheet Info")).toEqual([
    expect.objectContaining({
      "Sheet Name": "FAKE_Demo-Beam_Stored-Current",
      "PV Name": CURRENT.name,
      EGU: "mA",
      DBRType: "DBR_SCALAR_DOUBLE",
    }),
    expect.objectContaining({
      "PV Name": PRESSURE.name,
      EGU: "mBar",
      hostName: "fake-host-vacuum",
      samplingPeriod: 0.1,
    }),
    expect.objectContaining({ "Sheet Name": "3", "PV Name": MODE.name, DBRType: "DBR_SCALAR_ENUM", NELM: 1 }),
  ]);
});

test("the tables and the workbook end with the newest average, whose time is after the end", async ({
  viewer,
  archiver,
}, testInfo) => {
  const lastSeconds = Date.parse(utc("14:10:00")) / 1000;
  archiver.variables.set(FAST.name, { ...FAST, valueAt: (seconds) => (seconds < lastSeconds ? 1 : 7) });
  await viewer.open(
    compressedLink([
      `pv=optimized_20(${FAST.name})`,
      `from=${utc("14:00:05")}`,
      `to=${utc("14:10:05")}`,
      `ref=${utc("14:00:05")}`,
    ])
  );

  const cells = viewer.channel(FAST.name).getByRole("cell");
  await expect(cells.filter({ hasText: "um" })).toHaveText("7.000 um");
  await expect(cells.filter({ hasText: "until" })).toHaveText("until 10/03 11:10:05");
  const rows = (await viewer.samples(FAST)).slice(-2).map(({ time, value }) => [time, value]);
  expect(rows).toEqual([
    ["10/03/2024, 11:09:45", 1],
    ["10/03/2024, 11:10:15", 7],
  ]);
  const sheets = await viewer.exportedSheets(testInfo.outputPath("averages.xlsx"));
  expect(sheets["FAKE_Demo-Position_Fast-Value"].slice(-2)).toEqual([
    { x: "10/03/2024, 11:09:45.000 -03:00", y: 1, status: 0, severity: 0 },
    { x: "10/03/2024, 11:10:15.000 -03:00", y: 7, status: 0, severity: 0 },
  ]);
});

test.describe("in a browser with another language", () => {
  test.use({ locale: "en-US" });

  test("the workbook has the same times", async ({ viewer }, testInfo) => {
    await viewer.open(compressedLink(inTestWindow(CURRENT.name)));

    const sheets = await viewer.exportedSheets(testInfo.outputPath("times.xlsx"));
    const rows = sheets["FAKE_Demo-Beam_Stored-Current"] as { x: string }[];
    const times = rows.map(({ x }) => x);
    expect(times.slice(0, 2)).toEqual(["10/03/2024, 11:00:00.000 -03:00", "10/03/2024, 11:00:10.000 -03:00"]);
  });
});

test("an empty viewer has nothing to export", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow()));

  await expect(viewer.button("Export as xlsx")).toBeDisabled();
});
