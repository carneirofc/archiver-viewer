import { readFile } from "node:fs/promises";

const [resultsPath, coveragePath] = process.argv.slice(2);
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
const results = await readJson(resultsPath);
const { total } = await readJson(coveragePath);

const coverageRows = ["statements", "branches", "functions", "lines"].map(
  (metric) => `| ${metric} | ${total[metric].covered} / ${total[metric].total} | ${total[metric].pct}% |`
);

console.log(
  [
    "## Unit and integration tests",
    "",
    "| Passed | Failed | Total |",
    "|---|---|---|",
    `| ${results.numPassedTests} | ${results.numFailedTests} | ${results.numTotalTests} |`,
    "",
    "| Coverage | Covered | Share |",
    "|---|---|---|",
    ...coverageRows,
  ].join("\n")
);
