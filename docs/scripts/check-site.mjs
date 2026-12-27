import { findSiteProblems } from "./site-problems.mjs";

const problems = await findSiteProblems({
  root: "out",
  origin: "https://carneirofc.github.io",
  basePath: "/archiver-viewer",
  documents: ["../README.md"],
});

for (const problem of problems) {
  console.error(problem);
}
console.log(
  problems.length === 0 ? "No problems in the built site" : `Problems: ${String(problems.length)}`,
);
process.exitCode = problems.length === 0 ? 0 : 1;
