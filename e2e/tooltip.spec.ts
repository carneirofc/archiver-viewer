import { compressedLink, inTestWindow } from "./support/links";
import { CURRENT, INJECTION, MODE, PRESSURE } from "./support/processVariables";
import { expect, test } from "./support/test";
import type { Viewer } from "./support/viewer";

const NEAR_THE_TOP = 0.05;
const NEAR_THE_BOTTOM = 0.9;

async function hover(viewer: Viewer, clock: string, heightFraction = 0.5): Promise<void> {
  const { x, y } = await viewer.pointAtTime(clock, heightFraction);
  await viewer.page.mouse.move(x + 1, y);
}

test("the tooltip shows the closest variable at the crosshair by default", async ({ page, viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name, INJECTION.name)));
  expect(await viewer.readout()).toEqual([]);

  await hover(viewer, "11:03:00", NEAR_THE_TOP);
  await expect.poll(() => viewer.readout()).toEqual([`97.061 mA1 ${CURRENT.name}`]);
  await viewer.capture("tooltip-single");

  await hover(viewer, "11:03:00", NEAR_THE_BOTTOM);
  await expect.poll(() => viewer.readout()).toEqual([`54.122 mA2 ${INJECTION.name}`]);

  await page.mouse.move(5, 5);
  await expect.poll(() => viewer.readout()).toEqual([]);
});

test("show all in tooltip lists every variable and is remembered after a reload", async ({ page, viewer }) => {
  const timeUsedByTheBrowserToExpireCookies = new Date();
  const everyVariable = [
    `97.061 mA1 ${CURRENT.name}`,
    expect.stringContaining(`2 ${MODE.name}`),
    expect.stringContaining(`mBar3 ${PRESSURE.name}`),
  ];
  await viewer.open(compressedLink(inTestWindow(CURRENT.name, MODE.name, PRESSURE.name)));
  await page.clock.setSystemTime(timeUsedByTheBrowserToExpireCookies);

  await viewer.press("Show all in tooltip");
  await hover(viewer, "11:03:00");
  await expect.poll(() => viewer.readout()).toEqual(everyVariable);
  await viewer.capture("tooltip-cursor");

  await page.reload();
  await viewer.settled();
  await hover(viewer, "11:03:00");
  await expect.poll(() => viewer.readout()).toEqual(everyVariable);

  await viewer.press("Show all in tooltip");
  await hover(viewer, "11:03:00");
  await expect.poll(() => viewer.readout()).toHaveLength(1);
});

test("the table below the chart follows the crosshair", async ({ page, viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  const channel = viewer.channel(CURRENT.name);
  await expect(channel).toContainText("100.000");
  await expect(channel).toContainText("11:10:00.000");

  await hover(viewer, "11:03:00");
  await expect(channel).toContainText("97.061");
  await expect(channel).toContainText("11:03:00.000");

  await page.mouse.move(5, 5);
  await expect(channel).toContainText("11:10:00.000");
});

test("the arrow keys move the crosshair and, with shift, the window", async ({ page, viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  await viewer.plot.focus();

  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("columnheader", { name: "At crosshair" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("columnheader", { name: "At crosshair" })).toBeHidden();

  await page.keyboard.press("Shift+ArrowLeft");
  await viewer.settled();
  await viewer.expectRange("10/03/2024, 10:59:00", "10/03/2024, 11:09:00");
});
