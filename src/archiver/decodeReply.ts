import {
  type Loss,
  makeSamples,
  MISSING_CODE,
  type SampleColumns,
  type SampleDescription,
  type Samples,
  type SpecialValue,
} from "../core/samples";

const LATEST_TIME = 8.64e15;
const HEAD_START = '{ "meta": { "name": "';
const HEAD_END = '" },\n"data": [';
const LATEST_HEAD_START = 10;
const BETWEEN_HEAD_VALUES = /" , "(\w+)": "/;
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

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * The archiver writes the values of the head, such as the unit "Hg, without escaping them. Only a head in exactly its
 * form is written again. Everything after it is left alone, so a reply that was cut is still not valid.
 */
export function repairHead(text: string): string {
  const start = text.slice(0, LATEST_HEAD_START + HEAD_START.length).indexOf(HEAD_START);
  const end = start === -1 ? -1 : text.indexOf(HEAD_END, start);
  if (end === -1 || isJson(`${text.slice(start, end)}" }}`)) {
    return text;
  }
  const [name, ...rest] = text.slice(start + HEAD_START.length, end).split(BETWEEN_HEAD_VALUES);
  const values: [string, string][] = [["name", name]];
  for (let index = 0; index < rest.length; index += 2) {
    values.push([rest[index], rest[index + 1]]);
  }
  const head = JSON.stringify(Object.fromEntries(values));
  return `${text.slice(0, start)}{ "meta": ${head}${text.slice(end + HEAD_END.indexOf(","))}`;
}

function parseWithBareWords(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return JSON.parse(quoteBareWords(text));
  }
}

function parseReply(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    try {
      const repaired = repairHead(text);
      return repaired === text ? JSON.parse(quoteBareWords(text)) : parseWithBareWords(repaired);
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

/**
 * What the archiver adds to the first sample after it lost the connection. "startup" is on the first new sample since
 * the archiver was started or the PV was resumed: whatever its time of loss says, the time before that is not known.
 */
function lossOf(fields: unknown): Loss | undefined {
  if (!isRecord(fields) || !("cnxregainedepsecs" in fields || "cnxlostepsecs" in fields || "startup" in fields)) {
    return undefined;
  }
  const lostAt = numberOf(fields.cnxlostepsecs) * 1e3;
  const isRecorded = !("startup" in fields) && lostAt > 0;
  return { from: isRecorded ? lostAt : null, isRecorded };
}

const hasChange = ({ fields }: Record<string, unknown>): boolean => isRecord(fields) && "connectionChange" in fields;

const isSameAverage = (one: unknown, other: unknown): boolean =>
  Array.isArray(one) && Array.isArray(other)
    ? one.length === other.length && one.every((value, index) => value === other[index])
    : one === other;

/**
 * An average with a "connectionChange" has the first sample after a loss, but not the time of the loss. The archiver
 * repeats an average, mark included, for each bin without samples. So the PV was silent while the averages before the
 * mark repeat. A PV that is silent for as long at other times may have been connected, so then only the last bin counts.
 */
function lossesOfAverages(averages: readonly Record<string, unknown>[], times: Float64Array): Map<number, Loss> {
  const silences = new Map<number, number>();
  let longestUsual = 0;
  let own = 0;
  averages.forEach((average, index) => {
    if (index === 0 || isSameAverage(average.val, averages[index - 1].val)) {
      return;
    }
    const repeated = index - 1 - own;
    own = index;
    if (hasChange(average)) {
      silences.set(index, repeated);
    } else {
      longestUsual = Math.max(longestUsual, repeated);
    }
  });
  return new Map(
    Array.from(silences, ([index, repeated]) => [
      index,
      { from: repeated > longestUsual ? times[index - repeated] : null, isRecorded: false },
    ])
  );
}

function toColumns(entries: readonly unknown[]): SampleColumns {
  const times = new Float64Array(entries.length);
  const values = new Float64Array(entries.length);
  const severities = new Int32Array(entries.length);
  const statuses = new Int32Array(entries.length);
  const specials = new Map<number, SpecialValue>();
  const losses = new Map<number, Loss>();
  const read: Record<string, unknown>[] = [];
  let length = 0;
  for (const entry of entries) {
    if (!isRecord(entry)) {
      continue;
    }
    const { val, secs, nanos, severity, status, fields } = entry;
    const time = Math.trunc(Number(secs) * 1e3 + Number(nanos) * 1e-6);
    if (!(Math.abs(time) <= LATEST_TIME)) {
      continue;
    }
    const value: unknown = Array.isArray(val) ? val[0] : val;
    const special = specialOf(value);
    if (special !== undefined) {
      specials.set(length, special);
    }
    const loss = lossOf(fields);
    if (loss !== undefined) {
      losses.set(length, loss);
    }
    read.push(entry);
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
    losses: read.some(hasChange) ? lossesOfAverages(read, times) : losses,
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

function movedTo<Value>(order: readonly number[], marks: ReadonlyMap<number, Value> | undefined): Map<number, Value> {
  const moved = new Map<number, Value>();
  order.forEach((from, to) => {
    const mark = marks?.get(from);
    if (mark !== undefined) {
      moved.set(to, mark);
    }
  });
  return moved;
}

function inOrder(columns: SampleColumns): SampleColumns {
  const { times, values, severities, statuses, specials, losses } = columns;
  if (isOrdered(times)) {
    return columns;
  }
  const order = Array.from(times.keys()).sort((one, other) => times[one] - times[other]);
  return {
    times: Float64Array.from(order, (index) => times[index]),
    values: Float64Array.from(order, (index) => values[index]),
    severities: Int32Array.from(order, (index) => severities[index]),
    statuses: Int32Array.from(order, (index) => statuses[index]),
    specials: movedTo(order, specials),
    losses: movedTo(order, losses),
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
