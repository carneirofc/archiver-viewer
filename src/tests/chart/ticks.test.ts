import { describe, expect, test } from "vitest";
import type { Scale } from "../../chart/scale";
import { timeTicks, valueTicks } from "../../chart/ticks";
import { UNIT_MILLISECONDS } from "../../domain/periods";

const { day: DAY, hour: HOUR, minute: MINUTE, second: SECOND } = UNIT_MILLISECONDS;

const scale = (low: number, high: number, logarithmic = false): Scale => ({
  low,
  high,
  logarithmic,
  top: 0,
  bottom: 200,
});
const texts = (ticks: readonly { text: string }[]) => ticks.map(({ text }) => text);

describe("values", () => {
  test.each([
    [0, 10, 2, ["0.00", "2.00", "4.00", "6.00", "8.00", "10.00"]],
    [-1, 1, 1, ["-1.0", "-0.5", "0.0", "0.5", "1.0"]],
    [100, 100.01, 2, ["100.000", "100.002", "100.004", "100.006", "100.008", "100.010"]],
    [0, 1e-7, 2, ["0", "2.00e-8", "4.00e-8", "6.00e-8", "8.00e-8", "1.00e-7"]],
  ])("from %d to %d with precision %i", (low, high, precision, expected) => {
    expect(texts(valueTicks(scale(low, high), precision))).toEqual(expected);
  });

  test("a wide logarithmic axis has one tick by decade", () => {
    expect(texts(valueTicks(scale(1e-10, 1e-5, true), 2))).toEqual([
      "1.00e-10",
      "1.00e-9",
      "1.00e-8",
      "1.00e-7",
      "1.00e-6",
      "1.00e-5",
    ]);
  });

  test("a narrow logarithmic axis has ticks inside the decade", () => {
    expect(texts(valueTicks(scale(1, 10, true), 0))).toEqual(["1", "2", "5", "10"]);
  });

  test("no label is repeated on an axis that hardly changes", () => {
    const labels = texts(valueTicks(scale(5, 5.004), 2));
    expect(new Set(labels).size).toBe(labels.length);
  });

  test.each([
    [1e15, 1e15 + 0.25],
    [5, 5 + Number.EPSILON * 8],
    [-1e300, 1e300],
    [0, 5e-324],
  ])("an axis from %d to %d has a limited number of ticks", (low, high) => {
    const values = valueTicks(scale(low, high), 2).map(({ value }) => value);
    expect(values.length).toBeLessThanOrEqual(20);
    expect(new Set(values).size).toBe(values.length);
  });
});

describe("times", () => {
  const start = new Date(2024, 2, 10, 11).getTime();
  const ticksOf = (length: number, width = 960) => timeTicks({ start, end: start + length }, width);

  test("minutes in an hour", () => {
    expect(texts(ticksOf(HOUR))).toEqual(["11:00", "11:10", "11:20", "11:30", "11:40", "11:50", "12:00"]);
  });

  test("seconds in a short window", () => {
    expect(texts(ticksOf(30 * SECOND)).slice(0, 3)).toEqual(["11:00:00", "11:00:05", "11:00:10"]);
  });

  test("midnight shows the day", () => {
    const midnight = ticksOf(DAY).find(({ strong }) => strong);
    expect(midnight).toEqual({ time: new Date(2024, 2, 11).getTime(), strong: true, text: "11/03" });
  });

  test("days in some weeks and months in a year", () => {
    expect(texts(ticksOf(14 * DAY)).slice(0, 2)).toEqual(["12/03", "14/03"]);
    expect(texts(ticksOf(365 * DAY)).slice(0, 2)).toEqual(["05/2024", "07/2024"]);
  });

  test.each([SECOND, MINUTE, HOUR, DAY, 7 * DAY, 30 * DAY, 365 * DAY, 3650 * DAY])(
    "labels of a window of %i ms have room",
    (length) => {
      const ticks = ticksOf(length, 800);
      expect(ticks.length).toBeLessThanOrEqual(12);
      expect(ticks.every(({ time }) => time >= start && time <= start + length)).toBe(true);
    }
  );
});
