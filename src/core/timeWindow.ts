export type EpochMs = number;

export interface TimeWindow {
  readonly start: EpochMs;
  readonly end: EpochMs;
}

export const lengthOf = ({ start, end }: TimeWindow): number => end - start;

export const contains = (outer: TimeWindow, inner: TimeWindow): boolean =>
  outer.start <= inner.start && outer.end >= inner.end;

export const overlaps = (one: TimeWindow, other: TimeWindow): boolean =>
  one.start <= other.end && one.end >= other.start;
