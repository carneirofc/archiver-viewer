import type { PatientArchiver } from "./requestQueue";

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

export function countRequests(archiver: PatientArchiver, onChange: (change: 1 | -1) => void): PatientArchiver {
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
    samples: (request, signal, limits) => counted(signal, () => archiver.samples(request, signal, limits)),
  };
}
