import type { EpochMs, TimeWindow } from "../core/timeWindow";
import { drag, type Gesture, type GestureMode, IDLE, press } from "./gesture";
import { type ChartLayout, layOut, timeOfX, xOfTime } from "./layout";
import { nearestSeries } from "./nearest";
import { paintAxes, paintCursor, paintSelection, paintTraces } from "./paint";
import { limitsOf, type Scale } from "./scale";
import type { ChartScene, SeriesScene } from "./scene";
import { createTraceCache } from "./traceCache";

export interface ChartPoint {
  readonly time: EpochMs;
  readonly x: number;
  readonly y: number;
  readonly nearest: SeriesScene | null;
}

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

interface Drawing {
  readonly scene: ChartScene;
  readonly layout: ChartLayout;
  readonly scales: readonly Scale[];
}

type Cursor =
  | { readonly kind: "pointer"; readonly x: number; readonly y: number }
  | { readonly kind: "time"; readonly time: EpochMs };

const PANNED_WINDOWS = 3;

function followPixelRatio(view: Window, onChange: () => void): () => void {
  let stop = (): void => undefined;
  const follow = (): void => {
    const query = view.matchMedia(`(resolution: ${view.devicePixelRatio}dppx)`);
    const changed = (): void => {
      follow();
      onChange();
    };
    query.addEventListener("change", changed, { once: true });
    stop = () => query.removeEventListener("change", changed);
  };
  follow();
  return () => stop();
}

function addCanvas(parent: HTMLElement, className: string): HTMLCanvasElement {
  const canvas = parent.ownerDocument.createElement("canvas");
  canvas.className = className;
  canvas.setAttribute("aria-hidden", "true");
  parent.append(canvas);
  return canvas;
}

function sizedContext(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D | null {
  const ratio = window.devicePixelRatio || 1;
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  }
  const context = canvas.getContext("2d");
  context?.setTransform(ratio, 0, 0, ratio, 0, 0);
  return context;
}

