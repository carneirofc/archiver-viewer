import { PLOTTED_DATASETS, sampleSpacing, UNITS, variableName } from "./datasets.mts";

interface Variable {
  name: string;
  unit: string;
  spacing: number;
  phase: number;
}

const variables = new Map<string, Variable>(
  PLOTTED_DATASETS.flatMap((dataset) =>
    Array.from({ length: dataset.variables }, (_, index): [string, Variable] => {
      const name = variableName(dataset, index);
      return [name, { name, unit: UNITS[index % UNITS.length], spacing: sampleSpacing(dataset), phase: index }];
    })
  )
);

const SEARCHABLE = Array.from(
  { length: 500 },
  (_, index) => `FAKE:Bench-search:Value-${String(index).padStart(3, "0")}`
);

const noise = (index: number): number => {
  const mixed = Math.imul(index ^ (index >>> 15), 0x2c1b3c6d);
  return ((mixed ^ (mixed >>> 12)) >>> 0) / 0xffffffff;
};

const valueAt = ({ phase }: Variable, index: number, milliseconds: number): number =>
  100 + 10 * phase + 5 * Math.sin(milliseconds / 90_000 + phase) + noise(index + phase * 7919);

const sampleText = (milliseconds: number, value: string): string => {
  const seconds = Math.floor(milliseconds / 1000);
  const nanoseconds = Math.floor((milliseconds - seconds * 1000) * 1e6);
  return `{ "secs": ${seconds}, "val": ${value}, "nanos": ${nanoseconds}, "severity":0, "status":0 }`;
};

function rawSamples(variable: Variable, from: number, to: number): string[] {
  const samples: string[] = [];
  for (let index = Math.floor(from / variable.spacing); index * variable.spacing <= to; index++) {
    const milliseconds = index * variable.spacing;
    samples.push(sampleText(milliseconds, String(valueAt(variable, index, milliseconds))));
  }
  return samples;
}

function averagedSamples(variable: Variable, from: number, to: number, bins: number): string[] {
  const width = Math.max(1000, Math.floor((to - from) / bins / 1000) * 1000);
  const samples: string[] = [];
  for (let start = Math.floor(from / width) * width; start <= to; start += width) {
    const mean = valueAt(variable, Math.round(start / variable.spacing), start);
    samples.push(sampleText(start, `[${mean}, 0.28, ${mean - 0.5}, ${mean + 0.5}, ${width / variable.spacing}]`));
  }
  return samples;
}

export function dataReply(parameters: URLSearchParams): string {
  const requested = parameters.get("pv") ?? "";
  const averaged = /^optimized_(\d+)\((.*)\)$/.exec(requested);
  const variable = variables.get(averaged ? averaged[2] : requested);
  if (!variable) {
    return "[ \n ]\n";
  }
  const from = Date.parse(parameters.get("from") ?? "");
  const to = Math.min(Date.parse(parameters.get("to") ?? ""), Date.now());
  const samples = averaged ? averagedSamples(variable, from, to, Number(averaged[1])) : rawSamples(variable, from, to);
  return `[ \n{ "meta": { "name": "${variable.name}" , "PREC": "3.0" },\n"data": [ \n${samples.join(",\n")}\n] }\n ]\n`;
}

export function metadataReply(name: string): string {
  const variable = variables.get(name);
  return JSON.stringify({
    pvName: name,
    DBRType: "DBR_SCALAR_DOUBLE",
    scalar: "true",
    elementCount: "1",
    applianceIdentity: "fake-appliance",
    hostName: "fake-ioc-01.example",
    computedEventRate: variable ? String(1000 / variable.spacing) : "0.1",
    samplingMethod: "MONITOR",
    samplingPeriod: "1.0",
    paused: "false",
    PREC: "3.0",
    EGU: variable?.unit ?? "mA",
  });
}

export const matchingNamesReply = (): string => JSON.stringify(SEARCHABLE);
