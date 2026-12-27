import type { Archiver } from "../archiver/archiver";
import { type EpochMs, lengthOf, type TimeWindow } from "../core/timeWindow";
import { amend, record, redo, undo } from "../domain/history";
import { UNIT_MILLISECONDS } from "../domain/periods";
import type { LoadCause } from "../domain/loadPlan";
import { DEFAULT_BINS, expectsManySamples, type Variable } from "../domain/variable";
import * as views from "../domain/view";
import { formatLink } from "../link/formatLink";
import { type LinkFault, parseLink } from "../link/parseLink";
import { createActivity, describeError, type Notify } from "./activity";
import { createAddressWriter } from "./addressWriter";
import type { Clock } from "./clock";
import { queueRequests } from "./requestQueue";
import { createSeriesLoader } from "./seriesLoader";
import { openingState, seriesOf, type ViewerState, viewOf } from "./state";
import { createStore, type Store } from "./store";
import { needsRetry } from "./updates";

const AUTO_SCROLL_PERIOD = 5 * UNIT_MILLISECONDS.second;
const SHORTEST_AUTO_SCROLL = 30 * UNIT_MILLISECONDS.second;
const FIRST_PRESET_WITHOUT_AUTO_SCROLL = UNIT_MILLISECONDS.hour;

const OPTIMIZED_NOTICE =
  "In order to reduce the data amount retrieved from server, an optimization is used. Each point corresponds to an average calculated over its neighborhood.";
const STOPPED_NOTICE = "It was switched off. The plot no longer follows the present.";
const DIFFERENCE_NOTICE =
  "In order to reduce show the difference of the data from a value in a certain time point, a differentiation is used. Each point corresponds to the real value subtracted the comparison value.";

export interface AddressBar {
  read(): string;
  push(query: string): void;
  replace(query: string): void;
}

export interface Preferences {
  isSingleTooltip(): boolean;
  setSingleTooltip(isSingle: boolean): void;
}

export interface ViewerOptions {
  readonly archiver: Archiver;
  readonly clock: Clock;
  readonly address: AddressBar;
  readonly preferences: Preferences;
}

export interface ChosenVariable {
  readonly name: string;
  readonly optimized: boolean | "undecided";
  readonly difference: boolean;
}

type VariableOption = Partial<Pick<Variable, "optimized" | "bins" | "difference" | "visible" | "color">>;

export interface Viewer {
  readonly state: Pick<Store<ViewerState>, "get" | "subscribe">;
  readonly archiver: Pick<Archiver, "searchNames" | "metadata">;
  open(): Promise<void>;
  settled(): Promise<void>;
  visitAddress(): Promise<void>;
  plot(chosen: readonly ChosenVariable[]): Promise<void>;
  retry(name: string): Promise<void>;
  retryAll(): Promise<void>;
  remove(name: string): Promise<void>;
  change(name: string, option: VariableOption): Promise<void>;
  show(names: ReadonlySet<string>, visible: boolean): void;
  changeAxis(unit: string, change: Partial<views.AxisSettings>): void;
  setAnchor(anchor: views.Anchor): void;
  setReference(reference: EpochMs): Promise<void>;
  choosePreset(milliseconds: number): Promise<void>;
  chooseInterval(milliseconds: number): Promise<void>;
  moveEdge(anchor: views.Anchor, time: EpochMs): Promise<void>;
  step(direction: -1 | 1): Promise<void>;
  goToPresent(): Promise<void>;
  panBy(milliseconds: number): Promise<void>;
  zoomTo(window: TimeWindow): Promise<void>;
  undo(): Promise<void>;
  redo(): Promise<void>;
  toggleZooming(): void;
  toggleAutoScroll(): void;
  leavePresent(): void;
  catchUp(): void;
  toggleSingleTooltip(): void;
  toggleSeparateAxes(): void;
  notify: Notify;
}

interface AddressedView {
  readonly view: views.View;
  readonly faults: readonly LinkFault[];
}

function describeFault(fault: LinkFault): string {
  switch (fault.kind) {
    case "unreadable":
      return "The link cannot be read. Part of it may be missing. Copy it again from where it came from.";
    case "incomplete":
      return "The end of the link is missing, so PVs or dates may be missing too. Copy it again from where it came from.";
    case "date":
      return `The date "${fault.text}" of "${fault.parameter}" cannot be read, so it was ignored.`;
  }
}

