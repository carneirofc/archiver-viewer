import { readableOn } from "../chart/color";
import { drawnIndexAt, valueAt } from "../chart/nearest";
import type { AxisScene, ChartScene, ChartTheme, SeriesScene } from "../chart/scene";
import { MISSING_CODE, NO_SAMPLES } from "../core/samples";
import type { EpochMs, TimeWindow } from "../core/timeWindow";
import { displayPrecision, formatValue } from "../domain/format";
import { axisUnit } from "../domain/units";
import type { Variable } from "../domain/variable";
import { AUTOMATIC_AXIS } from "../domain/view";
import { type Series, seriesOf, type ViewerState, viewOf } from "./state";

export const unitOf = ({ metadata }: Series, name: string): string => axisUnit(metadata?.EGU, name);

export function seriesScene(variable: Variable, series: Series, number: number, theme: ChartTheme): SeriesScene {
  const { metadata, held } = series;
  const precision = displayPrecision(metadata?.PREC);
  return {
    name: variable.name,
    number,
    unit: metadata?.EGU ?? "",
    color: readableOn(variable.color, theme.plot, theme.ink),
    samples: held?.samples ?? NO_SAMPLES,
    offset: held?.offset ?? 0,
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
    axis.series.push(seriesScene(variable, series, index + 1, theme));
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
}

const NO_READING: Reading = { text: "no data", time: null, severity: MISSING_CODE };

export function readingAt(series: SeriesScene, time: EpochMs, window: TimeWindow): Reading {
  const value = valueAt(series, time, window);
  if (value === null) {
    return NO_READING;
  }
  const { samples } = series;
  const index = drawnIndexAt(samples, time, window);
  return {
    text: typeof value === "number" ? series.format(value) : value,
    time: samples.times[index],
    severity: samples.severities[index],
  };
}
