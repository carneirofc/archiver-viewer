import { closestIndex, firstIndexAfter, heldIndexAt, type Sample, sampleAt, type Samples } from "../core/samples";
import type { EpochMs, TimeWindow } from "../core/timeWindow";

export interface SampleRows {
  readonly length: number;
  row(index: number): Sample;
}

const subtract = (sample: Sample, offset: number): Sample => {
  if (offset === 0 || sample.value === null) {
    return sample;
  }
  const difference = Number(sample.value) - offset;
  return { ...sample, value: Number.isFinite(difference) ? difference : String(difference) };
};

export function rowsWithin(samples: Samples, { start, end }: TimeWindow, offset: number): SampleRows {
  const first = Math.max(0, heldIndexAt(samples, start));
  const afterLast = firstIndexAfter(samples, end);
  const count = end < start ? 0 : Math.max(0, afterLast - first);
  if (count === 0) {
    return { length: 0, row: () => sampleAt(samples, -1) };
  }
  const leading = samples.times[first] > start ? 1 : 0;
  const trailing = samples.times[afterLast - 1] < end ? 1 : 0;
  return {
    length: leading + count + trailing,
    row: (index) => {
      if (index < leading) {
        return { ...subtract(sampleAt(samples, first), offset), time: start };
      }
      return index < leading + count
        ? subtract(sampleAt(samples, first + index - leading), offset)
        : { ...subtract(sampleAt(samples, afterLast - 1), offset), time: end };
    },
  };
}

export function valueClosestTo(samples: Samples, time: EpochMs): number | null {
  const index = closestIndex(samples, time);
  const value = index < 0 ? NaN : samples.values[index];
  return Number.isFinite(value) ? value : null;
}
