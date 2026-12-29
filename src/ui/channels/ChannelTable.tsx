import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { latestReading, type Reading, readingAt, seriesScene } from "../../app/scene";
import { silentVariables } from "../../app/silence";
import { type Series, seriesOf, viewOf } from "../../app/state";
import { describeUpdates, isBehind } from "../../app/updates";
import { inkOn } from "../../chart/color";
import { parseColor, toHex } from "../../core/color";
import type { EpochMs, TimeWindow } from "../../core/timeWindow";
import { severityName } from "../../domain/alarms";
import { formatClockOrDate, formatDayStamp, formatPreciseStamp } from "../../domain/timestamp";
import type { Variable } from "../../domain/variable";
import { Check } from "../controls/Check";
import { DataDialog } from "./DataDialog";
import { DraftField } from "../controls/DraftField";
import { Icon } from "../controls/Icon";
import { LiveText } from "../controls/LiveText";
import { Region } from "../controls/Region";
import { SpacerRow } from "../controls/SpacerRow";
import { useServices } from "../services";
import { useTheme } from "../theme";
import { useStore, useViewerState } from "../useStore";
import { useVirtualRows } from "../controls/useVirtualRows";
import { isLongTable } from "./longTable";
import styles from "./channels.module.css";

const MOST_BINS = 10_000;
const ROW_HEIGHT = 30;
const BETWEEN_WORDS = /[\s*]+/;
const COLUMN_WIDTHS = {
  number: styles.columnNumber,
  color: styles.columnColor,
  eye: styles.columnEye,
  name: undefined,
  value: styles.columnValue,
  time: styles.columnTime,
  alarm: styles.columnAlarm,
  diff: styles.columnDiff,
  optimize: styles.columnOptimize,
  actions: styles.columnActions,
};
const COLUMN_COUNT = Object.keys(COLUMN_WIDTHS).length;

interface ListedChannel {
  readonly variable: Variable;
  readonly number: number;
}

function listedChannels(variables: readonly Variable[], filter: string): readonly ListedChannel[] {
  const words = filter.toLowerCase().split(BETWEEN_WORDS);
  return variables
    .map((variable, index) => ({ variable, number: index + 1 }))
    .filter(({ variable: { name } }) => words.every((word) => name.toLowerCase().includes(word)));
}

