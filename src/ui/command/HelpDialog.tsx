import { Dialog } from "../controls/Dialog";
import { PLOT_SHORTCUTS } from "../plot/plotShortcuts";
import styles from "./help.module.css";

const SHORTCUTS: readonly (readonly [keys: readonly string[], meaning: string])[] = [
  [["/"], "Search for a PV"],
  [["Drag"], "Pan, or select a period when Zoom is on"],
  [["Control", "Click"], "Set Difference Reference Date"],
  ...PLOT_SHORTCUTS.map(({ key, meaning }) => [["Shift", key, "Click"], meaning] as const),
  [["Left", "Right"], "Move the crosshair, when the plot has focus"],
  [["Shift", "Left / Right"], "Move the window, when the plot has focus"],
  [["Esc"], "Leave Zoom, or close a list"],
];

export const HelpDialog = ({ onClose }: { readonly onClose: () => void }) => (
  <Dialog title="Shortcuts Information" onClose={onClose}>
    <dl className={styles.shortcuts}>
      {SHORTCUTS.map(([keys, meaning]) => (
        <div key={meaning}>
          <dt>
            {keys.map((key) => (
              <kbd key={key}>{key}</kbd>
            ))}
          </dt>
          <dd>{meaning}</dd>
        </div>
      ))}
    </dl>
    <p className={styles.dialogNote}>
      <a href="licences.txt" target="_blank" rel="noreferrer">
        Licences and source code
      </a>
    </p>
  </Dialog>
);
