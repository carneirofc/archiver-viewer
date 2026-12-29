import { utils, write } from "xlsx";
import { MISSING_CODE, type Samples } from "../core/samples";
import type { EpochMs, TimeWindow } from "../core/timeWindow";
import type { VariableMetadata } from "../domain/variable";
import { rowsWithin, type SampleRows } from "../domain/variableSamples";
import { sheetNames } from "./sheetNames";

const MOST_SHEET_ROWS = 1_048_575;
const MOST_ROWS = 1_500_000;
const LONGEST_CELL = 32_767;
const INFORMATION_SHEET = "Sheet Info";

export interface ExportedVariable {
  readonly name: string;
  readonly metadata: VariableMetadata;
  readonly samples: Samples;
  readonly offset: number;
  readonly answeredUntil: EpochMs;
}

export interface BuiltWorkbook {
  readonly workbook: ArrayBuffer;
  /** The names of the variables with a text that was too long for a cell. */
  readonly cut: readonly string[];
}

interface SheetRow {
  readonly x: string;
  readonly y: number | string | null;
  readonly status: number | undefined;
  readonly severity: number | undefined;
}

const digits = (value: number, count = 2): string => String(value).padStart(count, "0");

/** The offset of the zone from UTC at that time. Without it, an hour that the clocks repeat is written twice. */
const formatOffset = (date: Date): string => {
  const minutes = -Math.round(date.getTimezoneOffset());
  const size = Math.abs(minutes);
  return `${minutes < 0 ? "-" : "+"}${digits(Math.floor(size / 60))}:${digits(size % 60)}`;
};

/** Written by hand, because the format of a language depends on what the browser knows about it. */
const formatTime = (time: number): string => {
  const date = new Date(time);
  const day = `${digits(date.getDate())}/${digits(date.getMonth() + 1)}/${date.getFullYear()}`;
  const clock = [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => digits(part)).join(":");
  return `${day}, ${clock}.${digits(date.getMilliseconds(), 3)} ${formatOffset(date)}`;
};

const knownCode = (code: number): number | undefined => (code === MISSING_CODE ? undefined : code);

const detailCells = (metadata: VariableMetadata, fit: Fit): object =>
  Object.fromEntries(
    Object.entries(metadata).map(([field, value]) => [field, Number.isNaN(value) ? undefined : fit(value as unknown)])
  );

const written = (count: number): string => count.toLocaleString("en-US");

function rowsOf({ name, samples, offset, answeredUntil }: ExportedVariable, window: TimeWindow): SampleRows {
  const rows = rowsWithin(samples, { start: window.start, end: answeredUntil }, offset);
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

const isHalfOfCharacter = (code: number): boolean => code >= 0xd800 && code < 0xdc00;

function shortened(text: string): string {
  const mark = ` [cut, the text has ${written(text.length)} characters]`;
  const end = LONGEST_CELL - mark.length;
  return text.slice(0, isHalfOfCharacter(text.charCodeAt(end - 1)) ? end - 1 : end) + mark;
}

type Fit = <Value>(value: Value) => Value | string;

/** SheetJS refuses the whole file when one text is longer than a cell. */
const fitWith =
  (onCut: () => void): Fit =>
  (value) => {
    if (typeof value !== "string" || value.length <= LONGEST_CELL) {
      return value;
    }
    onCut();
    return shortened(value);
  };

function sheetRows(rows: SampleRows, fit: Fit): SheetRow[] {
  return Array.from({ length: rows.length }, (_, index) => {
    const { time, value, status, severity } = rows.row(index);
    return { x: formatTime(time), y: fit(value), status: knownCode(status), severity: knownCode(severity) };
  });
}

export function buildWorkbook(variables: readonly ExportedVariable[], window: TimeWindow): BuiltWorkbook {
  const sheets = variables.map((variable) => rowsOf(variable, window));
  refuseTooManyRows(sheets);
  const book = utils.book_new();
  const cut = new Set<string>();
  const names = sheetNames(
    variables.map(({ name }) => name),
    INFORMATION_SHEET
  );
  const information = variables.map((variable, index) => {
    const name = names[index];
    const fit = fitWith(() => cut.add(variable.name));
    utils.book_append_sheet(book, utils.json_to_sheet(sheetRows(sheets[index], fit)), name);
    return { "Sheet Name": name, "PV Name": variable.name, ...detailCells(variable.metadata, fit) };
  });
  utils.book_append_sheet(book, utils.json_to_sheet(information), INFORMATION_SHEET);
  const workbook = write(book, { type: "array", bookType: "xlsx", compression: true }) as ArrayBuffer;
  return { workbook, cut: [...cut] };
}
