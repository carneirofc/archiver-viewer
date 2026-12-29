import type { MetadataReply } from "../archiver/metadata";
import type { Clock } from "./clock";
import type { PatientArchiver } from "./requestQueue";

const FIRST_RETRY_AFTER = 30_000;
const LONGEST_RETRY_AFTER = 600_000;

export interface DetailsLoader {
  /** The answer about a PV. A request that is still open is shared, and goes on when nobody waits for it. */
  ask(name: string): Promise<MetadataReply>;
  /** Whether the details could not be loaded and are asked again later. */
  willRetry(name: string): boolean;
  keepOnly(names: ReadonlySet<string>): void;
}

interface OpenRequest {
  readonly controller: AbortController;
  readonly reply: Promise<MetadataReply>;
}

/**
 * Asks for the details of PVs, and again when that failed. The retries go one after the other and end with the first
 * that fails again, so an archiver in trouble gets one request for all PVs, at longer and longer intervals.
 */
export function createDetailsLoader(
  archiver: Pick<PatientArchiver, "metadata">,
  clock: Clock,
  isWanted: (name: string) => boolean,
  onReply: (name: string, reply: MetadataReply) => void
): DetailsLoader {
  const open = new Map<string, OpenRequest>();
  const failed = new Set<string>();
  let retryAfter = FIRST_RETRY_AFTER;
  let isRetryPlanned = false;

  const planRetry = (): void => {
    if (!isRetryPlanned && failed.size > 0) {
      isRetryPlanned = true;
      clock.after(retryAfter, () => void retry());
    }
  };

  const request = async (name: string, signal: AbortSignal): Promise<MetadataReply> => {
    const reply = await archiver.metadata(name, signal).catch((): MetadataReply => ({ kind: "failed" }));
    if (signal.aborted) {
      return reply;
    }
    open.delete(name);
    if (reply.kind === "failed") {
      failed.add(name);
      planRetry();
    }
    onReply(name, reply);
    return reply;
  };

  const ask = (name: string): Promise<MetadataReply> => {
    const asked = open.get(name);
    if (asked !== undefined) {
      return asked.reply;
    }
    failed.delete(name);
    const controller = new AbortController();
    const reply = request(name, controller.signal);
    open.set(name, { controller, reply });
    return reply;
  };

  const retry = async (): Promise<void> => {
    for (const name of [...failed]) {
      failed.delete(name);
      if (!isWanted(name)) {
        continue;
      }
      // biome-ignore lint/performance/noAwaitInLoops: the next PV is asked about only if this one is answered
      const { kind } = await ask(name);
      if (kind === "failed") {
        retryAfter = Math.min(2 * retryAfter, LONGEST_RETRY_AFTER);
        break;
      }
      retryAfter = FIRST_RETRY_AFTER;
    }
    isRetryPlanned = false;
    planRetry();
  };

  return {
    ask,
    willRetry: (name) => failed.has(name),
    keepOnly(names) {
      for (const [name, { controller }] of open) {
        if (!names.has(name)) {
          controller.abort();
          open.delete(name);
        }
      }
      for (const name of failed) {
        if (!names.has(name)) {
          failed.delete(name);
        }
      }
    },
  };
}
