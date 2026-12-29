import {
  makeSamples,
  MISSING_CODE,
  type SampleColumns,
  type SampleDescription,
  type Samples,
  type SpecialValue,
} from "../core/samples";

const LATEST_TIME = 8.64e15;
const BARE_WORDS = /-?Infinity|NaN/g;

export class MalformedReply extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function isEscaped(text: string, position: number): boolean {
  let backslashes = 0;
  while (text[position - 1 - backslashes] === "\\") {
    backslashes++;
  }
  return backslashes % 2 === 1;
}

export function quoteBareWords(text: string): string {
  const pieces: string[] = [];
  let copied = 0;
  let isInsideText = false;
  let quote = text.indexOf('"');
  for (const match of text.matchAll(BARE_WORDS)) {
    while (quote !== -1 && quote < match.index) {
      if (!isInsideText || !isEscaped(text, quote)) {
        isInsideText = !isInsideText;
      }
      quote = text.indexOf('"', quote + 1);
    }
    if (!isInsideText) {
      pieces.push(text.slice(copied, match.index), `"${match[0]}"`);
      copied = match.index + match[0].length;
    }
  }
  pieces.push(text.slice(copied));
  return pieces.join("");
}

function parseReply(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    try {
      return JSON.parse(quoteBareWords(text));
    } catch {
      throw new MalformedReply("The reply is not in the format of the archiver");
    }
  }
}

const codeOf = (code: unknown): number => (typeof code === "number" ? code : MISSING_CODE);

function specialOf(value: unknown): SpecialValue | undefined {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value === "number") {
    return undefined;
  }
  return typeof value === "string" ? value : JSON.stringify(value);
}

function numberOf(value: unknown): number {
  const isNumeric = typeof value === "number" || (typeof value === "string" && value.trim() !== "");
  const number = isNumeric ? Number(value) : NaN;
  return Number.isFinite(number) ? number : NaN;
}

function toColumns(entries: readonly unknown[]): SampleColumns {
  const times = new Float64Array(entries.length);
  const values = new Float64Array(entries.length);
  const severities = new Int32Array(entries.length);
  const statuses = new Int32Array(entries.length);
  const specials = new Map<number, SpecialValue>();
  let length = 0;
  for (const entry of entries) {
    if (!isRecord(entry)) {
      continue;
    }
    const { val, secs, nanos, severity, status } = entry;
    const time = Math.trunc(Number(secs) * 1e3 + Number(nanos) * 1e-6);
    if (!(Math.abs(time) <= LATEST_TIME)) {
      continue;
    }
    const value: unknown = Array.isArray(val) ? val[0] : val;
    const special = specialOf(value);
    if (special !== undefined) {
      specials.set(length, special);
    }
    times[length] = time;
    values[length] = numberOf(value);
    severities[length] = codeOf(severity);
    statuses[length] = codeOf(status);
    length++;
  }
  return {
    times: times.slice(0, length),
    values: values.slice(0, length),
    severities: severities.slice(0, length),
    statuses: statuses.slice(0, length),
    specials,
  };
}

function mostElements(entries: readonly unknown[]): number | undefined {
  let most = 1;
  for (const entry of entries) {
    if (isRecord(entry) && Array.isArray(entry.val)) {
      most = Math.max(most, entry.val.length);
    }
  }
  return most > 1 ? most : undefined;
}

function descriptionOf(meta: unknown, entries: readonly unknown[]): SampleDescription {
  const { EGU, PREC } = isRecord(meta) ? meta : {};
  return {
    unit: typeof EGU === "string" ? EGU : undefined,
    precision: numberOf(PREC),
    elements: mostElements(entries),
  };
}

const isOrdered = (times: Float64Array): boolean =>
  times.every((time, index) => index === 0 || times[index - 1] <= time);

function inOrder(columns: SampleColumns): SampleColumns {
  const { times, values, severities, statuses, specials } = columns;
  if (isOrdered(times)) {
    return columns;
  }
  const order = Array.from(times.keys()).sort((one, other) => times[one] - times[other]);
  const moved = new Map<number, SpecialValue>();
  order.forEach((from, to) => {
    const special = specials.get(from);
    if (special !== undefined) {
      moved.set(to, special);
    }
  });
  return {
    times: Float64Array.from(order, (index) => times[index]),
    values: Float64Array.from(order, (index) => values[index]),
    severities: Int32Array.from(order, (index) => severities[index]),
    statuses: Int32Array.from(order, (index) => statuses[index]),
    specials: moved,
  };
}

export function decodeReply(text: string): Samples | null {
  const reply = parseReply(text);
  if (!Array.isArray(reply)) {
    throw new MalformedReply("The reply is not a list of series");
  }
  if (reply.length === 0) {
    return null;
  }
  const series: unknown = reply[0];
  if (!isRecord(series) || !Array.isArray(series.data)) {
    throw new MalformedReply("The reply has a series without samples");
  }
  const { data, meta } = series;
  return { ...makeSamples(inOrder(toColumns(data))), description: descriptionOf(meta, data) };
}
