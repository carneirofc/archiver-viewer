import { gapAt, heldIndexAt, type Samples } from "../core/samples";
import type { EpochMs, TimeWindow } from "../core/timeWindow";
import type { ChartLayout } from "./layout";
import { type Scale, yOf } from "./scale";
import type { AxisScene, SeriesScene } from "./scene";

export function drawnIndexAt(samples: Samples, time: EpochMs, window: TimeWindow): number {
  const index = heldIndexAt(samples, time);
  const isFirstInside = index < 0 && samples.length > 0 && samples.times[0] <= window.end;
  return isFirstInside ? 0 : index;
}

export const isAnswered = ({ answered }: SeriesScene, time: EpochMs): boolean =>
  time >= answered.start && time <= answered.end;

export const latestAnswer = ({ answered }: SeriesScene, { end }: TimeWindow): EpochMs => Math.min(end, answered.end);

export function valueAt(series: SeriesScene, time: EpochMs, window: TimeWindow): number | string | null {
  if (!isAnswered(series, time)) {
    return null;
  }
  const { samples, offset } = series;
  const index = drawnIndexAt(samples, time, window);
  if (index < 0 || gapAt(samples, time) !== null) {
    return null;
  }
  const value = samples.values[index];
  return Number.isNaN(value) ? (samples.specials.get(index) ?? null) : value - offset;
}

export function nearestSeries(
  axes: readonly AxisScene[],
  scales: readonly Scale[],
  layout: ChartLayout,
  window: TimeWindow,
  time: EpochMs,
  y: number
): SeriesScene | null {
  let nearest: SeriesScene | null = null;
  let shortest = Infinity;
  axes.forEach((axis, index) => {
    const lane = layout.lanes[index];
    const isOutside = layout.separate && (y < lane.laneTop || y > lane.bottom + 12);
    if (isOutside) {
      return;
    }
    for (const series of axis.series) {
      const value = valueAt(series, time, window);
      const drawnY = typeof value === "number" ? yOf(scales[index], value) : scales[index].bottom;
      const distance = Math.abs(drawnY - y);
      if (distance < shortest) {
        shortest = distance;
        nearest = series;
      }
    }
  });
  return nearest;
}
