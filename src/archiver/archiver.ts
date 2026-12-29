import type { Samples } from "../core/samples";
import { type ArchiverLocation, matchingNamesUrl, metadataUrls, type SampleRequest, samplesUrl } from "./addresses";
import { ArchiverError } from "./errors";
import { type MetadataReply, parseMetadata } from "./metadata";
import type { LoadSamples } from "./workerPool";

const SEARCH_TIMEOUT = 10_000;
const METADATA_TIMEOUT = 10_000;
const NOT_FOUND = 404;
/** What is said about a PV when several appliances answer without details of it. */
const MOST_TELLING = ["empty", "failed", "missing"] as const;

export interface Archiver {
  searchNames(text: string, signal: AbortSignal): Promise<readonly string[]>;
  metadata(name: string, signal: AbortSignal): Promise<MetadataReply>;
  samples(request: SampleRequest, signal: AbortSignal): Promise<Samples | null>;
}

async function withDeadline<Result>(
  signal: AbortSignal,
  milliseconds: number,
  task: (limited: AbortSignal) => Promise<Result>
): Promise<Result> {
  const controller = new AbortController();
  const cancel = (): void => controller.abort(signal.reason);
  const timer = setTimeout(() => controller.abort(new Error("The archiver took too long to answer")), milliseconds);
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    return await task(controller.signal);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
}

function parsedOrNull(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function createUnknownArchiver(): Archiver {
  const refuse = () => Promise.reject(new Error("The address of the archiver is not known"));
  return { searchNames: refuse, metadata: refuse, samples: refuse };
}

export function createArchiver(location: ArchiverLocation, loadSamples: LoadSamples, request: typeof fetch): Archiver {
  const { address } = location;
  const requestMetadata = async (url: string, signal: AbortSignal): Promise<MetadataReply> => {
    try {
      return await withDeadline(signal, METADATA_TIMEOUT, async (limited) => {
        const response = await request(url, { signal: limited });
        if (response.status === 200) {
          return parseMetadata(await response.text());
        }
        return { kind: response.status === NOT_FOUND ? "missing" : "failed" };
      });
    } catch {
      signal.throwIfAborted();
      return { kind: "failed" };
    }
  };

  return {
    async searchNames(text, signal) {
      const url = matchingNamesUrl(address, text);
      const reply = await withDeadline(signal, SEARCH_TIMEOUT, async (limited) => {
        const response = await request(url, { signal: limited });
        if (response.status !== 200) {
          throw new ArchiverError("status", url, response.status);
        }
        return parsedOrNull(await response.text());
      });
      if (!Array.isArray(reply)) {
        throw new ArchiverError("malformed", url);
      }
      return reply.filter((name) => typeof name === "string");
    },
    async metadata(name, signal) {
      const answers = new Set<MetadataReply["kind"]>();
      for (const url of metadataUrls(location, name)) {
        // biome-ignore lint/performance/noAwaitInLoops: the next address is asked only if this one has no details
        const reply = await requestMetadata(url, signal);
        if (reply.kind === "found") {
          return reply;
        }
        answers.add(reply.kind);
      }
      return { kind: MOST_TELLING.find((kind) => answers.has(kind)) ?? "missing" };
    },
    samples: (sampleRequest, signal) => loadSamples(samplesUrl(address, sampleRequest), signal),
  };
}
