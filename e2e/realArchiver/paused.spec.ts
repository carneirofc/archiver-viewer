import { COIL, SET_POINT } from "./archivedVariables";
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
