import { site } from "../site.config.mjs";
import { findSiteProblems } from "./site-problems.mjs";

const problems = await findSiteProblems({
  root: "out",
  origin: site.origin,
  basePath: site.basePath,
  documents: ["../README.md"],
});

for (const problem of problems) {
  console.error(problem);
}
console.log(
  problems.length === 0 ? "No problems in the built site" : `Problems: ${String(problems.length)}`,
);
process.exitCode = problems.length === 0 ? 0 : 1;
