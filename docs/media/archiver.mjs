/**
 * @typedef {object} Variable
 * @property {string} name
 * @property {string} unit
 * @property {number} precision
 * @property {number} sampleEvery
 * @property {boolean} [fails]
 * @property {(seconds: number) => number} valueAt
 * @property {(value: number) => number} [severityOf]
 */

/**
 * @typedef {object} Sample
 * @property {number} secs
 * @property {number | number[]} val
 * @property {number} nanos
 * @property {number} severity
 * @property {number} status
 * @property {Record<string, string>} [fields]
 */

const HOUR = 3600;
const LOST_FOR = 60;
const NO_ALARM = 0;
const MINOR = 1;
const MAJOR = 2;
const STATUS_OF_SEVERITY = [0, 4, 3];
const MAGNET_COUNT = 150;

/** @param {number} seconds @param {number} period */
const wave = (seconds, period) => Math.sin((2 * Math.PI * (seconds % period)) / period);

/** @param {number} seconds */
const noise = (seconds) => {
  const value = Math.sin(seconds * 12.9898) * 43758.5453;
  return 2 * (value - Math.floor(value)) - 1;
};

const MAGNET_SIGNALS = [
  { signal: "Current", unit: "A", typical: 120, spread: 40 },
  { signal: "Flow", unit: "l/min", typical: 6, spread: 2 },
  { signal: "Temperature", unit: "C", typical: 30, spread: 6 },
  { signal: "Voltage", unit: "V", typical: 14, spread: 5 },
];

/** @param {number} magnet @returns {Variable[]} */
const variablesOfMagnet = (magnet) =>
  MAGNET_SIGNALS.map(({ signal, unit, typical, spread }, index) => {
    const level = typical + spread * noise(magnet * 7 + index);
    const period = HOUR * (0.4 + 0.2 * Math.abs(noise(magnet + index)));
    return {
      name: `FAKE:Magnet${String(magnet).padStart(3, "0")}:${signal}`,
      unit,
      precision: 3,
      sampleEvery: 20,
      valueAt: (seconds) =>
        level + spread * (0.06 * wave(seconds + magnet * 97, period) + 0.006 * noise(seconds)),
    };
  });

/** @type {Variable[]} */
const VARIABLES = [
  {
    name: "FAKE:Demo-Beam:Current",
    unit: "mA",
    precision: 4,
    sampleEvery: 5,
    valueAt: (seconds) => 200 - ((seconds % 900) / 900) * 6 + 0.05 * noise(seconds),
  },
  {
    name: "FAKE:Demo-Beam:Injected-Current",
    unit: "mA",
    precision: 4,
    sampleEvery: 5,
    valueAt: (seconds) => 192 + 1.5 * wave(seconds, 1300) + 0.2 * noise(seconds),
  },
  {
    name: "FAKE:Toy-Vacuum:Pressure",
    unit: "mBar",
    precision: 4,
    sampleEvery: 10,
    valueAt: (seconds) =>
      2e-9 *
      (1 + 0.2 * wave(seconds, 2100) + 2 * Math.exp(-(seconds % 900) / 90) + 0.03 * noise(seconds)),
  },
  {
    name: "FAKE:Toy-Tunnel:Temperature",
    unit: "C",
    precision: 4,
    sampleEvery: 10,
    valueAt: (seconds) => 24 + 0.3 * wave(seconds, 0.7 * HOUR) + 0.02 * noise(seconds),
    severityOf: (value) => (value > 24.28 ? MAJOR : value > 24.2 ? MINOR : NO_ALARM),
  },
  {
    name: "FAKE:Demo-Beam:Position",
    unit: "um",
    precision: 4,
    sampleEvery: 2,
    valueAt: (seconds) => 3 * wave(seconds, 700) + 0.6 * noise(seconds),
  },
  {
    name: "FAKE:Toy-Magnet:Always-Fails",
    unit: "A",
    precision: 3,
    sampleEvery: 10,
    fails: true,
    valueAt: () => 0,
  },
  ...Array.from({ length: MAGNET_COUNT }, (_, index) => variablesOfMagnet(index + 1)).flat(),
];

const byName = new Map(VARIABLES.map((variable) => [variable.name, variable]));

/** @param {string} glob */
const matching = (glob) => {
  const pattern = glob
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replaceAll("*", ".*")
    .replaceAll("?", ".");
  return [...byName.keys()].filter((name) => new RegExp(`^${pattern}$`).test(name));
};

/** @param {Variable} variable */
const describe = ({ name, unit, precision, sampleEvery }) => ({
  pvName: name,
  DBRType: "DBR_SCALAR_DOUBLE",
  elementCount: "1",
  precision: precision.toFixed(1),
  PREC: precision.toFixed(1),
  units: unit,
  EGU: unit,
  scalar: "true",
  paused: "false",
  applianceIdentity: "fake-appliance",
  computedEventRate: String(1 / sampleEvery),
  hostName: "fake-host",
  samplingMethod: "MONITOR",
  samplingPeriod: String(sampleEvery),
});

