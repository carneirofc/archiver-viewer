import type { Page } from "@playwright/test";
import { compressedLink, inTestWindow } from "./support/links";
import { CURRENT, FAILING, MODE, PRESSURE } from "./support/processVariables";
import { expect, test } from "./support/test";
import { NOW } from "./support/time";
import type { Viewer } from "./support/viewer";

const threeVariables = compressedLink(inTestWindow(CURRENT.name, PRESSURE.name, MODE.name));

async function expectApprovedAppearance(page: Page, name: string): Promise<void> {
  await page.getByText("Version:").evaluate((element) => {
    element.textContent = "Version: 0.0.0-picture";
  });
  await expect(page).toHaveScreenshot(`${name}.png`);
}

async function openWithFixedTime(viewer: Viewer, link: string): Promise<void> {
  await viewer.page.clock.setFixedTime(NOW);
  await viewer.open(link);
}

test("empty viewer", async ({ page, viewer }) => {
  await openWithFixedTime(viewer, "/");
  await expectApprovedAppearance(page, "empty");
});

test("three variables with different units", async ({ page, viewer }) => {
  await openWithFixedTime(viewer, threeVariables);
  await viewer.press("Show all in tooltip");
  const { x, y } = await viewer.pointAtTime("11:03:00", 0.4);
  await page.mouse.move(x, y);
  await expect.poll(() => viewer.readout()).toHaveLength(3);
  await expectApprovedAppearance(page, "three-variables");
});

test("light theme with shared axes and one variable hidden", async ({ page, viewer }) => {
  await openWithFixedTime(viewer, threeVariables);
  await viewer.press("Light theme");
  await viewer.press("Separate axes");
  await viewer.toggle(CURRENT, "Visible");
  await page.mouse.move(5, 5);
  await expectApprovedAppearance(page, "light-theme");
});

test("laptop screen", async ({ page, viewer }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openWithFixedTime(viewer, threeVariables);
  await expectApprovedAppearance(page, "laptop");
});

test("search results", async ({ page, viewer }) => {
  await openWithFixedTime(viewer, compressedLink(inTestWindow()));
  await viewer.searchFor("*");
  await expectApprovedAppearance(page, "search-results");
});

test("table with the plotted samples", async ({ page, viewer }) => {
  await openWithFixedTime(viewer, compressedLink(inTestWindow(CURRENT.name)));
  await viewer.button(`View Data, ${CURRENT.name}`).click();
  await page.mouse.move(5, 5);
  await expectApprovedAppearance(page, "samples-table");
});

test("failed variable", async ({ page, viewer }) => {
  await openWithFixedTime(viewer, compressedLink(inTestWindow(FAILING.name)));
  await expectApprovedAppearance(page, "failed-variable");
});
