import type { Archiver } from "../archiver/archiver";

export function countRequests(archiver: Archiver, onChange: (change: 1 | -1) => void): Archiver {
  const counted = async <Result>(request: () => Promise<Result>): Promise<Result> => {
    onChange(1);
    try {
      return await request();
    } finally {
      onChange(-1);
    }
  };
  return {
    searchNames: (text, signal) => counted(() => archiver.searchNames(text, signal)),
    metadata: (name, signal) => counted(() => archiver.metadata(name, signal)),
    samples: (request, signal) => counted(() => archiver.samples(request, signal)),
  };
}
