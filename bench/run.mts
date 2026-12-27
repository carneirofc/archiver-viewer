import { mkdirSync, writeFileSync } from "node:fs";
import { cpus, loadavg } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { type Measures, SCENARIOS, type Stage } from "./scenarios.mts";
import { type BenchServer, startServer } from "./server.mts";
import { launchBrowser, Session } from "./session.mts";

interface Run {
  measures: Measures;
  unfinished?: string;
}

const { values: options } = parseArgs({
  options: {
    site: { type: "string", default: "build" },
    label: { type: "string", default: "current" },
    repeat: { type: "string", default: "3" },
    deadline: { type: "string", default: "60" },
    only: { type: "string", default: Object.keys(SCENARIOS).join(",") },
    out: { type: "string", default: "bench/results" },
  },
});

const deadlineSeconds = Number(options.deadline);

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

async function runOnce(stages: Stage[], server: BenchServer): Promise<Run> {
  const browser = await launchBrowser(server);
  const measures: Measures = {};
  let current = "";
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<"late">((late) => {
    timer = setTimeout(() => late("late"), deadlineSeconds * 1000);
  });
  const measuring = (async () => {
    const session = await Session.start(browser, server);
    for (const [name, measure] of stages) {
      current = name;
      Object.assign(measures, await measure(session, server));
    }
    return "finished" as const;
  })();
  try {
    const outcome = await Promise.race([measuring, deadline]);
    return outcome === "finished" ? { measures } : { measures: { ...measures }, unfinished: current };
  } finally {
    clearTimeout(timer);
    measuring.catch(() => undefined);
    await browser.close();
  }
}

function summarize(runs: Run[]) {
  const names = [...new Set(runs.flatMap(({ measures }) => Object.keys(measures)))];
  const measures = Object.fromEntries(
    names.map((name) => {
      const values = runs.map((run) => run.measures[name]).filter((value) => value !== undefined);
      return [name, Number(median(values).toFixed(2))];
    })
  );
  const unfinished = runs.find((run) => run.unfinished)?.unfinished;
  return unfinished ? { ...measures, [`unfinished after ${deadlineSeconds} s`]: unfinished } : measures;
}

mkdirSync(options.out, { recursive: true });
const server = await startServer(options.site);
try {
  for (const id of options.only.split(",")) {
    if (!(id in SCENARIOS)) {
      throw new Error(`Unknown scenario ${id}, choose from ${Object.keys(SCENARIOS).join(", ")}`);
    }
    const loadBefore = loadavg()[0];
    const runs: Run[] = [];
    for (let run = 0; run < Number(options.repeat); run++) {
      runs.push(await runOnce(SCENARIOS[id], server));
    }
    const result = {
      scenario: id,
      runs: runs.length,
      processor: cpus()[0].model,
      loadAverageBefore: Number(loadBefore.toFixed(1)),
      loadAverageAfter: Number(loadavg()[0].toFixed(1)),
      measures: summarize(runs),
    };
    const directory = join(options.out, options.label);
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, `${id.replaceAll("/", "-")}.json`), `${JSON.stringify(result, null, 2)}\n`);
    console.log(id, result.measures);
  }
} finally {
  server.close();
}
