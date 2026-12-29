import type { MetadataReply } from "../archiver/metadata";
import { lengthOf, type TimeWindow } from "../core/timeWindow";
import { type HeldSamples, sufficeFor, withoutDistantSamples } from "../domain/heldSamples";
import { amend } from "../domain/history";
import { type LoadCause, planLoad } from "../domain/loadPlan";
import {
  completedWith,
  expectsManySamples,
  hasDetails,
  holdsSeveralValues,
  holdsStructure,
  UNKNOWN_DETAILS,
  type Variable,
  type VariableMetadata,
} from "../domain/variable";
import { changeVariable, removeVariable, renameVariable, type View } from "../domain/view";
import { describeError, explainError, type Notify } from "./activity";
import type { Clock } from "./clock";
import { createDetailsLoader } from "./detailsLoader";
import type { PatientArchiver } from "./requestQueue";
import { type Attempt, createRunningLoads } from "./runningLoads";
import { createSampleFetcher } from "./sampleFetcher";
import {
  lacksReference,
  NEW_SERIES,
  type Series,
  seriesOf,
  shownSamples,
  type ViewerState,
  viewOf,
  withSeries,
} from "./state";
import type { Store } from "./store";

const FIRST_LOAD_TITLE = "Append PV: Fetch data";
const REFRESH_TITLE = "Archiver data acquisition";
/** How long the samples of a first load wait for the details, which usually take a part of a second. */
const WAIT_FOR_DETAILS = 2000;

export interface SeriesLoader {
  load(names: readonly string[], cause: LoadCause): Promise<void>;
  decideOptimization(names: readonly string[]): void;
  finished(): Promise<void>;
}

const describeWindow = ({ start, end }: TimeWindow): string =>
  `[${new Date(start).toString()}, ${new Date(end).toString()}]`;

/** What the viewer cannot show of a PV. Without its details, its raw samples tell whether it holds several values. */
function describeLimits(metadata: VariableMetadata | null, held: HeldSamples | null): string | null {
  if (metadata !== null && holdsStructure(metadata)) {
    return "holds a structure, which cannot be drawn. View Data and the Excel file have its values.";
  }
  const hasSeveral = held !== null && !held.source.optimized && held.description?.elements !== undefined;
  if (hasSeveral || (metadata !== null && holdsSeveralValues(metadata))) {
    const shown = "The chart, View Data and the Excel file have only the first of them.";
    return `holds several values at a time, such as a waveform. ${shown}`;
  }
  return null;
}

/** Waits for a task, but not longer than a time or than the signal allows. */
function untilWaited(clock: Clock, signal: AbortSignal, task: Promise<void>, milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    const stopWaiting = milliseconds === Infinity ? () => undefined : clock.after(milliseconds, resolve);
    signal.addEventListener("abort", () => resolve(), { once: true });
    void task.then(resolve).finally(stopWaiting);
  });
}

