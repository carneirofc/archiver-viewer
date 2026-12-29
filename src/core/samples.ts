import { buildPyramid, type Pyramid } from "./pyramid";
import type { EpochMs, TimeWindow } from "./timeWindow";

export const MISSING_CODE = -1;

export type SpecialValue = string | null;

/** The archiver lost its connection to the PV, or did not archive it, at some time before a sample. */
export interface Loss {
  /** When the value before stopped being known, or null when nothing is known after the sample before. */
  readonly from: EpochMs | null;
  /** The archiver recorded the time of the loss. */
  readonly isRecorded: boolean;
}

export interface SampleColumns {
  readonly times: Float64Array;
  readonly values: Float64Array;
  readonly severities: Int32Array;
  readonly statuses: Int32Array;
  readonly specials: ReadonlyMap<number, SpecialValue>;
  /** The samples that are the first ones after a loss. */
  readonly losses?: ReadonlyMap<number, Loss> | undefined;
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

export interface Gap extends TimeWindow {
  readonly isRecorded: boolean;
}

/** The time before a sample in which nothing is known about the value. */
export function gapBefore({ times, losses }: SampleColumns, index: number): Gap | null {
  const loss = losses?.get(index);
  if (loss === undefined || index === 0) {
    return null;
  }
  const start = Math.max(times[index - 1], loss.from ?? -Infinity);
  const end = times[index];
  return start < end ? { start, end, isRecorded: loss.isRecorded } : null;
}

export function gapAt(samples: SampleColumns, time: EpochMs): Gap | null {
  const gap = gapBefore(samples, firstIndexAfter(samples, time));
  return gap !== null && time > gap.start ? gap : null;
}

const DROPPED = -1;

/** The archiver repeats an average for each bin without samples. In a gap, those would be drawn as if they were known. */
export function withoutRepeatsInGaps(samples: Samples): Samples {
  const { times, values, severities, statuses, specials, losses, length } = samples;
  const places = Int32Array.from({ length }, (_, index) => index);
  for (const [index, { from }] of losses ?? []) {
    if (from !== null) {
      places.fill(DROPPED, firstIndexFrom(samples, from), index);
    }
  }
  const kept = places.filter((place) => place !== DROPPED);
  if (kept.length === length) {
    return samples;
  }
  const moved = <Value>(marks: ReadonlyMap<number, Value> | undefined): Map<number, Value> => {
    const map = new Map<number, Value>();
    kept.forEach((from, to) => {
      const mark = marks?.get(from);
      if (mark !== undefined) {
        map.set(to, mark);
      }
    });
    return map;
  };
  return makeSamples({
    times: Float64Array.from(kept, (index) => times[index]),
    values: Float64Array.from(kept, (index) => values[index]),
    severities: severities.filter((_, index) => places[index] !== DROPPED),
    statuses: statuses.filter((_, index) => places[index] !== DROPPED),
    specials: moved(specials),
    losses: moved(losses),
  });
}

function slicedMap<Value>(marks: ReadonlyMap<number, Value> | undefined, from: number, to: number): Map<number, Value> {
  const sliced = new Map<number, Value>();
  for (const [index, mark] of marks ?? []) {
    if (index >= from && index < to) {
      sliced.set(index - from, mark);
    }
  }
  return sliced;
}

export function sliceSamples(samples: Samples, from: number, to: number): Samples {
  if (from <= 0 && to >= samples.length) {
    return samples;
  }
  return makeSamples({
    times: samples.times.slice(from, to),
    values: samples.values.slice(from, to),
    severities: samples.severities.slice(from, to),
    statuses: samples.statuses.slice(from, to),
    specials: slicedMap(samples.specials, from, to),
    losses: slicedMap(samples.losses, from, to),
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

function joinMaps<Value>(
  first: ReadonlyMap<number, Value> | undefined,
  kept: number,
  second: ReadonlyMap<number, Value> | undefined,
  from: number
): Map<number, Value> {
  const joined = slicedMap(first, 0, kept);
  for (const [index, mark] of second ?? []) {
    if (index >= from) {
      joined.set(kept + index - from, mark);
    }
  }
  return joined;
}

const isSameTail = (held: Samples, kept: number, reply: Samples, from: number): boolean =>
  held.length - kept === reply.length - from &&
  isSameColumn(held.times.subarray(kept), reply.times.subarray(from)) &&
  isSameColumn(held.values.subarray(kept), reply.values.subarray(from)) &&
  isSameColumn(held.severities.subarray(kept), reply.severities.subarray(from)) &&
  isSameColumn(held.statuses.subarray(kept), reply.statuses.subarray(from)) &&
  [...reply.specials].every(([index, special]) => index < from || held.specials.get(kept + index - from) === special) &&
  [...(reply.losses ?? [])].every(([index]) => index < from || held.losses?.has(kept + index - from));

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
    specials: joinMaps(first.specials, kept, second.specials, from),
    losses: joinMaps(first.losses, kept, second.losses, from),
  });
}

export const joinSamples = (earlier: Samples, later: Samples): Samples => joinAt(earlier, earlier.length, later);

export const replaceSamplesFrom = (held: Samples, time: EpochMs, reply: Samples): Samples =>
  reply.length === 0 ? held : joinAt(held, firstIndexFrom(held, time), reply);

export function samplesWithin(samples: Samples, { start, end }: TimeWindow): Samples {
  const held = heldIndexAt(samples, start);
  return sliceSamples(samples, Math.max(0, held), firstIndexAfter(samples, end));
}
