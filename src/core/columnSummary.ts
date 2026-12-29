import { type Extent, readExtent } from "./pyramid";
import { firstIndexFrom, gapBefore, type Samples } from "./samples";
import type { EpochMs, TimeWindow } from "./timeWindow";

export interface ColumnSummary {
  readonly count: number;
  readonly before: number;
  readonly columns: Uint32Array;
  readonly lows: Float64Array;
  readonly highs: Float64Array;
  readonly lasts: Float64Array;
  /** Where the line before a column ends because of a gap, counted in columns, or NaN. */
  readonly ends: Float64Array;
  /** Where the line after the last column ends because of a gap, or NaN. */
  readonly end: number;
}

function nextIndexFrom(times: Float64Array, time: EpochMs, from: number, to: number): number {
  let low = from;
  let high = from;
  for (let step = 1; high < to && times[high] < time; step *= 2) {
    low = high + 1;
    high += step;
  }
  high = Math.min(high, to);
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

function valueAtStart(samples: Samples, firstVisible: number, { start, end }: TimeWindow): number {
  const { times, values, length } = samples;
  if (firstVisible > 0) {
    const gap = gapBefore(samples, firstVisible);
    return gap !== null && gap.start <= start ? NaN : values[firstVisible - 1];
  }
  return length > 0 && times[0] <= end ? values[0] : NaN;
}

export function summarizeColumns(samples: Samples, { start, end }: TimeWindow, columnCount: number): ColumnSummary {
  const { times, values, pyramid } = samples;
  const millisecondsPerColumn = (end - start) / columnCount;
  const columns = new Uint32Array(columnCount);
  const lows = new Float64Array(columnCount);
  const highs = new Float64Array(columnCount);
  const lasts = new Float64Array(columnCount);
  const ends = new Float64Array(columnCount);
  const extent: Extent = { low: Infinity, high: -Infinity };
  const firstVisible = firstIndexFrom(samples, start);
  const before = valueAtStart(samples, firstVisible, { start, end });
  const startOf = (column: number): EpochMs => start + column * millisecondsPerColumn;
  const columnOf = (time: EpochMs): number => {
    const column = Math.floor((time - start) / millisecondsPerColumn);
    return Math.min(columnCount - 1, time >= startOf(column + 1) ? column + 1 : column);
  };
  const endBefore = (index: number): number => {
    const gap = gapBefore(samples, index);
    return gap === null || gap.start > end ? NaN : (gap.start - start) / millisecondsPerColumn;
  };
  let count = 0;
  let index = firstVisible;
  while (index < samples.length && times[index] <= end) {
    const column = columnOf(times[index]);
    const columnEnd = column === columnCount - 1 ? end + 1 : startOf(column + 1);
    const next = Math.max(index + 1, nextIndexFrom(times, columnEnd, index, samples.length));
    readExtent(pyramid, index, next, extent);
    const hasNumbers = extent.low <= extent.high;
    columns[count] = column;
    ends[count] = endBefore(index);
    lows[count] = hasNumbers ? extent.low : NaN;
    highs[count] = hasNumbers ? extent.high : NaN;
    lasts[count] = values[next - 1];
    count++;
    index = next;
  }
  return { count, before, columns, lows, highs, lasts, ends, end: endBefore(index) };
}
