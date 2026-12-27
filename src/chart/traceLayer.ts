import { lengthOf } from "../core/timeWindow";
import { addCanvas, clearCanvas, sizedContext } from "./canvas";
import { type Drawing, shiftedWindow } from "./drawing";
import { paintTraces } from "./paint";
import { createTraceCache, type TraceCache } from "./traceCache";

const PANNED_WINDOWS = 3;

export interface TraceLayer {
  draw(drawing: Drawing): void;
  drawPanned(drawing: Drawing, offset: number): void;
  clear(): void;
}

export function createTraceLayer(host: HTMLElement): TraceLayer {
  const clip = host.ownerDocument.createElement("div");
  clip.className = "trace-clip";
  host.append(clip);
  const canvas = addCanvas(clip, "trace-layer");
  const traces = createTraceCache(() => new Path2D());
  const pannedTraces = createTraceCache(() => new Path2D());
  let pannedOffset: number | null = null;

  const paintWindows = (
    { scene, layout, scales }: Drawing,
    windows: number,
    offset: number,
    cache: TraceCache<Path2D>
  ): boolean => {
    const width = Math.round(layout.right - layout.left);
    const { start, end } = shiftedWindow(scene.window, offset);
    const margin = ((windows - 1) / 2) * (end - start);
    const context = sizedContext(canvas, width * windows, layout.floor);
    if (context === null) {
      return false;
    }
    context.clearRect(0, 0, width * windows, layout.floor);
    paintTraces(context, scene, scales, { start: start - margin, end: end + margin }, width * windows, cache);
    clip.style.cssText = `left:${layout.left}px;width:${width}px;height:${layout.floor}px`;
    canvas.style.left = `${(-width * (windows - 1)) / 2}px`;
    return true;
  };

  return {
    draw(drawing) {
      const { axes } = drawing.scene;
      traces.keepOnly(new Set(axes.flatMap(({ series }) => series.map(({ name }) => name))));
      pannedTraces.keepOnly(new Set());
      if (paintWindows(drawing, 1, 0, traces)) {
        pannedOffset = null;
      }
      canvas.style.transform = "";
    },
    drawPanned(drawing, offset) {
      const { scene, layout } = drawing;
      const length = lengthOf(scene.window);
      const isUncovered = pannedOffset === null || Math.abs(offset - pannedOffset) > length;
      if (isUncovered && paintWindows(drawing, PANNED_WINDOWS, offset, pannedTraces)) {
        pannedOffset = offset;
      }
      const pixels = ((offset - (pannedOffset ?? 0)) / length) * (layout.right - layout.left);
      canvas.style.transform = `translateX(${-pixels}px)`;
    },
    clear() {
      clearCanvas(canvas);
      pannedOffset = null;
    },
  };
}
