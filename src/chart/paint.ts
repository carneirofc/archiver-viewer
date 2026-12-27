import type { EpochMs, TimeWindow } from "../core/timeWindow";
import type { AlarmRun } from "./alarmRuns";
import { inkOn } from "./color";
import { type ChartLayout, xOfTime } from "./layout";
import { latestAnswer, valueAt } from "./nearest";
import { type Scale, yOf } from "./scale";
import type { ChartScene, ChartTheme, SeriesScene } from "./scene";
import { timeTicks, valueTicks } from "./ticks";
import type { TraceCache } from "./traceCache";

const LINE_WIDTH = 1.75;
const TAG_WIDTH = 20;
const WIDE_TAG_WIDTH = 26;
const DIGITS_IN_TAG = 2;
const TAG_SPACING = 18;
const CORNER = 4;
const ALARM_HEIGHTS = [0, 3, 7, 7];
const DASHES: readonly (readonly number[])[] = [[], [7, 4], [2, 3]];
const COLORS_BEFORE_DASHES = 24;
const MOST_OUTLINED_POINTS = 24;

type Context = CanvasRenderingContext2D;

function fillRounded(context: Context, color: string, x: number, y: number, width: number, height: number) {
  context.fillStyle = color;
  context.beginPath();
  context.roundRect(x, y, width, height, CORNER);
  context.fill();
}

const crisp = (position: number): number => Math.round(position) + 0.5;

export const dashOf = (number: number): readonly number[] =>
  DASHES[Math.floor((number - 1) / COLORS_BEFORE_DASHES) % DASHES.length];

function strokeLine(context: Context, color: string, from: readonly [number, number], to: readonly [number, number]) {
  context.strokeStyle = color;
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(crisp(from[0]), crisp(from[1]));
  context.lineTo(crisp(to[0]), crisp(to[1]));
  context.stroke();
}

function writeText(context: Context, text: string, x: number, y: number, align: CanvasTextAlign, color: string) {
  context.fillStyle = color;
  context.textAlign = align;
  context.textBaseline = "middle";
  context.fillText(text, x, y);
}

const tagWidthOf = (number: number): number => (String(number).length > DIGITS_IN_TAG ? WIDE_TAG_WIDTH : TAG_WIDTH);

function paintTag(context: Context, theme: ChartTheme, { number, color }: SeriesScene, x: number, y: number) {
  const text = String(number);
  const width = tagWidthOf(number);
  fillRounded(context, color, x, y - 8, width, 16);
  context.font = theme.strongFont;
  writeText(context, text, x + width / 2, y + 0.5, "center", inkOn(color, theme.plot, theme.ink));
}

interface Label {
  readonly text: string;
  readonly background: string;
  readonly color: string;
  readonly border: string;
}

function paintLabel(context: Context, theme: ChartTheme, layout: ChartLayout, label: Label, x: number) {
  context.font = theme.font;
  const width = Math.ceil(context.measureText(label.text).width) + 12;
  const left = Math.max(2, Math.min(layout.width - width - 2, x - width / 2));
  const top = layout.floor + 4;
  fillRounded(context, label.border, left, top, width, 20);
  fillRounded(context, label.background, left + 1, top + 1, width - 2, 18);
  writeText(context, label.text, left + 6, top + 10.5, "left", label.color);
}

function paintValueAxis(
  context: Context,
  scene: ChartScene,
  layout: ChartLayout,
  scales: readonly Scale[],
  index: number
) {
  const { theme, axes } = scene;
  const axis = axes[index];
  const { labelRight, laneTop, top } = layout.lanes[index];
  if (labelRight === null) {
    return;
  }
  for (const { value, text } of valueTicks(scales[index], axis.precision)) {
    const y = yOf(scales[index], value);
    if (layout.separate || index === 0) {
      strokeLine(context, theme.line, [layout.left, y], [layout.right, y]);
    }
    context.font = theme.font;
    writeText(context, text, labelRight, y, "right", theme.quietInk);
  }
  if (!layout.separate) {
    let right = labelRight;
    for (const series of axis.series.slice(0, 2)) {
      const left = right - tagWidthOf(series.number);
      paintTag(context, theme, series, left, top - 18);
      right = left - 2;
    }
  } else if (index > 0) {
    strokeLine(context, theme.divider, [0, laneTop], [layout.width, laneTop]);
  }
}

function fittingTags<Entry extends { readonly index: number; readonly y: number }>(
  entries: readonly Entry[],
  scales: readonly Scale[]
): readonly Entry[] {
  if (entries.length === 0) {
    return entries;
  }
  const { top, bottom } = scales[entries[0].index];
  const room = Math.floor((bottom - top) / TAG_SPACING) + 1;
  if (entries.length <= room) {
    return entries;
  }
  let previous = -Infinity;
  return entries.filter(({ y }) => {
    const isApart = y >= previous + TAG_SPACING;
    previous = isApart ? y : previous;
    return isApart;
  });
}

function paintEndTags(
  context: Context,
  { axes, theme, window }: ChartScene,
  layout: ChartLayout,
  scales: readonly Scale[]
) {
  const entries = axes.flatMap((axis, index) =>
    axis.series.flatMap((series) => {
      const value = series.isCurrent ? valueAt(series, latestAnswer(series, window), window) : null;
      const { top, bottom } = scales[index];
      return typeof value === "number"
        ? [{ series, index, bottom, y: Math.max(top, Math.min(bottom, yOf(scales[index], value))) }]
        : [];
    })
  );
  const groups = layout.separate ? axes.map((_, index) => entries.filter((entry) => entry.index === index)) : [entries];
  for (const all of groups) {
    all.sort((one, other) => one.y - other.y);
    const group = fittingTags(all, scales);
    let highest = -Infinity;
    for (const entry of group) {
      entry.y = Math.max(entry.y, highest);
      highest = entry.y + TAG_SPACING;
    }
    let lowest = Infinity;
    for (const entry of [...group].reverse()) {
      entry.y = Math.min(entry.y, entry.bottom, lowest);
      lowest = entry.y - TAG_SPACING;
      paintTag(context, theme, entry.series, layout.right + 6, entry.y);
    }
  }
}

