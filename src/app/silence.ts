import type { Samples } from "../core/samples";
import type { EpochMs, TimeWindow } from "../core/timeWindow";
import type { HeldSamples } from "../domain/heldSamples";
import { UNIT_MILLISECONDS } from "../domain/periods";
import type { Variable, VariableMetadata } from "../domain/variable";
import { type Series, seriesOf, type ViewerState } from "./state";

const { second: SECOND, minute: MINUTE } = UNIT_MILLISECONDS;

/*
 * These limits come from a simulation of a day of regular, random, bursty and rarely changing PVs. With them the note is
 * there for less than 2 % of the time for PVs that are archived without a fault, and it comes 2 minutes after the last
 * sample of a PV with one sample a second. The exceptions are PVs that are quiet for half a day, or without any scale.
 */
const LEAST_SILENCE = 2 * MINUTE;
const LONGEST_SEEN_TIMES = 5;
const ENOUGH_DISTANCES = 20;
const USUAL_TIMES = 20;
const USUAL_TIMES_WITHOUT_DISTANCES = 100;
/** The archiver counts the samples of one minute, once, and the value of a PV that never changes is one of them. */
const RATE_OF_CHANGING_PV = 2.5 / 60;
const MOST_LOOKED_AT = 10_000;
const STILL_NOW = 2 * MINUTE;

interface Activity {
  readonly newest: EpochMs;
  readonly distances: number;
  readonly longest: number;
}

const activities = new WeakMap<Samples, Activity>();

/** The archiver repeats an average for each bin without samples, so only a change shows that there was a sample. */
function measureActivity(samples: Samples, averageLength: number): Activity {
  const { times, values, specials, losses, length } = samples;
  const isRepeated = (index: number): boolean =>
    averageLength > 0 && Object.is(values[index], values[index - 1]) && specials.get(index) === specials.get(index - 1);
  const first = Math.max(0, length - MOST_LOOKED_AT);
  let newest = length === 0 ? -Infinity : times[first];
  let distances = 0;
  let longest = 0;
  for (let index = first + 1; index < length; index++) {
    if (isRepeated(index)) {
      continue;
    }
    if (losses?.has(index) !== true) {
      longest = Math.max(longest, times[index] - newest);
      distances++;
    }
    newest = times[index];
  }
  return { newest: newest + averageLength / 2, distances, longest };
}

function activityOf({ samples, averageLength }: HeldSamples): Activity {
  const known = activities.get(samples) ?? measureActivity(samples, averageLength);
  activities.set(samples, known);
  return known;
}

function longestUsualSilence({ distances, longest }: Activity, metadata: VariableMetadata | null): number {
  const rate = metadata?.computedEventRate ?? NaN;
  const isRateKnown = rate > 0;
  const usual = Math.max(isRateKnown ? SECOND / rate : 0, (metadata?.samplingPeriod || 0) * SECOND);
  const seen = Math.max(LEAST_SILENCE, LONGEST_SEEN_TIMES * longest);
  if (distances >= ENOUGH_DISTANCES) {
    return Math.max(seen, USUAL_TIMES * usual);
  }
  return rate > RATE_OF_CHANGING_PV ? Math.max(seen, USUAL_TIMES_WITHOUT_DISTANCES * usual) : Infinity;
}

/**
 * The PVs without a new sample for far longer than usual, although the archiver has newer samples of other PVs, and
 * the time of their last sample. That is all there is to say: a PV may just not have changed.
 */
export function silentVariables(
  { variables, window }: { readonly variables: readonly Variable[]; readonly window: TimeWindow },
  series: ViewerState["series"],
  now: EpochMs
): ReadonlyMap<string, EpochMs> {
  const answers = variables.flatMap(({ name }) => {
    const { held, metadata, updates }: Series = seriesOf({ series }, name);
    if (held === null) {
      return [];
    }
    const until = Math.min(window.end, held.coverage.end);
    return [{ name, until, metadata, activity: activityOf(held), isCurrent: updates === "current" }];
  });
  const newestOfAll = Math.max(...answers.map(({ activity }) => activity.newest));
  return new Map(
    answers.flatMap(({ name, until, metadata, activity, isCurrent }) => {
      const silence = Math.min(until, newestOfAll) - activity.newest;
      const isSilent = isCurrent && now - until < STILL_NOW && silence > longestUsualSilence(activity, metadata);
      return isSilent && Number.isFinite(activity.newest) ? [[name, activity.newest] as const] : [];
    })
  );
}
