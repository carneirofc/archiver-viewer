export type ArchiverFailure =
  "network" | "status" | "refused" | "interrupted" | "page" | "malformed" | "tooLarge" | "worker" | "missingFile";

const NOT_FOUND = 404;

const REASONS: Readonly<Record<Exclude<ArchiverFailure, "status">, string>> = {
  network: "The archiver could not be reached. Check the network, and whether a login has expired",
  refused: "The archiver refused the request",
  interrupted: "The reply of the archiver was cut off",
  page: "The server sent a web page, such as a login, instead of samples. If it needs a login, reload the page",
  malformed: "The reply of the archiver is incomplete or cannot be read",
  tooLarge: 'The reply of the archiver is too large for this browser. Turn on "Optimize?" or choose a shorter period',
  worker: "A part of the viewer stopped. Press Retry",
  missingFile: "A part of the viewer could not be loaded",
};

export class ArchiverError extends Error {
  constructor(
    readonly failure: ArchiverFailure,
    readonly url: string,
    /** The HTTP status of the answer, for the failure "status". */
    readonly status?: number
  ) {
    super(failure === "tooLarge" ? REASONS.tooLarge : `Archiver request failed (${failure}): ${url}`);
    this.name = "ArchiverError";
  }

  /** What happened, for people who use the viewer. */
  get reason(): string {
    if (this.failure !== "status") {
      return REASONS[this.failure];
    }
    const answer = `The server answered with HTTP status ${this.status ?? "unknown"}`;
    return this.status === NOT_FOUND ? `${answer}. The archiver may not know this PV` : answer;
  }
}
