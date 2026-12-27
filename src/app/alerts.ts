import type { Clock } from "./clock";
import type { Alert, AlertLevel, ViewerState } from "./state";
import type { Store } from "./store";

const MOST_ALERTS = 100;

export type Notify = (level: AlertLevel, title: string, message: string) => void;

export const describeError = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : "unknown error";

export function createNotifier(store: Store<ViewerState>, clock: Clock): Notify {
  let lastId = 0;
  return (level, title, message) => {
    const alert: Alert = { id: ++lastId, time: clock.now(), level, title, message };
    store.set((state) => ({ ...state, alerts: [alert, ...state.alerts].slice(0, MOST_ALERTS) }));
  };
}
