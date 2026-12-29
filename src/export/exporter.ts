import type { ExportReply, ExportRequest } from "./protocol";
import type { BuiltWorkbook } from "./workbook";

export interface ExportWorker {
  postMessage(request: ExportRequest): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<ExportReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export type BuildWorkbook = (request: ExportRequest) => Promise<BuiltWorkbook>;

export const createExporter =
  (startWorker: () => ExportWorker): BuildWorkbook =>
  async (request) => {
    const worker = startWorker();
    try {
      return await new Promise<BuiltWorkbook>((resolve, reject) => {
        worker.onmessage = ({ data }) => {
          if (data.kind === "built") {
            resolve(data);
          } else {
            reject(new Error(data.message));
          }
        };
        worker.onerror = ({ message }) => reject(new Error(message));
        worker.postMessage(request);
      });
    } finally {
      worker.terminate();
    }
  };
