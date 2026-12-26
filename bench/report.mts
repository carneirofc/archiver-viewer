import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { SCENARIOS } from "./scenarios.mts";

interface Result {
  scenario: string;
  measures: Record<string, number | string>;
}

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: { results: { type: "string", default: "bench/results" } },
});

const readResults = (label: string): Map<string, Result["measures"]> => {
  const directory = join(options.results, label);
  const files = readdirSync(directory).filter((name) => name.endsWith(".json"));
  const results = files.map((name) => JSON.parse(readFileSync(join(directory, name), "utf8")) as Result);
  return new Map(results.map(({ scenario, measures }) => [scenario, measures]));
};

const UNITS: [suffix: string, unit: string][] = [
  ["KB", " KB"],
  ["MB", " MB"],
  [".files", ""],
];

const formatted = (name: string, value: number | string | undefined): string => {
  if (typeof value !== "number") {
    return value ?? "not reached";
  }
  const unit = UNITS.find(([suffix]) => name.endsWith(suffix))?.[1] ?? " ms";
  return `${value.toLocaleString("en", { maximumFractionDigits: value < 10 ? 2 : 0 })}${unit}`;
};

const factor = (before: number | string | undefined, after: number | string | undefined): string =>
  typeof before === "number" && typeof after === "number" && after > 0
    ? `${(before / after).toLocaleString("en", { maximumSignificantDigits: 2 })}×`
    : "";

const [beforeLabel = "baseline", afterLabel] = positionals;
const before = readResults(beforeLabel);
const after = afterLabel === undefined ? undefined : readResults(afterLabel);

const cells = (...values: string[]) => `| ${values.join(" | ")} |`;
const header = after
  ? ["Scenario", "Measure", beforeLabel, afterLabel, "Faster by"]
  : ["Scenario", "Measure", beforeLabel];
console.log(cells(...header));
console.log(cells(...header.map((_, column) => (column < 2 ? "---" : "---:"))));
for (const scenario of Object.keys(SCENARIOS)) {
  const [old, current] = [before.get(scenario) ?? {}, after?.get(scenario) ?? {}];
  for (const name of new Set([...Object.keys(old), ...Object.keys(current)])) {
    const row = [scenario, name, formatted(name, old[name])];
    console.log(cells(...row, ...(after ? [formatted(name, current[name]), factor(old[name], current[name])] : [])));
  }
}
