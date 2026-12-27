import type { Archiver } from "../archiver/archiver";
import { joinSamples, NO_SAMPLES, type Samples, samplesWithin } from "../core/samples";
import { lengthOf, type TimeWindow } from "../core/timeWindow";
import { amend } from "../domain/history";
import { planLoad, type Source } from "../domain/loadPlan";
import { expectsManySamples, type Variable, type VariableMetadata } from "../domain/variable";
import { valueClosestTo } from "../domain/variableSamples";
import { changeVariable, removeVariable, renameVariable, type View } from "../domain/view";
import { describeError, type Notify } from "./alerts";
import type { Clock } from "./clock";
import { type HeldSamples, NEW_SERIES, seriesOf, type ViewerState, viewOf, withSeries } from "./state";
import type { Store } from "./store";

const REFERENCE_MARGIN = 100;
const MOST_HELD_SAMPLES = 500_000;
const MOST_WINDOWS_WHILE_SCROLLING = 3;
const FIRST_LOAD_TITLE = "Append PV: Fetch data";
const REFRESH_TITLE = "Archiver data acquisition";

class NoSeriesError extends Error {}

export interface SeriesLoader {
  load(name: string): Promise<void>;
  loadAll(cause: LoadCause): Promise<void>;
  decideOptimization(names: readonly string[]): void;
  finished(): Promise<void>;
}

export type LoadCause = "user" | "auto-scroll";

interface RunningLoad {
  readonly controller: AbortController;
  readonly done: Promise<void>;
  request: string;
}

const describeWindow = ({ start, end }: TimeWindow): string =>
  `[${new Date(start).toString()}, ${new Date(end).toString()}]`;

const sourceOf = ({ optimized, bins }: Variable): Source => ({ optimized, bins });

function withoutDistantSamples(held: HeldSamples, window: TimeWindow, mostSamples: number): HeldSamples {
  if (held.samples.length <= mostSamples) {
    return held;
  }
  const length = lengthOf(window);
  const kept = {
    start: Math.max(held.coverage.start, window.start - length),
    end: Math.min(held.coverage.end, window.end + length),
  };
  return { ...held, coverage: kept, samples: samplesWithin(held.samples, kept) };
}

