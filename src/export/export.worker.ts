import type { ExportReply, ExportRequest } from "./protocol";
import { buildWorkbook } from "./workbook";

const reply = (message: ExportReply, transfer: Transferable[] = []): void => self.postMessage(message, { transfer });

self.addEventListener("message", ({ data }: MessageEvent<ExportRequest>) => {
  try {
    const built = buildWorkbook(data.variables, data.window);
    reply({ kind: "built", ...built }, [built.workbook]);
  } catch (error) {
    reply({ kind: "failed", message: error instanceof Error ? error.message : "The workbook could not be built" });
  }
});
