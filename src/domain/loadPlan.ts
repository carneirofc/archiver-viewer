import { contains, type EpochMs, overlaps, type TimeWindow } from "../core/timeWindow";
import { UNIT_MILLISECONDS } from "./periods";

const { minute: MINUTE, hour: HOUR } = UNIT_MILLISECONDS;
const LONGEST_USUAL_DELAY = MINUTE;
const LONGEST_CLOCK_ERROR = 10 * MINUTE;
const LONGEST_DELAY = HOUR;

export interface Source {
  readonly optimized: boolean;
  readonly bins: number;
}

export interface Freshness {
  readonly mayGrowFrom: EpochMs;
  readonly wasRecentFrom: EpochMs;
}

export interface Holding extends Freshness {
  readonly source: Source;
  readonly coverage: TimeWindow;
}

export type LoadCause = "move" | "reload" | "follow";

export type LoadPlan =
  | { readonly kind: "keep" }
  | { readonly kind: "replace"; readonly window: TimeWindow }
  | {
      readonly kind: "extend";
      readonly earlier: TimeWindow | null;
      readonly later: TimeWindow | null;
    };

const wholeMinute = (time: EpochMs): EpochMs => Math.floor(time / MINUTE) * MINUTE;

export function freshnessOf(end: EpochMs, requestedAt: EpochMs, newestSample: EpochMs): Freshness {
  const mayGrow = end > requestedAt - LONGEST_CLOCK_ERROR;
  const wasRecent = end > requestedAt - LONGEST_DELAY;
  return {
    mayGrowFrom: mayGrow ? Math.min(end, requestedAt, newestSample) - LONGEST_USUAL_DELAY : end,
    wasRecentFrom: wasRecent ? Math.min(wholeMinute(requestedAt - LONGEST_DELAY), newestSample) : end,
  };
}

export function planLoad(holding: Holding | null, wanted: TimeWindow, source: Source, cause: LoadCause): LoadPlan {
  if (holding === null || holding.source.optimized !== source.optimized) {
    return { kind: "replace", window: wanted };
  }
  const { coverage, mayGrowFrom, wasRecentFrom } = holding;
  const finalUntil = Math.min(coverage.end, cause === "reload" ? wasRecentFrom : mayGrowFrom);
  if (source.optimized) {
    const isSame =
      holding.source.bins === source.bins &&
      coverage.start === wanted.start &&
      coverage.end === wanted.end &&
      (cause !== "reload" || finalUntil === wanted.end);
    return isSame ? { kind: "keep" } : { kind: "replace", window: wanted };
  }
  const final = { start: coverage.start, end: finalUntil };
  if (final.end < final.start || !overlaps(final, wanted)) {
    return { kind: "replace", window: wanted };
  }
  if (contains(final, wanted)) {
    return { kind: "keep" };
  }
  return {
    kind: "extend",
    earlier: wanted.start < final.start ? { start: wanted.start, end: final.start } : null,
    later: wanted.end > final.end ? { start: final.end, end: Math.max(wanted.end, coverage.end) } : null,
  };
}
