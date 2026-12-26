import type { Page } from "@playwright/test";
import { buildName } from "./support/environment";
import { ARCHIVER_HOST, FakeArchiver } from "./support/fakeArchiver";
import { compressedLink, inTestWindow } from "./support/links";
import { CURRENT, ProcessVariable } from "./support/processVariables";
import { expect, test } from "./support/test";
import { utc } from "./support/time";
import type { Viewer } from "./support/viewer";

const TALLEST_BUTTON = 60;
const SPECIAL: ProcessVariable = { ...CURRENT, name: "FAKE:Demo-Beam:Special-Values" };
const TOO_PRECISE: ProcessVariable = { ...CURRENT, name: "FAKE:Demo-Beam:Too-Precise", precision: 101 };

const NO_ALARM = { severity: 0, status: 0 };
const UNDEFINED_VALUE = { severity: 3, status: 17 };

const ARCHIVED_SAMPLES = [
  { clock: "14:00:00", value: "1.5", ...NO_ALARM },
  { clock: "14:01:00", value: "NaN", ...UNDEFINED_VALUE },
  { clock: "14:02:00", value: "2.25", ...NO_ALARM },
  { clock: "14:03:00", value: "Infinity", ...UNDEFINED_VALUE },
  { clock: "14:04:00", value: "-Infinity", ...UNDEFINED_VALUE },
  { clock: "14:05:00", value: "3.125", ...NO_ALARM },
];

const secondsAt = (clock: string): number => new Date(utc(clock)).getTime() / 1000;

const archiverText = (name: string): string => {
  const samples = ARCHIVED_SAMPLES.map(
    ({ clock, value, severity, status }) =>
      `{ "secs": ${secondsAt(clock)}, "val": ${value}, "nanos": 0, "severity":${severity}, "status":${status} }`
  );
  return `[ \n{ "meta": { "name": "${name}" , "PREC": "3.0" },\n"data": [ \n${samples.join(",\n")}\n] }\n ]\n`;
};

async function archiveSpecialValues(page: Page, archiver: FakeArchiver): Promise<void> {
  archiver.variables.set(SPECIAL.name, SPECIAL);
  await page.route(
    ({ hostname, pathname, searchParams }) =>
      hostname === ARCHIVER_HOST &&
      pathname === "/retrieval/data/getData.json" &&
      searchParams.get("pv") === SPECIAL.name,
    (route) =>
      route.fulfill({
        status: 200,
        headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" },
        body: archiverText(SPECIAL.name),
      })
  );
}

async function expectWorkingPage(viewer: Viewer, names: string[]): Promise<void> {
  await expect(viewer.canvas).toBeVisible();
  await expect(viewer.control("Backward")).toBeVisible();
  await expect(viewer.search).toBeVisible();
  await viewer.expectEntries(names.map((name) => ({ name })));
}

test.fail(() => buildName === "v1.5.2", "View Data emptied the whole page for these values in v1.5.2");

test("the table shows samples that are not finite as text and the page keeps working", async ({
  page,
  viewer,
  archiver,
  uncaughtErrors,
}) => {
  await archiveSpecialValues(page, archiver);
  await viewer.open(compressedLink(inTestWindow(SPECIAL.name, CURRENT.name)));
  await expectWorkingPage(viewer, [SPECIAL.name, CURRENT.name]);

  await viewer.entry(SPECIAL.name).getByTitle("View Data").click();
  await expect(page.locator("tbody tr")).toHaveText([
    "10/03/2024, 11:00:001.500NO_ALARMNO_ALARM",
    "10/03/2024, 11:01:00NaNINVALIDUDF",
    "10/03/2024, 11:02:002.250NO_ALARMNO_ALARM",
    "10/03/2024, 11:03:00InfinityINVALIDUDF",
    "10/03/2024, 11:04:00-InfinityINVALIDUDF",
    "10/03/2024, 11:05:003.125NO_ALARMNO_ALARM",
    "10/03/2024, 11:10:003.125NO_ALARMNO_ALARM",
  ]);
  await page.getByRole("button", { name: "Fechar" }).click();
  await expect(page.locator("tbody")).toHaveCount(0);

  const samples = await viewer.samples(CURRENT.name);
  expect(samples).toHaveLength(61);
  expect(samples[0]).toEqual({
    time: "10/03/2024, 11:00:00",
    value: "100.000",
    severity: "NO_ALARM",
    status: "NO_ALARM",
  });
  await expectWorkingPage(viewer, [SPECIAL.name, CURRENT.name]);
  expect(uncaughtErrors).toEqual([]);
});

test("a table that cannot be shown is replaced by a message and the page keeps working", async ({
  page,
  viewer,
  archiver,
}) => {
  archiver.variables.set(TOO_PRECISE.name, TOO_PRECISE);
  await viewer.open(compressedLink(inTestWindow(TOO_PRECISE.name, CURRENT.name)));

  await viewer.entry(TOO_PRECISE.name).getByTitle("View Data").click();
  await expect(page.getByRole("alert")).toContainText("Could not show this data.");
  const closeButton = await page.getByRole("button", { name: "Fechar" }).boundingBox();
  expect(closeButton?.height).toBeLessThan(TALLEST_BUTTON);
  await expectWorkingPage(viewer, [TOO_PRECISE.name, CURRENT.name]);
  await page.getByRole("button", { name: "Fechar" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);

  expect(await viewer.samples(CURRENT.name)).toHaveLength(61);
});
