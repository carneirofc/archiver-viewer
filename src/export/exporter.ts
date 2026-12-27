import type { ExportReply, ExportRequest } from "./protocol";

export interface ExportWorker {
  postMessage(request: ExportRequest): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<ExportReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export type BuildWorkbook = (request: ExportRequest) => Promise<ArrayBuffer>;

export const createExporter =
  (startWorker: () => ExportWorker): BuildWorkbook =>
  async (request) => {
    const worker = startWorker();
    try {
      return await new Promise<ArrayBuffer>((resolve, reject) => {
        worker.onmessage = ({ data }) => {
          if (data.kind === "built") {
            resolve(data.workbook);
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
