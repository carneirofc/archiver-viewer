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

export interface SampleDescription {
  readonly unit: string | undefined;
  readonly precision: number;
  /** The most elements that one sample came with, when there are several. Averages always come with five numbers. */
  readonly elements?: number | undefined;
}

export interface Samples extends SampleColumns {
  /** What a reply says about its samples. Samples that are cut or joined have none. */
  readonly description?: SampleDescription;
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
  kept: number,
  second: Column,
  from: number
): Column => {
  target.set(first.subarray(0, kept));
  target.set(second.subarray(from), kept);
  return target;
};

const isSameColumn = (one: Float64Array | Int32Array, other: Float64Array | Int32Array): boolean =>
  one.length === other.length && one.every((value, index) => Object.is(value, other[index]));

function specialsAfterJoin(first: Samples, kept: number, second: Samples, from: number): Map<number, SpecialValue> {
  const specials = new Map<number, SpecialValue>();
  for (const [index, special] of first.specials) {
    if (index < kept) {
      specials.set(index, special);
    }
  }
  for (const [index, special] of second.specials) {
    if (index >= from) {
      specials.set(kept + index - from, special);
    }
  }
  return specials;
}

const isSameTail = (held: Samples, kept: number, reply: Samples, from: number): boolean =>
  held.length - kept === reply.length - from &&
  isSameColumn(held.times.subarray(kept), reply.times.subarray(from)) &&
  isSameColumn(held.values.subarray(kept), reply.values.subarray(from)) &&
  isSameColumn(held.severities.subarray(kept), reply.severities.subarray(from)) &&
  isSameColumn(held.statuses.subarray(kept), reply.statuses.subarray(from)) &&
  [...reply.specials].every(([index, special]) => index < from || held.specials.get(kept + index - from) === special);

function joinAt(first: Samples, kept: number, second: Samples): Samples {
  if (kept === 0) {
    return second;
  }
  const from = firstIndexAfter(second, first.times[kept - 1]);
  if (isSameTail(first, kept, second, from)) {
    return first;
  }
  const length = kept + second.length - from;
  return makeSamples({
    times: joinColumn(new Float64Array(length), first.times, kept, second.times, from),
    values: joinColumn(new Float64Array(length), first.values, kept, second.values, from),
    severities: joinColumn(new Int32Array(length), first.severities, kept, second.severities, from),
    statuses: joinColumn(new Int32Array(length), first.statuses, kept, second.statuses, from),
    specials: specialsAfterJoin(first, kept, second, from),
  });
}

export const joinSamples = (earlier: Samples, later: Samples): Samples => joinAt(earlier, earlier.length, later);

export const replaceSamplesFrom = (held: Samples, time: EpochMs, reply: Samples): Samples =>
  reply.length === 0 ? held : joinAt(held, firstIndexFrom(held, time), reply);

export function samplesWithin(samples: Samples, { start, end }: TimeWindow): Samples {
  const held = heldIndexAt(samples, start);
  return sliceSamples(samples, Math.max(0, held), firstIndexAfter(samples, end));
}
