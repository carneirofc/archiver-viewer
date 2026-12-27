import { useEffect, useRef } from "react";

export interface Pending<Value> {
  readonly applied: Value | null;
  readonly waited: number;
  readonly sinceApplied: number;
}

export type DelayOf<Value> = (value: Value, pending: Pending<Value>) => number;

export function useCombinedChanges<Value extends object>(
  value: Value,
  delayOf: DelayOf<Value>,
  apply: (value: Value) => void
): void {
  const applied = useRef<Value | null>(null);
  const appliedAt = useRef(-Infinity);
  const waitingSince = useRef<number | null>(null);
  useEffect(() => {
    const applyNow = (): void => {
      waitingSince.current = null;
      applied.current = value;
      appliedAt.current = performance.now();
      apply(value);
    };
    if (value === applied.current) {
      return undefined;
    }
    const now = performance.now();
    const waited = now - (waitingSince.current ?? now);
    const delay = delayOf(value, { applied: applied.current, waited, sinceApplied: now - appliedAt.current });
    if (delay <= 0) {
      applyNow();
      return undefined;
    }
    waitingSince.current ??= now;
    const timer = setTimeout(applyNow, delay);
    return () => clearTimeout(timer);
  }, [value, delayOf, apply]);
}
