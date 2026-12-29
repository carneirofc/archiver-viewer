import { readableOn } from "../chart/color";
import { drawnIndexAt, isAnswered, latestAnswer, valueAt } from "../chart/nearest";
import type { AxisScene, ChartScene, ChartTheme, SeriesScene } from "../chart/scene";
import { gapAt, MISSING_CODE, NO_SAMPLES } from "../core/samples";
import type { EpochMs, TimeWindow } from "../core/timeWindow";
import { displayPrecision, formatValue } from "../domain/format";
import { axisUnit } from "../domain/units";
import type { Variable } from "../domain/variable";
import { AUTOMATIC_AXIS } from "../domain/view";
import { type Series, seriesOf, lacksReference, shownSamples, type ViewerState, viewOf } from "./state";

const unitOf = ({ metadata }: Series, name: string): string => axisUnit(metadata?.EGU, name);

const NOTHING_ANSWERED: TimeWindow = { start: Infinity, end: -Infinity };
const UNANSWERED: Readonly<Record<Series["updates"], string>> = {
  current: "no data",
  loading: "loading",
  late: "not updated",
  failed: "not updated",
};

export interface Numbering {
  readonly number: number;
  readonly reference: EpochMs;
}

export function seriesScene(
  variable: Variable,
  series: Series,
  { number, reference }: Numbering,
  theme: ChartTheme
): SeriesScene {
  const { metadata, updates } = series;
  const shown = shownSamples(series, variable, reference);
  const precision = displayPrecision(metadata?.PREC);
  return {
    name: variable.name,
    number,
    unit: metadata?.EGU ?? "",
    color: readableOn(variable.color, theme.plot, theme.ink),
    samples: shown?.drawn ?? shown?.samples ?? NO_SAMPLES,
    endsWithAverage: shown?.endsWithAverage ?? false,
    offset: shown?.offset ?? 0,
    answered: shown?.coverage ?? NOTHING_ANSWERED,
    isCurrent: updates === "current",
    unansweredText: lacksReference(series, variable, reference) ? "no reference" : UNANSWERED[updates],
    format: (value) => formatValue(value, precision, metadata?.DBRType),
  };
}

export type DrawnState = Pick<ViewerState, "history" | "series" | "hasSeparateAxes">;

export function buildScene(state: DrawnState, theme: ChartTheme): ChartScene {
  const view = viewOf(state);
  const axes = new Map<string, { precision: number; series: SeriesScene[] }>();
  view.variables.forEach((variable, index) => {
    const series = seriesOf(state, variable.name);
    if (!variable.visible || series.status !== "plotted") {
      return;
    }
    const unit = unitOf(series, variable.name);
    const axis = axes.get(unit) ?? { precision: displayPrecision(series.metadata?.PREC), series: [] };
    axis.series.push(seriesScene(variable, series, { number: index + 1, reference: view.reference }, theme));
    axes.set(unit, axis);
  });
  const isDifferenceShown = view.variables.some(({ difference, visible }) => difference && visible);
  return {
    window: view.window,
    axes: [...axes].map(([id, axis]): AxisScene => ({ id, settings: view.axes[id] ?? AUTOMATIC_AXIS, ...axis })),
    separate: state.hasSeparateAxes,
    reference: isDifferenceShown ? view.reference : null,
    theme,
  };
}

export interface Reading {
  readonly text: string;
  readonly time: EpochMs | null;
  readonly severity: number;
  /** The value is an average of samples until this time, which is not the time of a sample. */
  readonly isAverageUntil: boolean;
}

const noReading = (text: string): Reading => ({ text, time: null, severity: MISSING_CODE, isAverageUntil: false });

function textWithoutValue(series: SeriesScene, time: EpochMs): string {
  if (!isAnswered(series, time)) {
    return series.unansweredText;
  }
  const gap = gapAt(series.samples, time);
  if (gap === null) {
    return "no data";
  }
  return gap.isRecorded ? "disconnected" : "not known";
}

export function readingAt(series: SeriesScene, time: EpochMs, window: TimeWindow): Reading {
  const value = valueAt(series, time, window);
  if (value === null) {
    return noReading(textWithoutValue(series, time));
  }
  const { samples } = series;
  const index = drawnIndexAt(samples, time, window);
  return {
    text: typeof value === "number" ? series.format(value) : value,
    time: samples.times[index],
    severity: samples.severities[index],
    isAverageUntil: series.endsWithAverage && index === samples.length - 1,
  };
}

export function latestReading(series: SeriesScene, window: TimeWindow): Reading {
  const latest = latestAnswer(series, window);
  return latest < window.start ? noReading(series.unansweredText) : readingAt(series, latest, window);
}
