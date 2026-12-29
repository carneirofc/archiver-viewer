import { utils, write } from "xlsx";
import { MISSING_CODE, type Samples } from "../core/samples";
import type { EpochMs, TimeWindow } from "../core/timeWindow";
import type { VariableMetadata } from "../domain/variable";
import { rowsWithin, type SampleRows } from "../domain/variableSamples";
import { sheetNames } from "./sheetNames";

const MOST_SHEET_ROWS = 1_048_575;
const MOST_ROWS = 1_500_000;
const INFORMATION_SHEET = "Sheet Info";

export interface ExportedVariable {
  readonly name: string;
  readonly metadata: VariableMetadata;
  readonly samples: Samples;
  readonly offset: number;
  readonly answeredUntil: EpochMs;
}

interface SheetRow {
  readonly x: string;
  readonly y: number | string | null;
  readonly status: number | undefined;
  readonly severity: number | undefined;
}

const DATE_FORMAT = new Intl.DateTimeFormat("br-BR", {
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
});

const formatTime = (time: number): string => {
  const date = new Date(time);
  return `${DATE_FORMAT.format(date)}.${String(date.getMilliseconds()).padStart(3, "0")}`;
};

const knownCode = (code: number): number | undefined => (code === MISSING_CODE ? undefined : code);

const withoutUnknownNumbers = (metadata: VariableMetadata): object =>
  Object.fromEntries(
    Object.entries(metadata).map(([field, value]) => [field, Number.isNaN(value) ? undefined : (value as unknown)])
  );

const written = (count: number): string => count.toLocaleString("en-US");

function rowsOf({ name, samples, offset, answeredUntil }: ExportedVariable, window: TimeWindow): SampleRows {
  const rows = rowsWithin(samples, { start: window.start, end: Math.min(window.end, answeredUntil) }, offset);
  if (rows.length > MOST_SHEET_ROWS) {
    const limit = written(MOST_SHEET_ROWS);
    throw new Error(`${name} has more than the ${limit} samples that fit in one sheet. Choose a shorter period.`);
  }
  return rows;
}

function refuseTooManyRows(sheets: readonly SampleRows[]): void {
  const count = sheets.reduce((sum, { length }) => sum + length, 0);
  if (count > MOST_ROWS) {
    const advice = "Choose a shorter period or fewer PVs, or turn on Optimize?.";
    throw new Error(`The PVs have ${written(count)} samples, and one file holds ${written(MOST_ROWS)}. ${advice}`);
  }
}

function sheetRows(rows: SampleRows): SheetRow[] {
  return Array.from({ length: rows.length }, (_, index) => {
    const { time, value, status, severity } = rows.row(index);
    return { x: formatTime(time), y: value, status: knownCode(status), severity: knownCode(severity) };
  });
}

export function buildWorkbook(variables: readonly ExportedVariable[], window: TimeWindow): ArrayBuffer {
  const sheets = variables.map((variable) => rowsOf(variable, window));
  refuseTooManyRows(sheets);
  const book = utils.book_new();
  const names = sheetNames(
    variables.map(({ name }) => name),
    INFORMATION_SHEET
  );
  const information = variables.map((variable, index) => {
    const name = names[index];
    utils.book_append_sheet(book, utils.json_to_sheet(sheetRows(sheets[index])), name);
    return { "Sheet Name": name, "PV Name": variable.name, ...withoutUnknownNumbers(variable.metadata) };
  });
  utils.book_append_sheet(book, utils.json_to_sheet(information), INFORMATION_SHEET);
  return write(book, { type: "array", bookType: "xlsx", compression: true }) as ArrayBuffer;
}
