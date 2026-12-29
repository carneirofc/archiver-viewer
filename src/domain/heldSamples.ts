import {
  firstIndexAfter,
  joinSamples,
  NO_SAMPLES,
  replaceSamplesFrom,
  type SampleDescription,
  type Samples,
  samplesWithin,
  withoutRepeatsInGaps,
  sliceSamples,
} from "../core/samples";
import { type EpochMs, lengthOf, type TimeWindow } from "../core/timeWindow";
import { type Freshness, freshnessOf, type Holding, type LoadCause, type LoadPlan, type Source } from "./loadPlan";
import { UNIT_MILLISECONDS } from "./periods";
import { valueClosestTo } from "./variableSamples";

const MOST_HELD_SAMPLES = 500_000;
const MOST_HELD_OF_ALL = 10_000_000;
const MOST_WINDOWS_WHILE_FOLLOWING = 3;
/** Following keeps the archiver busy with one PV for a tenth of the time, as long as the PV stays recent enough. */
const REST_PER_REPLY = 10;
const LONGEST_REST_WITH_REPLY = 50 * UNIT_MILLISECONDS.second;
const LEAST_REST_PER_SLOW_REPLY = 2;

export interface HeldSamples extends Holding {
  readonly samples: Samples;
  /** The averages as they are drawn, when that is not as they are held. Raw samples have none. */
  readonly drawn: Samples | null;
  /** The newest average is drawn at the end of the answer, because its own time is later. */
  readonly endsWithAverage: boolean;
  /** The time that one average covers, or 0 for raw samples. */
  readonly averageLength: number;
  /** The time that the archiver took for the whole window. */
  readonly replyTime: number;
  readonly description: SampleDescription | undefined;
  readonly reference: EpochMs | null;
  readonly offset: number | null;
}

export interface WindowReply {
  readonly window: TimeWindow;
  readonly source: Source;
  readonly samples: Samples;
  readonly requestedAt: EpochMs;
  readonly replyTime?: number;
}

export interface MissingParts {
  readonly before: Samples;
  readonly after: Samples;
  readonly requestedAt: EpochMs;
}

const newestTime = ({ times, length }: Samples): EpochMs => (length === 0 ? -Infinity : times[length - 1]);

function knownSamples(held: HeldSamples | null, window: TimeWindow): Samples {
  const reachesWindow = held !== null && !held.source.optimized && held.coverage.end >= window.start;
  return reachesWindow ? samplesWithin(held.samples, window) : NO_SAMPLES;
}

/** The archiver divides the whole seconds of the window into bins of whole seconds. */
function averageLengthOf({ start, end }: TimeWindow, { optimized, bins }: Source): number {
  const { second } = UNIT_MILLISECONDS;
  const seconds = Math.floor(end / second) - Math.floor(start / second);
  return optimized ? Math.max(1, Math.floor(seconds / bins)) * second : 0;
}

/**
 * The archiver stamps an average in the middle of its bin. The newest bin goes on after the end of the answer, so its
 * average is from samples until that end. The reply can have raw samples instead, which must keep their times. Averages
 * are known by their exact distance from each other and from the start of the epoch.
 */
function withNewestAtEnd(samples: Samples, averageLength: number, end: EpochMs): Samples | null {
  const newest = firstIndexAfter(samples, end);
  if (averageLength === 0 || newest === samples.length) {
    return null;
  }
  const time = samples.times[newest];
  const begin = time - averageLength / 2;
  const isAverage = begin % averageLength === 0 && (newest === 0 || samples.times[newest - 1] === time - averageLength);
  if (!isAverage || begin > end) {
    return null;
  }
  const drawn = sliceSamples(samples, 0, newest + 1);
  const times = drawn.times.slice();
  times[newest] = end;
  return { ...drawn, times };
}

function drawnAverages(samples: Samples, newestAtEnd: Samples | null, averageLength: number): Samples | null {
  const averages = newestAtEnd ?? samples;
  const drawn = averageLength === 0 ? averages : withoutRepeatsInGaps(averages);
  return drawn === samples ? null : drawn;
}

