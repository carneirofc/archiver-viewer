import { MINUTE, plus, SECOND } from "../support/time";
import { CURRENT } from "./archivedVariables";
import { expectedRows } from "./expectedRows";
import { expect, linkTo, test } from "./test";

const UPDATES = 3;

test("auto scroll shows the new samples of the archiver", async ({ viewer, archiver, period }) => {
  await viewer.open(linkTo(period, CURRENT));
  const sampleTime = viewer.channel(CURRENT).locator(".sample-time");
  const seen = [await sampleTime.innerText()];

  await viewer.press("Auto scroll");
  for (let update = 1; update <= UPDATES; update++) {
    await expect(sampleTime).not.toHaveText(seen[seen.length - 1], { timeout: 15 * SECOND });
    await expect(sampleTime).toHaveText(/\d/);
    seen.push(await sampleTime.innerText());
  }
  await viewer.press("Auto scroll");
  await viewer.settled();

  expect([...seen].sort(), "the newest sample only gets newer").toEqual(seen);
  const { from = "", to = "" } = viewer.config() ?? {};
  const window = { start: new Date(from), end: new Date(to) };
  expect(window.end > period.end).toBe(true);
  const shown = (await viewer.samples({ name: CURRENT })).slice(0, -1);
  const { PREC } = await archiver.metadata(CURRENT);
  const archived = expectedRows(await archiver.samples(CURRENT, window), window, PREC);
  expect(shown.length).toBeGreaterThan(0);
  expect(shown, "the archiver may have got more samples since the last update").toEqual(
    archived.slice(0, shown.length)
  );
  await expect(viewer.latestAlert).toHaveText("No alerts");
});

test("the data is not called recent when the clock of the computer is behind", async ({
  page,
  viewer,
  archiver,
  period,
}) => {
  const lateBy = 100 * SECOND;
  const nowOfComputer = plus(period.end, -lateBy);
  const window = { start: plus(nowOfComputer, -MINUTE), end: nowOfComputer };
  await expect
    .poll(async () => (await archiver.samples(CURRENT, { start: nowOfComputer, end: period.end })).length, {
      message: "samples that the computer takes for the future",
    })
    .toBeGreaterThan(0);
  await page.clock.install({ time: nowOfComputer });
  await viewer.open(linkTo(window, CURRENT));

  const status = page.getByRole("contentinfo");
  await expect(status).toContainText("The clocks of this computer and of the server differ by about 2 min");
  await expect(status).not.toContainText("ago");
});
