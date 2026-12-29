export interface ProcessVariable {
  name: string;
  unit: string;
  type: string;
  precision: number;
  eventRate: number;
  samplingPeriod: number;
  sampleEvery: number;
  hostName: string;
  scalar: boolean;
  paused: boolean;
  appliance: "main" | "beamlines";
  data: "normal" | "no-optimised-data" | "server-error" | "empty";
  valueAt(secondsSinceEpoch: number): number | number[];
  severityAt?(secondsSinceEpoch: number): number;
}

const wave = (seconds: number, periodInSeconds: number): number =>
  Math.sin((2 * Math.PI * (seconds % periodInSeconds)) / periodInSeconds);

const rounded = (value: number, decimals: number): number => Number(value.toFixed(decimals));

const defineVariable = (settings: Partial<ProcessVariable> & Pick<ProcessVariable, "name" | "valueAt">) => ({
  unit: "mA",
  type: "DBR_SCALAR_DOUBLE",
  precision: 3,
  eventRate: 0.1,
  samplingPeriod: 1,
  sampleEvery: 10,
  hostName: "fake-host-01",
  scalar: true,
  paused: false,
  appliance: "main" as const,
  data: "normal" as const,
  ...settings,
});

export const CURRENT: ProcessVariable = defineVariable({
  name: "FAKE:Demo-Beam:Stored-Current",
  valueAt: (seconds) => rounded(100 + 5 * wave(seconds, 300), 3),
});

export const INJECTION: ProcessVariable = defineVariable({
  name: "FAKE:Demo-Beam:Injected-Current",
  valueAt: (seconds) => rounded(60 + 10 * wave(seconds, 200), 3),
});

export const PRESSURE: ProcessVariable = defineVariable({
  name: "FAKE:Toy-Vacuum:Pressure-Value",
  unit: "mBar",
  precision: 2,
  samplingPeriod: 0.1,
  hostName: "fake-host-vacuum",
  valueAt: (seconds) => Number((10 ** (-8 + wave(seconds, 400))).toPrecision(4)),
});

export const MODE: ProcessVariable = defineVariable({
  name: "FAKE:Demo-Mode:Pretend-Mode-Select",
  unit: "",
  type: "DBR_SCALAR_ENUM",
  precision: 0,
  valueAt: (seconds) => Math.floor(seconds / 120) % 4,
});

export const FAST: ProcessVariable = defineVariable({
  name: "FAKE:Demo-Position:Fast-Value",
  unit: "um",
  eventRate: 10,
  sampleEvery: 1,
  valueAt: (seconds) => rounded(20 * wave(seconds, 150), 3),
});

export const PAUSED: ProcessVariable = defineVariable({
  name: "FAKE:Toy-Vacuum:Paused-Value",
  unit: "mBar",
  paused: true,
  valueAt: () => 1e-9,
});

const WAVEFORM: ProcessVariable = defineVariable({
  name: "FAKE:Demo-Spectrum:Waveform-Value",
  type: "DBR_WAVEFORM_DOUBLE",
  scalar: false,
  valueAt: (seconds) => [seconds % 100, 7, 8, 9],
});

export const WITHOUT_OPTIMISED_DATA: ProcessVariable = defineVariable({
  name: "FAKE:Toy-Magnet:No-Optimised-Data",
  unit: "A",
  data: "no-optimised-data",
  valueAt: (seconds) => rounded(2 + wave(seconds, 600), 3),
});

export const FAILING: ProcessVariable = defineVariable({
  name: "FAKE:Toy-Magnet:Always-Fails",
  unit: "A",
  data: "server-error",
  valueAt: () => 0,
});

export const WITHOUT_SAMPLES: ProcessVariable = defineVariable({
  name: "FAKE:Toy-Magnet:No-Samples",
  unit: "A",
  data: "empty",
  valueAt: () => 0,
});

export const BEAMLINE: ProcessVariable = defineVariable({
  name: "FAKE:Toy-Beamline:Temperature",
  unit: "C",
  appliance: "beamlines",
  hostName: "fake-host-beamline",
  valueAt: (seconds) => rounded(24 + wave(seconds, 500), 3),
});

export const PROCESS_VARIABLES: ProcessVariable[] = [
  CURRENT,
  INJECTION,
  PRESSURE,
  MODE,
  FAST,
  PAUSED,
  WAVEFORM,
  WITHOUT_OPTIMISED_DATA,
  FAILING,
  WITHOUT_SAMPLES,
  BEAMLINE,
];
