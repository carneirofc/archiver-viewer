import { contains, type EpochMs, overlaps, type TimeWindow } from "../core/timeWindow";
import { UNIT_MILLISECONDS } from "./periods";

const LONGEST_USUAL_DELAY = UNIT_MILLISECONDS.minute;
const LONGEST_DELAY = UNIT_MILLISECONDS.hour;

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

export function freshnessOf(end: EpochMs, requestedAt: EpochMs, newestSample: EpochMs): Freshness {
  const answeredUntil = Math.min(end, requestedAt);
  const isOver = end <= requestedAt - LONGEST_DELAY;
  return isOver
    ? { mayGrowFrom: end, wasRecentFrom: end }
    : {
        mayGrowFrom: Math.min(answeredUntil, newestSample) - LONGEST_USUAL_DELAY,
        wasRecentFrom: Math.min(requestedAt - LONGEST_DELAY, newestSample),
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