export function replaceHeld(held: HeldSamples | null, reply: WindowReply): HeldSamples {
  const { window, source, requestedAt, replyTime = 0 } = reply;
  const samples = reply.samples.length === 0 ? knownSamples(held, window) : reply.samples;
  const start = source.optimized || samples.length === 0 ? window.start : Math.min(window.start, samples.times[0]);
  const end = Math.min(window.end, requestedAt);
  const averageLength = averageLengthOf(window, source);
  const newestAtEnd = withNewestAtEnd(samples, averageLength, end);
  return {
    ...freshnessOf(window.end, requestedAt, newestTime(samples)),
    source,
    coverage: { start, end },
    samples,
    drawn: drawnAverages(samples, newestAtEnd, averageLength),
    endsWithAverage: newestAtEnd !== null,
    averageLength,
    replyTime,
    description: reply.samples.description ?? held?.description,
    reference: null,
    offset: 0,
  };
}

function freshnessAfter(held: HeldSamples, later: TimeWindow, requestedAt: EpochMs, samples: Samples): Freshness {
  const { mayGrowFrom, wasRecentFrom } = freshnessOf(later.end, requestedAt, newestTime(samples));
  const repeatsAll = later.start <= held.wasRecentFrom;
  return { mayGrowFrom, wasRecentFrom: repeatsAll ? wasRecentFrom : Math.min(wasRecentFrom, held.wasRecentFrom) };
}

export function extendHeld(
  held: HeldSamples,
  { earlier, later }: Extract<LoadPlan, { kind: "extend" }>,
  { before, after, requestedAt }: MissingParts
): HeldSamples {
  const known = joinSamples(before, held.samples);
  const description = after.description ?? before.description ?? held.description;
  const start = earlier?.start ?? held.coverage.start;
  if (later === null) {
    return { ...held, coverage: { ...held.coverage, start }, samples: known, description };
  }
  const samples = replaceSamplesFrom(known, later.start, after);
  const coverage = { start, end: Math.min(later.end, requestedAt) };
  return { ...held, ...freshnessAfter(held, later, requestedAt, samples), coverage, samples, description };
}

/**
 * How long averages do for a window that follows the present. The archiver reads all samples of the window for them, so
 * that is longer after a slow reply. Until one more average fits, about a pixel is missing. Raw samples do not rest.
 */
function restOf({ averageLength, replyTime }: HeldSamples): number {
  const longest = Math.max(LONGEST_REST_WITH_REPLY - replyTime, LEAST_REST_PER_SLOW_REPLY * replyTime);
  return Math.min(averageLength, REST_PER_REPLY * replyTime, longest);
}

/** Whether averages do for a window of the same length that has moved on with the present. */
export function sufficeFor(held: HeldSamples, window: TimeWindow): boolean {
  const passed = window.end - held.coverage.end;
  return passed >= 0 && passed < restOf(held) && lengthOf(held.coverage) === lengthOf(window);
}

export const withoutDifference = (held: HeldSamples): HeldSamples => ({ ...held, reference: null, offset: 0 });

export const withDifference = (held: HeldSamples, reference: EpochMs, around: Samples): HeldSamples => ({
  ...held,
  reference,
  offset: valueClosestTo(around, reference),
});

/** The archiver stamps an average in the middle of its time, so the newest one can be after the end of the window. */
export function endOfRows({ averageLength, coverage, samples }: HeldSamples, { end }: TimeWindow): EpochMs {
  const answeredUntil = Math.min(end, coverage.end);
  const next = firstIndexAfter(samples, answeredUntil);
  if (averageLength === 0 || next === samples.length) {
    return answeredUntil;
  }
  const hasBegun = samples.times[next] - averageLength / 2 <= answeredUntil;
  return hasBegun ? samples.times[next] : answeredUntil;
}

function mostSamples({ coverage }: HeldSamples, window: TimeWindow, cause: LoadCause, variableCount: number): number {
  const isLong = lengthOf(coverage) > MOST_WINDOWS_WHILE_FOLLOWING * lengthOf(window);
  return cause === "follow" && isLong ? 0 : Math.min(MOST_HELD_SAMPLES, MOST_HELD_OF_ALL / variableCount);
}

export function withoutDistantSamples(
  held: HeldSamples,
  window: TimeWindow,
  cause: LoadCause,
  variableCount: number
): HeldSamples {
  if (held.samples.length <= mostSamples(held, window, cause, variableCount)) {
    return held;
  }
  const length = lengthOf(window);
  const kept = {
    start: Math.max(held.coverage.start, window.start - length),
    end: Math.min(held.coverage.end, window.end + length),
  };
  return {
    ...held,
    coverage: kept,
    mayGrowFrom: Math.min(held.mayGrowFrom, kept.end),
    wasRecentFrom: Math.min(held.wasRecentFrom, kept.end),
    samples: samplesWithin(held.samples, kept),
    drawn: held.drawn && samplesWithin(held.drawn, kept),
  };
}
