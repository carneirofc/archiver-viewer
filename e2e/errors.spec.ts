import { inAnyOrder } from "./support/inAnyOrder";
import { compressedLink, inTestWindow, plainLink } from "./support/links";
import { CURRENT, FAILING, WITHOUT_OPTIMISED_DATA, WITHOUT_SAMPLES } from "./support/processVariables";
import { expect, test } from "./support/test";
import { utc } from "./support/time";

const WINDOW = { from: utc("14:00:00"), to: utc("14:10:00") };

test("a variable that fails is reported and can be tried again while the others are plotted", async ({
  viewer,
  archiver,
}) => {
  archiver.variables.set(FAILING.name, FAILING);
  await viewer.open(plainLink(inTestWindow(FAILING.name, CURRENT.name)));

  await expect(viewer.latestAlert).toContainText("Append PV: Fetch data");
  await expect(viewer.latestAlert).toContainText(`Failed to retrieve data for ${FAILING.name}`);
  await expect(viewer.latestAlert).toContainText("The server answered with HTTP status 500");
  await expect(viewer.channel(FAILING.name)).toContainText("Not loaded");
  await viewer.expectEntries([{ name: FAILING.name }, { name: CURRENT.name }]);
  await viewer.expectConfig({
    pvs: [`${FAILING.name}__rgba(0, 0, 128, 1.0)`, `${CURRENT.name}__rgba(60, 180, 75, 1.0)`],
  });
  expect(inAnyOrder(archiver.dataRequests())).toEqual(
    inAnyOrder([
      { pv: FAILING.name, ...WINDOW },
      { pv: CURRENT.name, ...WINDOW },
    ])
  );
  await viewer.capture("failed-variable");

  archiver.variables.set(FAILING.name, { ...FAILING, data: "normal" });
  await viewer.button(`Retry ${FAILING.name}`).click();
  await viewer.settled();
  await expect(viewer.channel(FAILING.name)).not.toContainText("Not loaded");
  expect(await viewer.samples(FAILING)).toHaveLength(61);
});

test("alerts stay in the status line and in the list of alerts", async ({ page, viewer }) => {
  await viewer.open(plainLink(inTestWindow(FAILING.name)));

  await page.clock.runFor(60_000);
  await expect(viewer.latestAlert).toContainText(FAILING.name);

  await viewer.button("Alerts (1)").click();
  await expect(page.getByRole("dialog", { name: "Alerts" }).getByRole("listitem")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Alerts" })).toBeHidden();
});

test("a variable without samples is reported and not plotted", async ({ viewer }) => {
  await viewer.open(plainLink(inTestWindow(WITHOUT_SAMPLES.name)));

  await expect(viewer.latestAlert).toContainText(`Failed to retrieve data for ${WITHOUT_SAMPLES.name}`);
  await expect(viewer.latestAlert).toContainText("The archiver has no samples of");
  await expect(viewer.channel(WITHOUT_SAMPLES.name)).toContainText("Not loaded");
  expect(await viewer.plottedColors()).toEqual([]);
});

test("a variable unknown to every appliance is reported and not plotted", async ({ viewer, archiver }) => {
  await viewer.open(plainLink(inTestWindow("FAKE:Demo-Missing:Value")));

  await expect(viewer.latestAlert).toContainText("Failed to retrieve data for FAKE:Demo-Missing:Value");
  await expect(viewer.latestAlert).toContainText("The archiver may not know this PV");
  await expect(viewer.channel("FAKE:Demo-Missing:Value")).toContainText("Not loaded");
  expect(archiver.metadataRequests()).toEqual(["main FAKE:Demo-Missing:Value", "beamlines FAKE:Demo-Missing:Value"]);
});

test("raw data is plotted when the optimised result is empty", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow(`optimized_800(${WITHOUT_OPTIMISED_DATA.name})`)));

  await viewer.expectEntries([{ name: WITHOUT_OPTIMISED_DATA.name, optimised: false, bins: null }]);
  expect(archiver.dataRequests()).toEqual([
    { pv: `optimized_800(${WITHOUT_OPTIMISED_DATA.name})`, ...WINDOW },
    { pv: WITHOUT_OPTIMISED_DATA.name, ...WINDOW },
  ]);
  await expect(viewer.latestAlert).toContainText(
    `Failed to retrieve optimized data for ${WITHOUT_OPTIMISED_DATA.name} using optimize_800`
  );
  await viewer.expectConfig({ pvs: [`${WITHOUT_OPTIMISED_DATA.name}__rgba(0, 0, 128, 1.0)`] });
  expect(await viewer.samples(WITHOUT_OPTIMISED_DATA)).toHaveLength(61);
});

test("a failed search is reported and opens no list", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow()));
  archiver.searchIsBroken = true;

  await viewer.searchFor("FAKE:*");

  await expect(viewer.latestAlert).toContainText("Query PV: Failed to search PVs using FAKE:*");
  await expect(viewer.results).toBeHidden();
});

test("requests in progress are counted while the page keeps answering", async ({ page, viewer, archiver }) => {
  archiver.holdReplies();
  await page.goto(plainLink(inTestWindow(CURRENT.name)));
  await expect(viewer.pending).toHaveText("1 request pending");
  await expect(viewer.channel(CURRENT.name)).toContainText("Loading");

  await viewer.press("Light theme");
  await expect(viewer.button("Dark theme")).toBeVisible();

  archiver.releaseReplies();
  await viewer.settled();
  await expect(viewer.channel(CURRENT.name)).not.toContainText("Loading");
});

test("every failure is reported, however many there are", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow()));
  archiver.searchIsBroken = true;

  for (let attempt = 1; attempt <= 13; attempt++) {
    await viewer.search.fill(`attempt-${attempt}`);
    await viewer.search.press("Enter");
    await expect(viewer.latestAlert).toContainText(`attempt-${attempt} `);
  }
  await expect(viewer.button("Alerts (13)")).toBeVisible();
});

test("a chart that cannot be drawn says so and can be tried again", async ({ page, viewer }) => {
  await viewer.open(plainLink(inTestWindow(CURRENT.name)));
  await page.evaluate(() => {
    const prototype = HTMLCanvasElement.prototype;
    const working = Object.getOwnPropertyDescriptor(prototype, "getContext") ?? {};
    const breaking = (): never => {
      throw new Error("Broken");
    };
    Object.defineProperty(prototype, "getContext", { ...working, value: breaking });
    addEventListener("repair", () => Object.defineProperty(prototype, "getContext", working));
  });
  await viewer.press("Separate axes");
  await expect(page.getByText("The chart could not be drawn.", { exact: true })).toBeVisible();
  await expect(viewer.latestAlert).toContainText("Chart: The chart could not be drawn, error Error: Broken");
  await expect(viewer.channel(CURRENT.name)).toBeVisible();

  await page.evaluate(() => dispatchEvent(new Event("repair")));
  await viewer.button("Try again").click();
  await expect(page.getByText("The chart could not be drawn.", { exact: true })).toBeHidden();
  expect(await viewer.samples(CURRENT)).toHaveLength(61);
});
