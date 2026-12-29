import { UNIT_MILLISECONDS } from "../domain/periods";
import type { Clock } from "./clock";
import { createStore, type Store } from "./store";

const { second: SECOND, minute: MINUTE } = UNIT_MILLISECONDS;
const CHECK_PERIOD = 5 * MINUTE;
const RETRY_PERIOD = MINUTE;
const DEADLINE = 5 * SECOND;
/** Ages are told in whole minutes, so less than one does not matter. */
const LARGEST_SMALL_DIFFERENCE = MINUTE;

/** How the clock of the computer compares with the one of the server. Null as long as that is not known. */
export interface ClockComparison {
  /** Zero when they agree but for a small difference, which nobody has to know about. */
  readonly difference: number;
}

export type ClockState = ClockComparison | null;

export const CLOCKS_AGREE: ClockComparison = { difference: 0 };

/** The clock of the server when it answered. A cache can add the age of its copy to the time of the original. */
function serverTimeOf({ headers }: Response): readonly [earliest: number, latest: number] | null {
  const time = Date.parse(headers.get("Date") ?? "");
  const age = Number(headers.get("Age") ?? 0) * SECOND;
  return Number.isNaN(time) ? null : [time, time + SECOND + (age > 0 ? age : 0)];
}

/**
 * Compares the clock of the computer with the one of the server of the page. The archiver sends its time as well, but
 * the browser does not show it to a page from another address.
 */
export async function compareClocks(
  address: string,
  request: typeof fetch,
  now: () => number
): Promise<ClockComparison | null> {
  try {
    const sentAt = now();
    const reply = await request(address, {
      method: "HEAD",
      cache: "no-store",
      signal: AbortSignal.timeout(DEADLINE),
    });
    const answeredAt = now();
    const serverTime = serverTimeOf(reply);
    if (serverTime === null) {
      return null;
    }
    const [earliest, latest] = serverTime;
    const difference = Math.max(earliest - answeredAt, sentAt - latest, 0);
    return difference > LARGEST_SMALL_DIFFERENCE ? { difference } : CLOCKS_AGREE;
  } catch {
    return null;
  }
}

/** Repeats the comparison, because a clock can be changed. While the server does not answer, the last one holds. */
export function watchClocks(
  compare: () => Promise<ClockState>,
  clock: Clock
): Pick<Store<ClockState>, "get" | "subscribe"> {
  const state = createStore<ClockState>(null);
  const check = async (): Promise<void> => {
    const result = await compare();
    state.set((known) => (result === null || result.difference === known?.difference ? known : result));
    clock.after(result === null ? RETRY_PERIOD : CHECK_PERIOD, () => void check());
  };
  void check();
  return state;
}