export function createSeriesLoader(
  store: Store<ViewerState>,
  archiver: Archiver,
  clock: Clock,
  notify: Notify,
  onViewCorrected: () => void
): SeriesLoader {
  const running = new Map<string, RunningLoad>();
  const failedRequests = new Map<string, string>();
  const undecided = new Set<string>();

  const variableNamed = (name: string): Variable | undefined =>
    viewOf(store.get()).variables.find((variable) => variable.name === name);

  const describeRequest = (name: string): string => {
    const { window, reference } = viewOf(store.get());
    const { optimized, bins, difference } = variableNamed(name) ?? {};
    return JSON.stringify([window, optimized, optimized && bins, difference && reference]);
  };

  const correctView = (name: string, change: (view: View) => View): void => {
    store.set((state) => ({ ...state, history: amend(state.history, change(viewOf(state))) }));
    const load = running.get(name);
    if (load !== undefined) {
      load.request = describeRequest(name);
    }
    onViewCorrected();
  };

  const archivedUntil = (window: TimeWindow, requestedAt: number): number =>
    Math.max(window.start, Math.min(window.end, requestedAt));

  const setSeries = (name: string, change: Parameters<typeof withSeries>[2]): void =>
    store.set((state) => withSeries(state, name, change));

  const requestSamples = async (
    name: string,
    window: TimeWindow,
    source: Source,
    signal: AbortSignal
  ): Promise<Samples> => {
    const samples = await archiver.samples({ name, window, source }, signal);
    if (samples === null || (source.optimized && samples.length === 0)) {
      throw new NoSeriesError(`The archiver has no samples of ${name}`);
    }
    return samples;
  };

  const loadWindow = async (
    name: string,
    window: TimeWindow,
    source: Source,
    signal: AbortSignal
  ): Promise<HeldSamples> => {
    const held = seriesOf(store.get(), name).held;
    const plan = planLoad(held, window, source);
    const requestedAt = clock.now();
    if (plan.kind === "replace" || held === null) {
      const samples = await requestSamples(name, window, source, signal);
      const start = samples.length > 0 ? Math.min(window.start, samples.times[0]) : window.start;
      const coverage = source.optimized ? window : { start, end: archivedUntil(window, requestedAt) };
      return { source, coverage, samples, offset: 0 };
    }
    if (plan.kind === "keep") {
      return held;
    }
    const requestPart = (part: TimeWindow | null): Promise<Samples | null> | Samples =>
      part === null ? NO_SAMPLES : archiver.samples({ name, window: part, source }, signal);
    const [earlier, later] = await Promise.all([requestPart(plan.earlier), requestPart(plan.later)]);
    return {
      ...held,
      coverage: {
        start: Math.min(held.coverage.start, window.start),
        end: Math.max(held.coverage.end, archivedUntil(window, requestedAt)),
      },
      samples: joinSamples(joinSamples(earlier ?? NO_SAMPLES, held.samples), later ?? NO_SAMPLES),
    };
  };

  const differenceOffset = async (
    { name, difference }: Variable,
    { samples }: HeldSamples,
    signal: AbortSignal
  ): Promise<number> => {
    if (!difference) {
      return 0;
    }
    const { reference, window } = viewOf(store.get());
    if (reference >= window.start && reference <= window.end) {
      return valueClosestTo(samples, reference);
    }
    const around = { start: reference - REFERENCE_MARGIN, end: reference + REFERENCE_MARGIN };
    const raw = await requestSamples(name, around, { optimized: false, bins: 0 }, signal);
    return valueClosestTo(raw, reference);
  };

  const loadMetadata = async (name: string, signal: AbortSignal): Promise<VariableMetadata | null> => {
    const known = seriesOf(store.get(), name).metadata;
    if (known !== null) {
      return known;
    }
    const reply = await archiver.metadata(name, signal);
    signal.throwIfAborted();
    if (reply.kind !== "found") {
      return null;
    }
    setSeries(name, { metadata: reply.metadata });
    return reply.metadata;
  };

  const optimizeIfUndecided = (name: string, metadata: VariableMetadata | null): void => {
    const expectsMany = metadata !== null && expectsManySamples(metadata, lengthOf(viewOf(store.get()).window));
    if (undecided.delete(name) && expectsMany) {
      correctView(name, (view) => changeVariable(view, name, { optimized: true }));
    }
  };

  const loadOrFallBack = async (
    variable: Variable,
    isFirstLoad: boolean,
    signal: AbortSignal
  ): Promise<readonly [Variable, HeldSamples]> => {
    const { name } = variable;
    const { window } = viewOf(store.get());
    try {
      return [variable, await loadWindow(name, window, sourceOf(variable), signal)];
    } catch (error) {
      if (!(error instanceof NoSeriesError) || !variable.optimized) {
        throw error;
      }
      const raw: Variable = { ...variable, optimized: false, difference: variable.difference && !isFirstLoad };
      const held = await loadWindow(name, window, sourceOf(raw), signal);
      signal.throwIfAborted();
      correctView(name, (view) => changeVariable(view, name, { optimized: false, difference: raw.difference }));
      if (isFirstLoad) {
        const message = `Failed to retrieve optimized data for ${name} using optimize_${variable.bins} ${describeWindow(window)}`;
        notify("warning", FIRST_LOAD_TITLE, message);
      }
      return [raw, held];
    }
  };

  const adoptReportedName = (name: string, reported: string): boolean => {
    if (reported === name) {
      return true;
    }
    const isKnown = variableNamed(reported) !== undefined;
    store.set((state) => {
      const series = new Map(state.series);
      series.delete(name);
      return { ...state, series };
    });
    correctView(name, (view) => (isKnown ? removeVariable(view, name) : renameVariable(view, name, reported)));
    return !isKnown;
  };

  const mostHeldSamples = (held: HeldSamples, window: TimeWindow, cause: LoadCause): number => {
    const isLong = lengthOf(held.coverage) > MOST_WINDOWS_WHILE_SCROLLING * lengthOf(window);
    return cause === "auto-scroll" && isLong ? 0 : MOST_HELD_SAMPLES;
  };

  const keepsHeldSamples = (name: string, window: TimeWindow): boolean => {
    const variable = variableNamed(name);
    if (variable === undefined) {
      return false;
    }
    const plan = planLoad(seriesOf(store.get(), name).held, window, sourceOf(variable));
    return plan.kind === "extend" && plan.earlier === null;
  };

  const run = async (askedName: string, cause: LoadCause, signal: AbortSignal): Promise<void> => {
    const isFirstLoad = seriesOf(store.get(), askedName).status !== "plotted";
    const { window } = viewOf(store.get());
    let name = askedName;
    try {
      const metadata = await loadMetadata(askedName, signal);
      optimizeIfUndecided(askedName, metadata);
      const variable = variableNamed(askedName);
      if (variable === undefined) {
        return;
      }
      const [loaded, samples] = await loadOrFallBack(variable, isFirstLoad, signal);
      const held = { ...samples, offset: await differenceOffset(loaded, samples, signal) };
      signal.throwIfAborted();
      if (metadata === null) {
        throw new NoSeriesError(`The archiver has no metadata of ${askedName}`);
      }
      name = metadata.pvName ?? askedName;
      if (adoptReportedName(askedName, name)) {
        const kept = withoutDistantSamples(held, window, mostHeldSamples(held, window, cause));
        setSeries(name, { metadata, status: "plotted", held: kept });
      }
      failedRequests.delete(askedName);
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      if (isFirstLoad) {
        failedRequests.set(askedName, describeRequest(askedName));
        setSeries(name, { status: "failed", held: null });
        notify("error", FIRST_LOAD_TITLE, `Failed to retrieve data for ${name} ${describeWindow(window)}`);
        return;
      }
      if (!keepsHeldSamples(name, window)) {
        setSeries(name, { held: null });
      }
      notify("error", REFRESH_TITLE, `Failed to fetch ${name} data, error ${describeError(error)}`);
    }
  };

  const start = async (name: string, cause: LoadCause): Promise<void> => {
    const request = describeRequest(name);
    const current = running.get(name);
    if (current?.request === request) {
      return current.done;
    }
    current?.controller.abort();
    if (seriesOf(store.get(), name).status === "failed") {
      setSeries(name, NEW_SERIES);
    }
    const controller = new AbortController();
    const done = run(name, cause, controller.signal);
    const load: RunningLoad = { controller, request, done };
    running.set(name, load);
    await done;
    if (running.get(name) === load) {
      running.delete(name);
    }
  };

  const forgetRemoved = (): void => {
    const names = new Set(viewOf(store.get()).variables.map(({ name }) => name));
    for (const [name, { controller }] of running) {
      if (!names.has(name)) {
        controller.abort();
        running.delete(name);
      }
    }
    const kept = [...store.get().series].filter(([name]) => names.has(name));
    if (kept.length < store.get().series.size) {
      store.set((state) => ({ ...state, series: new Map(kept) }));
    }
  };

  const hasFailedAlready = (name: string, cause: LoadCause): boolean =>
    seriesOf(store.get(), name).status === "failed" &&
    (cause === "auto-scroll" || failedRequests.get(name) === describeRequest(name));

  return {
    load: (name) => start(name, "user"),
    async loadAll(cause) {
      forgetRemoved();
      const names = viewOf(store.get()).variables.map(({ name }) => name);
      await Promise.all(names.filter((name) => !hasFailedAlready(name, cause)).map((name) => start(name, cause)));
    },
    decideOptimization(names) {
      names.forEach((name) => undecided.add(name));
    },
    async finished() {
      await Promise.all([...running.values()].map(({ done }) => done));
    },
  };
}
