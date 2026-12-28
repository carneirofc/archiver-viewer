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

const HOUR = 3600;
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
  PREC: precision.toFixed(1),
  EGU: unit,
  scalar: "true",
  paused: "false",
  applianceIdentity: "fake-appliance",
  computedEventRate: String(1 / sampleEvery),
  hostName: "fake-host",
  samplingMethod: "MONITOR",
  samplingPeriod: String(sampleEvery),
});

/** @param {Variable} variable @param {number} from @param {number} to @param {number | null} bins */
function samples({ sampleEvery, valueAt, severityOf = () => NO_ALARM }, from, to, bins) {
  const step = bins === null ? sampleEvery : Math.max(sampleEvery, Math.floor((to - from) / bins));
  const first = Math.floor(from / step) * step;
  return Array.from({ length: Math.floor((to - first) / step) + 1 }, (_, index) => {
    const secs = first + index * step;
    const value = valueAt(secs);
    return {
      secs,
      nanos: 0,
      val: bins === null ? value : [value, 0, value, value, 1],
      severity: severityOf(value),
      status: STATUS_OF_SEVERITY[severityOf(value)],
    };
  });
}

/** @param {URLSearchParams} query */
function data(query) {
  const requested = query.get("pv") ?? "";
  const [, bins, averaged] = /^optimized_(\d+)\((.*)\)$/.exec(requested) ?? [];
  const variable = byName.get(averaged ?? requested);
  if (!variable) {
    return { status: 200, body: [] };
  }
  if (variable.fails) {
    return { status: 500, body: { status: "Internal error" } };
  }
  const [from = 0, to = 0] = ["from", "to"].map((side) => Date.parse(query.get(side) ?? "") / 1000);
  return {
    status: 200,
    body: [
      {
        meta: { name: variable.name, PREC: variable.precision.toFixed(1), EGU: variable.unit },
        data: samples(variable, from, to, bins ? Number(bins) : null),
      },
    ],
  };
}

/** @param {URL} url */
export function answer({ pathname, searchParams }) {
  const name = searchParams.get("pv") ?? "";
  if (pathname.endsWith("/retrieval/bpl/getMatchingPVs")) {
    const limit = Number(searchParams.get("limit") ?? Infinity);
    return { status: 200, body: matching(name).slice(0, limit) };
  }
  if (pathname.endsWith("/retrieval/bpl/getMetadata")) {
    const variable = byName.get(name);
    return variable ? { status: 200, body: describe(variable) } : { status: 404, body: {} };
  }
  if (pathname.endsWith("/retrieval/data/getData.json")) {
    return data(searchParams);
  }
  return { status: 404, body: {} };
}
