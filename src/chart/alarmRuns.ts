import { gapBefore, heldIndexAt, type SampleColumns } from "../core/samples";
import type { EpochMs, TimeWindow } from "../core/timeWindow";

export interface AlarmRun {
  readonly severity: number;
  readonly from: number;
  readonly to: number;
}

const NARROWEST = 2;
const MOST_SEVERE = 3;

function severityByColumn(
  samples: SampleColumns,
  { start, end }: TimeWindow,
  columnCount: number,
  answeredUntil: EpochMs
): Uint8Array {
  const { times, severities } = samples;
  const highest = new Uint8Array(columnCount);
  const columnsPerMillisecond = columnCount / (end - start);
  for (let index = Math.max(0, heldIndexAt(samples, start)); index < times.length && times[index] <= end; index++) {
    const severity = Math.min(severities[index], MOST_SEVERE);
    if (severity <= 0) {
      continue;
    }
    const next = gapBefore(samples, index + 1)?.start ?? times[index + 1];
    const until = Math.min(end, index + 1 < times.length ? next : answeredUntil);
    if (until < start) {
      continue;
    }
    const from = Math.min(columnCount - 1, Math.floor((Math.max(start, times[index]) - start) * columnsPerMillisecond));
    const to = Math.min(columnCount, Math.max(from + NARROWEST, Math.floor((until - start) * columnsPerMillisecond)));
    for (let column = from; column < to; column++) {
      highest[column] = Math.max(highest[column], severity);
    }
  }
  return highest;
}

export function alarmRuns(
  samples: SampleColumns,
  window: TimeWindow,
  columnCount: number,
  answeredUntil: EpochMs = window.end
): AlarmRun[] {
  const highest = severityByColumn(samples, window, columnCount, answeredUntil);
  const runs: AlarmRun[] = [];
  let from = 0;
  for (let column = 1; column <= columnCount; column++) {
    if (column < columnCount && highest[column] === highest[from]) {
      continue;
    }
    if (highest[from] > 0) {
      runs.push({ severity: highest[from], from, to: column });
    }
    from = column;
  }
  return runs;
}
