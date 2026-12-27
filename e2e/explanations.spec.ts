import { compressedLink, inTestWindow } from "./support/links";
import { CURRENT, FAST, INJECTION, MODE, PRESSURE } from "./support/processVariables";
import { expect, test } from "./support/test";

const EXPLANATIONS = {
  "Diff?": "Subtracts the value at Diff Time from every value",
  "Optimize?": "Shows averages. Uncheck if you want raw data from the server",
  Log: "Logarithmic axis",
  "Manual Y Limit": "Manually define Y limits",
};
const names = [CURRENT, INJECTION, PRESSURE, MODE, FAST].map(({ name }) => name);

for (const width of [1600, 1000]) {
  test(`every checkbox explains itself to the pointer and to the keyboard, ${width} pixels wide`, async ({
    page,
    viewer,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await viewer.open(compressedLink(inTestWindow(...names)));
    for (const [name, text] of Object.entries(EXPLANATIONS)) {
      const checkboxes = page.getByRole("checkbox", { name, exact: true });
      for (const checkbox of [checkboxes.first(), checkboxes.last()]) {
        const explanation = page.locator(".check").filter({ has: checkbox }).getByRole("tooltip");
        await expect(explanation).toBeHidden();

        await checkbox.hover();
        await expect(explanation).toHaveText(text);
        await expect(explanation).toBeVisible();
        await expect(explanation).toBeInViewport({ ratio: 1 });
        await page.mouse.move(5, 5);
        await expect(explanation).toBeHidden();

        await checkbox.focus();
        await page.keyboard.press("Shift");
        await expect(explanation).toBeVisible();
        await expect(explanation).toBeInViewport({ ratio: 1 });
        await checkbox.blur();
      }
    }
  });
}
