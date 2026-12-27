import type { EpochMs, TimeWindow } from "../core/timeWindow";
import { addCanvas, clearCanvas, followPixelRatio, sizedContext } from "./canvas";
import { type ChartPoint, type Drawing, drawingOf, lengthOfPixels, pointOf, shiftedWindow } from "./drawing";
import type { GestureMode } from "./gesture";
import { createGestures, pannedPixels, type Position } from "./gestures";
import { type ChartLayout, timeOfX, xOfTime } from "./layout";
import { paintAxes, paintCursor, paintSelection } from "./paint";
import type { Scale } from "./scale";
import type { ChartScene } from "./scene";
import { createTraceLayer } from "./traceLayer";

export interface ChartEvents {
  readonly onLayout: (layout: ChartLayout, scales: readonly Scale[]) => void;
  readonly onCursor: (point: ChartPoint | null) => void;
  readonly onPanning: (milliseconds: number) => void;
  readonly onPanned: (milliseconds: number) => void;
  readonly onSelected: (window: TimeWindow) => void;
  readonly onClicked: (point: ChartPoint, event: PointerEvent) => void;
  readonly onFailed: (error: unknown) => void;
  readonly onRecovered: () => void;
}

export interface Chart {
  update(scene: ChartScene): void;
  setMode(mode: GestureMode): void;
  nudge(pixels: number): void;
  finishNudge(): void;
  showCursor(time: EpochMs | null): void;
  destroy(): void;
}

export interface ChartOptions {
  readonly latestTime: () => EpochMs;
  readonly formatCursor: (time: EpochMs, window: TimeWindow) => string;
}

type Cursor = ({ readonly kind: "pointer" } & Position) | { readonly kind: "time"; readonly time: EpochMs };

function pointOfCursor(drawing: Drawing, cursor: Cursor): ChartPoint | null {
  const { layout, scene } = drawing;
  const time = cursor.kind === "time" ? cursor.time : timeOfX(layout, scene.window, cursor.x);
  if (scene.axes.length === 0 || time < scene.window.start || time > scene.window.end) {
    return null;
  }
  const y = cursor.kind === "pointer" ? cursor.y : layout.lanes[0].top;
  return pointOf(drawing, time, xOfTime(layout, scene.window, time), y);
}

export function createChart(host: HTMLElement, events: ChartEvents, options: ChartOptions): Chart {
  const axesLayer = addCanvas(host, "axes-layer");
  const traceLayer = createTraceLayer(host);
  const cursorLayer = addCanvas(host, "cursor-layer");

  let scene: ChartScene | null = null;
  let drawing: Drawing | null = null;
  let cursor: Cursor | null = null;
  let frame = 0;
  let isStale = false;
  let hasFailed = false;

  const drawAxes = ({ scene: drawn, layout, scales }: Drawing, window: TimeWindow): void => {
    const context = sizedContext(axesLayer, layout.width, layout.height);
    if (context !== null) {
      paintAxes(context, { ...drawn, window }, layout, scales);
    }
  };

  const drawAll = (current: ChartScene): Drawing => {
    const next = drawingOf(current, host.clientWidth, host.clientHeight);
    drawAxes(next, current.window);
    traceLayer.draw(next);
    events.onLayout(next.layout, next.scales);
    return next;
  };

  const panOffset = (current: Drawing, pixels: number): number => {
    const untilPresent = Math.max(0, options.latestTime() - current.scene.window.end);
    return Math.round(Math.min(lengthOfPixels(current, pixels), untilPresent));
  };

  const drawPan = (current: Drawing): void => {
    const offset = panOffset(current, pannedPixels(gestures.current()));
    traceLayer.drawPanned(current, offset);
    drawAxes(current, shiftedWindow(current.scene.window, offset));
    events.onPanning(offset);
  };

  const drawCursor = (current: Drawing): void => {
    const { layout, scales, scene: drawn } = current;
    const context = sizedContext(cursorLayer, layout.width, layout.height);
    if (context === null) {
      return;
    }
    context.clearRect(0, 0, layout.width, layout.height);
    const gesture = gestures.current();
    if (gesture.kind === "selecting") {
      paintSelection(context, drawn.theme, layout, gesture.from, gesture.to);
    }
    const point = cursor === null || gesture.kind === "panning" ? null : pointOfCursor(current, cursor);
    if (point !== null) {
      paintCursor(context, drawn, layout, scales, point.time, options.formatCursor(point.time, drawn.window));
    }
    events.onCursor(point);
  };

  const drawFrame = (): void => {
    const isPanning = gestures.current().kind === "panning";
    if (scene === null) {
      return;
    }
    if (isStale && !isPanning) {
      isStale = false;
      drawing = drawAll(scene);
    }
    if (drawing === null) {
      return;
    }
    if (isPanning) {
      drawPan(drawing);
    }
    drawCursor(drawing);
    if (hasFailed) {
      hasFailed = false;
      events.onRecovered();
    }
  };

  const discardDrawing = (): void => {
    drawing = null;
    traceLayer.clear();
    [axesLayer, cursorLayer].forEach(clearCanvas);
    if (gestures.current().kind === "panning") {
      events.onPanning(0);
    }
    gestures.forget();
    events.onCursor(null);
  };

  const paint = (): void => {
    frame = 0;
    try {
      drawFrame();
    } catch (error) {
      discardDrawing();
      if (!hasFailed) {
        hasFailed = true;
        events.onFailed(error);
      }
    }
  };

  const schedule = (): void => {
    frame ||= requestAnimationFrame(paint);
  };

  const redraw = (): void => {
    isStale = true;
    schedule();
  };

  const placeCursor = (next: Cursor | null): void => {
    cursor = next;
    schedule();
  };

  const gestures = createGestures(host, cursorLayer, {
    isReady: () => drawing !== null,
    onMoved: (position) => placeCursor({ kind: "pointer", ...position }),
    onLeft: () => placeCursor(null),
    onNudged: schedule,
    onPanned(pixels) {
      if (drawing !== null) {
        redraw();
        events.onPanned(panOffset(drawing, pixels));
      }
    },
    onPanCancelled() {
      events.onPanning(0);
      redraw();
    },
    onSelected(from, to) {
      schedule();
      if (drawing !== null && drawing.scene.axes.length > 0) {
        const { layout, scene: drawn } = drawing;
        const [start, end] = [from, to].map((x) => Math.round(timeOfX(layout, drawn.window, x)));
        events.onSelected({ start, end });
      }
    },
    onSelectionCancelled: schedule,
    onClicked({ x, y }, event) {
      if (drawing !== null) {
        events.onClicked(pointOf(drawing, timeOfX(drawing.layout, drawing.scene.window, x), x, y), event);
      }
    },
  });

  const resizing = new ResizeObserver(redraw);
  resizing.observe(host);
  const stopFollowingRatio = followPixelRatio(window, redraw);

  return {
    update(next) {
      scene = next;
      redraw();
    },
    setMode: (mode) => gestures.setMode(mode),
    nudge: (pixels) => gestures.nudge(pixels),
    finishNudge: () => gestures.finishNudge(),
    showCursor: (time) => placeCursor(time === null ? null : { kind: "time", time }),
    destroy() {
      cancelAnimationFrame(frame);
      resizing.disconnect();
      stopFollowingRatio();
      host.replaceChildren();
    },
  };
}
