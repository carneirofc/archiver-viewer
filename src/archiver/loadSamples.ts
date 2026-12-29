import type { Samples } from "../core/samples";
import { decodeReply } from "./decodeReply";
import { ArchiverError } from "./errors";

const REFUSAL = "Bad Request";

export async function loadSamples(url: string, signal: AbortSignal, request: typeof fetch): Promise<Samples | null> {
  const response = await request(url, { signal }).catch(() => {
    throw new ArchiverError("network", url);
  });
  if (response.status !== 200) {
    throw new ArchiverError("status", url);
  }
  const text = await response.text().catch(() => {
    throw new ArchiverError("network", url);
  });
  try {
    return decodeReply(text);
  } catch {
    throw new ArchiverError(text.includes(REFUSAL) ? "refused" : "malformed", url);
  }
}