export function paintAxes(context: Context, scene: ChartScene, layout: ChartLayout, scales: readonly Scale[]): void {
  const { theme, window, reference } = scene;
  context.clearRect(0, 0, layout.width, layout.height);
  const ticks = timeTicks(window, layout.right - layout.left);
  const gridLanes = layout.separate ? layout.lanes : layout.lanes.slice(0, 1);
  for (const { time } of ticks) {
    const x = xOfTime(layout, window, time);
    for (const { top, bottom } of gridLanes) {
      strokeLine(context, theme.line, [x, top], [x, bottom]);
    }
  }
  scene.axes.forEach((_, index) => paintValueAxis(context, scene, layout, scales, index));
  paintEndTags(context, scene, layout, scales);
  strokeLine(context, theme.edge, [0, layout.floor], [layout.width, layout.floor]);
  for (const { time, text, strong } of ticks) {
    const x = xOfTime(layout, window, time);
    strokeLine(context, theme.edge, [x, layout.floor], [x, layout.floor + 5]);
    context.font = strong ? theme.strongFont : theme.font;
    writeText(context, text, x, layout.floor + 15, "center", strong ? theme.ink : theme.quietInk);
  }
  const showsReference = reference !== null && reference >= window.start && reference <= window.end;
  if (showsReference) {
    const x = xOfTime(layout, window, reference);
    context.setLineDash([4, 4]);
    strokeLine(context, theme.quietInk, [x, 0], [x, layout.floor]);
    context.setLineDash([]);
    paintLabel(
      context,
      theme,
      layout,
      { text: "Diff Time", background: theme.plot, color: theme.ink, border: theme.edge },
      x
    );
  }
}

function paintAlarms(
  context: Pick<Context, "fillStyle" | "fillRect">,
  theme: ChartTheme,
  alarms: readonly AlarmRun[],
  scale: Scale
) {
  for (const { severity, from, to } of alarms) {
    context.fillStyle = theme.severities[severity];
    context.fillRect(from, scale.bottom + 10 - ALARM_HEIGHTS[severity], to - from, ALARM_HEIGHTS[severity]);
  }
}

export interface TraceContext<Path> extends Omit<Context, "stroke"> {
  stroke(path: Path): void;
}

export function paintTraces<Path>(
  context: TraceContext<Path>,
  { axes, theme }: Pick<ChartScene, "axes" | "theme">,
  scales: readonly Scale[],
  window: TimeWindow,
  width: number,
  cache: TraceCache<Path>
): void {
  axes.forEach(({ series }, index) => {
    const scale = scales[index];
    const traces = series.map((one) => ({ one, trace: cache.traceOf(one, scale, window, width) }));
    context.save();
    context.beginPath();
    context.rect(0, scale.top - 2, width, scale.bottom - scale.top + 4);
    context.clip();
    for (const { one, trace } of traces) {
      context.strokeStyle = one.color;
      context.lineWidth = LINE_WIDTH;
      context.lineJoin = "bevel";
      context.setLineDash([...dashOf(one.number)]);
      context.stroke(trace.path);
    }
    context.restore();
    for (const { trace } of traces) {
      paintAlarms(context, theme, trace.alarms, scale);
    }
  });
}

export function paintCursor(
  context: Context,
  { axes, theme, window }: ChartScene,
  layout: ChartLayout,
  scales: readonly Scale[],
  time: EpochMs,
  text: string
): void {
  const x = xOfTime(layout, window, time);
  context.fillStyle = theme.quietInk;
  context.fillRect(Math.round(x), 0, 1, layout.floor);
  axes.forEach(({ series }, index) => {
    const isCrowded = series.length > MOST_OUTLINED_POINTS;
    for (const one of series) {
      const value = valueAt(one, time, window);
      if (typeof value !== "number") {
        continue;
      }
      const y = yOf(scales[index], value);
      if (y < scales[index].top - 2 || y > scales[index].bottom + 2) {
        continue;
      }
      context.beginPath();
      context.arc(x, y, isCrowded ? 2 : 4, 0, 2 * Math.PI);
      context.fillStyle = one.color;
      context.fill();
      if (isCrowded) {
        continue;
      }
      context.lineWidth = 2;
      context.strokeStyle = theme.plot;
      context.stroke();
    }
  });
  paintLabel(context, theme, layout, { text, background: theme.ink, color: theme.plot, border: theme.ink }, x);
}

export function paintSelection(
  context: Context,
  theme: ChartTheme,
  layout: ChartLayout,
  from: number,
  to: number
): void {
  const inside = (x: number): number => Math.max(layout.left, Math.min(layout.right, x));
  const left = inside(Math.min(from, to));
  const right = inside(Math.max(from, to));
  context.fillStyle = theme.ink;
  context.globalAlpha = 0.16;
  context.fillRect(left, 0, right - left, layout.floor);
  context.globalAlpha = 1;
  context.fillRect(left, 0, 1, layout.floor);
  context.fillRect(right, 0, 1, layout.floor);
}
