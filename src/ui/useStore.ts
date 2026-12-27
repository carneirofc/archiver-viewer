import { useSyncExternalStore } from "react";
import type { ViewerState } from "../app/state";
import type { Store } from "../app/store";
import { useServices } from "./services";

export function useStore<State, Part>(
  store: Pick<Store<State>, "get" | "subscribe">,
  select: (state: State) => Part
): Part {
  return useSyncExternalStore(store.subscribe, () => select(store.get()));
}

export const useViewerState = <Part>(select: (state: ViewerState) => Part): Part =>
  useStore(useServices().viewer.state, select);
