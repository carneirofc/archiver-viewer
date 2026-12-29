import { createContext, useContext } from "react";
import type { ClockState } from "../app/clockCheck";
import type { Installation } from "../app/installation";
import type { Search } from "../app/search";
import type { Viewer } from "../app/viewer";
import type { ChartPoint } from "../chart/drawing";
import type { ChartLayout } from "../chart/layout";
import type { Scale } from "../chart/scale";
import { createStore, type Store } from "../app/store";

export interface PlotLayout {
  readonly layout: ChartLayout;
  readonly scales: readonly Scale[];
}

export interface Services {
  readonly viewer: Viewer;
  readonly search: Search;
  readonly version: string;
  readonly installation: Pick<Installation, "title" | "logos">;
  readonly now: () => number;
  readonly clocks: Pick<Store<ClockState>, "get" | "subscribe">;
  readonly exportFile: (viewer: Viewer) => Promise<void>;
  readonly cursor: Store<ChartPoint | null>;
  readonly panned: Store<number>;
  readonly plotLayout: Store<PlotLayout | null>;
}

export const plotStores = (): Pick<Services, "cursor" | "panned" | "plotLayout"> => ({
  cursor: createStore<ChartPoint | null>(null),
  panned: createStore(0),
  plotLayout: createStore<PlotLayout | null>(null),
});

export const ServicesContext = createContext<Services | null>(null);

export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (services === null) {
    throw new Error("The interface is drawn outside of its services");
  }
  return services;
}
