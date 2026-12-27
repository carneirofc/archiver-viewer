import { joinSamples, NO_SAMPLES, replaceSamplesFrom, type Samples, samplesWithin } from "../core/samples";
import { type EpochMs, lengthOf, type TimeWindow } from "../core/timeWindow";
import { amend } from "../domain/history";
import { type Freshness, freshnessOf, type LoadCause, type LoadPlan, planLoad, type Source } from "../domain/loadPlan";
import { expectsManySamples, type Variable, type VariableMetadata } from "../domain/variable";
import { valueClosestTo } from "../domain/variableSamples";
import { changeVariable, removeVariable, renameVariable, type View } from "../domain/view";
import { describeError, type Notify } from "./alerts";
import type { Clock } from "./clock";
import type { Limits } from "./replyHistory";
import type { PatientArchiver } from "./requestQueue";
import {
  type HeldSamples,
  lacksReference,
  NEW_SERIES,
  seriesOf,
  shownSamples,
  type ViewerState,
  viewOf,
  withSeries,
} from "./state";
import type { Store } from "./store";

const REFERENCE_MARGIN = 100;
const MOST_HELD_SAMPLES = 500_000;
const MOST_WINDOWS_WHILE_SCROLLING = 3;
const LOAD_LIMITS: Limits = { overdueAfter: 20_000, patience: 120_000 };
const UPDATE_LIMITS: Limits = { overdueAfter: 10_000, patience: 60_000 };
const LIMITS: Readonly<Record<LoadCause, Limits>> = { move: LOAD_LIMITS, reload: LOAD_LIMITS, follow: UPDATE_LIMITS };
const LATE_AFTER = 10_000;
const FIRST_LOAD_TITLE = "Append PV: Fetch data";
const REFRESH_TITLE = "Archiver data acquisition";

class NoSeriesError extends Error {}

interface Attempt {
  readonly cause: LoadCause;
  readonly signal: AbortSignal;
  readonly isLate: () => boolean;
}

export interface SeriesLoader {
  load(names: readonly string[], cause: LoadCause): Promise<void>;
  decideOptimization(names: readonly string[]): void;
  finished(): Promise<void>;
}

interface RunningLoad {
  readonly controller: AbortController;
  readonly done: Promise<void>;
  readonly cause: LoadCause;
  readonly isLate: () => boolean;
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
  return {
    ...held,
    coverage: kept,
    mayGrowFrom: Math.min(held.mayGrowFrom, kept.end),
    wasRecentFrom: Math.min(held.wasRecentFrom, kept.end),
    samples: samplesWithin(held.samples, kept),
  };
}

function knownSamples(held: HeldSamples | null, window: TimeWindow): Samples {
  const reachesWindow = held !== null && !held.source.optimized && held.coverage.end >= window.start;
  return reachesWindow ? samplesWithin(held.samples, window) : NO_SAMPLES;
}

const newestTime = ({ times, length }: Samples): EpochMs => (length === 0 ? -Infinity : times[length - 1]);

function freshnessAfter(held: HeldSamples, later: TimeWindow, requestedAt: EpochMs, samples: Samples): Freshness {
  const { mayGrowFrom, wasRecentFrom } = freshnessOf(later.end, requestedAt, newestTime(samples));
  const repeatsAll = later.start <= held.wasRecentFrom;
  return { mayGrowFrom, wasRecentFrom: repeatsAll ? wasRecentFrom : Math.min(wasRecentFrom, held.wasRecentFrom) };
}

