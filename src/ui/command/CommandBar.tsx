import { useState } from "react";
import { viewOf } from "../../app/state";
import { HelpDialog } from "./HelpDialog";
import { Logos } from "./Logos";
import { SearchBox } from "./SearchBox";
import { useServices } from "../services";
import { useTheme } from "../theme";
import { ToolButton } from "../controls/ToolButton";
import { useViewerState } from "../useStore";
import styles from "./command.module.css";

export function CommandBar() {
  const { viewer, exportFile, installation } = useServices();
  const theme = useTheme();
  const isZooming = useViewerState((state) => state.isZooming);
  const isSingleTooltip = useViewerState((state) => state.isSingleTooltip);
  const hasSeparateAxes = useViewerState((state) => state.hasSeparateAxes);
  const canUndo = useViewerState((state) => state.history.past.length > 0);
  const canRedo = useViewerState((state) => state.history.future.length > 0);
  const isEmpty = useViewerState((state) => viewOf(state).variables.length === 0);
  const [isExporting, setIsExporting] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);

  const startExport = async (): Promise<void> => {
    setIsExporting(true);
    await exportFile(viewer);
    setIsExporting(false);
  };

  return (
    <header className={styles.command}>
      <Logos logos={installation.logos} theme={theme.name} />
      <h1>{installation.title}</h1>
      <SearchBox />
      <div className={styles.tools} role="toolbar" aria-label="Chart tools">
        <div className="button-group">
          <ToolButton icon="zoom" name="Zoom" isPressed={isZooming} onClick={() => viewer.toggleZooming()} />
          <ToolButton
            icon="list"
            name="Show all in tooltip"
            isPressed={!isSingleTooltip}
            onClick={() => viewer.toggleSingleTooltip()}
          />
          <ToolButton
            icon="lanes"
            name="Separate axes"
            isPressed={hasSeparateAxes}
            onClick={() => viewer.toggleSeparateAxes()}
          />
        </div>
        <div className="button-group">
          <ToolButton
            icon="undo"
            name="Undo action"
            text="Undo"
            isUnavailable={!canUndo}
            onClick={() => void viewer.undo()}
          />
          <ToolButton
            icon="redo"
            name="Redo action"
            text="Redo"
            isUnavailable={!canRedo}
            onClick={() => void viewer.redo()}
          />
        </div>
        <div className="button-group">
          <ToolButton
            icon="export"
            name="Export as xlsx"
            isUnavailable={isEmpty || isExporting}
            onClick={() => void startExport()}
          />
          <ToolButton
            icon="help"
            name="Shortcuts information"
            text="Shortcuts"
            opensDialog
            onClick={() => setIsHelpOpen(true)}
          />
          <ToolButton
            icon="theme"
            name={theme.name === "dark" ? "Light theme" : "Dark theme"}
            text=""
            onClick={theme.toggle}
          />
        </div>
      </div>
      {isHelpOpen && <HelpDialog onClose={() => setIsHelpOpen(false)} />}
    </header>
  );
}
