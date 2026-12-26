import type { DBRType } from "../../data-access/interface";
import type { ArchiverReply } from "./fakeArchiver";
import { rawPoint } from "./fixtures";

export interface ArchivedSample {
  time: string;
  val: string;
  severity?: number;
  status?: number;
  userTag?: string;
  fields?: Record<string, string>;
}

export interface ArchivedPV {
  name: string;
  metadata: ArchiverReply;
  raw: ArchiverReply;
  optimised?: ArchiverReply;
}

type Headers = Record<string, string>;
type TypeInfo = Record<string, string | string[] | Record<string, string>>;

interface TypeExample {
  egu?: string;
  precision?: number;
  elements?: number;
  values: string[];
  optimised: string[] | "no series";
}

const inWindow = (minute: number) => `2024-03-10T14:5${minute}:00.123Z`;
const samplesOf = (values: string[]): ArchivedSample[] =>
  values.map((val, index) => ({ time: inWindow(index + 1), val }));
const binsOf = (values: string[]): ArchivedSample[] =>
  values.map((val, index) => ({ time: `2024-03-10T14:5${2 * index + 1}:00.000Z`, val }));

const headersText = (headers: Headers) =>
  Object.entries(headers)
    .filter(([, value]) => value !== "")
    .map(([key, value]) => `, "${key}": "${value}" `)
    .join("");

const fieldsText = (fields: Record<string, string>) =>
  Object.entries(fields)
    .map(([key, value]) => `"${key}": "${value}"`)
    .join(",");

function sampleText({ time, val, severity = 0, status = 0, userTag, fields }: ArchivedSample): string {
  const { secs, nanos } = rawPoint(time, 0);
  const tag = userTag === undefined ? "" : `, "userTag": ${userTag}`;
  const extra = fields === undefined ? "" : `, "fields": { ${fieldsText(fields)}}`;
  return `{ "secs": ${secs}, "val": ${val}, "nanos": ${nanos}, "severity":${severity}, "status":${status}${tag}${extra} }`;
}

export const seriesText = (name: string, headers: Headers, samples: ArchivedSample[]) =>
  `{ "meta": { "name": "${name}" ${headersText(headers)}},\n"data": [ \n${samples.map(sampleText).join(",\n")}\n] }`;

export const dataReply = (...series: string[]): ArchiverReply => ({ body: `[ \n${series.join(",\n")}\n ]\n` });

export const NO_SERIES: ArchiverReply = { body: "[ \n ]\n" };

const jsonText = (value: unknown) => `${JSON.stringify(value).replace(/\//g, "\\/")}\n`;

const typeInfoOf = (pvName: string, DBRType: DBRType, elements: number): TypeInfo => ({
  pvName,
  DBRType,
  scalar: String(DBRType.startsWith("DBR_SCALAR")),
  elementCount: String(elements),
  applianceIdentity: "fake-appliance",
  hostName: "fake-ioc-01.example",
  computedEventRate: "1.0166667",
  computedStorageRate: "21.35",
  computedBytesPerEvent: "21",
  userSpecifiedEventRate: "0.0",
  samplingMethod: "MONITOR",
  samplingPeriod: "1.0",
  policyName: "Default",
  paused: "false",
  usePVAccess: String(DBRType === "DBR_V4_GENERIC_BYTES"),
  creationTime: "2023-01-02T03:04:05.678Z",
  modificationTime: "2023-01-02T03:04:05.678Z",
  dataStores: ["pb://localhost?name=FAKE&rootFolder=/fake/store&partitionGranularity=PARTITION_HOUR"],
  archiveFields: ["HIHI", "HIGH", "LOW", "LOLO"],
  extraFields: { RTYP: "ai", SCAN: "Passive" },
});

const engineFieldsOf = (egu: string, precision: number, elements: number): TypeInfo => ({
  PREC: precision.toFixed(1),
  EGU: egu,
  HIHI: "NaN",
  HIGH: "NaN",
  LOW: "NaN",
  LOLO: "NaN",
  HOPR: "100.0",
  LOPR: "0.0",
  EAA_COUNT: String(elements),
});

export const metadataReply = (
  name: string,
  changes: TypeInfo = {},
  type: DBRType = "DBR_SCALAR_DOUBLE"
): ArchiverReply => ({
  body: jsonText({ ...typeInfoOf(name, type, 1), ...engineFieldsOf("mA", 3, 1), ...changes }),
});

export const metadataFromArchiver21 = (name: string) => metadataReply(name, { EAA_COUNT: undefined, NELM: "1" });

