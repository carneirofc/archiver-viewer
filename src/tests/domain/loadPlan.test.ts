import { describe, expect, test } from "vitest";
import { freshnessOf, type LoadCause, planLoad } from "../../domain/loadPlan";

const RAW = { optimized: false, bins: 800 };
const OPTIMIZED = { optimized: true, bins: 800 };
const coverage = { start: 100, end: 200 };
const OVER = { mayGrowFrom: 200, wasRecentFrom: 200 };

test("everything is requested when nothing is held", () => {
  expect(planLoad(null, coverage, RAW, "move")).toEqual({ kind: "replace", window: coverage });
});

describe("raw samples", () => {
  const plan = (start: number, end: number) =>
    planLoad({ source: RAW, coverage, ...OVER }, { start, end }, RAW, "move");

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
    const holding = { source: RAW, coverage, ...OVER };
    expect(planLoad(holding, coverage, OPTIMIZED, "move")).toEqual({ kind: "replace", window: coverage });
  });
});

describe("optimised samples", () => {
  const holding = { source: OPTIMIZED, coverage, ...OVER };

  test("the same window with the same points requests nothing", () => {
    expect(planLoad(holding, coverage, OPTIMIZED, "move")).toEqual({ kind: "keep" });
  });

  test("any other window or number of points is requested whole", () => {
    const inside = { start: 120, end: 180 };
    expect(planLoad(holding, inside, OPTIMIZED, "move")).toEqual({ kind: "replace", window: inside });
    expect(planLoad(holding, coverage, { ...OPTIMIZED, bins: 50 }, "move")).toEqual({
      kind: "replace",
      window: coverage,
    });
  });

  test("a reload asks again for a window that was recent", () => {
    const plan = (cause: LoadCause) =>
      planLoad({ ...holding, mayGrowFrom: 190, wasRecentFrom: 150 }, coverage, OPTIMIZED, cause).kind;
    expect([plan("move"), plan("reload")]).toEqual(["keep", "replace"]);
    expect(planLoad(holding, coverage, OPTIMIZED, "reload")).toEqual({ kind: "keep" });
  });
});

describe("samples that may still arrive", () => {
  const plan = (cause: LoadCause, start: number, end: number, recent = 150) =>
    planLoad({ source: RAW, coverage, mayGrowFrom: 180, wasRecentFrom: recent }, { start, end }, RAW, cause);

  test("the end is asked for again, a reload goes further back", () => {
    expect(plan("follow", 120, 210)).toEqual({ kind: "extend", earlier: null, later: { start: 180, end: 210 } });
    expect(plan("reload", 120, 210)).toEqual({ kind: "extend", earlier: null, later: { start: 150, end: 210 } });
    expect(plan("reload", 120, 210, 90)).toEqual({ kind: "replace", window: { start: 120, end: 210 } });
  });

  test("a shorter window asks up to the end that is held, so that no hole is left", () => {
    expect(plan("move", 120, 190)).toEqual({ kind: "extend", earlier: null, later: { start: 180, end: 200 } });
    expect(plan("move", 120, 170)).toEqual({ kind: "keep" });
  });

  const MINUTE = 60_000;
  const HOUR = 60 * MINUTE;
  const NOW = 100 * HOUR;

  test("nothing is expected in a window that ended an hour ago", () => {
    expect(freshnessOf(NOW - HOUR, NOW, NOW - 5 * HOUR)).toEqual({
      mayGrowFrom: NOW - HOUR,
      wasRecentFrom: NOW - HOUR,
    });
  });

  test("a window that ended ten minutes ago is complete, but a reload asks again for it", () => {
    expect(freshnessOf(NOW - 10 * MINUTE, NOW + 110, NOW - 10 * MINUTE)).toEqual({
      mayGrowFrom: NOW - 10 * MINUTE,
      wasRecentFrom: NOW - HOUR,
    });
  });

  test("a minute before the newest sample is the latest that counts as complete", () => {
    expect(freshnessOf(NOW, NOW, NOW - 1000).mayGrowFrom).toBe(NOW - 1000 - MINUTE);
    expect(freshnessOf(NOW, NOW, NOW - 2 * HOUR)).toEqual({
      mayGrowFrom: NOW - 2 * HOUR - MINUTE,
      wasRecentFrom: NOW - 2 * HOUR,
    });
    expect(freshnessOf(NOW + HOUR, NOW, NOW + 1000).mayGrowFrom).toBe(NOW - MINUTE);
  });
});
