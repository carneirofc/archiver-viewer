import type { Locator } from "@playwright/test";
import type { Viewer } from "../support/viewer";
import { COIL, CURRENT, WAVEFORM } from "./archivedVariables";
import type { Metadata } from "./realArchiver";
import { expect, linkTo, test } from "./test";

const FIRST_DETAIL = 5;
const HOSTNAME_COLUMN = 10;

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
  const names = (await archiver.matchingNames("FAKE:*")).filter((name) => ![WAVEFORM, COIL].includes(name));
  expect(names).toContain(CURRENT);
  await viewer.open(linkTo(period));
  await viewer.searchFor("FAKE:*");

  for (const name of names) {
    const metadata = await archiver.metadata(name);
    const details = (await cellsOf(viewer, name).allTextContents()).slice(FIRST_DETAIL, HOSTNAME_COLUMN);
    expect(details, name).toEqual([
      metadata.EGU ?? "",
      String(Number(metadata.PREC)),
      metadata.DBRType?.replace("DBR_SCALAR_", ""),
      samplingOf(metadata),
      metadata.applianceIdentity,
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

test("the hostname is the one of the archiver", async ({ viewer, archiver, period }) => {
  const { hostName } = await archiver.metadata(CURRENT);
  expect(hostName).toBeTruthy();
  await viewer.open(linkTo(period));
  await viewer.searchFor(CURRENT);
  await expect(cellsOf(viewer, CURRENT)).toHaveCount(HOSTNAME_COLUMN + 1);

  test.fail(true, "src/archiver/metadata.ts reads hostname, but the archiver sends hostName");
  await expect(cellsOf(viewer, CURRENT).nth(HOSTNAME_COLUMN)).toHaveText(hostName ?? "");
});

test("a name with # has its details in a search", async ({ viewer, archiver, period }) => {
  expect(await archiver.metadata(COIL)).toMatchObject({ pvName: COIL });
  await viewer.open(linkTo(period));
  await viewer.searchFor("FAKE:Toy-Magnet:*");
  await expect(cellsOf(viewer, COIL).first()).toBeVisible();

  test.fail(true, "issue #18: names are not encoded in requests");
  await expect(cellsOf(viewer, COIL)).toHaveCount(HOSTNAME_COLUMN + 1);
});
