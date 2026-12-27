import { buildPyramid, type Pyramid } from "./pyramid";
import type { EpochMs, TimeWindow } from "./timeWindow";

export const MISSING_CODE = -1;

export type SpecialValue = string | null;

export interface SampleColumns {
  readonly times: Float64Array;
  readonly values: Float64Array;
  readonly severities: Int32Array;
  readonly statuses: Int32Array;
  readonly specials: ReadonlyMap<number, SpecialValue>;
}

export interface Samples extends SampleColumns {
  readonly length: number;
  readonly pyramid: Pyramid;
}

export interface Sample {
  readonly time: EpochMs;
  readonly value: number | SpecialValue;
  readonly severity: number;
  readonly status: number;
}

export const makeSamples = (columns: SampleColumns): Samples => ({
  ...columns,
  length: columns.times.length,
  pyramid: buildPyramid(columns.values),
});

export const NO_SAMPLES: Samples = makeSamples({
  times: new Float64Array(0),
  values: new Float64Array(0),
  severities: new Int32Array(0),
  statuses: new Int32Array(0),
  specials: new Map(),
});

export function firstIndexFrom({ times }: SampleColumns, time: EpochMs): number {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (times[middle] < time) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

export function firstIndexAfter({ times }: SampleColumns, time: EpochMs): number {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (times[middle] <= time) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

export const heldIndexAt = (samples: SampleColumns, time: EpochMs): number => firstIndexAfter(samples, time) - 1;

export function closestIndex(samples: SampleColumns, time: EpochMs): number {
  const after = firstIndexFrom(samples, time);
  if (after === 0) {
    return samples.times.length > 0 ? 0 : -1;
  }
  if (after === samples.times.length) {
    return after - 1;
  }
  return samples.times[after] - time < time - samples.times[after - 1] ? after : after - 1;
}

export function sampleAt(samples: SampleColumns, index: number): Sample {
  const special = samples.specials.get(index);
  return {
    time: samples.times[index],
    value: special === undefined ? samples.values[index] : special,
    severity: samples.severities[index],
    status: samples.statuses[index],
  };
}

export function sliceSamples(samples: Samples, from: number, to: number): Samples {
  if (from <= 0 && to >= samples.length) {
    return samples;
  }
  const specials = new Map<number, SpecialValue>();
  for (const [index, special] of samples.specials) {
    if (index >= from && index < to) {
      specials.set(index - from, special);
    }
  }
  return makeSamples({
    times: samples.times.slice(from, to),
    values: samples.values.slice(from, to),
    severities: samples.severities.slice(from, to),
    statuses: samples.statuses.slice(from, to),
    specials,
  });
}

const joinColumn = <Column extends Float64Array | Int32Array>(
  target: Column,
  first: Column,
  second: Column
): Column => {
  target.set(first);
  target.set(second, first.length);
  return target;
};

export function joinSamples(earlier: Samples, later: Samples): Samples {
  if (earlier.length === 0) {
    return later;
  }
  const fresh = sliceSamples(later, firstIndexAfter(later, earlier.times[earlier.length - 1]), later.length);
  if (fresh.length === 0) {
    return earlier;
  }
  const length = earlier.length + fresh.length;
  const specials = new Map(earlier.specials);
  for (const [index, special] of fresh.specials) {
    specials.set(earlier.length + index, special);
  }
  return makeSamples({
    times: joinColumn(new Float64Array(length), earlier.times, fresh.times),
    values: joinColumn(new Float64Array(length), earlier.values, fresh.values),
    severities: joinColumn(new Int32Array(length), earlier.severities, fresh.severities),
    statuses: joinColumn(new Int32Array(length), earlier.statuses, fresh.statuses),
    specials,
  });
}

export function samplesWithin(samples: Samples, { start, end }: TimeWindow): Samples {
  const held = heldIndexAt(samples, start);
  return sliceSamples(samples, Math.max(0, held), firstIndexAfter(samples, end));
}
