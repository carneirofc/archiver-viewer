import { useMemo } from "react";
import { seriesOf, viewOf } from "../app/state";
import { NO_SAMPLES, type Sample } from "../core/samples";
import { severityName, statusName } from "../domain/alarms";
import { displayPrecision, formatValue } from "../domain/format";
import { formatPreciseStamp } from "../domain/timestamp";
import { rowsWithin } from "../domain/variableSamples";
import { Dialog } from "./Dialog";
import { useViewerState } from "./useStore";
import { useVirtualRows } from "./useVirtualRows";

const ROW_HEIGHT = 26;
const COLUMN_COUNT = 4;

interface DataDialogProps {
  readonly name: string;
  readonly onClose: () => void;
}

export function DataDialog({ name, onClose }: DataDialogProps) {
  const window = useViewerState((state) => viewOf(state).window);
  const variable = useViewerState((state) => viewOf(state).variables.find((one) => one.name === name));
  const { metadata, held } = useViewerState((state) => seriesOf(state, name));
  const rows = useMemo(() => rowsWithin(held?.samples ?? NO_SAMPLES, window, held?.offset ?? 0), [held, window]);
  const virtual = useVirtualRows(rows.length, ROW_HEIGHT);
  const precision = displayPrecision(metadata?.PREC);
  const facts = [
    metadata?.EGU,
    variable?.difference === true ? "Diff" : "",
    variable?.optimized === true ? "Optimized" : "",
    metadata?.DBRType,
    `${rows.length} samples`,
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
      closeText="Fechar"
      onClose={onClose}
    >
      <div
        ref={virtual.container}
        className="samples scroll"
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
                <tr key={row} aria-rowindex={row + 2}>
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
