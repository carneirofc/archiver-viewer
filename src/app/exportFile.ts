import type { BuildWorkbook } from "../export/exporter";
import type { ExportedVariable } from "../export/workbook";
import { NO_SAMPLES } from "../core/samples";
import { describeError, type Notify } from "./alerts";
import { plottedView, seriesOf, type ViewerState, viewOf } from "./state";
import type { Viewer } from "./viewer";

const FILE_NAME = "export.xlsx";
const FILE_TYPE = "application/octet-stream";

export type SaveFile = (file: Blob, name: string) => void;

export function exportedVariables(state: ViewerState): readonly ExportedVariable[] {
  return plottedView(state).variables.flatMap(({ name }) => {
    const { metadata, held } = seriesOf(state, name);
    return metadata === null
      ? []
      : [{ name, metadata, samples: held?.samples ?? NO_SAMPLES, offset: held?.offset ?? 0 }];
  });
}

export const createFileExport =
  (build: BuildWorkbook, save: SaveFile, notify: Notify) =>
  async (viewer: Pick<Viewer, "state" | "settled">): Promise<void> => {
    try {
      await viewer.settled();
      const state = viewer.state.get();
      const workbook = await build({ variables: exportedVariables(state), window: viewOf(state).window });
      save(new Blob([workbook], { type: FILE_TYPE }), FILE_NAME);
    } catch (error) {
      notify("error", "Data export", `Failed to export ${FILE_NAME} ${describeError(error)}`);
    }
  };
