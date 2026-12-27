import type { EpochMs, TimeWindow } from "../core/timeWindow";
import { type ChartLayout, layOut } from "./layout";
import { nearestSeries } from "./nearest";
import { limitsOf, type Scale } from "./scale";
import type { ChartScene, SeriesScene } from "./scene";

export interface Drawing {
  readonly scene: ChartScene;
  readonly layout: ChartLayout;
  readonly scales: readonly Scale[];
}

export interface ChartPoint {
  readonly time: EpochMs;
  readonly x: number;
  readonly y: number;
  readonly nearest: SeriesScene | null;
}

export function drawingOf(scene: ChartScene, width: number, height: number): Drawing {
  const layout = layOut(width, height, scene.axes.length, scene.separate);
  const scales = scene.axes.map((axis, index): Scale => ({
    ...limitsOf(axis, scene.window),
    logarithmic: axis.settings.logarithmic,
    top: layout.lanes[index].top,
    bottom: layout.lanes[index].bottom,
  }));
  return { scene, layout, scales };
}

export const pointOf = ({ scene, layout, scales }: Drawing, time: EpochMs, x: number, y: number): ChartPoint => ({
  time,
  x,
  y,
  nearest: nearestSeries(scene.axes, scales, layout, scene.window, time, y),
});

export const lengthOfPixels = ({ scene: { window }, layout }: Drawing, pixels: number): number =>
  (pixels / (layout.right - layout.left)) * (window.end - window.start);

export const shiftedWindow = ({ start, end }: TimeWindow, milliseconds: number): TimeWindow => ({
  start: start + milliseconds,
  end: end + milliseconds,
});
