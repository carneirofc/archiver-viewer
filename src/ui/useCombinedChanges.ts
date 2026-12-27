import { useEffect, useRef } from "react";

const LONGEST_WAIT = 200;

export type MayWait<Value> = (value: Value, applied: Value | null) => boolean;

export function useCombinedChanges<Value extends object>(
  value: Value,
  mayWait: MayWait<Value>,
  apply: (value: Value) => void
): void {
  const applied = useRef<Value | null>(null);
  const waitingSince = useRef<number | null>(null);
  useEffect(() => {
    const applyNow = (): void => {
      waitingSince.current = null;
      applied.current = value;
      apply(value);
    };
    if (value === applied.current) {
      return undefined;
    }
    if (!mayWait(value, applied.current)) {
      applyNow();
      return undefined;
    }
    waitingSince.current ??= performance.now();
    const timer = setTimeout(applyNow, waitingSince.current + LONGEST_WAIT - performance.now());
    return () => clearTimeout(timer);
  }, [value, mayWait, apply]);
}
