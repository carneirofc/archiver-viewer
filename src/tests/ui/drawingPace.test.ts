import { describe, expect, test } from "vitest";
import type { ChartScene, SeriesScene } from "../../chart/scene";
import { delayOfDrawing, type Progress } from "../../ui/plot/drawingPace";
import { axisOf, seriesOf } from "../chart/scene";
import { themeOf } from "../chart/theme";

const theme = themeOf();
const window = { start: 0, end: 60_000 };
const series = (count: number, change: Partial<SeriesScene> = {}): readonly SeriesScene[] =>
  Array.from({ length: count }, (_, index) =>
    seriesOf([[0, index]], { name: `PV${index}`, number: index + 1, ...change })
  );
const axis = axisOf(series(1));
const sceneOf = (all: readonly SeriesScene[], change: Partial<ChartScene> = {}): ChartScene => ({
  window,
  axes: [{ ...axis, series: all }],
  separate: true,
  reference: null,
  theme,
  ...change,
});

const LOADING: Progress = { isFollowing: false, isLoading: true };
const DONE: Progress = { isFollowing: false, isLoading: false };
const delay = (next: ChartScene, applied: ChartScene | null, sinceApplied: number, progress = LOADING): number =>
  delayOfDrawing(next, { applied, waited: 0, sinceApplied }, progress);

describe("while variables are loading", () => {
  test("samples that arrive are drawn at intervals", () => {
    expect(delay(sceneOf(series(3)), sceneOf(series(2)), 50)).toBe(150);
    expect(delay(sceneOf(series(3)), sceneOf(series(2)), 200)).toBeLessThanOrEqual(0);
  });

  test("the intervals are longer with hundreds of variables", () => {
    expect(delay(sceneOf(series(300)), sceneOf(series(299)), 0)).toBe(600);
  });

  test("the first drawing and the last one do not wait", () => {
    expect(delay(sceneOf(series(1)), null, Infinity)).toBe(0);
    expect(delay(sceneOf(series(3)), sceneOf(series(2)), 0, DONE)).toBe(0);
  });

  test.each<[string, ChartScene]>([
    ["another window", sceneOf(series(2), { window: { start: 1, end: 2 } })],
    ["another theme", sceneOf(series(2), { theme: { ...theme } })],
    ["shared axes", sceneOf(series(2), { separate: false })],
    ["another Diff Time", sceneOf(series(2), { reference: 5 })],
    ["a hidden variable", sceneOf(series(1))],
    ["another colour", sceneOf(series(2, { color: "#123456" }))],
    ["other limits", sceneOf(series(2), { axes: [{ ...axis, settings: { ...axis.settings }, series: series(2) }] })],
  ])("%s is drawn at once", (_change, next) => {
    expect(delay(next, sceneOf(series(2)), 0)).toBe(0);
  });
});

test("a round of auto scroll is drawn together", () => {
  const following = { isFollowing: true, isLoading: true };
  const pending = { applied: sceneOf(series(2)), waited: 80, sinceApplied: 5000 };
  expect(delayOfDrawing(sceneOf(series(2)), pending, following)).toBe(120);
});
