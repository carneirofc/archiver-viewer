import { describe, expect, test } from "vitest";
import { NO_SAMPLES } from "../../core/samples";
import { severityName, statusName } from "../../domain/alarms";
import { nextColor } from "../../domain/colors";
import { displayPrecision, formatTick, formatValue } from "../../domain/format";
import { describePeriod, longestPresetWithin, UNIT_MILLISECONDS } from "../../domain/periods";
import { axisUnit } from "../../domain/units";
import { expectsManySamples } from "../../domain/variable";
import { rowsWithin, valueClosestTo } from "../../domain/variableSamples";
import { samplesOf } from "../core/columns";

const { day: DAY, hour: HOUR, minute: MINUTE, second: SECOND, week: WEEK } = UNIT_MILLISECONDS;

describe("units", () => {
  test.each([
    ["mA", "mA"],
    ["MBAR", "mBar"],
    ["Volt", "V"],
    ["v", "V"],
    ["?C", "oC"],
    ["", "FAKE:Demo"],
    [undefined, "FAKE:Demo"],
  ])("%s is drawn on the axis %s", (unit, axis) => {
    expect(axisUnit(unit, "FAKE:Demo")).toBe(axis);
  });
});

test("colours are never repeated, even after the palette ends", () => {
  const used: string[] = [];
  for (let count = 0; count < 100; count++) {
    used.push(nextColor(used));
  }
  expect(new Set(used).size).toBe(100);
  expect(used.slice(24).every((color) => /^#[0-9a-f]{6}$/.test(color))).toBe(true);
});

describe("numbers as text", () => {
  test.each([
    [undefined, 4],
    [NaN, 4],
    [0, 4],
    [-2, 4],
    [2.9, 2],
    [500, 100],
  ])("a precision of %s shows %i digits", (precision, digits) => {
    expect(displayPrecision(precision)).toBe(digits);
  });

  test.each([
    [0, 3, "0.000"],
    [1.5, 3, "1.500"],
    [0.0004, 3, "4.000e-4"],
    [1.5, 6, "1.500e+0"],
  ])("%d with precision %i is the tick %s", (value, precision, text) => {
    expect(formatTick(value, precision)).toBe(text);
  });

  test.each([
    [1000, "DBR_SCALAR_DOUBLE", "1000.00"],
    [1000.5, "DBR_SCALAR_DOUBLE", "1.00e+3"],
    [0.001, "DBR_SCALAR_DOUBLE", "1.00e-3"],
    [3, "DBR_SCALAR_ENUM", "3"],
    [0, "DBR_SCALAR_INT", "0"],
    [-7, "DBR_SCALAR_INT", "-7"],
    [0.4, "DBR_SCALAR_INT", "0.40"],
    [1234.5, "DBR_SCALAR_SHORT", "1234.50"],
    [0.0004, "DBR_SCALAR_BYTE", "4.00e-4"],
    [0.004, "DBR_SCALAR_DOUBLE", "4.00e-3"],
    [-0.004, "DBR_SCALAR_DOUBLE", "-4.00e-3"],
    [0.01, "DBR_SCALAR_DOUBLE", "0.01"],
  ])("%d of type %s is shown as %s", (value, type, text) => {
    expect(formatValue(value, 2, type)).toBe(text);
  });
});

test("alarm codes the viewer does not know are named as unknown", () => {
  expect([0, 3, 4, -1].map(severityName)).toEqual(["NO_ALARM", "INVALID", "UNKNOWN", "UNKNOWN"]);
  expect([0, 9, 99].map(statusName)).toEqual(["NO_ALARM", "COMM", "UNKNOWN"]);
});

describe("periods", () => {
  test.each([
    [DAY + HOUR, DAY],
    [HOUR, HOUR],
    [5 * SECOND, 30 * SECOND],
  ])("the longest preset within %i ms is %i ms", (length, preset) => {
    expect(longestPresetWithin(length)).toBe(preset);
  });

  test.each([
    [2 * WEEK, 2, "week"],
    [90 * MINUTE, 90, "minute"],
    [2.5 * DAY, 60, "hour"],
    [1500, 1.5, "second"],
    [200, 0.2, "second"],
  ])("%i ms are %d %ss", (length, amount, unit) => {
    expect(describePeriod(length)).toEqual({ amount, unit });
  });
});

describe("expecting many samples", () => {
  test.each([
    ["DBR_SCALAR_DOUBLE", 1, 801 * SECOND, true],
    ["DBR_SCALAR_DOUBLE", 1, 800 * SECOND, false],
    ["DBR_SCALAR_ENUM", 100, DAY, false],
    ["DBR_SCALAR_DOUBLE", NaN, DAY, false],
  ])("%s at %d per second for %i ms: %s", (DBRType, computedEventRate, length, expected) => {
    expect(expectsManySamples({ DBRType, computedEventRate }, length)).toBe(expected);
  });
});

describe("the rows of a table", () => {
  const samples = samplesOf([10, 1], [20, 2], [30, "off"], [40, 4]);
  const valuesWithin = (start: number, end: number, offset = 0) => {
    const rows = rowsWithin(samples, { start, end }, offset);
    return Array.from({ length: rows.length }, (_, index) => [rows.row(index).time, rows.row(index).value]);
  };

  test("the first value is repeated at the start and the last at the end", () => {
    expect(valuesWithin(0, 50)).toEqual([
      [0, 1],
      [10, 1],
      [20, 2],
      [30, "off"],
      [40, 4],
      [50, 4],
    ]);
  });

  test("the sample held at the start is listed with its own time", () => {
    expect(valuesWithin(25, 40)).toEqual([
      [20, 2],
      [30, "off"],
      [40, 4],
    ]);
  });

  test("a difference is taken from every value", () => {
    expect(valuesWithin(10, 40, 2)).toEqual([
      [10, -1],
      [20, 0],
      [30, "NaN"],
      [40, 2],
    ]);
  });

  test("there are no rows without samples", () => {
    expect(rowsWithin(NO_SAMPLES, { start: 0, end: 1 }, 0).length).toBe(0);
  });
});

test("the value closest to a time is unknown when it is not a number", () => {
  const samples = samplesOf([10, 1], [20, "off"]);
  expect([12, 19].map((time) => valueClosestTo(samples, time))).toEqual([1, null]);
  expect(valueClosestTo(NO_SAMPLES, 5)).toBeNull();
});
