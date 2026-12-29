import { readFile, utils } from "xlsx";
import { compressedLink, inTestWindow } from "./support/links";
import { CURRENT, MODE, PRESSURE } from "./support/processVariables";
import { expect, test } from "./support/test";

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
  expect(current[1]).toEqual({ x: "10/03/2024, 11:00:10.000", y: 101.04, status: 0, severity: 0 });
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

test("an empty viewer has nothing to export", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow()));

  await expect(viewer.button("Export as xlsx")).toBeDisabled();
});
