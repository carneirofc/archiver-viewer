import { compressedLink, inTestWindow } from "./support/links";
import { CURRENT, FAST } from "./support/processVariables";
import { expect, test } from "./support/test";
import { MINUTE, NOW, plus, SECOND, utc } from "./support/time";

const PAUSED_AT = plus(NOW, MINUTE);

test("auto scroll follows the present every five seconds and stops when disabled", async ({
  page,
  viewer,
  archiver,
}) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  await page.clock.pauseAt(PAUSED_AT);
  archiver.forgetRequests();

  await viewer.press("Auto scroll");
  await viewer.settled();
  await viewer.expectRange("10/03/2024, 11:51:00", "10/03/2024, 12:01:00");
  await viewer.expectConfig({ from: utc("14:51:00"), to: utc("15:01:00") });
  expect(archiver.dataRequests()).toEqual([{ pv: CURRENT.name, from: utc("14:51:00"), to: utc("15:01:00") }]);
  await expect(viewer.button("Auto scroll")).toHaveAttribute("aria-pressed", "true");

  for (const second of ["05", "10", "15"]) {
    archiver.forgetRequests();
    await page.clock.runFor(5 * SECOND);
    await viewer.settled();
    const previous = String(Number(second) - 5).padStart(2, "0");
    await viewer.expectConfig({ from: utc(`14:51:${second}`), to: utc(`15:01:${second}`) });
    expect(archiver.dataRequests()).toEqual([
      { pv: CURRENT.name, from: utc(`15:01:${previous}`), to: utc(`15:01:${second}`) },
    ]);
  }
  await viewer.capture("auto-scroll");

  await viewer.press("Auto scroll");
  archiver.forgetRequests();
  await page.clock.runFor(30 * SECOND);
  await viewer.settled();
  expect(archiver.dataRequests()).toEqual([]);
  await viewer.expectConfig({ from: utc("14:51:15"), to: utc("15:01:15") });
});

test("the table follows auto scroll and starts with the sample in force", async ({ page, viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  await page.clock.pauseAt(PAUSED_AT);
  await viewer.press("Auto scroll");
  await viewer.settled();
  await page.clock.runFor(5 * SECOND);
  await viewer.settled();

  const times = (await viewer.samples(CURRENT)).map(({ time }) => time);

  expect(times[0]).toBe("10/03/2024, 11:51:00");
  expect(times[times.length - 1]).toBe("10/03/2024, 12:01:05");
});

test("auto scroll fetches the whole window again for an optimised variable", async ({ page, viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow(`optimized_800(${FAST.name})`)));
  await page.clock.pauseAt(PAUSED_AT);
  await viewer.press("Auto scroll");
  await viewer.settled();
  archiver.forgetRequests();

  await page.clock.runFor(5 * SECOND);
  await viewer.settled();

  expect(archiver.dataRequests()).toEqual([
    { pv: `optimized_800(${FAST.name})`, from: utc("14:51:05"), to: utc("15:01:05") },
  ]);
});

test("moving through time or undoing switches auto scroll off", async ({ page, viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  await page.clock.pauseAt(PAUSED_AT);
  const autoScroll = viewer.button("Auto scroll");

  for (const name of ["Backward", "Forward", "Undo action"]) {
    await viewer.press("Auto scroll");
    await expect(autoScroll).toHaveAttribute("aria-pressed", "true");
    await viewer.press(name);
    await viewer.settled();
    await expect(autoScroll).toHaveAttribute("aria-pressed", "false");
  }
});

test("now, zoom and export work during auto scroll", async ({ page, viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  await page.clock.pauseAt(PAUSED_AT);
  await viewer.press("Auto scroll");
  await viewer.settled();

  await viewer.press("Now");
  await viewer.press("Zoom");
  await expect(viewer.button("Zoom")).toHaveAttribute("aria-pressed", "true");
  const downloading = page.waitForEvent("download");
  await viewer.press("Export as xlsx");
  await downloading;

  await expect(viewer.button("Auto scroll")).toHaveAttribute("aria-pressed", "true");
});

test("choosing one hour stops auto scroll", async ({ page, viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  await page.clock.pauseAt(PAUSED_AT);
  await viewer.press("Auto scroll");
  await viewer.settled();

  await viewer.preset("1h");
  await viewer.settled();
  archiver.forgetRequests();
  await page.clock.runFor(15 * SECOND);
  await viewer.settled();

  expect(archiver.dataRequests()).toEqual([]);
});
