import type { ProcessVariable } from "./processVariables";

const MAX_RAW_SAMPLES = 2000;
const HOUR = 3600;
const LOST_FOR = 60;
const NO_ALARM = 0;
const HIGH = 4;
const HIHI = 3;
const UDF = 17;
const STATUS_OF_SEVERITY = [NO_ALARM, HIGH, HIHI, UDF];

interface ArchivedSample {
  secs: number;
  val: number | number[];
  nanos: number;
  severity: number;
  status: number;
  fields?: Readonly<Record<string, string>>;
}

function sampleAt(variable: ProcessVariable, secs: number): ArchivedSample {
  const severity = variable.severityAt?.(secs) ?? NO_ALARM;
  const sample = { secs, val: variable.valueAt(secs), nanos: 0, severity, status: STATUS_OF_SEVERITY[severity] };
  const isReconnected = secs % HOUR === 0;
  return isReconnected
    ? { ...sample, fields: { cnxlostepsecs: String(secs - LOST_FOR), cnxregainedepsecs: String(secs) } }
    : sample;
}

export function rawSamples(variable: ProcessVariable, from: number, to: number): ArchivedSample[] {
  const step = Math.max(
    variable.sampleEvery,
    Math.ceil((to - from) / MAX_RAW_SAMPLES / variable.sampleEvery) * variable.sampleEvery
  );
  const samples = [];
  for (let seconds = Math.floor(from / step) * step; seconds <= to; seconds += step) {
    samples.push(sampleAt(variable, seconds));
  }
  return samples;
}

const firstElement = (value: number | number[]): number => (Array.isArray(value) ? value[0] : value);

const sumOf = (numbers: number[]): number => numbers.reduce((sum, number) => sum + number, 0);

function average(samples: ArchivedSample[], bin: number, width: number): ArchivedSample {
  const values = samples.map(({ val }) => firstElement(val));
  const count = values.length;
  const mean = sumOf(values) / count;
  const deviation = count > 1 ? Math.sqrt(sumOf(values.map((value) => (value - mean) ** 2)) / (count - 1)) : 0;
  return {
    secs: bin * width + Math.floor(width / 2),
    val: [mean, deviation, Math.min(...values), Math.max(...values), count],
    nanos: width % 2 === 0 ? 0 : 5e8,
    severity: Math.max(...samples.map(({ severity }) => severity)),
    status: 0,
    ...(samples.some(({ fields }) => fields?.cnxregainedepsecs) && { fields: { connectionChange: "true" } }),
  };
}

/** Follows `Optimized` and `SummaryStatsPostProcessor` of Archiver Appliance 2.5.0. */
export function optimisedSamples(variable: ProcessVariable, from: number, to: number, bins: number): ArchivedSample[] {
  const samples = rawSamples(variable, from, to);
  if (samples.length <= bins) {
    return samples;
  }
  const width = Math.max(1, Math.floor((Math.floor(to) - Math.floor(from)) / bins));
  const binOf = (seconds: number): number => Math.floor(seconds / width);
  const binBefore = binOf(from) - 1;
  const contents = new Map<number, ArchivedSample[]>();
  for (const sample of samples) {
    const isBefore = sample.secs < from;
    const bin = isBefore ? binBefore : binOf(sample.secs);
    const content = contents.get(bin) ?? [];
    content.push(isBefore ? { ...sample, severity: NO_ALARM, fields: undefined } : sample);
    contents.set(bin, content);
  }
  const averages = [];
  let latest: ArchivedSample[] = [];
  for (let bin = binBefore; bin <= binOf(to); bin++) {
    latest = contents.get(bin) ?? latest;
    if (latest.length > 0) {
      averages.push(average(latest, bin, width));
    }
  }
  const untilStart = averages.filter(({ secs, nanos }) => secs + nanos / 1e9 <= from).length;
  return averages.slice(Math.max(untilStart - 1, 0));
}
