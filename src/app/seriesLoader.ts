import { lengthOf, type TimeWindow } from "../core/timeWindow";
import { type HeldSamples, withoutDistantSamples } from "../domain/heldSamples";
import { amend } from "../domain/history";
import { type LoadCause, planLoad } from "../domain/loadPlan";
import {
  completedWith,
  expectsManySamples,
  hasDetails,
  holdsStructure,
  UNKNOWN_DETAILS,
  type Variable,
  type VariableMetadata,
} from "../domain/variable";
import { changeVariable, removeVariable, renameVariable, type View } from "../domain/view";
import { describeError, explainError, type Notify } from "./activity";
import type { Clock } from "./clock";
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

export interface SeriesLoader {
  load(names: readonly string[], cause: LoadCause): Promise<void>;
  decideOptimization(names: readonly string[]): void;
  finished(): Promise<void>;
}

const describeWindow = ({ start, end }: TimeWindow): string =>
  `[${new Date(start).toString()}, ${new Date(end).toString()}]`;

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

  const loadMetadata = async (name: string, { cause, signal }: Attempt): Promise<VariableMetadata | null> => {
    const known = currentSeries(name).metadata;
    // A PV without details may go on again. Auto scroll does not ask, because that would double its requests.
    if (known !== null && (hasDetails(known) || cause === "follow")) {
      return known;
    }
    const reply = await archiver.metadata(name, signal);
    signal.throwIfAborted();
    if (reply.kind !== "found" && known !== null) {
      return known;
    }
    if (reply.kind === "missing") {
      return null;
    }
    // The archiver sends no details of a paused PV, but it has the samples.
    const details = reply.kind === "found" ? reply.metadata : UNKNOWN_DETAILS;
    const metadata = known === null ? details : completedWith(details, { unit: known.EGU, precision: known.PREC });
    setSeries(name, { metadata });
    return metadata;
  };

  const optimizeIfUndecided = (name: string, metadata: VariableMetadata | null): void => {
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

  const noticeMissingReference = (name: string, { reference, offset }: HeldSamples, cause: LoadCause): void => {
    if (reference !== null && offset === null && cause !== "follow") {
      const time = new Date(reference).toString();
      notify("warning", "Diff", `${name} has no number at Diff Time, so no difference is shown [${time}]`);
    }
  };

  const showLoaded = (
    name: string,
    metadata: VariableMetadata,
    held: HeldSamples,
    { cause, isLate }: Attempt
  ): void => {
    const reachesEnd = held.coverage.end >= currentView().window.end;
    const updates = cause === "follow" && isLate() && !reachesEnd ? "late" : "current";
    setSeries(name, { metadata: completedWith(metadata, held.description), status: "plotted", updates, held });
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
      const metadata = await loadMetadata(askedName, attempt);
      optimizeIfUndecided(askedName, metadata);
      const variable = variableNamed(askedName);
      if (variable === undefined) {
        return;
      }
      const held = await loadSamples(variable, isFirstLoad, attempt);
      signal.throwIfAborted();
      if (metadata === null) {
        throw new Error(`The archiver has no metadata of ${askedName}`);
      }
      name = metadata.pvName ?? askedName;
      if (adoptReportedName(askedName, name)) {
        const kept = withoutDistantSamples(held, window, cause, currentView().variables.length);
        showLoaded(name, metadata, kept, attempt);
        if (isFirstLoad && holdsStructure(metadata)) {
          const advice = "View Data and the Excel file have its values.";
          notify("warning", "Chart", `${name} holds a structure, which cannot be drawn. ${advice}`);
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
    const kept = [...store.get().series].filter(([name]) => names.has(name));
    if (kept.length < store.get().series.size) {
      store.set((state) => ({ ...state, series: new Map(kept) }));
    }
  };

  const isGivenUp = (name: string, cause: LoadCause): boolean =>
    cause === "follow" && currentSeries(name).status === "failed";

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
    finished: () => running.finished(),
  };
}
