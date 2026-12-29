import type { AxisScene, SeriesScene } from "../../chart/scene";
import { AUTOMATIC_AXIS, type AxisSettings } from "../../domain/view";
import { type Row, samplesOf } from "../core/columns";

export const seriesOf = (rows: readonly Row[], options: Partial<SeriesScene> = {}): SeriesScene => ({
  name: "FAKE:Demo",
  number: 1,
  unit: "mA",
  color: "#000080",
  samples: samplesOf(...rows),
  endsWithAverage: false,
  offset: 0,
  answered: { start: -Infinity, end: Infinity },
  isCurrent: true,
  unansweredText: "loading",
  format: String,
  ...options,
});

export const axisOf = (series: readonly SeriesScene[], settings: Partial<AxisSettings> = {}): AxisScene => ({
  id: "mA",
  settings: { ...AUTOMATIC_AXIS, ...settings },
  precision: 2,
  series,
});
