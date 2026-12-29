import type { Locator } from "@playwright/test";
import type { Viewer } from "../support/viewer";
import { COIL, CURRENT, SET_POINT, WAVEFORM } from "./archivedVariables";
import type { Metadata } from "./realArchiver";
import { expect, linkTo, test } from "./test";

const FIRST_DETAIL = 5;

const cellsOf = ({ results, page }: Viewer, name: string): Locator =>
  results
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name, exact: true }) })
    .getByRole("cell");

const samplingOf = ({ samplingMethod, samplingPeriod }: Metadata): string =>
  `${samplingMethod} ${1 / Number(samplingPeriod)} Hz`;

for (const glob of ["FAKE:*", "FAKE:Demo-Beam:*", "*Shutter?Text", "fake:*"]) {
  test(`a search for ${glob} lists the names that the archiver finds`, async ({ viewer, archiver, period }) => {
    const names = await archiver.matchingNames(glob);
    await viewer.open(linkTo(period));

    await viewer.searchFor(glob);

    const status = names.length === 0 ? `No PV matches ${glob}` : `${names.length} names, 0 selected`;
    await expect(viewer.results.getByRole("status")).toHaveText(status);
    for (const [index, name] of names.entries()) {
      await expect(cellsOf(viewer, name).first()).toHaveText(String(index + 1));
    }
  });
}

test("the details of a search are the metadata of the archiver", async ({ viewer, archiver, period }) => {
  const names = (await archiver.matchingNames("FAKE:*")).filter((name) => name !== WAVEFORM);
  expect(names).toEqual(expect.arrayContaining([CURRENT, COIL]));
  expect((await archiver.metadata(CURRENT)).hostName).toBeTruthy();
  await viewer.open(linkTo(period));
  await viewer.searchFor("FAKE:*");

  for (const name of names) {
    const metadata = await archiver.metadata(name);
    const details = (await cellsOf(viewer, name).allTextContents()).slice(FIRST_DETAIL);
    expect(details, name).toEqual([
      metadata.EGU ?? "",
      String(Number(metadata.PREC)),
      metadata.DBRType?.replace("DBR_SCALAR_", ""),
      samplingOf(metadata),
      metadata.applianceIdentity,
      metadata.hostName ?? "",
    ]);
  }
});

test("a waveform is listed with the reason why it cannot be selected", async ({ viewer, archiver, period }) => {
  expect(await archiver.metadata(WAVEFORM)).toMatchObject({ scalar: "false" });
  await viewer.open(linkTo(period));
  await viewer.searchFor(WAVEFORM);

  await expect(cellsOf(viewer, WAVEFORM).last()).toHaveText("Holds more than one value");
  await expect(viewer.results.getByRole("checkbox", { name: `Select ${WAVEFORM}`, exact: true })).toBeDisabled();
});

test("the results of a search are plotted", async ({ viewer, period }) => {
  await viewer.open(linkTo(period));
  await viewer.plotFromSearch("FAKE:Demo-Beam:*");
  await viewer.settled();

  await expect(viewer.channels).toHaveCount(2);
  await expect.poll(() => viewer.plottedColors()).toHaveLength(2);
});

test("a variable whose details could not be loaded is told apart from a paused one, and plotted", async ({
  page,
  viewer,
  archiver,
  period,
}) => {
  await page.route(`**/bpl/getMetadata?pv=${SET_POINT}`, (route) => route.fulfill({ status: 502, body: "" }));
  await archiver.whilePaused(COIL, async () => {
    await viewer.open(linkTo(period));
    await viewer.searchFor("FAKE:Toy-Magnet:*");
    await expect(cellsOf(viewer, SET_POINT).last()).toHaveText("Details could not be loaded");
    await expect(cellsOf(viewer, COIL).last()).toHaveText("Paused or without details");

    await viewer.results.getByRole("checkbox", { name: `Select ${SET_POINT}`, exact: true }).check();
    await viewer.press("Ok");
    await viewer.settled();

    await viewer.expectEntries([{ name: SET_POINT }]);
    await expect(viewer.latestAlert).toHaveText("No alerts");
    await expect(viewer.channel(SET_POINT).locator("td.number")).toHaveText("3.50 A");
  });
});

test("a paused variable is listed as such and plotted", async ({ viewer, archiver, period }) => {
  await archiver.whilePaused(COIL, async () => {
    await viewer.open(linkTo(period));
    await viewer.searchFor("FAKE:Toy-Magnet:*");
    await expect(cellsOf(viewer, COIL).last()).toHaveText("Paused or without details");

    await viewer.press("Select All");
    await expect(viewer.results.getByRole("status")).toHaveText("2 names, 2 selected");
    await viewer.press("Ok");
    await viewer.settled();

    await viewer.expectEntries([{ name: COIL }, { name: SET_POINT }]);
    await expect(viewer.latestAlert).toHaveText("No alerts");
    await expect.poll(() => viewer.plottedColors()).toHaveLength(1);
  });
});