export function createSeriesLoader(
  store: Store<ViewerState>,
  archiver: PatientArchiver,
  clock: Clock,
  notify: Notify,
  onViewCorrected: () => void
): SeriesLoader {
  const running = new Map<string, RunningLoad>();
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

  const setSeries = (name: string, change: Parameters<typeof withSeries>[2]): void =>
    store.set((state) => withSeries(state, name, change));

  const requestSamples = async (
    name: string,
    window: TimeWindow,
    source: Source,
    { cause, signal }: Attempt
  ): Promise<Samples> => {
    const samples = await archiver.samples({ name, window, source }, signal, LIMITS[cause]);
    if (samples === null || (source.optimized && samples.length === 0)) {
      throw new NoSeriesError(`The archiver has no samples of ${name}`);
    }
    return samples;
  };

  const requestEarlier = async (
    name: string,
    window: TimeWindow,
    source: Source,
    attempt: Attempt
  ): Promise<Samples | null> => {
    try {
      return await requestSamples(name, window, source, attempt);
    } catch (error) {
      if (error instanceof NoSeriesError) {
        return null;
      }
      throw error;
    }
  };

  const extend = async (
    name: string,
    held: HeldSamples,
    { earlier, later }: Extract<LoadPlan, { kind: "extend" }>,
    attempt: Attempt
  ): Promise<HeldSamples | null> => {
    const requestedAt = clock.now();
    const [before, after] = await Promise.all([
      earlier === null ? NO_SAMPLES : requestEarlier(name, earlier, held.source, attempt),
      later === null ? NO_SAMPLES : requestSamples(name, later, held.source, attempt),
    ]);
    if (before === null) {
      return null;
    }
    const known = joinSamples(before, held.samples);
    const start = earlier?.start ?? held.coverage.start;
    if (later === null) {
      return { ...held, coverage: { ...held.coverage, start }, samples: known };
    }
    const samples = replaceSamplesFrom(known, later.start, after);
    const coverage = { start, end: Math.min(later.end, requestedAt) };
    return { ...held, ...freshnessAfter(held, later, requestedAt, samples), coverage, samples };
  };

  const loadWindow = async (
    name: string,
    window: TimeWindow,
    source: Source,
    attempt: Attempt
  ): Promise<HeldSamples> => {
    const held = seriesOf(store.get(), name).held;
    const plan = planLoad(held, window, source, attempt.cause);
    if (held !== null && plan.kind === "keep") {
      return held;
    }
    if (held !== null && plan.kind === "extend") {
      const extended = await extend(name, held, plan, attempt);
      if (extended !== null) {
        return extended;
      }
    }
    const requestedAt = clock.now();
    const reply = await requestSamples(name, window, source, attempt);
    const samples = reply.length === 0 ? knownSamples(held, window) : reply;
    const start = source.optimized || samples.length === 0 ? window.start : Math.min(window.start, samples.times[0]);
    return {
      ...freshnessOf(window.end, requestedAt, newestTime(samples)),
      source,
      coverage: { start, end: Math.min(window.end, requestedAt) },
      samples,
      reference: null,
      offset: 0,
    };
  };

  const withDifference = async (
    { name, difference }: Variable,
    held: HeldSamples,
    { cause, signal }: Attempt
  ): Promise<HeldSamples> => {
    if (!difference) {
      return { ...held, reference: null, offset: 0 };
    }
    const { reference, window } = viewOf(store.get());
    if (reference >= window.start && reference <= window.end) {
      return { ...held, reference, offset: valueClosestTo(held.samples, reference) };
    }
    const around = { start: reference - REFERENCE_MARGIN, end: reference + REFERENCE_MARGIN };
    const request = { name, window: around, source: { optimized: false, bins: 0 } };
    const raw = await archiver.samples(request, signal, LIMITS[cause]);
    return { ...held, reference, offset: valueClosestTo(raw ?? NO_SAMPLES, reference) };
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
    attempt: Attempt
  ): Promise<readonly [Variable, HeldSamples]> => {
    const { name } = variable;
    const { window } = viewOf(store.get());
    try {
      return [variable, await loadWindow(name, window, sourceOf(variable), attempt)];
    } catch (error) {
      const hasNoAverages = error instanceof NoSeriesError && variable.optimized && attempt.cause !== "follow";
      if (!hasNoAverages) {
        throw error;
      }
      const raw: Variable = { ...variable, optimized: false, difference: variable.difference && !isFirstLoad };
      const held = await loadWindow(name, window, sourceOf(raw), attempt);
      attempt.signal.throwIfAborted();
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
    return cause === "follow" && isLong ? 0 : MOST_HELD_SAMPLES;
  };

  const noticeMissingReference = (name: string, { reference, offset }: HeldSamples, cause: LoadCause): void => {
    if (reference !== null && offset === null && cause !== "follow") {
      const time = new Date(reference).toString();
      notify("warning", "Diff", `${name} has no number at Diff Time, so no difference is shown [${time}]`);
    }
  };

  const run = async (askedName: string, attempt: Attempt): Promise<void> => {
    const { cause, signal, isLate } = attempt;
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
      const [loaded, samples] = await loadOrFallBack(variable, isFirstLoad, attempt);
      const held = await withDifference(loaded, samples, attempt);
      signal.throwIfAborted();
      if (metadata === null) {
        throw new NoSeriesError(`The archiver has no metadata of ${askedName}`);
      }
      name = metadata.pvName ?? askedName;
      if (adoptReportedName(askedName, name)) {
        const kept = withoutDistantSamples(held, window, mostHeldSamples(held, window, cause));
        const reachesEnd = held.coverage.end >= viewOf(store.get()).window.end;
        const updates = cause === "follow" && isLate() && !reachesEnd ? "late" : "current";
        setSeries(name, { metadata, status: "plotted", updates, held: kept });
        noticeMissingReference(name, kept, cause);
      }
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      if (isFirstLoad) {
        setSeries(name, { status: "failed", held: null });
        notify("error", FIRST_LOAD_TITLE, `Failed to retrieve data for ${name} ${describeWindow(window)}`);
        return;
      }
      const isKnown = cause === "follow" && seriesOf(store.get(), name).updates === "failed";
      setSeries(name, { updates: "failed" });
      if (!isKnown) {
        notify("error", REFRESH_TITLE, `Failed to fetch ${name} data, error ${describeError(error)}`);
      }
    }
  };

  const showsAll = (name: string, variable: Variable, cause: LoadCause): boolean => {
    const series = seriesOf(store.get(), name);
    const { window, reference } = viewOf(store.get());
    const isReferenceKnown =
      shownSamples(series, variable, reference) !== null || lacksReference(series, variable, reference);
    return isReferenceKnown && planLoad(series.held, window, sourceOf(variable), cause).kind === "keep";
  };

  const markAsLoading = (name: string, cause: LoadCause): void => {
    const { status } = seriesOf(store.get(), name);
    const variable = variableNamed(name);
    if (status === "failed") {
      setSeries(name, NEW_SERIES);
    } else if (
      status === "plotted" &&
      cause !== "follow" &&
      variable !== undefined &&
      !showsAll(name, variable, cause)
    ) {
      setSeries(name, { updates: "loading" });
    }
  };

  const markIfLate = (name: string, { isLate }: RunningLoad): void => {
    if (isLate() && seriesOf(store.get(), name).updates === "current") {
      setSeries(name, { updates: "late" });
    }
  };

  const start = async (name: string, cause: LoadCause): Promise<void> => {
    const request = describeRequest(name);
    const current = running.get(name);
    if (current !== undefined && cause === "follow") {
      markIfLate(name, current);
      return current.done;
    }
    if (current?.request === request && (cause === "move" || cause === current.cause)) {
      return current.done;
    }
    current?.controller.abort();
    markAsLoading(name, cause);
    const controller = new AbortController();
    let isOverdue = false;
    const isLate = (): boolean => isOverdue;
    const stopWatching = clock.after(LATE_AFTER, () => {
      isOverdue = true;
      if (cause === "follow") {
        markIfLate(name, load);
      }
    });
    const done = run(name, { cause, signal: controller.signal, isLate }).finally(() => {
      stopWatching();
      controller.abort();
    });
    const load: RunningLoad = { controller, request, done, cause, isLate };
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

  const isGivenUp = (name: string, cause: LoadCause): boolean =>
    cause === "follow" && seriesOf(store.get(), name).status === "failed";

  return {
    async load(names, cause) {
      forgetRemoved();
      await Promise.all(names.filter((name) => !isGivenUp(name, cause)).map((name) => start(name, cause)));
    },
    decideOptimization(names) {
      for (const name of names) {
        undecided.add(name);
      }
    },
    async finished() {
      let awaited = [...running.values()];
      while (awaited.length > 0) {
        // biome-ignore lint/performance/noAwaitInLoops: each round waits for the loads that started during the last one
        await Promise.all(awaited.map(({ done }) => done));
        awaited = [...running.values()].filter(({ cause }) => cause !== "follow");
      }
    },
  };
}
