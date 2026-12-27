import { summarizeColumns } from "../core/columnSummary";
import type { Samples } from "../core/samples";
import type { TimeWindow } from "../core/timeWindow";
import { type AlarmRun, alarmRuns } from "./alarmRuns";
import { type Scale, yOf } from "./scale";
import type { SeriesScene } from "./scene";
import { type PathSink, traceSteps } from "./tracePath";

export interface Trace<Path> {
  readonly path: Path;
  readonly alarms: readonly AlarmRun[];
}

interface CachedTrace<Path> extends Trace<Path> {
  readonly samples: Samples;
  readonly offset: number;
  readonly window: TimeWindow;
  readonly width: number;
  readonly scale: Scale;
}

export interface TraceCache<Path> {
  traceOf(series: SeriesScene, scale: Scale, window: TimeWindow, width: number): Trace<Path>;
  keepOnly(names: ReadonlySet<string>): void;
}

const isSameScale = (one: Scale, other: Scale): boolean =>
  one.low === other.low &&
  one.high === other.high &&
  one.logarithmic === other.logarithmic &&
  one.top === other.top &&
  one.bottom === other.bottom;

export function createTraceCache<Path extends PathSink>(newPath: () => Path): TraceCache<Path> {
  const cached = new Map<string, CachedTrace<Path>>();

  return {
    traceOf({ name, samples, offset }, scale, window, width) {
      const held = cached.get(name);
      const isCurrent =
        held !== undefined &&
        held.samples === samples &&
        held.offset === offset &&
        held.width === width &&
        held.window.start === window.start &&
        held.window.end === window.end &&
        isSameScale(held.scale, scale);
      if (isCurrent) {
        return held;
      }
      const path = newPath();
      traceSteps(summarizeColumns(samples, window, width), (value) => yOf(scale, value - offset), width, path);
      const alarms = alarmRuns(samples, window, width);
      const trace = { samples, offset, window, width, scale, path, alarms };
      cached.set(name, trace);
      return trace;
    },
    keepOnly(names) {
      for (const name of cached.keys()) {
        if (!names.has(name)) {
          cached.delete(name);
        }
      }
    },
  };
}
