import type { EpochMs } from "../core/timeWindow";
import type { Clock } from "./clock";
import type { AddressBar } from "./viewer";

const CORRECTION_PERIOD = 1000;

export interface AddressWriter {
  record(): void;
  replace(): void;
  correct(): void;
  finishCorrection(): void;
  forgetCorrection(): void;
}

export function createAddressWriter(
  address: AddressBar,
  clock: Clock,
  formatQuery: () => string,
  onFailure: (error: unknown) => void
): AddressWriter {
  let correctedAt: EpochMs = -Infinity;
  let cancelCorrection: (() => void) | null = null;

  const forgetCorrection = (): void => {
    cancelCorrection?.();
    cancelCorrection = null;
  };

  const update = (write: (query: string) => void): void => {
    forgetCorrection();
    try {
      const query = formatQuery();
      if (query !== address.read()) {
        write(query);
      }
    } catch (error) {
      onFailure(error);
    }
  };

  const replace = (): void => update((query) => address.replace(query));

  const correctNow = (): void => {
    correctedAt = clock.now();
    replace();
  };

  return {
    record: () => update((query) => address.push(query)),
    replace,
    correct() {
      const elapsed = clock.now() - correctedAt;
      if (elapsed < 0 || elapsed >= CORRECTION_PERIOD) {
        correctNow();
      } else {
        cancelCorrection ??= clock.after(CORRECTION_PERIOD - elapsed, correctNow);
      }
    },
    finishCorrection() {
      if (cancelCorrection !== null) {
        replace();
      }
    },
    forgetCorrection,
  };
}
