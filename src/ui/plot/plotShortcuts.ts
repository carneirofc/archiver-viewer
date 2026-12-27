import { viewOf } from "../../app/state";
import type { Viewer } from "../../app/viewer";

interface PlotShortcut {
  readonly key: string;
  readonly meaning: string;
  readonly run: (viewer: Viewer, name: string) => void;
}

function toggleOption(viewer: Viewer, name: string, option: "optimized" | "difference"): void {
  const variable = viewOf(viewer.state.get()).variables.find((one) => one.name === name);
  if (variable !== undefined) {
    void viewer.change(name, { [option]: !variable[option] });
  }
}

export const PLOT_SHORTCUTS: readonly PlotShortcut[] = [
  { key: "R", meaning: "Remove PV from Chart", run: (viewer, name) => void viewer.remove(name) },
  { key: "V", meaning: "Hide PV from Chart", run: (viewer, name) => void viewer.change(name, { visible: false }) },
  {
    key: "F",
    meaning: "Set/Unset Optimization function to the PV",
    run: (viewer, name) => toggleOption(viewer, name, "optimized"),
  },
  {
    key: "D",
    meaning: "Set/Unset Difference function to the PV",
    run: (viewer, name) => toggleOption(viewer, name, "difference"),
  },
];

export const plotShortcutOf = (heldKey: string): PlotShortcut | undefined =>
  PLOT_SHORTCUTS.find(({ key }) => key.toLowerCase() === heldKey);
