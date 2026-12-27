import type { Samples } from "../core/samples";
import type { EpochMs } from "../core/timeWindow";
import { type History, startHistory } from "../domain/history";
import type { Holding } from "../domain/loadPlan";
import type { Variable, VariableMetadata } from "../domain/variable";
import type { View } from "../domain/view";

export type AlertLevel = "info" | "warning" | "error";

export interface Alert {
  readonly id: number;
  readonly time: EpochMs;
  readonly level: AlertLevel;
  readonly title: string;
  readonly message: string;
}

export interface HeldSamples extends Holding {
  readonly samples: Samples;
  readonly reference: EpochMs | null;
  readonly offset: number | null;
}

type Updates = "current" | "loading" | "late" | "failed";

export interface Series {
  readonly metadata: VariableMetadata | null;
  readonly status: "loading" | "plotted" | "failed";
  readonly updates: Updates;
  readonly held: HeldSamples | null;
}

export interface ViewerState {
  readonly history: History;
  readonly series: ReadonlyMap<string, Series>;
  readonly alerts: readonly Alert[];
  readonly pendingRequests: number;
  readonly isAutoScrolling: boolean;
  readonly isZooming: boolean;
  readonly isSingleTooltip: boolean;
  readonly hasSeparateAxes: boolean;
}

export const NEW_SERIES: Series = { metadata: null, status: "loading", updates: "current", held: null };

export const openingState = (view: View, isSingleTooltip: boolean): ViewerState => ({
  history: startHistory(view),
  series: new Map(),
  alerts: [],
  pendingRequests: 0,
  isAutoScrolling: false,
  isZooming: false,
  isSingleTooltip,
  hasSeparateAxes: true,
});

export const viewOf = ({ history }: Pick<ViewerState, "history">): View => history.present;

export const seriesOf = ({ series }: Pick<ViewerState, "series">, name: string): Series =>
  series.get(name) ?? NEW_SERIES;

export function withSeries(state: ViewerState, name: string, change: Partial<Series>): ViewerState {
  const series = new Map(state.series);
  series.set(name, { ...seriesOf(state, name), ...change });
  return { ...state, series };
}

export function plottedView(state: ViewerState): View {
  const view = viewOf(state);
  return { ...view, variables: view.variables.filter(({ name }) => seriesOf(state, name).status === "plotted") };
}

export type ShownSamples = HeldSamples & { readonly offset: number };

const hasOffset = (held: HeldSamples): held is ShownSamples => held.offset !== null;

export const lacksReference = ({ held }: Series, { difference }: Variable, reference: EpochMs): boolean =>
  difference && held?.reference === reference && !hasOffset(held);

export function shownSamples({ held }: Series, { difference }: Variable, reference: EpochMs): ShownSamples | null {
  const isAsChosen = held?.reference === (difference ? reference : null);
  return held !== null && isAsChosen && hasOffset(held) ? held : null;
}
