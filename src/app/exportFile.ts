import type { BuildWorkbook } from "../export/exporter";
import type { ExportedVariable } from "../export/workbook";
import { NO_SAMPLES } from "../core/samples";
import { endOfRows } from "../domain/heldSamples";
import { describeError, type Notify } from "./activity";
import { plottedView, seriesOf, shownSamples, type ViewerState, viewOf } from "./state";
import { isBehind } from "./updates";
import type { Viewer } from "./viewer";

const FILE_NAME = "export.xlsx";
const FILE_TYPE = "application/octet-stream";

export type SaveFile = (file: Blob, name: string) => void;

function exportedVariables(state: ViewerState): readonly ExportedVariable[] {
  const { variables, reference, window } = plottedView(state);
  return variables.flatMap((variable) => {
    const { name } = variable;
    const series = seriesOf(state, name);
    const shown = shownSamples(series, variable, reference);
    return series.metadata === null
      ? []
      : [
          {
            name,
            metadata: series.metadata,
            samples: shown?.samples ?? NO_SAMPLES,
            offset: shown?.offset ?? 0,
            answeredUntil: shown === null ? window.end : endOfRows(shown, window),
          },
        ];
  });
}

export const createFileExport =
  (build: BuildWorkbook, save: SaveFile, notify: Notify) =>
  async (viewer: Pick<Viewer, "state" | "settled">): Promise<void> => {
    try {
      await viewer.settled();
      const state = viewer.state.get();
      const { workbook, cut } = await build({ variables: exportedVariables(state), window: viewOf(state).window });
      const behind = plottedView(state).variables.filter(({ name }) => isBehind(seriesOf(state, name)));
      if (behind.length > 0) {
        const names = behind.map(({ name }) => name).join(", ");
        const verb = behind.length === 1 ? "is" : "are";
        notify("warning", "Data export", `${names} ${verb} not up to date in ${FILE_NAME}`);
      }
      if (cut.length > 0) {
        const verb = cut.length === 1 ? "has" : "have";
        const limit = "A cell holds 32,767 characters. View Data shows the whole text.";
        notify("warning", "Data export", `${cut.join(", ")} ${verb} a text that is cut in ${FILE_NAME}. ${limit}`);
      }
      save(new Blob([workbook], { type: FILE_TYPE }), FILE_NAME);
    } catch (error) {
      notify("error", "Data export", `Failed to export ${FILE_NAME} ${describeError(error)}`);
    }
  };
