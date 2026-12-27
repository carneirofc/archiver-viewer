import { compressedLink, inTestWindow } from "./support/links";
import { CURRENT, INJECTION } from "./support/processVariables";
import { expect, test } from "./support/test";
import { SECOND, utc } from "./support/time";

const NEAR_THE_TOP = 0.05;
const NEAR_THE_BOTTOM = 0.9;
const WINDOW = { from: utc("14:00:00"), to: utc("14:10:00") };
const CURRENT_COLOR = "rgba(0, 0, 128, 1.0)";
const INJECTION_COLOR = "rgba(60, 180, 75, 1.0)";

test.beforeEach(async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name, INJECTION.name)));
  archiver.forgetRequests();
});

test("shift, R and a click remove the closest variable", async ({ viewer, archiver }) => {
  await viewer.clickWithKeys(["Shift", "R"], "11:03:00", NEAR_THE_TOP);
  await viewer.settled();

  await viewer.expectEntries([{ name: INJECTION.name }]);
  await viewer.expectConfig({ pvs: [`${INJECTION.name}__${INJECTION_COLOR}`], ...WINDOW });
  await viewer.expectPlottedColors(["#3cb44b"]);
  expect(archiver.dataRequests()).toEqual([]);
});

test("the closest variable depends on the height of the click", async ({ viewer }) => {
  await viewer.clickWithKeys(["Shift", "R"], "11:03:00", NEAR_THE_BOTTOM);
  await viewer.settled();

  await viewer.expectEntries([{ name: CURRENT.name }]);
});

test("shift, V and a click hide and show the closest variable", async ({ viewer }) => {
  await viewer.clickWithKeys(["Shift", "V"], "11:03:00", NEAR_THE_BOTTOM);
  await viewer.settled();

  await viewer.expectEntries([
    { name: CURRENT.name, visible: true },
    { name: INJECTION.name, visible: false },
  ]);
  await viewer.expectPlottedColors(["#5e5fa9"]);
  await viewer.expectConfig({
    pvs: [`${CURRENT.name}__${CURRENT_COLOR}`, `${INJECTION.name}__${INJECTION_COLOR}`],
    ...WINDOW,
  });

  await viewer.toggle(INJECTION, "Visible");
  await viewer.expectEntries([{ visible: true }, { visible: true }]);
  await viewer.expectPlottedColors(["#3cb44b", "#5e5fa9"]);
});

test("shift, D and a click toggle the difference of the closest variable", async ({ viewer, archiver }) => {
  await viewer.clickWithKeys(["Shift", "D"], "11:03:00", NEAR_THE_TOP);
  await viewer.settled();

  await viewer.expectEntries([
    { name: CURRENT.name, diff: true },
    { name: INJECTION.name, diff: false },
  ]);
  await viewer.expectConfig({
    pvs: [`${CURRENT.name}_diff__${CURRENT_COLOR}`, `${INJECTION.name}__${INJECTION_COLOR}`],
  });
  expect(archiver.dataRequests()).toEqual([{ pv: CURRENT.name, ...WINDOW }]);
  expect((await viewer.samples(CURRENT))[0]).toMatchObject({ time: "10/03/2024, 11:00:00", value: 0 });

  await viewer.toggle(CURRENT, "Diff?");
  await viewer.settled();
  await viewer.expectEntries([{ diff: false }, { diff: false }]);
});

test("shift, F and a click toggle the optimisation of the closest variable", async ({ viewer, archiver }) => {
  await viewer.clickWithKeys(["Shift", "F"], "11:03:00", NEAR_THE_BOTTOM);
  await viewer.settled();

  await viewer.expectEntries([
    { name: CURRENT.name, optimised: false },
    { name: INJECTION.name, optimised: true, bins: "800" },
  ]);
  await viewer.expectConfig({
    pvs: [`${CURRENT.name}__${CURRENT_COLOR}`, `optimized_800(${INJECTION.name})__${INJECTION_COLOR}`],
  });
  expect(archiver.dataRequests()).toEqual([{ pv: `optimized_800(${INJECTION.name})`, ...WINDOW }]);

  archiver.forgetRequests();
  await viewer.toggle(INJECTION, "Optimize?");
  await viewer.settled();
  await viewer.expectEntries([{ optimised: false }, { optimised: false }]);
  expect(archiver.dataRequests()).toEqual([{ pv: INJECTION.name, ...WINDOW }]);
});

test("control and a click choose the reference time of the difference", async ({ viewer }) => {
  await viewer.toggle(CURRENT, "Diff?");
  await viewer.settled();

  await viewer.clickWithKeys(["Control"], "11:03:00", 0.5);
  await viewer.settled();

  await expect(viewer.field("Diff timestamp")).toHaveValue(/^10\/03\/2024 11:0(2:5[789]|3:0[0123])$/);
  const reference = new Date(viewer.config()?.ref ?? "").getTime();
  expect(Math.abs(reference - new Date(utc("14:03:00")).getTime())).toBeLessThan(3 * SECOND);
  const samples = await viewer.samples(CURRENT);
  expect(samples.find(({ time }) => time === "10/03/2024, 11:03:00")).toMatchObject({ value: 0 });
});

test("a click without keys changes nothing visible", async ({ viewer, archiver }) => {
  const before = { config: viewer.config(), entries: await viewer.entries() };

  await viewer.clickWithKeys([], "11:03:00", 0.5);
  await viewer.settled();

  expect(viewer.config()).toEqual(before.config);
  await viewer.expectEntries(before.entries);
  expect(archiver.dataRequests()).toEqual([]);
});

test("the information button lists the shortcuts", async ({ page, viewer }) => {
  await viewer.press("Shortcuts information");

  const dialog = page.getByRole("dialog", { name: "Shortcuts Information" });
  for (const [meaning, keys] of [
    ["Set Difference Reference Date", "ControlClick"],
    ["Remove PV from Chart", "ShiftRClick"],
    ["Hide PV from Chart", "ShiftVClick"],
    ["Set/Unset Optimization function to the PV", "ShiftFClick"],
    ["Set/Unset Difference function to the PV", "ShiftDClick"],
  ]) {
    await expect(dialog.locator("dl > div").filter({ hasText: meaning })).toHaveText(`${keys}${meaning}`);
  }
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(viewer.button("Shortcuts information")).toBeFocused();
});

test("the licences of everything in the site are one click away", async ({ page, viewer }) => {
  await viewer.press("Shortcuts information");
  const address = await page.getByRole("link", { name: "Licences and source code" }).getAttribute("href");

  const licences = await page.request.get(new URL(address ?? "", page.url()).href);
  const text = await licences.text();

  for (const expected of [
    "Archiver Viewer (GPL-3.0-only)",
    "Source code: https://github.com/",
    "GNU GENERAL PUBLIC LICENSE",
    "lz-string ",
    "react-dom ",
    "xlsx ",
  ]) {
    expect(text).toContain(expected);
  }
});