export const metadataWhileDisconnected = (name: string): ArchiverReply => ({
  body: jsonText({ ...typeInfoOf(name, "DBR_SCALAR_DOUBLE", 1), precision: "3.0", units: "mA" }),
});

export const METADATA_OF_A_PAUSED_PV: ArchiverReply = { status: 200, body: "" };

export const matchingNamesReply = (...names: string[]): ArchiverReply => ({ body: jsonText(names) });

const errorPage = (status: number, reason: string, message: string): ArchiverReply => ({
  status,
  body:
    `<!doctype html><html lang="en"><head><title>HTTP Status ${status} – ${reason}</title></head>` +
    `<body><h1>HTTP Status ${status} – ${reason}</h1><p><b>Message</b> ${message}</p></body></html>`,
});

export const ERROR_PAGES = {
  unknownPV: errorPage(404, "Not Found", "Unable to find typeinfo for pv FAKE:Demo-Beam:Unknown"),
  invertedRange: errorPage(400, "Bad Request", "For request, end is before start"),
  startingUp: errorPage(503, "Service Unavailable", "The appliance has not completely started up."),
};

const V4_TABLE =
  '{"alarm":{"message":"","severity":0,"status":0},"labels":["position","current"],' +
  '"value":{"current":[1.5,null],"position":[0,1]}}';

const TYPE_EXAMPLES: Record<DBRType, TypeExample> = {
  DBR_SCALAR_STRING: { values: ['"Injecting"', '"a \\"quoted\\" \\/ text"'], optimised: "no series" },
  DBR_SCALAR_SHORT: { values: ["-32768", "0", "32767"], optimised: ["[-0.5,1.0,-2.0,1.0,4.0]"] },
  DBR_SCALAR_FLOAT: {
    egu: "A",
    precision: 2,
    values: ["0.1", "-1.5E-5", "100.0"],
    optimised: ["[0.10000000149011612,0.0,0.10000000149011612,0.10000000149011612,1.0]"],
  },
  DBR_SCALAR_ENUM: { values: ["0", "1", "2"], optimised: ["[1.5,0.5,1.0,2.0,6.0]"] },
  DBR_SCALAR_BYTE: { values: ["-128", "0", "127"], optimised: ["[65.0,0.0,65.0,65.0,3.0]"] },
  DBR_SCALAR_INT: { values: ["-2147483648", "0", "2147483647"], optimised: ["[3.4,0.5,3.0,4.0,5.0]"] },
  DBR_SCALAR_DOUBLE: {
    egu: "mA",
    precision: 3,
    values: ["99.98765", "1.0E-10", "-2.5E7"],
    optimised: ["[99.5,0.25,99.0,100.0,12.0]"],
  },
  DBR_WAVEFORM_STRING: { elements: 3, values: ['["first","second"]', "[]"], optimised: "no series" },
  DBR_WAVEFORM_SHORT: { elements: 4, values: ["[7,8,9]", "[]"], optimised: ["[7.0,0.0,7.0,7.0,2.0]"] },
  DBR_WAVEFORM_FLOAT: { elements: 3, values: ["[0.5,NaN,Infinity]", "[]"], optimised: ["[0.5,0.0,0.5,0.5,2.0]"] },
  DBR_WAVEFORM_ENUM: { elements: 2, values: ["[1,0]", "[]"], optimised: ["[1.0,0.0,1.0,1.0,2.0]"] },
  DBR_WAVEFORM_BYTE: { elements: 5, values: ["[72,101,108,108,111]", "[]"], optimised: ["[72.0,0.0,72.0,72.0,2.0]"] },
  DBR_WAVEFORM_INT: { elements: 2, values: ["[123456,-1]", "[]"], optimised: ["[123456.0,0.0,123456.0,123456.0,2.0]"] },
  DBR_WAVEFORM_DOUBLE: {
    egu: "V",
    precision: 3,
    elements: 3,
    values: ["[1.0E-10,2.5,-3.0]", "[NaN,2.5]", "[]"],
    optimised: ["[1.25,0.5,1.0,1.5,2.0]"],
  },
  DBR_V4_GENERIC_BYTES: { elements: 1, values: [V4_TABLE], optimised: "no series" },
};

export const nameOfType = (type: DBRType) => `FAKE:Demo-Type:${type}`;

