export type ArchiverFailure = "network" | "status" | "refused" | "malformed" | "tooLarge" | "worker" | "missingFile";

const TOO_LARGE =
  'The reply of the archiver is too large for this browser. Turn on "Optimize?" or choose a shorter period';

export class ArchiverError extends Error {
  constructor(
    readonly failure: ArchiverFailure,
    readonly url: string
  ) {
    super(failure === "tooLarge" ? TOO_LARGE : `Archiver request failed (${failure}): ${url}`);
    this.name = "ArchiverError";
  }
}
