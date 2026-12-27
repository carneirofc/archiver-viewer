import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from "lz-string";
import type { EpochMs, TimeWindow } from "../core/timeWindow";
import { UNIT_MILLISECONDS } from "../domain/periods";
import type { NewVariable } from "../domain/view";
import { parseLinkedVariable } from "./linkedVariable";

type DateParameter = "from" | "to" | "ref";

export type LinkFault =
  | { readonly kind: "unreadable" | "incomplete" }
  | { readonly kind: "date"; readonly parameter: DateParameter; readonly text: string };

export interface LinkedView {
  readonly variables: readonly NewVariable[];
  readonly window: TimeWindow | null;
  readonly reference: EpochMs;
  readonly faults: readonly LinkFault[];
}

interface Parameters {
  readonly variables: readonly NewVariable[];
  readonly dates: ReadonlyMap<DateParameter, string>;
}

interface LinkText {
  readonly text: string;
  readonly isCompressed: boolean;
  readonly isCut: boolean;
}

const ASSUMED_LENGTH = UNIT_MILLISECONDS.hour;
const MARGIN_OF_EQUAL_DATES = 30 * UNIT_MILLISECONDS.minute;

function parseDate(text: string): EpochMs | null {
  const time = new Date(text).getTime();
  return Number.isNaN(time) ? null : time;
}

function completeWindow(from: EpochMs | null, to: EpochMs | null): TimeWindow | null {
  if (from === null) {
    return to === null ? null : { start: to - ASSUMED_LENGTH, end: to };
  }
  if (to === null) {
    return { start: from, end: from + ASSUMED_LENGTH };
  }
  if (from === to) {
    return { start: from - MARGIN_OF_EQUAL_DATES, end: to + MARGIN_OF_EQUAL_DATES };
  }
  return { start: Math.min(from, to), end: Math.max(from, to) };
}

function defaultReference(from: EpochMs | null, to: EpochMs | null, now: EpochMs): EpochMs {
  return to === null ? now : Math.min(to, Math.max(now, from ?? now));
}

const isDateParameter = (key: string): key is DateParameter => key === "from" || key === "to" || key === "ref";

function decodeText(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

function readParameters(text: string): Parameters {
  const variables: NewVariable[] = [];
  const dates = new Map<DateParameter, string>();
  for (const parameter of text.split("&")) {
    const separator = parameter.indexOf("=");
    const key = parameter.slice(0, Math.max(separator, 0));
    const value = parameter.slice(separator + 1);
    if (key === "pv" && value !== "") {
      variables.push(parseLinkedVariable(value));
    } else if (isDateParameter(key)) {
      dates.set(key, value);
    }
  }
  return { variables, dates };
}

function linkText(query: string): LinkText | null {
  const compressed = new URLSearchParams(query).get("pvConfig");
  if (!compressed) {
    return { text: query.replace("?", ""), isCompressed: false, isCut: false };
  }
  const text = decompressFromEncodedURIComponent(compressed);
  if (!text) {
    return null;
  }
  return { text, isCompressed: true, isCut: compressed.length < compressToEncodedURIComponent(text).length };
}

function parametersOf({ text, isCompressed }: LinkText): Parameters | null {
  const decoded = decodeText(text);
  const parameters = decoded === null ? null : readParameters(decoded);
  const isEmpty = parameters?.variables.length === 0 && parameters.dates.size === 0;
  return isCompressed && isEmpty ? null : parameters;
}

const isUnreadableDate = ([, text]: readonly [DateParameter, string]): boolean =>
  text !== "" && parseDate(text) === null;

export function parseLink(query: string, now: EpochMs): LinkedView {
  const link = linkText(query);
  const parameters = link && parametersOf(link);
  if (link === null || parameters === null) {
    return { variables: [], window: null, reference: now, faults: [{ kind: "unreadable" }] };
  }
  const { variables, dates } = parameters;
  const timeOf = (parameter: DateParameter): EpochMs | null => parseDate(dates.get(parameter) ?? "");
  const [from, to] = [timeOf("from"), timeOf("to")];
  const unreadableDates = [...dates]
    .filter(isUnreadableDate)
    .map(([parameter, date]): LinkFault => ({ kind: "date", parameter, text: date }));
  return {
    variables,
    window: completeWindow(from, to),
    reference: timeOf("ref") ?? defaultReference(from, to, now),
    faults: link.isCut ? [{ kind: "incomplete" }] : unreadableDates,
  };
}
