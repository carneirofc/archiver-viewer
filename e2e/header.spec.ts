import { expect, test } from "./support/test";

const LOGOS = ["CNPEM", "LNLS Sirius"];

for (const { width, theme } of [
  { width: 1600, theme: "Dark" },
  { width: 1366, theme: "Light" },
  { width: 1000, theme: "Dark" },
  { width: 600, theme: "Light" },
]) {
  test(`both logos leave room for the search and the tools, ${width} pixels wide, ${theme} theme`, async ({
    page,
    viewer,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await viewer.open("/");
    if (theme === "Light") {
      await viewer.press("Light theme");
    }
    const header = page.getByRole("banner");

    for (const name of LOGOS) {
      const logo = header.getByRole("img", { name });
      await expect(logo).toBeInViewport({ ratio: 1 });
      expect(await logo.evaluate((image: HTMLImageElement) => image.naturalHeight)).toBe(100);
    }
    await expect(viewer.search).toBeInViewport({ ratio: 1 });
    expect((await viewer.search.boundingBox())?.width).toBeGreaterThanOrEqual(260);

    const parts = [header.getByRole("img", { name: LOGOS[1] }), viewer.search, header.getByRole("toolbar")];
    const boxes = await Promise.all(parts.map((part) => part.boundingBox()));
    for (const [index, one] of boxes.entries()) {
      for (const other of boxes.slice(index + 1)) {
        expect(one !== null && other !== null && overlap(one, other)).toBe(false);
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const overlap = (one: Box, other: Box): boolean =>
  one.x < other.x + other.width &&
  other.x < one.x + one.width &&
  one.y < other.y + other.height &&
  other.y < one.y + one.height;