export function createSeriesLoader(
  store: Store<ViewerState>,
  archiver: PatientArchiver,
  clock: Clock,
  notify: Notify,
  onViewCorrected: () => void
): SeriesLoader {
  const undecided = new Set<string>();

  const currentView = (): View => viewOf(store.get());
  const currentSeries = (name: string): Series => seriesOf(store.get(), name);
  const variableNamed = (name: string): Variable | undefined =>
    currentView().variables.find((variable) => variable.name === name);
  const setSeries = (name: string, change: Partial<Series>): void =>
    store.set((state) => withSeries(state, name, change));

  const describeRequest = (name: string): string => {
    const { window, reference } = currentView();
    const { optimized, bins, difference } = variableNamed(name) ?? {};
    return JSON.stringify([window, optimized, optimized && bins, difference && reference]);
  };

  const markAsLate = (name: string): void => {
    if (currentSeries(name).updates === "current") {
      setSeries(name, { updates: "late" });
    }
  };

  const fetcher = createSampleFetcher(archiver, clock);
  const running = createRunningLoads(clock, describeRequest, markAsLate);

  const correctView = (name: string, change: (view: View) => View): void => {
    store.set((state) => ({ ...state, history: amend(state.history, change(viewOf(state))) }));
    running.requestChanged(name);
    onViewCorrected();
  };

  const adoptReportedName = (name: string, reported: string): boolean => {
    if (reported === name) {
      return true;
    }
    const isKnown = variableNamed(reported) !== undefined;
    store.set((state) => {
      const series = new Map(state.series);
      const own = series.get(name);
      series.delete(name);
      if (own !== undefined && !isKnown) {
        series.set(reported, own);
      }
      return { ...state, series };
    });
    correctView(name, (view) => (isKnown ? removeVariable(view, name) : renameVariable(view, name, reported)));
    return !isKnown;
  };

  const noticeLimits = (name: string): void => {
    const { metadata, held } = currentSeries(name);
    const limits = describeLimits(metadata, held);
    if (limits !== null) {
      notify("warning", "Chart", `${name} ${limits}`);
    }
  };

  const adoptDetails = (name: string, reply: MetadataReply): void => {
    const { metadata: known, status, updates, held } = currentSeries(name);
    if (reply.kind === "empty" && known === null) {
      // The archiver sends no details of a paused PV, but it has the samples.
      setSeries(name, { metadata: UNKNOWN_DETAILS });
    }
    if (reply.kind !== "found") {
      return;
    }
    const { metadata } = reply;
    setSeries(name, { metadata: completedWith(metadata, { unit: known?.EGU, precision: known?.PREC ?? NaN }) });
    if (status === "plotted") {
      const reported = metadata.pvName ?? name;
      if (adoptReportedName(name, reported) && describeLimits(known, held) === null) {
        noticeLimits(reported);
      }
      if (reported !== name) {
        forgetRemoved();
        if (updates === "loading") {
          void load([reported], "reload");
        }
      }
    }
  };

  const lacksDetails = (name: string): boolean => {
    const { metadata, status } = currentSeries(name);
    return status === "plotted" && metadata !== null && !hasDetails(metadata);
  };

  const details = createDetailsLoader(archiver, clock, lacksDetails, adoptDetails);

  /** Asks for the details if necessary. Only a first load waits for them, and gets the answer if it comes in time. */
  const waitForDetails = async (name: string, { cause, signal }: Attempt): Promise<() => MetadataReply | null> => {
    const known = currentSeries(name).metadata;
    let reply: MetadataReply | null = null;
    if (known === null) {
      const asked = details.ask(name).then((answer) => {
        reply = answer;
      });
      await untilWaited(clock, signal, asked, undecided.has(name) ? Infinity : WAIT_FOR_DETAILS);
    } else if (!hasDetails(known) && cause !== "follow" && !details.willRetry(name)) {
      // A paused PV may go on again. Auto scroll does not ask, because that would double its requests.
      void details.ask(name);
    }
    return () => reply;
  };

  const optimizeIfUndecided = (name: string): void => {
    const { metadata } = currentSeries(name);
    const expectsMany = metadata !== null && expectsManySamples(metadata, lengthOf(currentView().window));
    if (undecided.delete(name) && expectsMany) {
      correctView(name, (view) => changeVariable(view, name, { optimized: true }));
    }
  };

  const stopOptimizing = (variable: Variable, window: TimeWindow, isFirstLoad: boolean): Variable => {
    const { name, bins } = variable;
    correctView(name, (view) => changeVariable(view, name, { optimized: false }));
    if (isFirstLoad) {
      const message = `Failed to retrieve optimized data for ${name} using optimize_${bins} ${describeWindow(window)}`;
      notify("warning", FIRST_LOAD_TITLE, message);
    }
    return { ...variable, optimized: false };
  };

  const loadSamples = async (variable: Variable, isFirstLoad: boolean, attempt: Attempt): Promise<HeldSamples> => {
    const { window } = currentView();
    const held = await fetcher.fetchWindow(variable, window, currentSeries(variable.name).held, attempt);
    attempt.signal.throwIfAborted();
    const hasNoAverages = variable.optimized && !held.source.optimized;
    const loaded = hasNoAverages ? stopOptimizing(variable, window, isFirstLoad) : variable;
    return fetcher.fetchDifference(loaded, currentView(), held, attempt);
  };

  const noticeMissingReference = (name: string, { reference, offset }: HeldSamples, cause: LoadCause): void => {
    if (reference !== null && offset === null && cause !== "follow") {
      const time = new Date(reference).toString();
      notify("warning", "Diff", `${name} has no number at Diff Time, so no difference is shown [${time}]`);
    }
  };

  const showLoaded = (name: string, held: HeldSamples, { cause, isLate }: Attempt): void => {
    const metadata = completedWith(currentSeries(name).metadata ?? UNKNOWN_DETAILS, held.description);
    const { window } = currentView();
    const reachesEnd = held.coverage.end >= window.end || sufficeFor(held, window);
    const updates = cause === "follow" && isLate() && !reachesEnd ? "late" : "current";
    setSeries(name, { metadata, status: "plotted", updates, held });
    noticeMissingReference(name, held, cause);
  };

  const showFailure = (
    name: string,
    error: unknown,
    window: TimeWindow,
    isFirstLoad: boolean,
    cause: LoadCause
  ): void => {
    if (isFirstLoad) {
      setSeries(name, { status: "failed", held: null });
      const failure = `Failed to retrieve data for ${name} ${describeWindow(window)}`;
      notify("error", FIRST_LOAD_TITLE, `${failure}. ${explainError(error)}`);
      return;
    }
    const isKnown = cause === "follow" && currentSeries(name).updates === "failed";
    setSeries(name, { updates: "failed" });
    if (!isKnown) {
      notify("error", REFRESH_TITLE, `Failed to fetch ${name} data, error ${describeError(error)}`);
    }
  };

  const run = async (askedName: string, attempt: Attempt): Promise<void> => {
    const { cause, signal } = attempt;
    const isFirstLoad = currentSeries(askedName).status !== "plotted";
    const { window } = currentView();
    let name = askedName;
    try {
      const detailsReply = await waitForDetails(askedName, attempt);
      signal.throwIfAborted();
      optimizeIfUndecided(askedName);
      const variable = variableNamed(askedName);
      if (variable === undefined) {
        return;
      }
      const held = await loadSamples(variable, isFirstLoad, attempt);
      signal.throwIfAborted();
      if (detailsReply()?.kind === "missing") {
        throw new Error(`The archiver has no details of ${askedName}`);
      }
      const { metadata } = currentSeries(askedName);
      name = metadata?.pvName ?? askedName;
      if (adoptReportedName(askedName, name)) {
        const kept = withoutDistantSamples(held, window, cause, currentView().variables.length);
        showLoaded(name, kept, attempt);
        if (isFirstLoad) {
          noticeLimits(name);
        }
      }
    } catch (error) {
      if (!signal.aborted) {
        showFailure(name, error, window, isFirstLoad, cause);
      }
    }
  };

  const showsAll = (name: string, variable: Variable, cause: LoadCause): boolean => {
    const series = currentSeries(name);
    const { window, reference } = currentView();
    const isReferenceKnown =
      shownSamples(series, variable, reference) !== null || lacksReference(series, variable, reference);
    return isReferenceKnown && planLoad(series.held, window, variable, cause).kind === "keep";
  };

  const markAsLoading = (name: string, cause: LoadCause): void => {
    const { status } = currentSeries(name);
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

  const start = (name: string, cause: LoadCause): Promise<void> =>
    running.startOrJoin(name, cause, (attempt) => {
      markAsLoading(name, cause);
      return run(name, attempt);
    });

  const forgetRemoved = (): void => {
    const names = new Set(currentView().variables.map(({ name }) => name));
    running.keepOnly(names);
    details.keepOnly(names);
    const kept = [...store.get().series].filter(([name]) => names.has(name));
    if (kept.length < store.get().series.size) {
      store.set((state) => ({ ...state, series: new Map(kept) }));
    }
  };

  const isGivenUp = (name: string, cause: LoadCause): boolean =>
    cause === "follow" && currentSeries(name).status === "failed";

  /** Whether Auto scroll can leave out a PV this time. One with a problem or a load that runs is never left out. */
  const isResting = (name: string, cause: LoadCause): boolean => {
    const series = currentSeries(name);
    const variable = variableNamed(name);
    const { held, status, updates } = series;
    if (cause !== "follow" || held === null || variable === undefined) {
      return false;
    }
    const { window, reference } = currentView();
    const { source } = held;
    const isAsChosen = source.optimized === variable.optimized && source.bins === variable.bins;
    const isShown = status === "plotted" && updates === "current" && shownSamples(series, variable, reference) !== null;
    return isShown && isAsChosen && sufficeFor(held, window);
  };

  const load = async (names: readonly string[], cause: LoadCause): Promise<void> => {
    forgetRemoved();
    const due = names.filter((name) => !isGivenUp(name, cause) && !isResting(name, cause));
    await Promise.all(due.map((name) => start(name, cause)));
  };

  return {
    load,
    decideOptimization(names) {
      for (const name of names) {
        undecided.add(name);
      }
    },
    finished: () => running.finished(),
  };
}
