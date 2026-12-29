import { ArchiverError } from "../archiver/errors";
import type { Clock } from "./clock";
import type { PatientArchiver } from "./requestQueue";
import type { Alert, AlertLevel, ViewerState } from "./state";
import type { Store } from "./store";

const MOST_ALERTS = 100;

export type Notify = (level: AlertLevel, title: string, message: string) => void;

export interface Activity {
  readonly notify: Notify;
  countRequests(archiver: PatientArchiver): PatientArchiver;
}

export const describeError = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : "unknown error";

export function explainError(error: unknown): string {
  if (error instanceof ArchiverError) {
    return error.reason;
  }
  return error instanceof Error ? error.message : "The reason is not known";
}

function untilCancelled<Result>(signal: AbortSignal, request: () => Promise<Result>): Promise<Result> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const giveUp = (): void => reject(signal.reason as Error);
    signal.addEventListener("abort", giveUp, { once: true });
    request()
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", giveUp));
  });
}

export function createActivity(store: Store<ViewerState>, clock: Clock): Activity {
  let lastId = 0;

  const changePending = (change: 1 | -1): void =>
    store.set((state) => ({ ...state, pendingRequests: state.pendingRequests + change }));

  const counted = async <Result>(signal: AbortSignal, request: () => Promise<Result>): Promise<Result> => {
    changePending(1);
    try {
      return await untilCancelled(signal, request);
    } finally {
      changePending(-1);
    }
  };

  return {
    notify(level, title, message) {
      const alert: Alert = { id: ++lastId, time: clock.now(), level, title, message };
      store.set((state) => ({ ...state, alerts: [alert, ...state.alerts].slice(0, MOST_ALERTS) }));
    },
    countRequests: (archiver) => ({
      searchNames: (text, signal) => counted(signal, () => archiver.searchNames(text, signal)),
      metadata: (name, signal) => counted(signal, () => archiver.metadata(name, signal)),
      samples: (request, signal, limits, onReply) =>
        counted(signal, () => archiver.samples(request, signal, limits, onReply)),
    }),
  };
}
