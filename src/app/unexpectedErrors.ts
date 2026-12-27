import { describeError, type Notify } from "./activity";

export function reportUnexpectedErrors(target: EventTarget, notify: Notify): () => void {
  const reported = new Set<string>();
  const report = (error: unknown): void => {
    const description = describeError(error);
    if (!reported.has(description)) {
      reported.add(description);
      notify("error", "Unexpected error", description);
    }
  };
  const onError = (event: Event): void => {
    if (event instanceof ErrorEvent && event.error instanceof Error) {
      report(event.error);
    }
  };
  const onRejection = (event: Event): void => report("reason" in event ? event.reason : undefined);
  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);
  return () => {
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onRejection);
  };
}