function viewOfAddress(query: string, now: EpochMs): AddressedView {
  const { variables, window, reference, faults } = parseLink(query, now);
  const emptyView =
    window === null ? views.setReference(views.openingView(now), reference) : views.linkedView(window, reference, now);
  return { view: views.addVariables(emptyView, variables), faults };
}

export function createViewer({ archiver, clock, address, preferences }: ViewerOptions): Viewer {
  const opened = viewOfAddress(address.read(), clock.now());
  const store = createStore<ViewerState>(openingState(opened.view, preferences.isSingleTooltip()));
  const activity = createActivity(store, clock);
  const { notify } = activity;
  const counted = activity.countRequests(queueRequests(archiver, clock));
  let stopScrolling: () => void = () => undefined;
  let catchUp: () => void = () => undefined;

  const link = createAddressWriter(
    address,
    clock,
    () => formatLink(viewOf(store.get())),
    (error) => notify("warning", "Address", `The link in the address bar is out of date, error ${describeError(error)}`)
  );
  const reportFaults = (faults: readonly LinkFault[]): void => {
    for (const fault of faults) {
      notify("warning", "Link", describeFault(fault));
    }
  };
  const loader = createSeriesLoader(store, counted, clock, notify, () => link.correct());

  const noticeReducedData = (): void => {
    const { variables } = viewOf(store.get());
    if (variables.some(({ optimized }) => optimized)) {
      notify("warning", "Data is being optimized", OPTIMIZED_NOTICE);
    }
    if (variables.some(({ difference }) => difference)) {
      notify("warning", "Data is being differenciated", DIFFERENCE_NOTICE);
    }
  };

  const allNames = (): readonly string[] => viewOf(store.get()).variables.map(({ name }) => name);

  const loadChanges = async (before: views.View, cause: LoadCause): Promise<void> => {
    link.record();
    await loader.load(views.namesToLoad(before, viewOf(store.get())), cause);
  };

  const apply = (change: (view: views.View) => views.View): boolean => {
    const before = viewOf(store.get());
    const next = change(before);
    if (next === before) {
      return false;
    }
    link.finishCorrection();
    store.set((state) => ({ ...state, history: record(state.history, next) }));
    return true;
  };

  const act = async (change: (view: views.View) => views.View, cause: LoadCause = "reload"): Promise<void> => {
    const before = viewOf(store.get());
    if (apply(change)) {
      await loadChanges(before, cause);
    }
  };

  const optimizeLargeOnes = (view: views.View): views.View =>
    views.optimizeVariables(view, (name) => {
      const { metadata } = seriesOf(store.get(), name);
      return metadata !== null && expectsManySamples(metadata, lengthOf(view.window));
    });

  const isAutoScrolling = (): boolean => store.get().isAutoScrolling;

  const stopAutoScroll = (): void => {
    stopScrolling();
    store.set((state) => ({ ...state, isAutoScrolling: false }));
  };

  const leavePresent = (): void => {
    if (isAutoScrolling()) {
      stopAutoScroll();
      notify("info", "Auto scroll", STOPPED_NOTICE);
    }
  };

  const startAutoScroll = (): void => {
    let stopTimer: () => void = () => undefined;
    const scroll = (cause: LoadCause): void => {
      stopTimer();
      stopTimer = clock.after(AUTO_SCROLL_PERIOD, () => scroll("follow"));
      store.set((state) => ({
        ...state,
        history: amend(state.history, views.goToPresent(viewOf(state), clock.now())),
      }));
      link.replace();
      void loader.load(allNames(), cause);
    };
    stopScrolling = () => stopTimer();
    catchUp = () => scroll("follow");
    store.set((state) => ({ ...state, isAutoScrolling: true }));
    scroll("reload");
  };

  const move = async (change: (view: views.View) => views.View, cause: LoadCause): Promise<void> => {
    leavePresent();
    await act(change, cause);
  };

  const travel = async (step: typeof undo): Promise<void> => {
    leavePresent();
    link.finishCorrection();
    const { history } = store.get();
    store.set((state) => ({ ...state, history: step(state.history) }));
    if (store.get().history !== history) {
      await loadChanges(history.present, "move");
    }
  };

  const chooseInterval = async (milliseconds: number, stopsAutoScroll: boolean): Promise<void> => {
    if (stopsAutoScroll) {
      leavePresent();
    }
    await act((view) => optimizeLargeOnes(views.chooseInterval(view, milliseconds, clock.now())));
    noticeReducedData();
  };

  return {
    state: store,
    archiver: counted,
    notify,
    async open() {
      reportFaults(opened.faults);
      await loader.load(allNames(), "move");
      if (viewOf(store.get()).variables.length > 0) {
        link.replace();
      }
      noticeReducedData();
    },
    settled: () => loader.finished(),
    async visitAddress() {
      link.forgetCorrection();
      const query = address.read();
      const before = viewOf(store.get());
      if (query === formatLink(before)) {
        return;
      }
      leavePresent();
      const visited = viewOfAddress(query, clock.now());
      apply((view) => views.revisit(view, visited.view));
      reportFaults(visited.faults);
      await loader.load(views.namesToLoad(before, viewOf(store.get())), "move");
    },
    async plot(chosen) {
      const added = chosen.map(({ name, optimized, difference }): views.NewVariable => ({
        name,
        difference,
        optimized: optimized === true,
        bins: DEFAULT_BINS,
        color: null,
      }));
      const { variables } = viewOf(store.get());
      const isNew = ({ name }: ChosenVariable): boolean => variables.every((variable) => variable.name !== name);
      const undecided = chosen.filter(({ optimized }) => optimized === "undecided").filter(isNew);
      loader.decideOptimization(undecided.map(({ name }) => name));
      await act((view) => views.addVariables(view, added));
      noticeReducedData();
    },
    async retry(name) {
      await loader.load([name], "reload");
    },
    async retryAll() {
      const state = store.get();
      await loader.load(
        allNames().filter((name) => needsRetry(seriesOf(state, name))),
        "reload"
      );
    },
    async remove(name) {
      await act((view) => views.removeVariable(view, name));
    },
    async change(name, option) {
      const isDrawnOnly = Object.keys(option).every((key) => key === "visible" || key === "color");
      if (isDrawnOnly) {
        apply((view) => views.changeVariable(view, name, option));
        link.record();
        return;
      }
      await act((view) => views.changeVariable(view, name, option));
    },
    show(names, visible) {
      apply((view) => views.showVariables(view, names, visible));
    },
    changeAxis(unit, change) {
      apply((view) => views.changeAxis(view, unit, change));
    },
    setAnchor(anchor) {
      apply((view) => views.setAnchor(view, anchor));
    },
    async setReference(reference) {
      await act((view) => views.setReference(view, reference));
    },
    choosePreset: (milliseconds) => chooseInterval(milliseconds, milliseconds >= FIRST_PRESET_WITHOUT_AUTO_SCROLL),
    chooseInterval: (milliseconds) => chooseInterval(milliseconds, milliseconds < SHORTEST_AUTO_SCROLL),
    moveEdge: (anchor, time) =>
      move((view) => views.moveTo(views.setAnchor(view, anchor), time, clock.now()), "reload"),
    step: (direction) => move((view) => views.stepTime(view, direction, clock.now()), "reload"),
    goToPresent: () => act((view) => views.goToPresent(view, clock.now())),
    async panBy(milliseconds) {
      if (!isAutoScrolling() || views.leavesPresent(viewOf(store.get()), milliseconds)) {
        await move((view) => views.panBy(view, milliseconds, clock.now()), "move");
      }
    },
    async zoomTo(window) {
      store.set((state) => ({ ...state, isZooming: false }));
      await move((view) => optimizeLargeOnes(views.zoomTo(view, window)), "move");
      noticeReducedData();
    },
    undo: () => travel(undo),
    redo: () => travel(redo),
    toggleZooming() {
      store.set((state) => ({ ...state, isZooming: !state.isZooming }));
    },
    toggleAutoScroll() {
      if (isAutoScrolling()) {
        stopAutoScroll();
      } else {
        startAutoScroll();
      }
    },
    leavePresent,
    catchUp() {
      if (isAutoScrolling()) {
        catchUp();
      }
    },
    toggleSingleTooltip() {
      const isSingleTooltip = !store.get().isSingleTooltip;
      preferences.setSingleTooltip(isSingleTooltip);
      store.set((state) => ({ ...state, isSingleTooltip }));
    },
    toggleSeparateAxes() {
      store.set((state) => ({ ...state, hasSeparateAxes: !state.hasSeparateAxes }));
    },
  };
}
