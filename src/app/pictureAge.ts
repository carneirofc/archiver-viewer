import type { Samples } from "../core/samples";
import { type EpochMs, lengthOf } from "../core/timeWindow";
import { UNIT_MILLISECONDS } from "../domain/periods";
import { formatRecent, formatStamp } from "../domain/timestamp";
import type { ClockState } from "./clockCheck";
import { silentVariables } from "./silence";
import { type Series, seriesOf, type ViewerState, viewOf } from "./state";
import { isBehind } from "./updates";

const { second: SECOND, minute: MINUTE, hour: HOUR, day: DAY } = UNIT_MILLISECONDS;
const RECENT = 10 * SECOND;
const FEW = 3;
const MANY = 20;
const LONGEST_ALLOWANCE = 5 * MINUTE;
const LONGEST_SEEN_ALLOWANCE = HOUR;
const LAST_SAMPLES = 4;
const STILL_NOW = 2 * MINUTE;

export interface Picture {
  readonly text: string;
  readonly warning: string | null;
  /** What may be all right, such as a PV that has had no new sample for long. */
  readonly note: string | null;
}

interface Answer {
  readonly until: EpochMs;
  readonly newestSample: EpochMs;
  readonly usualGap: number | null;
  readonly longestSeenGap: number;
  readonly averageLength: number;
}

function formatDuration(milliseconds: number, round = Math.floor): string {
  const units: readonly (readonly [number, string])[] = [
    [DAY, "d"],
    [HOUR, "h"],
    [MINUTE, "min"],
  ];
  const [length, name] = units.find(([unit]) => milliseconds >= unit) ?? [SECOND, "s"];
  return `${round(milliseconds / length)} ${name}`;
}

const formatAge = (age: number): string => (age < RECENT ? "less than 10 s ago" : `${formatDuration(age)} ago`);

function usualGapOf({ metadata }: Series): number | null {
  const rate = metadata?.computedEventRate ?? 0;
  return rate > 0 ? SECOND / rate : null;
}

function longestSeenGapOf({ times, length }: Samples): number {
  const last = times.slice(Math.max(0, length - LAST_SAMPLES), length);
  return Math.max(0, ...Array.from(last.subarray(1), (time, index) => time - last[index]));
}

function answersOf(state: ViewerState): readonly Answer[] {
  const { variables, window } = viewOf(state);
  return variables.flatMap(({ name, optimized, bins }) => {
    const series = seriesOf(state, name);
    const { held } = series;
    if (held === null) {
      return [];
    }
    const { times, length } = held.samples;
    return [
      {
        until: Math.min(window.end, held.coverage.end),
        newestSample: length === 0 ? -Infinity : times[length - 1],
        usualGap: usualGapOf(series),
        longestSeenGap: longestSeenGapOf(held.samples),
        averageLength: optimized ? lengthOf(window) / bins : 0,
      },
    ];
  });
}

const usuallyNextBy = ({ newestSample, usualGap, averageLength }: Answer): EpochMs =>
  newestSample + Math.max(Math.min(FEW * (usualGap ?? 0), LONGEST_ALLOWANCE), FEW * averageLength);

const nextBySeenGaps = ({ newestSample, longestSeenGap }: Answer): EpochMs =>
  newestSample + Math.min(2 * longestSeenGap, LONGEST_SEEN_ALLOWANCE);

const silenceOf = (usualGap: number): number => Math.max(MINUTE, MANY * usualGap);

const mayHaveMissedSamples = ({ until }: Answer, lastAnswer: EpochMs): boolean => lastAnswer - until > MINUTE;

function describeSilence(answers: readonly Answer[], now: EpochMs): readonly string[] {
  const lastAnswer = Math.max(...answers.map(({ until }) => until));
  const newest = Math.max(...answers.map(({ newestSample }) => newestSample));
  const isKnown = Number.isFinite(newest) && now - lastAnswer < STILL_NOW;
  if (!isKnown || answers.some((answer) => mayHaveMissedSamples(answer, lastAnswer))) {
    return [];
  }
  const knownUntil = Math.min(...answers.map(({ until }) => until));
  const expectedBy = Math.max(...answers.map(usuallyNextBy));
  const isSilent = answers.some((answer) => {
    const { newestSample, usualGap } = answer;
    const wasActive = usualGap !== null && newest - newestSample <= silenceOf(usualGap);
    return wasActive && knownUntil - Math.max(expectedBy, nextBySeenGaps(answer)) > silenceOf(usualGap);
  });
  return isSilent ? [`No new sample since ${formatRecent(newest, now)}`] : [];
}

/** The age is measured with the clock of the computer, so it is only told while the server agrees with that clock. */
export function describePicture(state: ViewerState, now: EpochMs, clocks: ClockState): Picture | null {
  const { variables } = viewOf(state);
  if (variables.length === 0) {
    return null;
  }
  const all = variables.map(({ name }) => seriesOf(state, name));
  const countOf = (isCounted: (series: Series) => boolean, text: string): readonly string[] => {
    const count = all.filter(isCounted).length;
    return count === 0 ? [] : [`${count} of ${all.length} PVs ${text}`];
  };
  const difference = clocks?.difference ?? 0;
  const problems = [
    ...(difference > 0
      ? [`The clocks of this computer and of the server differ by about ${formatDuration(difference, Math.round)}`]
      : []),
    ...countOf(({ status }) => status === "failed", "not loaded"),
    ...countOf((series) => series.status === "plotted" && isBehind(series), "not updated"),
  ];
  const answers = answersOf(state);
  const isLoading = all.some(({ status, updates }) => status === "loading" || updates === "loading");
  const silence = isLoading ? [] : describeSilence(answers, now);
  const until = Math.min(...answers.map((answer) => answer.until));
  const silent = silentVariables(viewOf(state), state.series, now).size;
  const age = clocks === null || difference > 0 ? "" : `, ${formatAge(now - until)}`;
  return {
    text: answers.length === 0 ? "" : `Data until ${formatStamp(until)}${age}`,
    warning: [...problems, ...silence].join(". ") || null,
    note: silent === 0 ? null : `${silent} of ${all.length} PVs without a new sample`,
  };
}
