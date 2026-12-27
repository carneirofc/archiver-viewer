import { decompressFromEncodedURIComponent } from "lz-string";
import type { EpochMs, TimeWindow } from "../core/timeWindow";
import { UNIT_MILLISECONDS } from "../domain/periods";
import type { NewVariable } from "../domain/view";

export interface LinkedView {
  readonly variables: readonly NewVariable[];
  readonly window: TimeWindow | null;
  readonly reference: EpochMs;
}

const COLOR_SEPARATOR = "__";
const OPTIMIZED_PREFIX = "optimized_";
const DIFFERENCE_SUFFIX = "_diff";
const ASSUMED_LENGTH = UNIT_MILLISECONDS.hour;
const MARGIN_OF_EQUAL_DATES = 30 * UNIT_MILLISECONDS.minute;

function parseVariable(item: string): NewVariable {
  const [text, color = null] = item.split(COLOR_SEPARATOR) as [string, string?];
  const difference = text.includes(DIFFERENCE_SUFFIX);
  if (text.includes(OPTIMIZED_PREFIX)) {
    const open = text.indexOf("(");
    return {
      name: text.slice(open + 1, text.indexOf(")")),
      optimized: true,
      bins: parseFloat(text.slice(OPTIMIZED_PREFIX.length)),
      difference,
      color,
    };
  }
  const name = difference ? text.slice(0, text.indexOf(DIFFERENCE_SUFFIX)) : text;
  return { name, optimized: false, bins: -1, difference, color };
}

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

function decodeText(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return "";
  }
}

function linkText(query: string): string {
  const compressed = new URLSearchParams(query).get("pvConfig");
  if (!compressed) {
    return query.replace("?", "");
  }
  return decompressFromEncodedURIComponent(compressed) ?? "";
}

export function parseLink(query: string, now: EpochMs): LinkedView {
  const variables: NewVariable[] = [];
  let from: EpochMs | null = null;
  let to: EpochMs | null = null;
  let reference: EpochMs | null = null;
  for (const parameter of decodeText(linkText(query)).split("&")) {
    const [key, value] = parameter.split("=", 2) as [string, string?];
    if (value === undefined) {
      continue;
    }
    if (key === "pv" && value !== "") {
      variables.push(parseVariable(value));
    } else if (key === "from") {
      from = parseDate(value);
    } else if (key === "to") {
      to = parseDate(value);
    } else if (key === "ref") {
      reference = parseDate(value);
    }
  }
  return {
    variables,
    window: completeWindow(from, to),
    reference: reference ?? defaultReference(from, to, now),
  };
}
