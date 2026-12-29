import { COIL, SET_POINT } from "./archivedVariables";
import { plus, SECOND } from "../support/time";
import { timeOf } from "./realArchiver";
import { expect, linkTo, test } from "./test";

test("a paused variable has the unit and the precision of its samples", async ({ viewer, archiver, period }) => {
  const { EGU, PREC, DBRType } = await archiver.metadata(COIL);
  expect([EGU, Number(PREC), DBRType]).toEqual(["A", 2, "DBR_SCALAR_DOUBLE"]);
  const facts = viewer.page.getByRole("dialog", { name: COIL }).getByText(/\d+ samples/);

  await archiver.whilePaused(COIL, async () => {
    await viewer.open(linkTo(period, COIL, SET_POINT));

    await viewer.expectEntries([
      { name: COIL, unit: "A" },
      { name: SET_POINT, unit: "A" },
    ]);
    await expect(viewer.axis("A")).toHaveCount(1);
    await expect(viewer.channel(COIL).locator("td.number")).toHaveText(/^\d+\.\d{2} A$/);
    await viewer.press(`View Data, ${COIL}`);
    await expect(facts).not.toContainText(String(DBRType));
    await viewer.press("Close");
  });

  await viewer.press("Backward");
  await viewer.settled();
  await viewer.press(`View Data, ${COIL}`);
  await expect(facts, "the details arrive once the variable goes on").toContainText(String(DBRType));
});

test("the line of a variable that was paused has a gap until its next sample", async ({ page, viewer, archiver }) => {
  const begun = new Date();
  await archiver.whilePaused(COIL, () => page.waitForTimeout(8 * SECOND));

  let gap = { start: begun, end: begun };
  await expect
    .poll(
      async () => {
        const samples = await archiver.samples(COIL, { start: plus(begun, -10 * SECOND), end: new Date() });
        const next = samples.findIndex((sample) => sample.fields?.startup === "true" && timeOf(sample) > begun);
        gap = next > 0 ? { start: timeOf(samples[next - 1]), end: timeOf(samples[next]) } : gap;
        return next;
      },
      { message: "a sample after the pause", timeout: 30 * SECOND }
    )
    .toBeGreaterThan(0);

  const length = Number(gap.end) - Number(gap.start);
  await expect
    .poll(() => Date.now(), { message: "the window is over", timeout: 30 * SECOND })
    .toBeGreaterThan(Number(gap.end) + length);
  await viewer.open(linkTo({ start: gap.start, end: plus(gap.end, length) }, COIL));
  const { x, y, width, height } = await viewer.tracesBox();
  const value = viewer.channel(COIL).locator("td.number");
  await page.mouse.move(x + width / 4, y + height / 2);
  await expect(value).toHaveText("not known");
  await page.mouse.move(x + (width * 3) / 4, y + height / 2);
  await expect(value).toHaveText(/^\d+\.\d{2} A$/);
});
