import type { TimeWindow } from "../core/timeWindow";
import type { ExportedVariable } from "./workbook";

export interface ExportRequest {
  readonly variables: readonly ExportedVariable[];
  readonly window: TimeWindow;
}

export type ExportReply =
  { readonly kind: "built"; readonly workbook: ArrayBuffer } | { readonly kind: "failed"; readonly message: string };