export function createChart(host: HTMLElement, events: ChartEvents, options: ChartOptions): Chart {
  const axesLayer = addCanvas(host, "axes-layer");
  const traceClip = host.ownerDocument.createElement("div");
  traceClip.className = "trace-clip";
  host.append(traceClip);
  const traceLayer = addCanvas(traceClip, "trace-layer");
  const cursorLayer = addCanvas(host, "cursor-layer");
  const traces = createTraceCache(() => new Path2D());
  const panTraces = createTraceCache(() => new Path2D());

  let scene: ChartScene | null = null;
  let drawing: Drawing | null = null;
  let mode: GestureMode = "pan";
  let gesture: Gesture = IDLE;
  let activePointer: number | null = null;
  let cursor: Cursor | null = null;
  let frame = 0;
  let isStale = false;
  let hasFailed = false;
  let panLayerOffset: number | null = null;

  const lengthOfPixels = ({ scene: { window }, layout }: Drawing, pixels: number): number =>
    (pixels / (layout.right - layout.left)) * (window.end - window.start);

  const panOffset = (current: Drawing): number => {
    if (gesture.kind !== "panning") {
      return 0;
    }
    const wanted = lengthOfPixels(current, gesture.from - gesture.to);
    return Math.round(Math.min(wanted, Math.max(0, options.latestTime() - current.scene.window.end)));
  };

  const shiftedWindow = ({ start, end }: TimeWindow, milliseconds: number): TimeWindow => ({
    start: start + milliseconds,
    end: end + milliseconds,
  });

  const drawTraces = (current: Drawing, windows: number, offset: number): void => {
    const { layout, scales, scene: drawn } = current;
    const width = Math.round(layout.right - layout.left);
    const { start, end } = shiftedWindow(drawn.window, offset);
    const margin = ((windows - 1) / 2) * (end - start);
    const context = sizedContext(traceLayer, width * windows, layout.floor);
    if (context === null) {
      return;
    }
    context.clearRect(0, 0, width * windows, layout.floor);
    paintTraces(
      context,
      drawn,
      scales,
      { start: start - margin, end: end + margin },
      width * windows,
      windows === 1 ? traces : panTraces
    );
    traceClip.style.cssText = `left:${layout.left}px;width:${width}px;height:${layout.floor}px`;
    traceLayer.style.left = `${(-width * (windows - 1)) / 2}px`;
    panLayerOffset = windows > 1 ? offset : null;
  };

  const drawAxes = ({ scene: drawn, layout, scales }: Drawing, window: TimeWindow): void => {
    const context = sizedContext(axesLayer, layout.width, layout.height);
    if (context !== null) {
      paintAxes(context, { ...drawn, window }, layout, scales);
    }
  };

  const drawAll = (current: ChartScene): Drawing => {
    const layout = layOut(host.clientWidth, host.clientHeight, current.axes.length, current.separate);
    const scales = current.axes.map((axis, index): Scale => ({
      ...limitsOf(axis, current.window),
      logarithmic: axis.settings.logarithmic,
      top: layout.lanes[index].top,
      bottom: layout.lanes[index].bottom,
    }));
    const next = { scene: current, layout, scales };
    traces.keepOnly(new Set(current.axes.flatMap(({ series }) => series.map(({ name }) => name))));
    panTraces.keepOnly(new Set());
    drawAxes(next, current.window);
    drawTraces(next, 1, 0);
    traceLayer.style.transform = "";
    events.onLayout(layout, scales);
    return next;
  };

  const pointAt = (current: Drawing, x: number, y: number): ChartPoint => {
    const { layout, scales, scene: drawn } = current;
    const time = timeOfX(layout, drawn.window, x);
    return { time, x, y, nearest: nearestSeries(drawn.axes, scales, layout, drawn.window, time, y) };
  };

  const drawPan = (current: Drawing): void => {
    const offset = panOffset(current);
    const { layout, scene: drawn } = current;
    const isUncovered =
      panLayerOffset === null || Math.abs(offset - panLayerOffset) > drawn.window.end - drawn.window.start;
    if (isUncovered) {
      drawTraces(current, PANNED_WINDOWS, offset);
    }
    const pixels =
      ((offset - (panLayerOffset ?? 0)) / (drawn.window.end - drawn.window.start)) * (layout.right - layout.left);
    traceLayer.style.transform = `translateX(${-pixels}px)`;
    drawAxes(current, shiftedWindow(drawn.window, offset));
    events.onPanning(offset);
  };

  const drawCursor = (current: Drawing): void => {
    const { layout, scales, scene: drawn } = current;
    const context = sizedContext(cursorLayer, layout.width, layout.height);
    if (context === null) {
      return;
    }
    context.clearRect(0, 0, layout.width, layout.height);
    if (gesture.kind === "selecting") {
      paintSelection(context, drawn.theme, layout, gesture.from, gesture.to);
    }
    if (cursor === null || drawn.axes.length === 0 || gesture.kind === "panning") {
      events.onCursor(null);
      return;
    }
    const time = cursor.kind === "time" ? cursor.time : timeOfX(layout, drawn.window, cursor.x);
    if (time < drawn.window.start || time > drawn.window.end) {
      events.onCursor(null);
      return;
    }
    paintCursor(context, drawn, layout, scales, time, options.formatCursor(time, drawn.window));
    const x = xOfTime(layout, drawn.window, time);
    const y = cursor.kind === "pointer" ? cursor.y : layout.lanes[0].top;
    events.onCursor({ time, x, y, nearest: nearestSeries(drawn.axes, scales, layout, drawn.window, time, y) });
  };

  const drawFrame = (): void => {
    if (scene === null) {
      return;
    }
    if (isStale && gesture.kind !== "panning") {
      isStale = false;
      drawing = drawAll(scene);
    }
    if (drawing === null) {
      return;
    }
    if (gesture.kind === "panning") {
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
    activePointer = null;
    panLayerOffset = null;
    [axesLayer, traceLayer, cursorLayer].forEach((layer) => (layer.width = 0));
    if (gesture.kind === "panning") {
      events.onPanning(0);
    }
    gesture = IDLE;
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

  const positionOf = (event: PointerEvent): { x: number; y: number } => {
    const box = host.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || drawing === null || gesture.kind !== "idle") {
      return;
    }
    activePointer = event.pointerId;
    cursorLayer.setPointerCapture(event.pointerId);
    gesture = press(positionOf(event).x);
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (gesture.kind !== "idle" && event.pointerId !== activePointer) {
      return;
    }
    const { x, y } = positionOf(event);
    gesture = drag(gesture, x, mode);
    cursor = { kind: "pointer", x, y };
    schedule();
  };

  const finishPan = (current: Drawing): void => {
    const offset = panOffset(current);
    gesture = IDLE;
    redraw();
    events.onPanned(offset);
  };

  const cancel = (): void => {
    const isPanning = gesture.kind === "panning";
    gesture = IDLE;
    if (isPanning) {
      events.onPanning(0);
      redraw();
    } else {
      schedule();
    }
  };

  const finishSelection = ({ scene: { axes, window }, layout }: Drawing, from: number, to: number): void => {
    gesture = IDLE;
    schedule();
    const [start, end] = [Math.min(from, to), Math.max(from, to)].map((x) => Math.round(timeOfX(layout, window, x)));
    if (axes.length > 0) {
      events.onSelected({ start, end });
    }
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (drawing === null || event.pointerId !== activePointer) {
      return;
    }
    activePointer = null;
    if (gesture.kind === "panning") {
      finishPan(drawing);
    } else if (gesture.kind === "selecting") {
      finishSelection(drawing, gesture.from, gesture.to);
    } else if (gesture.kind === "pressed") {
      gesture = IDLE;
      const { x, y } = positionOf(event);
      events.onClicked(pointAt(drawing, x, y), event);
    }
  };

  const onPointerCancel = (event: PointerEvent): void => {
    if (event.pointerId === activePointer) {
      activePointer = null;
      cancel();
    }
  };

  const onPointerLeave = (): void => {
    if (gesture.kind === "idle") {
      cursor = null;
      schedule();
    }
  };

  cursorLayer.addEventListener("pointerdown", onPointerDown);
  cursorLayer.addEventListener("pointermove", onPointerMove);
  cursorLayer.addEventListener("pointerup", onPointerUp);
  cursorLayer.addEventListener("pointercancel", onPointerCancel);
  cursorLayer.addEventListener("pointerleave", onPointerLeave);
  const resizing = new ResizeObserver(redraw);
  resizing.observe(host);
  const stopFollowingRatio = followPixelRatio(window, redraw);

  return {
    update(next) {
      scene = next;
      redraw();
    },
    setMode(next) {
      mode = next;
      if (mode === "pan" && gesture.kind === "selecting") {
        cancel();
      }
    },
    nudge(pixels) {
      if (gesture.kind === "idle" && drawing !== null) {
        gesture = { kind: "panning", from: 0, to: 0 };
      }
      if (gesture.kind === "panning" && activePointer === null) {
        gesture = { ...gesture, to: gesture.to - pixels };
        schedule();
      }
    },
    finishNudge() {
      if (drawing !== null && gesture.kind === "panning" && activePointer === null) {
        finishPan(drawing);
      }
    },
    showCursor(time) {
      cursor = time === null ? null : { kind: "time", time };
      schedule();
    },
    destroy() {
      cancelAnimationFrame(frame);
      resizing.disconnect();
      stopFollowingRatio();
      host.replaceChildren();
    },
  };
}
