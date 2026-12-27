export type ArchiverFailure = "network" | "status" | "refused" | "malformed" | "worker";

export class ArchiverError extends Error {
  constructor(
    readonly failure: ArchiverFailure,
    readonly url: string
  ) {
    super(`Archiver request failed (${failure}): ${url}`);
    this.name = "ArchiverError";
  }
}
