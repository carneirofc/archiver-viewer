import type { Samples } from "../core/samples";
import type { EpochMs, TimeWindow } from "../core/timeWindow";
import type { AxisSettings } from "../domain/view";

export interface SeriesScene {
  readonly name: string;
  readonly number: number;
  readonly unit: string;
  readonly color: string;
  readonly samples: Samples;
  /** The last sample is an average that is drawn at the end, because its bin goes on. */
  readonly endsWithAverage: boolean;
  readonly offset: number;
  readonly answered: TimeWindow;
  readonly isCurrent: boolean;
  readonly unansweredText: string;
  readonly format: (value: number) => string;
}

export interface AxisScene {
  readonly id: string;
  readonly settings: AxisSettings;
  readonly precision: number;
  readonly series: readonly SeriesScene[];
}

export interface ChartTheme {
  readonly plot: string;
  readonly line: string;
  readonly divider: string;
  readonly edge: string;
  readonly ink: string;
  readonly quietInk: string;
  readonly severities: readonly string[];
  readonly font: string;
  readonly strongFont: string;
}

export interface ChartScene {
  readonly window: TimeWindow;
  readonly axes: readonly AxisScene[];
  readonly separate: boolean;
  readonly reference: EpochMs | null;
  readonly theme: ChartTheme;
}