export function ChannelTable() {
  const { cursor, now } = useServices();
  const { variables, window, reference } = useViewerState(viewOf);
  const series = useViewerState((state) => state.series);
  const silent = useMemo(() => silentVariables({ variables, window }, series, now()), [variables, window, series, now]);
  const isAtCursor = useStore(cursor, (point) => point !== null);
  const [shownData, setShownData] = useState<string | null>(null);
  const closeData = useCallback(() => setShownData(null), []);
  const [filter, setFilter] = useState("");
  const isLong = isLongTable(variables.length);
  const listed = useMemo(() => listedChannels(variables, isLong ? filter : ""), [variables, isLong, filter]);
  const rows = useVirtualRows(listed.length, ROW_HEIGHT);
  return (
    <section
      ref={rows.container}
      className={`${styles.channels} scroll`}
      aria-label="Plotted PVs"
      onScroll={rows.onScroll}
    >
      <table aria-rowcount={listed.length + 1}>
        <colgroup>
          {Object.entries(COLUMN_WIDTHS).map(([column, width]) => (
            <col key={column} className={width} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th>No.</th>
            <th>
              <span className="hidden-text">Color</span>
            </th>
            <th>{isLong ? <VisibilityOfAll listed={listed} /> : <span className="hidden-text">Visibility</span>}</th>
            <th>
              {isLong ? (
                <ChannelFilter text={filter} listed={listed.length} all={variables.length} onChange={setFilter} />
              ) : (
                "PV"
              )}
            </th>
            <th className="number">{isAtCursor ? "At crosshair" : "Value"}</th>
            <th className="sample-time">Sample time</th>
            <th>Alarm</th>
            <th>Diff</th>
            <th>Optimize and points</th>
            <th>
              <span className="hidden-text">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <SpacerRow columnCount={COLUMN_COUNT} height={rows.before.height} />
          {listed.slice(rows.first, rows.last).map(({ variable, number }, index) => (
            <ChannelRow
              key={variable.name}
              number={number}
              row={rows.first + index}
              variable={variable}
              series={seriesOf({ series }, variable.name)}
              reference={reference}
              silentSince={silent.get(variable.name) ?? null}
              window={window}
              onShowData={setShownData}
            />
          ))}
          <SpacerRow columnCount={COLUMN_COUNT} height={rows.after.height} />
          {isLong && listed.length === 0 && (
            <tr>
              <td colSpan={COLUMN_COUNT} className="quiet">
                No plotted PV matches {filter}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {shownData !== null && (
        <Region name="samples" onClose={closeData}>
          <DataDialog name={shownData} onClose={closeData} />
        </Region>
      )}
    </section>
  );
}

interface ChannelFilterProps {
  readonly text: string;
  readonly listed: number;
  readonly all: number;
  readonly onChange: (text: string) => void;
}

function ChannelFilter({ text, listed, all, onChange }: ChannelFilterProps) {
  return (
    <div className={styles.filter}>
      PV
      <input
        type="text"
        className="field data"
        placeholder="Filter ..."
        aria-label="Filter plotted PVs"
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && text !== "") {
            event.preventDefault();
            onChange("");
          }
        }}
      />
      <span role="status">{listed === all ? all : `${listed} of ${all}`}</span>
    </div>
  );
}

function VisibilityOfAll({ listed }: { readonly listed: readonly ListedChannel[] }) {
  const { viewer } = useServices();
  const isAnyVisible = listed.some(({ variable }) => variable.visible);
  const name = isAnyVisible ? "Hide listed PVs" : "Show listed PVs";
  return (
    <button
      type="button"
      className="button"
      title={name}
      aria-label={name}
      disabled={listed.length === 0}
      onClick={() => viewer.show(new Set(listed.map(({ variable }) => variable.name)), !isAnyVisible)}
    >
      <Icon name={isAnyVisible ? "shown" : "hidden"} />
    </button>
  );
}

interface ChannelRowProps {
  readonly number: number;
  readonly row: number;
  readonly variable: Variable;
  readonly series: Series;
  readonly reference: EpochMs;
  /** The time of the last sample, when that is unusually long ago. */
  readonly silentSince: EpochMs | null;
  readonly window: TimeWindow;
  readonly onShowData: (name: string) => void;
}

const ChannelRow = memo(function ChannelRow({
  number,
  row,
  variable,
  series,
  reference,
  silentSince,
  window,
  onShowData,
}: ChannelRowProps) {
  const { viewer, cursor, now } = useServices();
  const { chart } = useTheme();
  const isAtCursor = useStore(cursor, (point) => silentSince !== null && point !== null);
  const saysSilent = silentSince !== null && !isAtCursor;
  const { name, visible, difference, optimized, bins } = variable;
  const scene = useMemo(
    () => seriesScene(variable, series, { number, reference }, chart),
    [variable, series, number, reference, chart]
  );
  const rgb = parseColor(scene.color);

  const read = useCallback((): Reading => {
    const point = cursor.get();
    return point === null ? latestReading(scene, window) : readingAt(scene, point.time, window);
  }, [scene, cursor, window]);
  const valueText = useCallback(() => read().text, [read]);
  const unitText = useCallback(() => (read().time === null ? "" : scene.unit), [read, scene]);
  const timeText = useCallback(() => {
    const { time, isAverageUntil } = read();
    if (time === null) {
      return "";
    }
    return isAverageUntil ? `until ${formatDayStamp(time)}` : formatPreciseStamp(time);
  }, [read]);

  const chooseColor = useCallback((color: string) => void viewer.change(name, { color }), [viewer, name]);

  const submitBins = (text: string): boolean => {
    const written = Number(text);
    if (!Number.isInteger(written) || written < 1 || written > MOST_BINS) {
      const rule = `Write a whole number from 1 to ${MOST_BINS}.`;
      viewer.notify("warning", "Optimize", `The number of points of ${name} was not changed. ${rule}`);
      return false;
    }
    void viewer.change(name, { bins: written });
    return true;
  };

  return (
    <tr aria-rowindex={row + 2} className={visible ? undefined : styles.off}>
      <td>
        <span
          className={styles.channelNumber}
          style={{
            background: scene.color,
            color: inkOn(scene.color, chart.plot, chart.ink),
          }}
        >
          {number}
        </span>
      </td>
      <td>
        <ColorField name={name} color={rgb === null ? "#000000" : toHex(rgb)} onChoose={chooseColor} />
      </td>
      <td>
        <button
          type="button"
          className="button"
          title="Dataset visibility"
          aria-label={`Dataset visibility, ${name}`}
          aria-pressed={visible}
          onClick={() => void viewer.change(name, { visible: !visible })}
        >
          <Icon name={visible ? "shown" : "hidden"} />
        </button>
      </td>
      <td className={`${styles.name} data`} title={name}>
        {name}
      </td>
      {series.status === "plotted" ? (
        <>
          <td className={`number data ${styles.value} ${scene.isCurrent && !saysSilent ? "" : styles.stale}`}>
            <LiveText text={valueText} subscribe={cursor.subscribe} />{" "}
            <LiveText className="quiet" text={unitText} subscribe={cursor.subscribe} />
          </td>
          {scene.isCurrent ? (
            <>
              {saysSilent ? (
                <td className="sample-time quiet" title={formatPreciseStamp(silentSince)}>
                  No new sample since {formatClockOrDate(silentSince, now())}
                </td>
              ) : (
                <td className="sample-time data quiet">
                  <LiveText text={timeText} subscribe={cursor.subscribe} />
                </td>
              )}
              <td>
                <LiveSeverity read={read} />
              </td>
            </>
          ) : (
            <UpdateState name={name} series={series} now={now()} />
          )}
        </>
      ) : (
        <LoadState name={name} hasFailed={series.status === "failed"} />
      )}
      <td>
        <Check
          explanation="Subtracts the value at Diff Time from every value"
          isChecked={difference}
          onChange={(isChecked) => void viewer.change(name, { difference: isChecked })}
        >
          Diff?
        </Check>
      </td>
      <td>
        <div className={styles.optimize}>
          <Check
            explanation="Shows averages. Uncheck if you want raw data from the server"
            isChecked={optimized}
            onChange={(isChecked) => void viewer.change(name, { optimized: isChecked })}
          >
            Optimize?
          </Check>
          <DraftField
            type="number"
            min="1"
            max={MOST_BINS}
            step="1"
            title="Number of points when optimizing"
            aria-label={`Number of points when optimizing ${name}`}
            disabled={!optimized}
            value={String(bins)}
            onSubmit={submitBins}
          />
        </div>
      </td>
      <td>
        <div className={styles.actions}>
          <button
            type="button"
            className="button"
            title="View Data"
            aria-label={`View Data, ${name}`}
            aria-haspopup="dialog"
            onClick={() => onShowData(name)}
          >
            <Icon name="table" />
            <span className="wide-only">View Data</span>
          </button>
          <button
            type="button"
            className="button"
            title="Remove dataset"
            aria-label={`Remove, ${name}`}
            onClick={() => void viewer.remove(name)}
          >
            <Icon name="remove" />
            <span className="wide-only">Remove</span>
          </button>
        </div>
      </td>
    </tr>
  );
});

interface UpdateStateProps {
  readonly name: string;
  readonly series: Series;
  readonly now: EpochMs;
}

function UpdateState({ name, series, now }: UpdateStateProps) {
  const text = describeUpdates(series, now);
  const isWarning = isBehind(series);
  return (
    <>
      <td className="sample-time quiet">
        {isWarning ? (
          <span className="severity" data-severity="2">
            {text}
          </span>
        ) : (
          text
        )}
      </td>
      <td>{isWarning && <RetryButton name={name} />}</td>
    </>
  );
}

function RetryButton({ name }: { readonly name: string }) {
  const { viewer } = useServices();
  return (
    <button type="button" className="button boxed" aria-label={`Retry ${name}`} onClick={() => void viewer.retry(name)}>
      Retry
    </button>
  );
}

function LoadState({ name, hasFailed }: { readonly name: string; readonly hasFailed: boolean }) {
  return (
    <>
      <td className="number quiet">
        {hasFailed ? (
          <span className="severity" data-severity="2">
            Not loaded
          </span>
        ) : (
          "Loading"
        )}
      </td>
      <td className="sample-time" />
      <td>{hasFailed && <RetryButton name={name} />}</td>
    </>
  );
}

function LiveSeverity({ read }: { readonly read: () => Reading }) {
  const { cursor } = useServices();
  const severity = useStore(cursor, () => read().severity);
  return severity < 0 ? null : (
    <span className="severity" data-severity={severity}>
      {severityName(severity)}
    </span>
  );
}

interface ColorFieldProps {
  readonly name: string;
  readonly color: string;
  readonly onChoose: (color: string) => void;
}

function ColorField({ name, color, onChoose }: ColorFieldProps) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = field.current;
    if (input === null) {
      return undefined;
    }
    input.value = color;
    const choose = (): void => onChoose(input.value);
    input.addEventListener("change", choose);
    return () => input.removeEventListener("change", choose);
  }, [color, onChoose]);
  return <input ref={field} type="color" aria-label={`Color of ${name}`} defaultValue={color} />;
}
