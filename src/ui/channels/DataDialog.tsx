import { useMemo } from "react";
import { seriesOf, shownSamples, viewOf } from "../../app/state";
import { NO_SAMPLES, type Sample } from "../../core/samples";
import { severityName, statusName } from "../../domain/alarms";
import { describeUpdates } from "../../app/updates";
import { displayPrecision, formatValue } from "../../domain/format";
import { formatPreciseStamp } from "../../domain/timestamp";
import { rowsWithin } from "../../domain/variableSamples";
import { Dialog } from "../controls/Dialog";
import { useServices } from "../services";
import { useViewerState } from "../useStore";
import { useVirtualRows } from "../controls/useVirtualRows";
import styles from "./samples.module.css";

const ROW_HEIGHT = 26;
const COLUMN_COUNT = 4;

interface DataDialogProps {
  readonly name: string;
  readonly onClose: () => void;
}

export function DataDialog({ name, onClose }: DataDialogProps) {
  const { now } = useServices();
  const window = useViewerState((state) => viewOf(state).window);
  const variable = useViewerState((state) => viewOf(state).variables.find((one) => one.name === name));
  const reference = useViewerState((state) => viewOf(state).reference);
  const series = useViewerState((state) => seriesOf(state, name));
  const { metadata } = series;
  const shown = variable === undefined ? null : shownSamples(series, variable, reference);
  const rows = useMemo(() => {
    const end = Math.min(window.end, shown?.coverage.end ?? window.end);
    return rowsWithin(shown?.samples ?? NO_SAMPLES, { start: window.start, end }, shown?.offset ?? 0);
  }, [shown, window]);
  const virtual = useVirtualRows(rows.length, ROW_HEIGHT);
  const precision = displayPrecision(metadata?.PREC);
  const facts = [
    metadata?.EGU,
    variable?.difference === true ? "Diff" : "",
    variable?.optimized === true ? "Optimized" : "",
    metadata?.DBRType,
    `${rows.length} samples`,
    describeUpdates(series, now()),
  ].filter(Boolean);

  const textOf = (value: Sample["value"]): string => {
    if (value === null) {
      return "";
    }
    return typeof value === "number" ? formatValue(value, precision, metadata?.DBRType) : value;
  };

  return (
    <Dialog
      title={name}
      details={<span className="quiet">{facts.join(", ")}</span>}
      closeText="Close"
      onClose={onClose}
    >
      <div
        ref={virtual.container}
        className={`${styles.samples} scroll`}
        tabIndex={0}
        role="region"
        aria-label={`Samples of ${name}`}
        onScroll={virtual.onScroll}
      >
        <table aria-rowcount={rows.length + 1}>
          <thead>
            <tr>
              <th>Timestamp</th>
              <th className="number">Value</th>
              <th>Severity</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            <Spacer height={virtual.before.height} />
            {Array.from({ length: virtual.last - virtual.first }, (_, index) => {
              const row = virtual.first + index;
              const { time, value, severity, status } = rows.row(row);
              return (
                <tr key={row} aria-rowindex={row + 2} data-severity={severity}>
                  <td className="data">{formatPreciseStamp(time)}</td>
                  <td className="data number">{textOf(value)}</td>
                  <td>
                    <span className="severity" data-severity={severity}>
                      {severityName(severity)}
                    </span>
                  </td>
                  <td>{statusName(status)}</td>
                </tr>
              );
            })}
            <Spacer height={virtual.after.height} />
          </tbody>
        </table>
      </div>
    </Dialog>
  );
}

const Spacer = ({ height }: { readonly height: number | string | undefined }) =>
  height === 0 ? null : (
    <tr aria-hidden="true" className="spacer">
      <td colSpan={COLUMN_COUNT} style={{ height }} />
    </tr>
  );
