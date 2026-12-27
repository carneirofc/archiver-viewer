import { viewOf } from "../../app/state";
import { lengthOf } from "../../core/timeWindow";
import { describePeriod, type PeriodUnit, PRESETS, SHORTEST_INTERVAL, UNIT_MILLISECONDS } from "../../domain/periods";
import { DraftInput } from "../controls/DraftField";
import { useServices } from "../services";
import { useDraft } from "../controls/useDraft";
import { useViewerState } from "../useStore";
import styles from "./time.module.css";

const UNIT_LETTERS: Readonly<Record<PeriodUnit, string>> = {
  second: "s",
  minute: "m",
  hour: "h",
  day: "d",
  week: "w",
  month: "M",
  year: "Y",
};

const UNITS = Object.entries(UNIT_LETTERS) as [PeriodUnit, string][];

export function PeriodBar() {
  const { viewer } = useServices();
  const length = useViewerState((state) => lengthOf(viewOf(state).window));
  const { amount, unit } = describePeriod(length);

  const choose = (written: number, writtenUnit: PeriodUnit): boolean => {
    const milliseconds = Math.round(written * UNIT_MILLISECONDS[writtenUnit]);
    if (!(milliseconds >= SHORTEST_INTERVAL)) {
      viewer.notify("warning", "Interval", "The interval was not changed. Write a length of at least one second.");
      return false;
    }
    void viewer.chooseInterval(milliseconds);
    return true;
  };

  return (
    <section className={styles.periods} aria-label="Window length">
      <div className={styles.ruler} role="group" aria-label="Presets">
        {PRESETS.map(({ text, milliseconds }) => (
          <button
            key={text}
            type="button"
            className="button"
            aria-pressed={milliseconds === length}
            onClick={() => void viewer.choosePreset(milliseconds)}
          >
            {text}
          </button>
        ))}
      </div>
      <IntervalField amount={amount} unit={unit} onChoose={choose} />
    </section>
  );
}

interface IntervalFieldProps {
  readonly amount: number;
  readonly unit: PeriodUnit;
  readonly onChoose: (amount: number, unit: PeriodUnit) => boolean;
}

function IntervalField({ amount, unit, onChoose }: IntervalFieldProps) {
  const draft = useDraft(String(amount), (text) => onChoose(Number(text), unit));
  const chooseUnit = (chosen: PeriodUnit): void => {
    if (onChoose(Number(draft.text), chosen)) {
      draft.clear();
    }
  };
  return (
    <div
      className={styles.interval}
      onBlur={({ currentTarget, relatedTarget }) => {
        if (!currentTarget.contains(relatedTarget)) {
          draft.leave();
        }
      }}
    >
      <label>
        Interval <DraftInput type="number" min="0" step="any" draft={draft} />
      </label>
      <select
        className="field"
        aria-label="Interval unit"
        value={unit}
        onChange={(event) => chooseUnit(event.target.value as PeriodUnit)}
      >
        {UNITS.map(([name, letter]) => (
          <option key={name} value={name}>
            {letter}
          </option>
        ))}
      </select>
    </div>
  );
}
