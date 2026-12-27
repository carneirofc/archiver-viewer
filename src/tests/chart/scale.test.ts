import { describe, expect, test } from "vitest";
import { limitsOf, roundedLimits, type Scale, yOf } from "../../chart/scale";
import { axisOf, seriesOf } from "./scene";

const window = { start: 0, end: 100 };
const scale = (options: Partial<Scale> = {}): Scale => ({
  low: 0,
  high: 10,
  logarithmic: false,
  top: 20,
  bottom: 120,
  ...options,
});

describe("automatic limits", () => {
  test("they leave a margin around every series of the axis", () => {
    const axis = axisOf([seriesOf([[10, 0]]), seriesOf([[20, 100]])]);
    expect(limitsOf(axis, window)).toEqual({ low: -8, high: 108 });
  });

  test("they include the value held at the start and ignore what is outside", () => {
    const axis = axisOf([
      seriesOf([
        [-20, 999],
        [-10, 0],
        [50, 100],
        [101, 999],
      ]),
    ]);
    expect(limitsOf(axis, window)).toEqual({ low: -8, high: 108 });
  });

  test("a difference moves them", () => {
    const rows = [
      [10, 100],
      [20, 200],
    ] as const;
    expect(limitsOf(axisOf([seriesOf(rows, { offset: 100 })]), window)).toEqual({ low: -8, high: 108 });
  });

  test("a constant line is drawn in the middle", () => {
    expect(limitsOf(axisOf([seriesOf([[10, 50]])]), window)).toEqual({ low: 49, high: 51 });
    expect(limitsOf(axisOf([seriesOf([[10, 0]])]), window)).toEqual({ low: -1, high: 1 });
  });

  test("they exist without samples", () => {
    expect(limitsOf(axisOf([]), window)).toEqual({ low: 0, high: 1 });
    expect(limitsOf(axisOf([], { logarithmic: true }), window)).toEqual({ low: 0.1, high: 10 });
  });

  test("a logarithmic axis starts at the smallest value above zero", () => {
    const rows = [
      [10, -5],
      [20, 0],
      [30, 1],
      [40, 100],
    ] as const;
    const { low, high } = limitsOf(axisOf([seriesOf(rows)], { logarithmic: true }), window);
    expect(low).toBeCloseTo(10 ** -0.16);
    expect(high).toBeCloseTo(10 ** 2.16);
  });

  test("a logarithmic axis with nothing above zero still has limits", () => {
    expect(limitsOf(axisOf([seriesOf([[10, -5]])], { logarithmic: true }), window)).toEqual({ low: 0.1, high: 10 });
  });
});

test("a line whose changes are too small to draw is treated as flat", () => {
  const { low, high } = limitsOf(
    axisOf([
      seriesOf([
        [10, 1e15],
        [20, 1e15 + 0.25],
      ]),
    ]),
    window
  );
  expect(high - low).toBeGreaterThan(1e12);
});

describe("limits written into the fields of a manual axis", () => {
  test.each([
    [1000.0012, 1000.0088, 1000.0012, 1000.0088],
    [-8.04, 108.3, -9, 109],
    [0.00012345, 0.00098765, 0.000123, 0.000988],
  ])("%d to %d keeps every value in sight", (low, high, expectedLow, expectedHigh) => {
    const rounded = roundedLimits({ low, high, logarithmic: false });
    expect(rounded).toEqual({ low: expectedLow, high: expectedHigh });
  });

  test("a logarithmic axis stays above zero", () => {
    expect(roundedLimits({ low: 0.000123456, high: 98765, logarithmic: true })).toEqual({
      low: 0.0001235,
      high: 98770,
    });
  });
});

describe("chosen limits", () => {
  const axis = (settings: Parameters<typeof axisOf>[1]) =>
    axisOf(
      [
        seriesOf([
          [10, 0],
          [20, 100],
        ]),
      ],
      settings
    );

  test("they are used when the axis is manual", () => {
    expect(limitsOf(axis({ manual: true, low: 10, high: 20 }), window)).toEqual({ low: 10, high: 20 });
    expect(limitsOf(axis({ manual: false, low: 10, high: 20 }), window)).toEqual({ low: -8, high: 108 });
  });

  test("a missing side stays automatic", () => {
    expect(limitsOf(axis({ manual: true, low: 10 }), window)).toEqual({ low: 10, high: 108 });
  });

  test("limits that cannot be drawn are ignored", () => {
    expect(limitsOf(axis({ manual: true, low: 20, high: 10 }), window)).toEqual({ low: -8, high: 108 });
  });
});

describe("the height of a value", () => {
  test("a linear axis", () => {
    expect([0, 5, 10].map((value) => yOf(scale(), value))).toEqual([120, 70, 20]);
  });

  test("a logarithmic axis", () => {
    const logarithmic = scale({ low: 1, high: 100, logarithmic: true });
    expect([1, 10, 100].map((value) => yOf(logarithmic, value))).toEqual([120, 70, 20]);
  });

  test("zero is below a logarithmic axis", () => {
    expect(yOf(scale({ low: 1, high: 100, logarithmic: true }), 0)).toBeGreaterThan(120);
  });
});
