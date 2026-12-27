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
  const { count, before, columns, lows, highs, lasts } = summary;
  let isDrawing = Number.isFinite(before);
  let heldY = isDrawing ? toY(before) : 0;
  if (isDrawing) {
    path.moveTo(from, heldY);
  }
  for (let index = 0; index < count; index++) {
    const x = columns[index] + 0.5;
    if (isDrawing) {
      path.lineTo(x, heldY);
    }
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
      if (bottom !== top) {
        path.lineTo(x, heldY);
      }
    }
  }
  if (isDrawing) {
    path.lineTo(to, heldY);
  }
}
