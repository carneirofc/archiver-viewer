import { Dialog } from "./Dialog";

const SHORTCUTS: readonly (readonly [keys: readonly string[], meaning: string])[] = [
  [["/"], "Search for a PV"],
  [["Drag"], "Pan, or select a period when Zoom is on"],
  [["Control", "Click"], "Set Difference Reference Date"],
  [["Shift", "R", "Click"], "Remove PV from Chart"],
  [["Shift", "V", "Click"], "Hide PV from Chart"],
  [["Shift", "F", "Click"], "Set/Unset Optimization function to the PV"],
  [["Shift", "D", "Click"], "Set/Unset Difference function to the PV"],
  [["Left", "Right"], "Move the crosshair, when the plot has focus"],
  [["Shift", "Left / Right"], "Move the window, when the plot has focus"],
  [["Esc"], "Leave Zoom, or close a list"],
];

export const HelpDialog = ({ onClose }: { readonly onClose: () => void }) => (
  <Dialog title="Shortcuts Information" onClose={onClose}>
    <dl className="shortcuts">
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
    <p className="dialog-note">
      <a href="licences.txt" target="_blank" rel="noreferrer">
        Licences and source code
      </a>
    </p>
  </Dialog>
);
