import { MOST_MATCHING_NAMES } from "../archiver/addresses";
import type { Archiver } from "../archiver/archiver";
import type { MetadataReply } from "../archiver/metadata";
import { expectsManySamples, UNKNOWN_DETAILS, type VariableMetadata } from "../domain/variable";
import { describeError, type Notify } from "./activity";
import { createStore, type Store } from "./store";
import type { ChosenVariable } from "./viewer";

const DETAILS_AT_ONCE = 24;
const DETAILS_SHOWN_EVERY = 100;

type Details =
  | { readonly kind: "loading" }
  | { readonly kind: "plottable"; readonly metadata: VariableMetadata }
  | { readonly kind: "paused"; readonly reason: string; readonly metadata: VariableMetadata }
  | { readonly kind: "failed"; readonly reason: string }
  | { readonly kind: "unavailable"; readonly reason: string };

export interface SearchResult {
  readonly name: string;
  readonly details: Details;
  readonly isSelected: boolean;
  readonly optimized: boolean;
  readonly difference: boolean;
  readonly hasChosenOptimize: boolean;
}

export interface SearchState {
  readonly run: number;
  readonly text: string;
  readonly status: "closed" | "searching" | "open";
  readonly results: readonly SearchResult[];
  readonly mayHaveMore: boolean;
}

type ResultOption = "isSelected" | "optimized" | "difference";

export interface Search {
  readonly state: Pick<Store<SearchState>, "get" | "subscribe">;
  run(text: string): Promise<void>;
  choose(name: string, option: ResultOption, isChosen: boolean): void;
  selectAll(isSelected: boolean): void;
  take(): readonly ChosenVariable[];
  close(): void;
}

const CLOSED: SearchState = { run: 0, text: "", status: "closed", results: [], mayHaveMore: false };

const newResult = (name: string): SearchResult => ({
  name,
  details: { kind: "loading" },
  isSelected: false,
  optimized: false,
  difference: false,
  hasChosenOptimize: false,
});

export const canBePlotted = ({ details }: SearchResult): boolean => details.kind !== "unavailable";

function detailsOf(reply: MetadataReply): Details {
  if (reply.kind === "failed") {
    return { kind: "failed", reason: "Details could not be loaded" };
  }
  if (reply.kind === "missing") {
    return { kind: "unavailable", reason: "Without details" };
  }
  if (reply.kind === "empty") {
    return { kind: "paused", reason: "Paused or without details", metadata: UNKNOWN_DETAILS };
  }
  const { metadata } = reply;
  if (!metadata.scalar) {
    return { kind: "unavailable", reason: "Holds more than one value" };
  }
  return metadata.paused ? { kind: "paused", reason: "Paused", metadata } : { kind: "plottable", metadata };
}

export function createSearch(
  archiver: Pick<Archiver, "searchNames" | "metadata">,
  notify: Notify,
  windowLength: () => number
): Search {
  const store = createStore<SearchState>(CLOSED);
  let running = new AbortController();

  const changeResults = (change: (result: SearchResult) => SearchResult): void =>
    store.set((state) => ({ ...state, results: state.results.map(change) }));

  const withDetails = (result: SearchResult, details: Details): SearchResult => ({
    ...result,
    details,
    isSelected: result.isSelected && details.kind !== "unavailable",
    optimized: result.hasChosenOptimize
      ? result.optimized
      : "metadata" in details && expectsManySamples(details.metadata, windowLength()),
  });

  const requestDetails = async (name: string, signal: AbortSignal): Promise<Details> => {
    try {
      return detailsOf(await archiver.metadata(name, signal));
    } catch {
      return detailsOf({ kind: "failed" });
    }
  };

  const fillDetails = async (names: readonly string[], signal: AbortSignal): Promise<void> => {
    const queue = names.values();
    const arrived = new Map<string, Details>();
    let flushing: ReturnType<typeof setTimeout> | undefined;
    const flush = (): void => {
      clearTimeout(flushing);
      flushing = undefined;
      if (signal.aborted) {
        return;
      }
      changeResults((result) => {
        const details = arrived.get(result.name);
        return details === undefined ? result : withDetails(result, details);
      });
      arrived.clear();
    };
    const work = async (): Promise<void> => {
      for (const name of queue) {
        if (signal.aborted) {
          return;
        }
        // biome-ignore lint/performance/noAwaitInLoops: DETAILS_AT_ONCE workers share the queue to limit the requests
        arrived.set(name, await requestDetails(name, signal));
        flushing ??= setTimeout(flush, DETAILS_SHOWN_EVERY);
      }
    };
    await Promise.all(Array.from({ length: DETAILS_AT_ONCE }, work));
    flush();
  };

  const close = (): void => {
    running.abort();
    store.set(({ run }) => ({ ...CLOSED, run }));
  };

  return {
    state: store,
    async run(text) {
      running.abort();
      running = new AbortController();
      const { signal } = running;
      store.set(({ run }) => ({ ...CLOSED, run: run + 1, text, status: "searching" }));
      try {
        const found = await archiver.searchNames(text, signal);
        const names = [...new Set(found)];
        const mayHaveMore = found.length >= MOST_MATCHING_NAMES;
        signal.throwIfAborted();
        store.set((state) => ({ ...state, status: "open", results: names.map(newResult), mayHaveMore }));
        await fillDetails(names, signal);
      } catch (error) {
        if (!signal.aborted) {
          store.set(({ run }) => ({ ...CLOSED, run }));
          notify("error", "Query PV", `Failed to search PVs using ${text} ${describeError(error)}`);
        }
      }
    },
    choose(name, option, isChosen) {
      changeResults((result) => {
        if (result.name !== name || !canBePlotted(result)) {
          return result;
        }
        const isSelected = option === "isSelected" ? isChosen : result.isSelected || isChosen;
        return {
          ...result,
          [option]: isChosen,
          isSelected,
          hasChosenOptimize: result.hasChosenOptimize || option === "optimized",
        };
      });
    },
    selectAll(isSelected) {
      changeResults((result) => ({ ...result, isSelected: isSelected && canBePlotted(result) }));
    },
    take() {
      const chosen = store
        .get()
        .results.filter(({ isSelected }) => isSelected)
        .map(({ name, details, optimized, difference, hasChosenOptimize }) => {
          const isUndecided = !hasChosenOptimize && (details.kind === "loading" || details.kind === "failed");
          return { name, difference, optimized: isUndecided ? ("undecided" as const) : optimized };
        });
      close();
      return chosen;
    },
    close,
  };
}
