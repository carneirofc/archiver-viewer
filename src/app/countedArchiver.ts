import type { Archiver } from "../archiver/archiver";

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

export function countRequests(archiver: Archiver, onChange: (change: 1 | -1) => void): Archiver {
  const counted = async <Result>(signal: AbortSignal, request: () => Promise<Result>): Promise<Result> => {
    onChange(1);
    try {
      return await untilCancelled(signal, request);
    } finally {
      onChange(-1);
    }
  };
  return {
    searchNames: (text, signal) => counted(signal, () => archiver.searchNames(text, signal)),
    metadata: (name, signal) => counted(signal, () => archiver.metadata(name, signal)),
    samples: (request, signal) => counted(signal, () => archiver.samples(request, signal)),
  };
}
