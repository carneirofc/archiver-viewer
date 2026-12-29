import type { TimeWindow } from "../core/timeWindow";
import type { BuiltWorkbook, ExportedVariable } from "./workbook";

export interface ExportRequest {
  readonly variables: readonly ExportedVariable[];
  readonly window: TimeWindow;
}

export type ExportReply =
  ({ readonly kind: "built" } & BuiltWorkbook) | { readonly kind: "failed"; readonly message: string };
