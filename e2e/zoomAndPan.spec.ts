import { compressedLink, inTestWindow } from "./support/links";
import { CURRENT, FAST, INJECTION } from "./support/processVariables";
import { expect, test } from "./support/test";
import { MINUTE, plus, utc, WINDOW_END } from "./support/time";

test("dragging with zoom enabled shows the selected period", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  archiver.forgetRequests();

  await viewer.zoom("11:03:00", "11:08:00");
  await viewer.settled();

  await viewer.expectRange("10/03/2024, 11:03:00", "10/03/2024, 11:08:00");
  await viewer.expectConfig({ from: utc("14:03:00"), to: utc("14:08:00") });
  expect(archiver.dataRequests()).toEqual([]);
  await expect.poll(async () => (await viewer.timeLabels()).at(0)).toBe("11:03:00");
  expect((await viewer.timeLabels()).at(-1)).toBe("11:08:00");
  await expect(viewer.button("Zoom")).toHaveAttribute("aria-pressed", "false");
  await viewer.capture("zoomed");
});

test("a zoom into averages asks for finer ones", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow(`optimized_800(${FAST.name})`)));
  archiver.forgetRequests();

  await viewer.zoom("11:03:00", "11:08:00");
  await viewer.settled();

  expect(archiver.dataRequests()).toEqual([
    { pv: `optimized_800(${FAST.name})`, from: utc("14:03:00"), to: utc("14:08:00") },
  ]);
});

test("a selection dragged from right to left gives the same period", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));

  await viewer.zoom("11:08:00", "11:03:00");
  await viewer.settled();

  await viewer.expectConfig({ from: utc("14:03:00"), to: utc("14:08:00") });
});

test("a zoom keeps the exact length of the selection", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));

  await viewer.zoom("11:03:00", "11:05:00");
  await viewer.settled();

  await viewer.expectRange("10/03/2024, 11:03:00", "10/03/2024, 11:05:00");
});

test("Escape leaves the zoom without a change", async ({ page, viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  await viewer.press("Zoom");

  await page.keyboard.press("Escape");

  await expect(viewer.button("Zoom")).toHaveAttribute("aria-pressed", "false");
  await viewer.expectConfig({ from: utc("14:00:00"), to: utc("14:10:00") });
});

test("undo and redo of a zoom switch between both periods without new requests", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  await viewer.zoom("11:03:00", "11:08:00");
  await viewer.settled();
  archiver.forgetRequests();

  await viewer.press("Undo action");
  await viewer.settled();
  await viewer.expectRange("10/03/2024, 11:00:00", "10/03/2024, 11:10:00");
  await viewer.expectConfig({ from: utc("14:00:00"), to: utc("14:10:00") });

  await viewer.press("Redo action");
  await viewer.settled();
  await viewer.expectRange("10/03/2024, 11:03:00", "10/03/2024, 11:08:00");
  await viewer.expectConfig({ from: utc("14:03:00"), to: utc("14:08:00") });
  expect(archiver.dataRequests()).toEqual([]);
});

test("dragging without zoom moves the window and fetches only the missing part", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  archiver.forgetRequests();

  await viewer.drag(0.2);
  await viewer.settled();

  await viewer.expectRange("10/03/2024, 10:58:00", "10/03/2024, 11:08:00");
  await viewer.expectConfig({ from: utc("13:58:00"), to: utc("14:08:00") });
  expect(archiver.dataRequests()).toEqual([{ pv: CURRENT.name, from: utc("13:58:00"), to: utc("14:00:00") }]);
  await viewer.expectEntries([{ name: CURRENT.name, optimised: false }]);
  await expect.poll(async () => (await viewer.timeLabels()).at(0)).toBe("10:58");
  await viewer.capture("panned");
});

test("after a pan the table has the samples of the window, each once", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));

  await viewer.drag(0.2);
  await viewer.settled();

  const times = (await viewer.samples(CURRENT)).map(({ time }) => time);
  expect(times[0]).toBe("10/03/2024, 10:58:00");
  expect(times.at(-1)).toBe("10/03/2024, 11:08:00");
  expect(times).toHaveLength(61);
  expect(new Set(times).size).toBe(times.length);
});

test("the chart follows the pointer before the button is released", async ({ page, viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  archiver.forgetRequests();
  const { x, y, width, height } = await viewer.tracesBox();

  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + width / 5, y + height / 2, { steps: 2 });

  await expect.poll(async () => (await viewer.timeLabels()).at(0)).toBe("10:58");
  await viewer.expectRange("10/03/2024, 10:58:00", "10/03/2024, 11:08:00");
  expect(archiver.dataRequests()).toEqual([]);
  await page.mouse.up();
});

test("dragging towards the future stops at the present", async ({ page, viewer }) => {
  await page.clock.setFixedTime(plus(WINDOW_END, MINUTE));
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));

  await viewer.drag(-0.2);
  await viewer.settled();

  await viewer.expectConfig({ from: utc("14:01:00"), to: utc("14:11:00") });
});

test("undo after a pan returns to the period before it", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  await viewer.drag(0.2);
  await viewer.settled();

  await viewer.press("Undo action");
  await viewer.settled();

  await viewer.expectRange("10/03/2024, 11:00:00", "10/03/2024, 11:10:00");
  await viewer.expectConfig({ from: utc("14:00:00"), to: utc("14:10:00") });
  await viewer.expectEntries([{ name: CURRENT.name, optimised: false }]);
});

test("undo and redo of a preset switch between both windows", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  await viewer.preset("1h");
  await viewer.settled();

  await viewer.press("Undo action");
  await viewer.settled();
  await viewer.expectConfig({ from: utc("14:00:00"), to: utc("14:10:00") });

  await viewer.press("Redo action");
  await viewer.settled();
  await viewer.expectRange("10/03/2024, 10:10:00", "10/03/2024, 11:10:00");
  await viewer.expectConfig({ from: utc("13:10:00"), to: utc("14:10:00") });
});

test("undo and redo of a removal bring the variable back and remove it again", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name, INJECTION.name)));
  await viewer.remove(CURRENT);
  await viewer.expectEntries([{ name: INJECTION.name }]);
  await viewer.expectConfig({ pvs: [`${INJECTION.name}__rgba(60, 180, 75, 1.0)`] });
  await viewer.expectPlottedColors(["#3cb44b"]);

  await viewer.press("Undo action");
  await viewer.settled();
  await viewer.expectEntries([{ name: CURRENT.name }, { name: INJECTION.name }]);
  await viewer.expectPlottedColors(["#3cb44b", "#5e5fa9"]);

  await viewer.press("Redo action");
  await viewer.settled();
  await viewer.expectEntries([{ name: INJECTION.name }]);
  await viewer.expectConfig({ pvs: [`${INJECTION.name}__rgba(60, 180, 75, 1.0)`] });
});
