import type { ColumnSummary } from "../core/columnSummary";

export type PathSink = Pick<Path2D, "moveTo" | "lineTo">;

export interface Span {
  readonly from: number;
  readonly to: number;
}

export function traceSteps(
  summary: ColumnSummary,
  toY: (value: number) => number,
  { from, to }: Span,
  path: PathSink
): void {
  if (from >= to) {
    return;
  }
  const { count, before, columns, lows, highs, lasts, ends, end } = summary;
  let isDrawing = Number.isFinite(before);
  let heldY = isDrawing ? toY(before) : 0;
  let heldFrom = from;
  /** A value that is lost at once keeps the width of a point, so that it can be seen. */
  const endAt = (x: number, latest: number): number => Math.min(latest, Math.max(x, heldFrom + 1));
  if (isDrawing) {
    path.moveTo(from, heldY);
  }
  for (let index = 0; index < count; index++) {
    const x = columns[index] + 0.5;
    const isLost = !Number.isNaN(ends[index]);
    if (isDrawing) {
      path.lineTo(isLost ? endAt(ends[index], x) : x, heldY);
    }
    isDrawing &&= !isLost;
    const hasNumbers = Number.isFinite(highs[index]);
    const top = toY(highs[index]);
    const bottom = toY(lows[index]);
    if (hasNumbers && isDrawing) {
      path.lineTo(x, top);
    } else if (hasNumbers) {
      path.moveTo(x, top);
    }
    if (hasNumbers && bottom !== top) {
      path.lineTo(x, bottom);
    }
    const last = lasts[index];
    const isLonePoint = hasNumbers && !isDrawing && bottom === top && !Number.isFinite(last);
    if (isLonePoint) {
      path.lineTo(x + 1, top);
    }
    isDrawing = Number.isFinite(last);
    if (isDrawing) {
      heldY = toY(last);
      heldFrom = x;
      if (bottom !== top) {
        path.lineTo(x, heldY);
      }
    }
  }
  if (isDrawing) {
    path.lineTo(Number.isNaN(end) ? to : endAt(end, to), heldY);
  }
}
