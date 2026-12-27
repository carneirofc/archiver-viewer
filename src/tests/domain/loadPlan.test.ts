import { describe, expect, test } from "vitest";
import { planLoad } from "../../domain/loadPlan";

const RAW = { optimized: false, bins: 800 };
const OPTIMIZED = { optimized: true, bins: 800 };
const coverage = { start: 100, end: 200 };

test("everything is requested when nothing is held", () => {
  expect(planLoad(null, coverage, RAW)).toEqual({ kind: "replace", window: coverage });
});

describe("raw samples", () => {
  const plan = (start: number, end: number) => planLoad({ source: RAW, coverage }, { start, end }, RAW);

  test("a window inside the held one requests nothing", () => {
    expect(plan(120, 180)).toEqual({ kind: "keep" });
    expect(plan(100, 200)).toEqual({ kind: "keep" });
  });

  test("only the missing sides are requested", () => {
    expect(plan(50, 150)).toEqual({ kind: "extend", earlier: { start: 50, end: 100 }, later: null });
    expect(plan(150, 250)).toEqual({ kind: "extend", earlier: null, later: { start: 200, end: 250 } });
    expect(plan(50, 250)).toEqual({
      kind: "extend",
      earlier: { start: 50, end: 100 },
      later: { start: 200, end: 250 },
    });
  });

  test("a window that touches the held one extends it", () => {
    expect(plan(200, 300)).toEqual({ kind: "extend", earlier: null, later: { start: 200, end: 300 } });
  });

  test("a window far from the held one replaces it", () => {
    expect(plan(300, 400)).toEqual({ kind: "replace", window: { start: 300, end: 400 } });
  });

  test("optimised samples replace raw ones", () => {
    expect(planLoad({ source: RAW, coverage }, coverage, OPTIMIZED)).toEqual({ kind: "replace", window: coverage });
  });
});

describe("optimised samples", () => {
  const holding = { source: OPTIMIZED, coverage };

  test("the same window with the same points requests nothing", () => {
    expect(planLoad(holding, coverage, OPTIMIZED)).toEqual({ kind: "keep" });
  });

  test("any other window or number of points is requested whole", () => {
    const inside = { start: 120, end: 180 };
    expect(planLoad(holding, inside, OPTIMIZED)).toEqual({ kind: "replace", window: inside });
    expect(planLoad(holding, coverage, { ...OPTIMIZED, bins: 50 })).toEqual({ kind: "replace", window: coverage });
  });
});