function archivedPVOf(type: DBRType): ArchivedPV {
  const { egu = "", precision = 0, elements = 1, values, optimised } = TYPE_EXAMPLES[type];
  const name = nameOfType(type);
  const reply = (samples: ArchivedSample[]) =>
    dataReply(seriesText(name, { EGU: egu, PREC: String(precision) }, samples));
  return {
    name,
    metadata: {
      body: jsonText({ ...typeInfoOf(name, type, elements), ...engineFieldsOf(egu, precision, elements) }),
    },
    raw: reply(samplesOf(values)),
    optimised: optimised === "no series" ? NO_SERIES : reply(binsOf(optimised)),
  };
}

export const ALL_TYPES = Object.keys(TYPE_EXAMPLES) as DBRType[];

export const PV_OF_TYPE = Object.fromEntries(ALL_TYPES.map((type) => [type, archivedPVOf(type)])) as Record<
  DBRType,
  ArchivedPV
>;

const STORED_HEADERS: Headers = { EGU: "mA", PREC: "3" };
const ENGINE_HEADERS: Headers = { EGU: "mA", PREC: "3.0", HOPR: "100.0", LOPR: "0.0", EAA_COUNT: "1" };

export const doubleReply = (name: string, samples: ArchivedSample[]) =>
  dataReply(seriesText(name, STORED_HEADERS, samples));

export const newlyArchivedReply = (name: string, samples: ArchivedSample[], alarmLimit: string) =>
  dataReply(seriesText(name, { ...ENGINE_HEADERS, HIHI: alarmLimit, LOLO: alarmLimit }, samples));

export const twoSeriesReply = (first: string, second: string) =>
  dataReply(
    seriesText(first, STORED_HEADERS, samplesOf(["1.0"])),
    seriesText(second, STORED_HEADERS, samplesOf(["2.0"]))
  );

type RawCase =
  | "notFinite"
  | "infinite"
  | "onlyBeforeTheWindow"
  | "afterReconnecting"
  | "withDailyFields"
  | "withUnsetAlarmLimit"
  | "withUserTag"
  | "endingInEmptyText";

export const RAW_SAMPLES: Record<RawCase, ArchivedSample[]> = {
  notFinite: samplesOf(["NaN", "1.5", "-Infinity"]),
  infinite: samplesOf(["1.5", "Infinity", "2.5"]),
  onlyBeforeTheWindow: [{ time: "2024-03-09T08:00:00.000Z", val: "42.0" }],
  afterReconnecting: [
    { time: inWindow(1), val: "10.0" },
    {
      time: inWindow(4),
      val: "20.0",
      severity: 3,
      status: 17,
      fields: { cnxlostepsecs: "1710082380", cnxregainedepsecs: "1710082440" },
    },
    {
      time: inWindow(5),
      val: "30.0",
      fields: { cnxlostepsecs: "0", cnxregainedepsecs: "1710082500", startup: "true" },
    },
  ],
  withDailyFields: [{ time: inWindow(1), val: "10.0", fields: { HIHI: "0.0", DESC: "Fake current", EGU: "mA" } }],
  withUnsetAlarmLimit: [{ time: inWindow(1), val: "10.0", fields: { HIHI: "NaN", EGU: "mA" } }],
  withUserTag: [{ time: inWindow(1), val: "10.0", userTag: "18446744073709551615" }],
  endingInEmptyText: samplesOf(['"Injecting"', '""']),
};

export const FIVE_REQUESTED_BINS: ArchivedSample[] = [
  { time: "2024-03-10T14:49:00.000Z", val: "[5.0,0.0,5.0,5.0,1.0]" },
  { time: "2024-03-10T14:51:00.000Z", val: "[10.5,0.7071067811865476,10.0,11.0,2.0]", severity: 2 },
  { time: "2024-03-10T14:53:00.000Z", val: "[10.5,0.7071067811865476,10.0,11.0,2.0]", severity: 2 },
  { time: "2024-03-10T14:55:00.000Z", val: "[NaN,NaN,NaN,NaN,0.0]", severity: 3 },
  { time: "2024-03-10T14:57:00.000Z", val: "[7.0,0.0,7.0,7.0,3.0]", fields: { connectionChange: "true" } },
  { time: "2024-03-10T14:59:00.000Z", val: "[7.0,0.0,7.0,7.0,3.0]", fields: { connectionChange: "true" } },
  { time: "2024-03-10T15:01:00.000Z", val: "[7.0,0.0,7.0,7.0,3.0]", fields: { connectionChange: "true" } },
];

export const FEWER_SAMPLES_THAN_BINS: ArchivedSample[] = samplesOf(["1.25", "2.5"]);
