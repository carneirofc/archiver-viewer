import { heldIndexAt } from "../core/samples";
import { type EpochMs, lengthOf } from "../core/timeWindow";
import { UNIT_MILLISECONDS } from "../domain/periods";
import { formatRecent, formatStamp } from "../domain/timestamp";
import type { Variable } from "../domain/variable";
import { type Series, seriesOf, type ViewerState, viewOf } from "./state";
import { isBehind } from "./updates";

const { second: SECOND, minute: MINUTE, hour: HOUR, day: DAY } = UNIT_MILLISECONDS;
const RECENT = 10 * SECOND;
const USUAL_GAPS = 20;
const AVERAGES = 3;

export interface Picture {
  readonly text: string;
  readonly warning: string | null;
}

interface Answer {
  readonly until: EpochMs;
  readonly newestSample: EpochMs;
  readonly longestGap: number | null;
}

function formatAge(milliseconds: number): string {
  const age = Math.max(0, milliseconds);
  if (age < RECENT) {
    return "less than 10 s ago";
  }
  const units: readonly (readonly [number, string])[] = [
    [DAY, "d"],
    [HOUR, "h"],
    [MINUTE, "min"],
  ];
  const [length, name] = units.find(([unit]) => age >= unit) ?? [SECOND, "s"];
  return `${Math.floor(age / length)} ${name} ago`;
}

function longestGapOf({ optimized, bins }: Variable, { metadata }: Series, period: number): number | null {
  const rate = metadata?.computedEventRate ?? 0;
  const averaged = optimized ? (AVERAGES * period) / bins : 0;
  return rate > 0 ? Math.max(MINUTE, (USUAL_GAPS * SECOND) / rate, averaged) : null;
}

function answersOf(state: ViewerState): readonly Answer[] {
  const { variables, window } = viewOf(state);
  return variables.flatMap((variable) => {
    const series = seriesOf(state, variable.name);
    const { held } = series;
    if (held === null) {
      return [];
    }
    const until = Math.min(window.end, held.coverage.end);
    const newest = heldIndexAt(held.samples, until);
    return [
      {
        until,
        newestSample: newest < 0 ? -Infinity : held.samples.times[newest],
        longestGap: longestGapOf(variable, series, lengthOf(window)),
      },
    ];
  });
}

function describeSilence(answers: readonly Answer[], now: EpochMs): string | null {
  const watched = answers.filter(({ longestGap }) => longestGap !== null);
  const isSilent = ({ until, newestSample, longestGap }: Answer): boolean =>
    until - newestSample > (longestGap ?? MINUTE);
  const isRecent = answers.some(({ until }) => now - until < HOUR);
  if (!isRecent || watched.length === 0 || !answers.every(isSilent)) {
    return null;
  }
  const newest = Math.max(...answers.map(({ newestSample }) => newestSample));
  return Number.isFinite(newest) ? `No PV has a new sample since ${formatRecent(newest, now)}` : null;
}

export function describePicture(state: ViewerState, now: EpochMs): Picture | null {
  const { variables } = viewOf(state);
  if (variables.length === 0) {
    return null;
  }
  const all = variables.map(({ name }) => seriesOf(state, name));
  const countOf = (isCounted: (series: Series) => boolean, text: string): readonly string[] => {
    const count = all.filter(isCounted).length;
    return count === 0 ? [] : [`${count} of ${all.length} PVs ${text}`];
  };
  const problems = [...countOf(({ status }) => status === "failed", "not loaded"), ...countOf(isBehind, "not updated")];
  const answers = answersOf(state);
  const until = Math.min(...answers.map((answer) => answer.until));
  return {
    text: answers.length === 0 ? "" : `Data until ${formatStamp(until)}, ${formatAge(now - until)}`,
    warning: problems.length > 0 ? problems.join(", ") : describeSilence(answers, now),
  };
}
