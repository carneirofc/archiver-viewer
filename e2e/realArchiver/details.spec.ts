import type { Route } from "@playwright/test";
import { SECOND } from "../support/time";
import { COIL, UNKNOWN } from "./archivedVariables";
import { expectedRows } from "./expectedRows";
import { expect, linkTo, test } from "./test";

const DETAILS = /\/bpl\/getMetadata\?/;
const LONGER_THAN_SAMPLES_WAIT = 6 * SECOND;

const answers: readonly [string, (route: Route) => Promise<void>][] = [
  ["fail", (route) => route.fulfill({ status: 502, body: "<h1>502 Bad Gateway</h1>" })],
  ["cannot be reached", (route) => route.abort("connectionrefused")],
  ["are a login page", (route) => route.fulfill({ body: "<!doctype html><title>Log in</title>" })],
];

for (const [what, answer] of answers) {
  test(`a variable is shown with the unit of its samples when its details ${what}`, async ({
    page,
    viewer,
    archiver,
    period,
  }) => {
    await page.route(DETAILS, answer);
    await viewer.open(linkTo(period, COIL, UNKNOWN));

    await expect(viewer.channel(COIL).locator("td.number")).toHaveText(/^\d+\.\d{2} A$/);
    await expect.poll(() => viewer.plottedColors()).toHaveLength(1);
    await expect(viewer.channel(UNKNOWN), "an unknown one is still reported").toContainText("Not loaded");
    await expect(viewer.latestAlert).toContainText(`Failed to retrieve data for ${UNKNOWN}`);
    const { PREC } = await archiver.metadata(COIL);
    const archived = expectedRows(await archiver.samples(COIL, period), period, PREC);
    expect(await viewer.samples({ name: COIL })).toEqual(archived);
  });
}

test("details that are slow do not hold back the samples, and are taken when they arrive", async ({
  page,
  viewer,
  period,
}) => {
  await page.route(DETAILS, async (route) => {
    const reply = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, LONGER_THAN_SAMPLES_WAIT));
    await route.fulfill({ response: reply });
  });
  await page.goto(linkTo(period, COIL));

  await expect(viewer.channel(COIL).locator("td.number")).toHaveText(/^\d+\.\d{2} A$/, { timeout: 5 * SECOND });
  await viewer.press(`View Data, ${COIL}`);
  const facts = page.getByRole("dialog", { name: COIL }).getByText(/\d+ samples/);
  await expect(facts).not.toContainText("DBR_SCALAR_DOUBLE");
  await expect(facts).toContainText("DBR_SCALAR_DOUBLE", { timeout: 10 * SECOND });
  await expect(viewer.latestAlert).toHaveText("No alerts");
});