/** @param {number} status @param {string} reason */
const errorPage = (status, reason) => ({
  status,
  body: `<!doctype html><html lang="en"><body><h1>HTTP Status ${String(status)} – ${reason}</h1></body></html>`,
});

const NOT_FOUND = errorPage(404, "Not Found");

/** @param {Variable} variable @param {number} from @param {number} to @returns {Sample[]} */
function rawSamples({ sampleEvery, valueAt, severityOf = () => NO_ALARM }, from, to) {
  const first = Math.floor(from / sampleEvery) * sampleEvery;
  return Array.from({ length: Math.floor((to - first) / sampleEvery) + 1 }, (_, index) => {
    const secs = first + index * sampleEvery;
    const val = valueAt(secs);
    const severity = severityOf(val);
    const isReconnected = secs % HOUR === 0;
    return {
      secs,
      val,
      nanos: 0,
      severity,
      status: STATUS_OF_SEVERITY[severity] ?? NO_ALARM,
      ...(isReconnected && {
        fields: { cnxlostepsecs: String(secs - LOST_FOR), cnxregainedepsecs: String(secs) },
      }),
    };
  });
}

/** @param {number[]} numbers */
const sumOf = (numbers) => numbers.reduce((sum, number) => sum + number, 0);

/** @param {Sample[]} samples @param {number} bin @param {number} width @returns {Sample} */
function average(samples, bin, width) {
  const values = samples.map(({ val }) => Number(val));
  const count = values.length;
  const mean = sumOf(values) / count;
  const squares = sumOf(values.map((value) => (value - mean) ** 2));
  const deviation = count > 1 ? Math.sqrt(squares / (count - 1)) : 0;
  return {
    secs: bin * width + Math.floor(width / 2),
    val: [mean, deviation, Math.min(...values), Math.max(...values), count],
    nanos: width % 2 === 0 ? 0 : 5e8,
    severity: Math.max(...samples.map(({ severity }) => severity)),
    status: NO_ALARM,
    ...(samples.some(({ fields }) => fields?.cnxregainedepsecs) && {
      fields: { connectionChange: "true" },
    }),
  };
}

/**
 * Follows `Optimized` and `SummaryStatsPostProcessor` of Archiver Appliance 2.5.0.
 *
 * @param {Sample[]} samples @param {number} from @param {number} to @param {number} bins
 */
function averages(samples, from, to, bins) {
  if (samples.length <= bins) {
    return samples;
  }
  const width = Math.max(1, Math.floor((Math.floor(to) - Math.floor(from)) / bins));
  /** @param {number} seconds */
  const binOf = (seconds) => Math.floor(seconds / width);
  const binBefore = binOf(from) - 1;
  /** @type {Map<number, Sample[]>} */
  const contents = new Map();
  for (const sample of samples) {
    const isBefore = sample.secs < from;
    const bin = isBefore ? binBefore : binOf(sample.secs);
    const content = contents.get(bin) ?? [];
    content.push(isBefore ? { ...sample, severity: NO_ALARM, fields: undefined } : sample);
    contents.set(bin, content);
  }
  /** @type {Sample[]} */
  const averaged = [];
  /** @type {Sample[]} */
  let latest = [];
  for (let bin = binBefore; bin <= binOf(to); bin++) {
    latest = contents.get(bin) ?? latest;
    if (latest.length > 0) {
      averaged.push(average(latest, bin, width));
    }
  }
  const untilStart = averaged.filter(({ secs, nanos }) => secs + nanos / 1e9 <= from).length;
  return averaged.slice(Math.max(untilStart - 1, 0));
}

/** @param {URLSearchParams} query */
function data(query) {
  const requested = query.get("pv") ?? "";
  const [, bins, averaged] = /^optimized_(\d+)\((.*)\)$/.exec(requested) ?? [];
  const variable = byName.get(averaged ?? requested);
  if (!variable) {
    return NOT_FOUND;
  }
  if (variable.fails) {
    return errorPage(500, "Internal Server Error");
  }
  const { precision, unit } = variable;
  const [from = 0, to = 0] = ["from", "to"].map((side) => Date.parse(query.get(side) ?? "") / 1000);
  const samples = rawSamples(variable, from, to);
  return {
    status: 200,
    body: [
      {
        meta: { name: variable.name, EGU: unit, PREC: String(precision) },
        data: bins ? averages(samples, from, to, Number(bins)) : samples,
      },
    ],
  };
}

/**
 * An answer that is text is an HTML page, and all others are JSON.
 *
 * @param {URL} url
 * @returns {{ status: number, body: unknown }}
 */
export function answer({ pathname, searchParams }) {
  const name = searchParams.get("pv") ?? "";
  if (pathname.endsWith("/retrieval/bpl/getMatchingPVs")) {
    const limit = Number(searchParams.get("limit") ?? Infinity);
    return { status: 200, body: matching(name).slice(0, limit) };
  }
  if (pathname.endsWith("/retrieval/bpl/getMetadata")) {
    const variable = byName.get(name);
    return variable ? { status: 200, body: describe(variable) } : NOT_FOUND;
  }
  if (pathname.endsWith("/retrieval/data/getData.json")) {
    return data(searchParams);
  }
  return NOT_FOUND;
}
