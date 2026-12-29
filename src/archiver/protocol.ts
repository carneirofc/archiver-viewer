import type { Samples } from "../core/samples";
import type { ArchiverFailure } from "./errors";

export type WorkerRequest =
  | { readonly kind: "load"; readonly job: number; readonly url: string }
  | { readonly kind: "cancel"; readonly job: number };

export type WorkerReply =
  | {
      readonly kind: "loaded";
      readonly job: number;
      readonly samples: Samples | null;
    }
  | {
      readonly kind: "failed";
      readonly job: number;
      readonly failure: ArchiverFailure;
      readonly status?: number | undefined;
    };
