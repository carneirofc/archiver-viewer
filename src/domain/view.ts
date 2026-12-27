import { type EpochMs, lengthOf, type TimeWindow } from "../core/timeWindow";
import { isGivenColor, nextColor } from "./colors";
import { DEFAULT_INTERVAL, SHORTEST_INTERVAL } from "./periods";
import { positiveBins, type Variable } from "./variable";

export type Anchor = "start" | "end";

export interface AxisSettings {
  readonly logarithmic: boolean;
  readonly manual: boolean;
  readonly low: number | null;
  readonly high: number | null;
}

export const AUTOMATIC_AXIS: AxisSettings = { logarithmic: false, manual: false, low: null, high: null };

export interface View {
  readonly window: TimeWindow;
  readonly interval: number;
  readonly anchor: Anchor;
  readonly reference: EpochMs;
  readonly variables: readonly Variable[];
  readonly axes: Readonly<Record<string, AxisSettings>>;
}

export interface NewVariable {
  readonly name: string;
  readonly optimized: boolean;
  readonly bins: number;
  readonly difference: boolean;
  readonly color: string | null;
}

export const openingView = (now: EpochMs): View => ({
  window: { start: now - DEFAULT_INTERVAL, end: now },
  interval: DEFAULT_INTERVAL,
  anchor: "end",
  reference: now,
  variables: [],
  axes: {},
});

export const linkedView = (window: TimeWindow, reference: EpochMs, now: EpochMs): View => ({
  ...openingView(now),
  window,
  interval: Math.max(SHORTEST_INTERVAL, lengthOf(window)),
  reference,
});

export function revisit(present: View, { window, reference, variables }: View): View {
  const known = new Map(present.variables.map((variable) => [variable.name, variable]));
  return {
    ...present,
    window,
    interval: Math.max(SHORTEST_INTERVAL, window.end - window.start),
    reference,
    variables: variables.map((variable) => {
      const { visible, bins } = known.get(variable.name) ?? variable;
      return { ...variable, visible, bins: variable.optimized ? variable.bins : bins };
    }),
  };
}

export function addVariables(view: View, added: readonly NewVariable[]): View {
  const names = new Set(view.variables.map(({ name }) => name));
  const variables = [...view.variables];
  const colors = [...variables, ...added].map(({ color }) => color).filter(isGivenColor);
  for (const { name, optimized, bins, difference, color } of added) {
    if (names.has(name)) {
      continue;
    }
    names.add(name);
    const chosen = isGivenColor(color) ? color : nextColor(colors);
    colors.push(chosen);
    variables.push({ name, color: chosen, optimized, bins: positiveBins(bins), difference, visible: true });
  }
  return variables.length === view.variables.length ? view : { ...view, variables };
}

export const removeVariable = (view: View, name: string): View => ({
  ...view,
  variables: view.variables.filter((variable) => variable.name !== name),
});

export const changeVariable = (view: View, name: string, change: Partial<Omit<Variable, "name">>): View => ({
  ...view,
  variables: view.variables.map((variable) => (variable.name === name ? { ...variable, ...change } : variable)),
});

export function showVariables(view: View, names: ReadonlySet<string>, visible: boolean): View {
  const isAsWanted = view.variables.every((variable) => !names.has(variable.name) || variable.visible === visible);
  return isAsWanted
    ? view
    : {
        ...view,
        variables: view.variables.map((variable) => (names.has(variable.name) ? { ...variable, visible } : variable)),
      };
}

export const optimizeVariables = (view: View, expectsMany: (name: string) => boolean): View => ({
  ...view,
  variables: view.variables.map((variable) =>
    !variable.optimized && expectsMany(variable.name) ? { ...variable, optimized: true } : variable
  ),
});

export function chooseInterval(view: View, interval: number, now: EpochMs): View {
  const { start, end } = view.window;
  const window =
    view.anchor === "end"
      ? { start: end - interval, end }
      : { start, end: Math.max(start, Math.min(start + interval, now)) };
  return { ...view, interval, window };
}

export function moveTo(view: View, time: EpochMs, now: EpochMs): View {
  const wantedEnd = view.anchor === "end" ? time : time + view.interval;
  const end = Math.min(wantedEnd, now);
  return { ...view, window: { start: end - view.interval, end } };
}

export const stepTime = (view: View, direction: -1 | 1, now: EpochMs): View =>
  moveTo(view, view.window[view.anchor] + direction * view.interval, now);

export const goToPresent = (view: View, now: EpochMs): View => moveTo({ ...view, anchor: "end" }, now, now);

const SHORTEST_PAN_SHARE = 0.02;

export const leavesPresent = ({ window: { start, end } }: View, milliseconds: number): boolean =>
  milliseconds < -SHORTEST_PAN_SHARE * (end - start);

export function panBy(view: View, milliseconds: number, now: EpochMs): View {
  const shift = Math.min(milliseconds, Math.max(0, now - view.window.end));
  return shift === 0 ? view : { ...view, window: { start: view.window.start + shift, end: view.window.end + shift } };
}

export function zoomTo(view: View, { start, end }: TimeWindow): View {
  const interval = Math.max(SHORTEST_INTERVAL, Math.round(end) - Math.round(start));
  const latestStart = Math.max(view.window.end, Math.round(end)) - interval;
  const isTooShort = end - start < SHORTEST_INTERVAL;
  const wantedStart = isTooShort ? Math.round((start + end - interval) / 2) : Math.round(start);
  const from = Math.min(wantedStart, latestStart);
  return { ...view, interval, window: { start: from, end: from + interval } };
}

export const setAnchor = (view: View, anchor: Anchor): View => ({ ...view, anchor });

export const setReference = (view: View, reference: EpochMs): View => ({ ...view, reference });

export const changeAxis = (view: View, unit: string, change: Partial<AxisSettings>): View => ({
  ...view,
  axes: { ...view.axes, [unit]: { ...(view.axes[unit] ?? AUTOMATIC_AXIS), ...change } },
});

export const renameVariable = (view: View, name: string, reported: string): View => ({
  ...view,
  variables: view.variables.map((variable) => (variable.name === name ? { ...variable, name: reported } : variable)),
});

export function namesToLoad(before: View, after: View): readonly string[] {
  const known = new Map(before.variables.map((variable) => [variable.name, variable]));
  const isElsewhere = before.window !== after.window;
  return after.variables
    .filter(({ name, optimized, bins, difference }) => {
      const old = known.get(name);
      return (
        isElsewhere ||
        old?.optimized !== optimized ||
        old.difference !== difference ||
        (optimized && old.bins !== bins) ||
        (difference && before.reference !== after.reference)
      );
    })
    .map(({ name }) => name);
}
