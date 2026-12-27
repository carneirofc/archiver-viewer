import type { Page } from "@playwright/test";
import { ARCHIVER_HOST, FakeArchiver } from "./support/fakeArchiver";
import { compressedLink, inTestWindow } from "./support/links";
import { CURRENT, ProcessVariable } from "./support/processVariables";
import { expect, test } from "./support/test";
import { utc } from "./support/time";
import type { Viewer } from "./support/viewer";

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
  await expect(viewer.plot).toBeVisible();
  await expect(viewer.button("Backward")).toBeVisible();
  await expect(viewer.search).toBeVisible();
  await viewer.expectEntries(names.map((name) => ({ name })));
}

test("the table shows samples that are not finite as text and the page keeps working", async ({
  page,
  viewer,
  archiver,
  uncaughtErrors,
}) => {
  await archiveSpecialValues(page, archiver);
  await viewer.open(compressedLink(inTestWindow(SPECIAL.name, CURRENT.name)));
  await expectWorkingPage(viewer, [SPECIAL.name, CURRENT.name]);

  expect(await viewer.samples(SPECIAL)).toEqual([
    { time: "10/03/2024, 11:00:00", value: 1.5, severity: "NO_ALARM", status: "NO_ALARM" },
    { time: "10/03/2024, 11:01:00", value: "NaN", severity: "INVALID", status: "UDF" },
    { time: "10/03/2024, 11:02:00", value: 2.25, severity: "NO_ALARM", status: "NO_ALARM" },
    { time: "10/03/2024, 11:03:00", value: Infinity, severity: "INVALID", status: "UDF" },
    { time: "10/03/2024, 11:04:00", value: -Infinity, severity: "INVALID", status: "UDF" },
    { time: "10/03/2024, 11:05:00", value: 3.125, severity: "NO_ALARM", status: "NO_ALARM" },
    { time: "10/03/2024, 11:10:00", value: 3.125, severity: "NO_ALARM", status: "NO_ALARM" },
  ]);

  expect(await viewer.samples(CURRENT)).toHaveLength(61);
  await expectWorkingPage(viewer, [SPECIAL.name, CURRENT.name]);
  expect(uncaughtErrors).toEqual([]);
});

test("a precision that cannot be used does not stop the table", async ({ viewer, archiver }) => {
  archiver.variables.set(TOO_PRECISE.name, TOO_PRECISE);
  await viewer.open(compressedLink(inTestWindow(TOO_PRECISE.name, CURRENT.name)));

  expect(await viewer.samples(TOO_PRECISE)).toHaveLength(61);
  await expectWorkingPage(viewer, [TOO_PRECISE.name, CURRENT.name]);
});

for (const width of [1600, 1000]) {
  test(`every column of the samples is in sight, ${width} pixels wide`, async ({ page, viewer }) => {
    await page.setViewportSize({ width, height: 900 });
    await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
    await viewer.button(`View Data, ${CURRENT.name}`).click();
    const table = page.getByRole("region", { name: `Samples of ${CURRENT.name}` });
    await expect(table.getByRole("columnheader")).toHaveText(["Timestamp", "Value", "Severity", "Status"]);
    expect(await table.evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth)).toBe(0);
  });
}
