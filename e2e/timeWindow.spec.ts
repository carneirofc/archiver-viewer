import { inAnyOrder } from "./support/inAnyOrder";
import { compressedLink, inTestWindow } from "./support/links";
import { CURRENT, FAST, MODE } from "./support/processVariables";
import { expect, test } from "./support/test";
import { DAY, displayed, HOUR, MINUTE, NOW, plus, SECOND, utc, WINDOW_END } from "./support/time";

const PRESETS: { text: string; milliseconds: number }[] = [
  { text: "1Y", milliseconds: 365 * DAY },
  { text: "9M", milliseconds: 270 * DAY },
  { text: "6M", milliseconds: 180 * DAY },
  { text: "3M", milliseconds: 90 * DAY },
  { text: "1M", milliseconds: 30 * DAY },
  { text: "2w", milliseconds: 14 * DAY },
  { text: "1w", milliseconds: 7 * DAY },
  { text: "2.5d", milliseconds: 2.5 * DAY },
  { text: "1d", milliseconds: DAY },
  { text: "18h", milliseconds: 18 * HOUR },
  { text: "12h", milliseconds: 12 * HOUR },
  { text: "8h", milliseconds: 8 * HOUR },
  { text: "4h", milliseconds: 4 * HOUR },
  { text: "2h", milliseconds: 2 * HOUR },
  { text: "1h", milliseconds: HOUR },
  { text: "30m", milliseconds: 30 * MINUTE },
  { text: "10m", milliseconds: 10 * MINUTE },
  { text: "5m", milliseconds: 5 * MINUTE },
  { text: "1m", milliseconds: MINUTE },
  { text: "30s", milliseconds: 30 * SECOND },
];

function everyMinutes(step: number, count: number, first: string): string[] {
  const [hours, minutes] = first.split(":").map(Number);
  return Array.from({ length: count }, (_, index) => {
    const total = hours * 60 + minutes + index * step;
    return [Math.floor(total / 60), total % 60].map((part) => String(part).padStart(2, "0")).join(":");
  });
}

test("every preset keeps the end and moves the start", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow(`optimized_800(${FAST.name})`)));

  for (const { text, milliseconds } of PRESETS) {
    archiver.forgetRequests();
    await viewer.preset(text);
    await viewer.settled();

    const start = plus(WINDOW_END, -milliseconds);
    await viewer.expectRange(displayed(start), "10/03/2024, 11:10:00");
    await viewer.expectConfig({ from: start.toJSON(), to: WINDOW_END.toJSON() });
    expect(archiver.dataRequests(), text).toEqual([
      { pv: `optimized_800(${FAST.name})`, from: start.toJSON(), to: WINDOW_END.toJSON() },
    ]);
    await expect(viewer.button(text)).toHaveAttribute("aria-pressed", "true");
  }
});

test("the time axis follows the chosen preset", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));

  await viewer.preset("1h");
  await viewer.settled();

  await expect.poll(() => viewer.timeLabels()).toEqual(everyMinutes(5, 13, "10:10"));
  await viewer.expectPlottedColors(["#5e5fa9"]);
  await viewer.capture("preset-one-hour");
});

test("a longer window optimises only variables with many samples", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name, MODE.name, FAST.name)));
  await viewer.expectEntries([{ optimised: false }, { optimised: false }, { optimised: false }]);
  archiver.forgetRequests();

  await viewer.preset("30m");
  await viewer.settled();

  await viewer.expectEntries([
    { name: CURRENT.name, optimised: false },
    { name: MODE.name, optimised: false },
    { name: FAST.name, optimised: true, bins: "800" },
  ]);
  expect(new Set(archiver.dataRequests().map(({ pv }) => pv))).toEqual(
    new Set([CURRENT.name, MODE.name, `optimized_800(${FAST.name})`])
  );
  await expect(viewer.latestAlert).toContainText("Data is being optimized");
});

test("a date that cannot be used is refused and explained", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  archiver.forgetRequests();

  for (const written of ["yesterday", "31/02/24 10:00:00", "10/03/30 10:00:00"]) {
    await viewer.moveEdge("End", written);
    await expect(viewer.field("End timestamp")).toHaveAttribute("aria-invalid", "true");
    await viewer.field("End timestamp").press("Escape");
  }

  await expect(viewer.latestAlert).toContainText("Write a past time as day/month/year hour:minute:second.");
  await viewer.expectRange("10/03/2024, 11:00:00", "10/03/2024, 11:10:00");
  expect(archiver.requests).toEqual([]);
});

