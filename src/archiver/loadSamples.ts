import type { Samples } from "../core/samples";
import { decodeReply } from "./decodeReply";
import { ArchiverError } from "./errors";

const REFUSAL = "Bad Request";

async function readText({ body }: Response, url: string): Promise<string> {
  let received = 0;
  let isComplete = false;
  const observer = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(part, controller) {
      received += part.byteLength;
      controller.enqueue(part);
    },
    flush() {
      isComplete = true;
    },
  });
  const text = await new Response(body?.pipeThrough(observer)).text().catch(() => {
    throw new ArchiverError(isComplete ? "tooLarge" : "network", url);
  });
  // Chromium gives an empty text, and no error, for a reply of more than 512 MB.
  if (text === "" && received > 0) {
    throw new ArchiverError("tooLarge", url);
  }
  return text;
}

export async function loadSamples(url: string, signal: AbortSignal, request: typeof fetch): Promise<Samples | null> {
  const response = await request(url, { signal }).catch(() => {
    throw new ArchiverError("network", url);
  });
  if (response.status !== 200) {
    throw new ArchiverError("status", url);
  }
  const text = await readText(response, url);
  try {
    return decodeReply(text);
  } catch {
    throw new ArchiverError(text.includes(REFUSAL) ? "refused" : "malformed", url);
  }
}
