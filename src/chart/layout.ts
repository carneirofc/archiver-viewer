import type { EpochMs, TimeWindow } from "../core/timeWindow";

export const AXIS_COLUMN = 68;
const LOWEST_LANE = 84;
const LANE_HEAD = 28;
const TIME_AXIS = 26;
const RIGHT_MARGIN = 34;
const LARGEST_AXIS_SHARE = 0.4;

export interface Lane {
  readonly laneTop: number;
  readonly top: number;
  readonly bottom: number;
  readonly labelRight: number | null;
}

export interface ChartLayout {
  readonly width: number;
  readonly height: number;
  readonly left: number;
  readonly right: number;
  readonly floor: number;
  readonly separate: boolean;
  readonly lanes: readonly Lane[];
}

export function layOut(width: number, height: number, axisCount: number, wantsSeparate: boolean): ChartLayout {
  const floor = Math.max(1, height - TIME_AXIS);
  const separate = wantsSeparate && floor / Math.max(1, axisCount) >= LOWEST_LANE;
  const mostColumns = Math.max(1, Math.floor((width * LARGEST_AXIS_SHARE) / AXIS_COLUMN));
  const columns = separate ? 1 : Math.min(Math.max(1, axisCount), mostColumns);
  const left = columns * AXIS_COLUMN + 10;
  const right = Math.max(left + 1, width - RIGHT_MARGIN);
  const lanes = Array.from({ length: axisCount }, (_, index): Lane => {
    const laneTop = separate ? Math.round((floor * index) / axisCount) : 0;
    const laneBottom = separate ? Math.round((floor * (index + 1)) / axisCount) : floor;
    const top = laneTop + LANE_HEAD + (separate ? 4 : LANE_HEAD);
    const column = separate ? 0 : index;
    return {
      laneTop,
      top,
      bottom: Math.max(top + 1, laneBottom - 12),
      labelRight: column < columns ? left - 8 - column * AXIS_COLUMN : null,
    };
  });
  return { width, height, left, right, floor, separate, lanes };
}

export const xOfTime = ({ left, right }: ChartLayout, { start, end }: TimeWindow, time: EpochMs): number =>
  left + ((time - start) / (end - start)) * (right - left);

export function timeOfX({ left, right }: ChartLayout, { start, end }: TimeWindow, x: number): EpochMs {
  const share = Math.min(1, Math.max(0, (x - left) / (right - left)));
  return start + share * (end - start);
}
