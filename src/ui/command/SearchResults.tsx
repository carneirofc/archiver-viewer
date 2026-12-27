import { type KeyboardEvent, memo, useCallback, useRef } from "react";
import { canBePlotted, type Search, type SearchResult, type SearchState } from "../../app/search";
import { useServices } from "../services";
import { useStore } from "../useStore";
import { SpacerRow } from "../controls/SpacerRow";
import { useVirtualRows } from "../controls/useVirtualRows";
import styles from "./results.module.css";

const ROW_HEIGHT = 30;
const COLUMN_COUNT = 11;
const DETAIL_COUNT = 6;
const TYPE_PREFIX = "DBR_SCALAR_";

const RATE_DIGITS = 3;

const describeRate = (samplingPeriod: number): string =>
  Number.isFinite(samplingPeriod) && samplingPeriod > 0
    ? `${Number((1 / samplingPeriod).toPrecision(RATE_DIGITS))} Hz`
    : "";

const describe = ({ status, text, results, mayHaveMore }: SearchState): string => {
  if (status === "searching") {
    return "Searching";
  }
  const chosen = results.filter(({ isSelected }) => isSelected).length;
  if (results.length === 0) {
    return `No PV matches ${text}`;
  }
  return mayHaveMore
    ? `First ${results.length} names, ${chosen} selected. Write more of the name to see others`
    : `${results.length} names, ${chosen} selected`;
};

function detailTexts({ details }: SearchResult): readonly string[] {
  if (details.kind !== "plottable") {
    return [];
  }
  const { EGU, PREC, DBRType, samplingMethod, samplingPeriod, applianceIdentity, hostName } = details.metadata;
  return [
    EGU ?? "",
    Number.isFinite(PREC) ? String(PREC) : "",
    DBRType?.replace(TYPE_PREFIX, "") ?? "",
    `${samplingMethod ?? ""} ${describeRate(samplingPeriod)}`.trim(),
    applianceIdentity ?? "",
    hostName ?? "",
  ];
}

export function SearchResults({ onCancel }: { readonly onCancel: () => void }) {
  const { search, viewer } = useServices();
  const state = useStore(search.state, (current) => current);
  const { results } = state;
  const rows = useVirtualRows(results.length, ROW_HEIGHT);
  const body = useRef<HTMLTableSectionElement>(null);
  const hasSelection = results.some(({ isSelected }) => isSelected);

  const plotSelected = useCallback(() => {
    const chosen = search.take();
    if (chosen.length > 0) {
      void viewer.plot(chosen);
    }
    document.getElementById("plot")?.focus();
  }, [search, viewer]);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.target instanceof HTMLButtonElement) {
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (hasSelection) {
        plotSelected();
      }
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step === undefined) {
      return;
    }
    event.preventDefault();
    const { row = -1, option = "isSelected" } = event.target instanceof HTMLInputElement ? event.target.dataset : {};
    const from = Number(row);
    const target = nextPlottable(results, from, step);
    if (target === null) {
      return;
    }
    rows.reveal(target);
    requestAnimationFrame(() =>
      body.current?.querySelector<HTMLInputElement>(`[data-row="${target}"][data-option="${option}"]`)?.focus()
    );
  };

  return (
    <section
      className={styles.results}
      role="dialog"
      aria-label="Search results"
      aria-busy={state.status === "searching"}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div className={styles.resultsBar}>
        <p role="status">{describe(state)}</p>
        <button type="button" className="button" disabled={results.length === 0} onClick={() => search.selectAll(true)}>
          Select All
        </button>
        <button
          type="button"
          className="button"
          disabled={results.length === 0}
          onClick={() => search.selectAll(false)}
        >
          Deselect All
        </button>
        <button type="button" className="button boxed" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="button boxed primary" disabled={!hasSelection} onClick={plotSelected}>
          Ok
        </button>
      </div>
      <div ref={rows.container} className="scroll" hidden={results.length === 0} onScroll={rows.onScroll}>
        <table aria-rowcount={results.length + 1}>
          <thead>
            <tr>
              <th className="number">No.</th>
              <th>Select</th>
              <th>Optimize</th>
              <th>Diff</th>
              <th>Name</th>
              <th>EGU</th>
              <th>PREC</th>
              <th>DBRType</th>
              <th>Sampling</th>
              <th>Appliance</th>
              <th>Hostname</th>
            </tr>
          </thead>
          <tbody ref={body}>
            <SpacerRow columnCount={COLUMN_COUNT} height={rows.before.height} />
            {results.slice(rows.first, rows.last).map((result, index) => (
              <ResultRow key={result.name} row={rows.first + index} result={result} search={search} />
            ))}
            <SpacerRow columnCount={COLUMN_COUNT} height={rows.after.height} />
          </tbody>
        </table>
      </div>
    </section>
  );
}

function nextPlottable(results: readonly SearchResult[], from: number, step: number): number | null {
  for (let row = from + step; row >= 0 && row < results.length; row += step) {
    if (canBePlotted(results[row])) {
      return row;
    }
  }
  return null;
}

const OPTIONS = [
  ["isSelected", "Select"],
  ["optimized", "Optimize"],
  ["difference", "Diff"],
] as const;

interface ResultRowProps {
  readonly row: number;
  readonly result: SearchResult;
  readonly search: Search;
}

const ResultRow = memo(function ResultRow({ row, result, search }: ResultRowProps) {
  const { name, details, isSelected } = result;
  const isPlottable = canBePlotted(result);
  return (
    <tr
      aria-rowindex={row + 2}
      className={isPlottable ? undefined : styles.unavailable}
      onClick={(event) => {
        if (!(event.target instanceof HTMLInputElement)) {
          search.choose(name, "isSelected", !isSelected);
        }
      }}
    >
      <td className="number data quiet">{row + 1}</td>
      {OPTIONS.map(([option, title]) => (
        <td key={option}>
          <input
            type="checkbox"
            aria-label={`${title} ${name}`}
            data-row={row}
            data-option={option}
            disabled={!isPlottable}
            checked={result[option]}
            onChange={(event) => search.choose(name, option, event.target.checked)}
          />
        </td>
      ))}
      <td className="data">{name}</td>
      {details.kind === "plottable" ? (
        detailTexts(result).map((text, column) => <td key={column}>{text}</td>)
      ) : (
        <td colSpan={DETAIL_COUNT} className="quiet">
          {details.kind === "unavailable" ? details.reason : ""}
        </td>
      )}
    </tr>
  );
});
