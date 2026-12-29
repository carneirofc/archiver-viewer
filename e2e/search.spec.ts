import type { Locator } from "@playwright/test";
import { inAnyOrder } from "./support/inAnyOrder";
import { compressedLink, inTestWindow } from "./support/links";
import { CURRENT, FAST, INJECTION, MODE, PAUSED, PRESSURE, PROCESS_VARIABLES } from "./support/processVariables";
import { expect, test } from "./support/test";
import { utc } from "./support/time";
import type { Viewer } from "./support/viewer";

const row = (viewer: Viewer, name: string): Locator =>
  viewer.results.getByRole("row").filter({ has: viewer.page.getByRole("cell", { name, exact: true }) });

const choice = (viewer: Viewer, option: "Select" | "Optimize" | "Diff", name: string): Locator =>
  viewer.results.getByRole("checkbox", { name: `${option} ${name}`, exact: true });

test("a search lists the matching variables with their details", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow()));

  await viewer.searchFor("*");

  expect(archiver.searchRequests()).toEqual(["?pv=*&limit=500"]);
  await expect(viewer.results.getByRole("status")).toHaveText(`${PROCESS_VARIABLES.length} names, 0 selected`);
  await expect(row(viewer, PRESSURE.name).getByRole("cell")).toHaveText([
    String([...archiver.variables.keys()].indexOf(PRESSURE.name) + 1),
    "",
    "",
    "",
    PRESSURE.name,
    "mBar",
    "2",
    "DOUBLE",
    "MONITOR 10 Hz",
    "main-appliance",
    "fake-host-vacuum",
  ]);
  await expect(row(viewer, MODE.name).getByRole("cell").last()).toBeEmpty();
  await viewer.capture("search-results");
});

test("the names appear before their details", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow()));
  archiver.holdReplies();
  await viewer.search.fill("FAKE:Demo-Beam:*");
  await viewer.search.press("Enter");
  await expect(viewer.results).toHaveAttribute("aria-busy", "true");

  archiver.releaseReplies();
  await expect(viewer.results.getByRole("status")).toHaveText("2 names, 0 selected");
});

test("variables that cannot be plotted are listed with the reason and cannot be selected", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow()));
  await viewer.searchFor("*");

  const name = "FAKE:Demo-Spectrum:Waveform-Value";
  await expect(row(viewer, name).getByRole("cell").last()).toHaveText("Holds more than one value");
  await expect(choice(viewer, "Select", name)).toBeDisabled();
  await viewer.press("Select All");
  await expect(choice(viewer, "Select", name)).not.toBeChecked();
});

test("a paused variable is listed as such and can be plotted", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow()));
  await viewer.searchFor("FAKE:Toy-Vacuum:*");
  await expect(row(viewer, PAUSED.name).getByRole("cell").last()).toHaveText("Paused or without details");

  await choice(viewer, "Select", PAUSED.name).check();
  await viewer.press("Ok");
  await viewer.settled();

  await viewer.expectEntries([{ name: PAUSED.name, optimised: false }]);
  expect(await viewer.samples(PAUSED)).toHaveLength(61);
});

test("only variables with many samples are proposed for optimisation", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow()));

  await viewer.searchFor("FAKE:Demo-*");

  await expect(choice(viewer, "Optimize", FAST.name)).toBeChecked();
  await expect(choice(viewer, "Optimize", CURRENT.name)).not.toBeChecked();
  await expect(choice(viewer, "Optimize", MODE.name)).not.toBeChecked();
});

test("the selected results are plotted with the chosen options", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow()));
  await viewer.searchFor("FAKE:Demo-*");
  await choice(viewer, "Select", CURRENT.name).check();
  await choice(viewer, "Select", FAST.name).check();
  await choice(viewer, "Select", INJECTION.name).check();
  await choice(viewer, "Diff", INJECTION.name).check();
  archiver.forgetRequests();

  await viewer.press("Ok");
  await viewer.settled();

  await expect(viewer.results).toBeHidden();
  await viewer.expectEntries([
    { name: CURRENT.name, optimised: false, diff: false },
    { name: INJECTION.name, optimised: false, diff: true },
    { name: FAST.name, unit: "um", optimised: true, bins: "800", diff: false },
  ]);
  const range = { from: utc("14:00:00"), to: utc("14:10:00") };
  expect(inAnyOrder(archiver.dataRequests())).toEqual(
    inAnyOrder([
      { pv: CURRENT.name, ...range },
      { pv: INJECTION.name, ...range },
      { pv: `optimized_800(${FAST.name})`, ...range },
    ])
  );
  await viewer.expectConfig({
    pvs: [
      `${CURRENT.name}__rgba(0, 0, 128, 1.0)`,
      `${INJECTION.name}_diff__rgba(60, 180, 75, 1.0)`,
      `optimized_800(${FAST.name})__rgba(230, 25, 75, 1.0)`,
    ],
  });
  await viewer.expectPlottedColors(["#3cb44b", "#5d5eac", "#e6194b"]);
  await viewer.capture("search-plotted");
});

test("select all and deselect all change every result", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow()));
  await viewer.searchFor("FAKE:Demo-Beam:*");
  await viewer.press("Select All");
  await expect(choice(viewer, "Select", CURRENT.name)).toBeChecked();
  await expect(choice(viewer, "Select", INJECTION.name)).toBeChecked();

  await viewer.press("Deselect All");
  await expect(choice(viewer, "Select", CURRENT.name)).not.toBeChecked();
  await expect(viewer.button("Ok")).toBeDisabled();
  await viewer.press("Select All");
  await viewer.press("Ok");
  await viewer.settled();

  await viewer.expectEntries([{ name: CURRENT.name }, { name: INJECTION.name }]);
  expect(archiver.dataRequests()).toHaveLength(2);
});

test("cancelling a search plots nothing", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow()));
  await viewer.searchFor("FAKE:Demo-Beam:*");
  await viewer.press("Select All");

  await viewer.press("Cancel");

  await expect(viewer.results).toBeHidden();
  await viewer.settled();
  await viewer.expectEntries([]);
  expect(archiver.dataRequests()).toEqual([]);
});

test("a search without matches says so", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow()));

  await viewer.searchFor("NOTHING-*");

  await expect(viewer.results.getByRole("status")).toHaveText("No PV matches NOTHING-*");
  expect(archiver.searchRequests()).toEqual(["?pv=NOTHING-*&limit=500"]);
  expect(archiver.metadataRequests()).toEqual([]);
});

test("plotting a variable that is already plotted does not duplicate it", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  await viewer.plotFromSearch(CURRENT.name);
  await viewer.settled();

  await viewer.expectEntries([{ name: CURRENT.name }]);
  expect(await viewer.samples(CURRENT)).toHaveLength(61);
});

test("a variable is found and plotted with the keyboard alone", async ({ page, viewer }) => {
  await viewer.open(compressedLink(inTestWindow()));

  await page.keyboard.press("/");
  await page.keyboard.type("FAKE:Demo-Beam:*");
  await page.keyboard.press("Enter");
  await viewer.settled();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");
  await expect(viewer.results.getByRole("status")).toHaveText("2 names, 1 selected");
  await page.keyboard.press("Enter");
  await viewer.settled();

  await expect(viewer.results).toBeHidden();
  await expect(viewer.channels).toHaveCount(1);
  await expect(viewer.plot).toBeFocused();
});
