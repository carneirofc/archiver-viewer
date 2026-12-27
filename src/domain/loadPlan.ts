import { contains, overlaps, type TimeWindow } from "../core/timeWindow";

export interface Source {
  readonly optimized: boolean;
  readonly bins: number;
}

export interface Holding {
  readonly source: Source;
  readonly coverage: TimeWindow;
}

export type LoadPlan =
  | { readonly kind: "keep" }
  | { readonly kind: "replace"; readonly window: TimeWindow }
  | {
      readonly kind: "extend";
      readonly earlier: TimeWindow | null;
      readonly later: TimeWindow | null;
    };

export function planLoad(holding: Holding | null, wanted: TimeWindow, source: Source): LoadPlan {
  if (holding === null || holding.source.optimized !== source.optimized) {
    return { kind: "replace", window: wanted };
  }
  const { coverage } = holding;
  if (source.optimized) {
    const isSame =
      holding.source.bins === source.bins && coverage.start === wanted.start && coverage.end === wanted.end;
    return isSame ? { kind: "keep" } : { kind: "replace", window: wanted };
  }
  if (contains(coverage, wanted)) {
    return { kind: "keep" };
  }
  if (!overlaps(coverage, wanted)) {
    return { kind: "replace", window: wanted };
  }
  return {
    kind: "extend",
    earlier: wanted.start < coverage.start ? { start: wanted.start, end: coverage.start } : null,
    later: wanted.end > coverage.end ? { start: coverage.end, end: wanted.end } : null,
  };
}
