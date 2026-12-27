import { compressedLink, inTestWindow } from "./support/links";
import { CURRENT, INJECTION, PRESSURE } from "./support/processVariables";
import { expect, test } from "./support/test";
import type { Viewer } from "./support/viewer";

const LIMITS_REFUSED = "was not changed. Write a number that keeps yMin below yMax";

async function valueLabels(viewer: Viewer): Promise<number[]> {
  const written = (await viewer.axisTexts()).filter((text) => !text.includes(":")).map(Number);
  return written.filter((value) => !Number.isNaN(value));
}

async function drawnLabels(viewer: Viewer): Promise<number[]> {
  await expect.poll(async () => (await valueLabels(viewer)).length).toBeGreaterThan(2);
  return valueLabels(viewer);
}

test("the logarithmic option redraws the axis by decades and back", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow(PRESSURE.name)));
  const linear = await drawnLabels(viewer);
  archiver.forgetRequests();
  const logarithm = viewer.axis("mBar").getByRole("checkbox", { name: "Log" });

  await logarithm.check();

  await expect.poll(() => valueLabels(viewer)).toEqual(expect.arrayContaining([1e-9, 1e-8, 1e-7]));
  await viewer.expectPlottedColors(["#5e5fa9"]);
  await viewer.capture("logarithmic-axis");

  await logarithm.uncheck();
  await expect.poll(() => valueLabels(viewer)).toEqual(linear);
  expect(archiver.requests).toEqual([]);
});

test("manual limits fix the axis until they are switched off", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  const automatic = await drawnLabels(viewer);
  const axis = viewer.axis("mA");
  await expect(axis.getByPlaceholder("yMax")).toBeHidden();

  await axis.getByRole("checkbox", { name: "Manual Y Limit" }).check();
  for (const [limit, value] of [
    ["yMax", "180"],
    ["yMin", "60"],
  ]) {
    await axis.getByPlaceholder(limit).fill(value);
    await axis.getByPlaceholder(limit).press("Enter");
  }

  await expect.poll(async () => Math.max(...(await valueLabels(viewer)).slice(0, -1))).toBe(180);
  await expect.poll(async () => Math.min(...(await valueLabels(viewer)).slice(0, -1))).toBe(60);
  await viewer.capture("manual-limits");

  await axis.getByRole("checkbox", { name: "Manual Y Limit" }).uncheck();
  await expect.poll(() => valueLabels(viewer)).toEqual(automatic);
  await expect(axis.getByPlaceholder("yMax")).toBeHidden();
});

test("a limit that is not a number is refused and explained", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  await drawnLabels(viewer);
  const highest = viewer.axis("mA").getByPlaceholder("yMax");
  await viewer.axis("mA").getByRole("checkbox", { name: "Manual Y Limit" }).check();
  await expect(highest).toBeVisible();
  const before = await drawnLabels(viewer);

  await highest.fill("high");
  await highest.press("Enter");

  await expect(highest).toHaveAttribute("aria-invalid", "true");
  await expect(viewer.latestAlert).toContainText(LIMITS_REFUSED);
  expect(await valueLabels(viewer)).toEqual(before);
});

test("variables with the same unit share one axis until the last is removed", async ({ page, viewer }) => {
  const axes = page.getByRole("group", { name: /^Axis / });
  await viewer.open(compressedLink(inTestWindow(CURRENT.name, INJECTION.name, PRESSURE.name)));
  await expect(axes).toHaveCount(2);

  await viewer.remove(CURRENT);
  await expect(axes).toHaveCount(2);

  await viewer.remove(INJECTION);
  await expect(axes).toHaveCount(1);
  await expect(viewer.axis("mBar")).toBeVisible();
});

test("the axes can share one plot", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name, PRESSURE.name)));
  const topOf = async (unit: string) => (await viewer.axis(unit).boundingBox())?.y ?? 0;
  expect((await topOf("mBar")) - (await topOf("mA"))).toBeGreaterThan(100);

  await viewer.press("Separate axes");

  await expect.poll(async () => (await topOf("mBar")) - (await topOf("mA"))).toBeLessThan(5);
  await viewer.expectPlottedColors(["#3cb44b", "#5e5fa9"]);
});