test("a custom interval is applied with Enter", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  await expect(viewer.intervalValue).toHaveValue("10");
  await expect(viewer.intervalUnit).toHaveValue("minute");
  archiver.forgetRequests();

  await viewer.intervalValue.fill("25");
  await viewer.intervalValue.press("Enter");
  await viewer.settled();

  await viewer.expectRange("10/03/2024, 10:45:00", "10/03/2024, 11:10:00");
  await viewer.expectConfig({ from: utc("13:45:00"), to: utc("14:10:00") });
  expect(inAnyOrder(archiver.dataRequests())).toEqual(
    inAnyOrder([
      { pv: CURRENT.name, from: utc("13:45:00"), to: utc("14:00:00") },
      { pv: CURRENT.name, from: utc("14:00:00"), to: utc("14:10:00") },
    ])
  );
  await expect(viewer.button("10m")).toHaveAttribute("aria-pressed", "false");
});

test("a custom interval is applied when its unit changes", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  archiver.forgetRequests();

  await viewer.intervalUnit.selectOption("hour");
  await viewer.settled();

  await viewer.expectRange("10/03/2024, 01:10:00", "10/03/2024, 11:10:00");
  await viewer.expectConfig({ from: utc("04:10:00"), to: utc("14:10:00") });
  expect(archiver.dataRequests()).toEqual([
    { pv: `optimized_800(${CURRENT.name})`, from: utc("04:10:00"), to: utc("14:10:00") },
  ]);
});

test("backward and forward move by one window without changing the options", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  archiver.forgetRequests();

  await viewer.press("Backward");
  await viewer.settled();
  await viewer.expectRange("10/03/2024, 10:50:00", "10/03/2024, 11:00:00");
  await viewer.expectConfig({ from: utc("13:50:00"), to: utc("14:00:00") });
  await expect.poll(() => viewer.timeLabels()).toEqual(everyMinutes(1, 11, "10:50"));

  await viewer.press("Forward");
  await viewer.settled();
  await viewer.expectRange("10/03/2024, 11:00:00", "10/03/2024, 11:10:00");
  await viewer.expectConfig({ from: utc("14:00:00"), to: utc("14:10:00") });

  expect(archiver.dataRequests()).toEqual([
    { pv: CURRENT.name, from: utc("13:50:00"), to: utc("14:00:00") },
    { pv: CURRENT.name, from: utc("14:00:00"), to: utc("14:10:00") },
  ]);
  await viewer.expectEntries([{ name: CURRENT.name, optimised: false }]);
});

test("forward stops at the present", async ({ page, viewer, archiver }) => {
  await page.clock.setFixedTime(plus(WINDOW_END, 4 * MINUTE));
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  archiver.forgetRequests();

  await viewer.press("Forward");
  await viewer.settled();

  await viewer.expectConfig({ from: utc("14:04:00"), to: utc("14:14:00") });
  expect(archiver.dataRequests()).toEqual([{ pv: CURRENT.name, from: utc("14:04:00"), to: utc("14:14:00") }]);
});

test("now moves the end of the window to the present", async ({ page, viewer, archiver }) => {
  await page.clock.setFixedTime(NOW);
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  archiver.forgetRequests();

  await viewer.press("Now");
  await viewer.settled();

  await viewer.expectRange("10/03/2024, 11:50:00", "10/03/2024, 12:00:00");
  await viewer.expectConfig({ from: utc("14:50:00"), to: utc("15:00:00") });
  expect(archiver.dataRequests()).toEqual([{ pv: CURRENT.name, from: utc("14:50:00"), to: utc("15:00:00") }]);
});

test("with the start as reference a preset keeps the start and moves the end", async ({ viewer }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));

  await viewer.keepEdge("Start");
  await viewer.preset("30m");
  await viewer.settled();

  await viewer.expectRange("10/03/2024, 11:00:00", "10/03/2024, 11:30:00");
  await viewer.expectConfig({ from: utc("14:00:00"), to: utc("14:30:00") });
});

test("with the start as reference a preset never goes past the present", async ({ page, viewer }) => {
  await page.clock.setFixedTime(NOW);
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));

  await viewer.keepEdge("Start");
  await viewer.preset("2h");
  await viewer.settled();

  await viewer.expectConfig({ from: utc("14:00:00"), to: utc("15:00:00") });
});

test("typing a date moves the end of the window", async ({ viewer, archiver }) => {
  await viewer.open(compressedLink(inTestWindow(CURRENT.name)));
  archiver.forgetRequests();

  await viewer.moveEdge("End", "10/03/24 09:30:00");
  await viewer.settled();

  await viewer.expectRange("10/03/2024, 09:20:00", "10/03/2024, 09:30:00");
  await viewer.expectConfig({ from: utc("12:20:00"), to: utc("12:30:00") });
  expect(archiver.dataRequests().pop()).toEqual({ pv: CURRENT.name, from: utc("12:20:00"), to: utc("12:30:00") });
});
