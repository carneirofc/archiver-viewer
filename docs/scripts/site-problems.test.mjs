import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { findSiteProblems } from "./site-problems.mjs";

const origin = "https://docs.example";
const basePath = "/viewer";

/** @param {Record<string, string>} files */
async function problemsOf(files, documents = /** @type {string[]} */ ([])) {
  const root = await mkdtemp(join(tmpdir(), "site-"));
  try {
    for (const [name, content] of Object.entries(files)) {
      await mkdir(dirname(join(root, name)), { recursive: true });
      await writeFile(join(root, name), content);
    }
    return await findSiteProblems({
      root,
      origin,
      basePath,
      documents: documents.map((name) => join(root, name)),
    });
  } finally {
    await rm(root, { recursive: true });
  }
}

const target = { "use/index.html": '<h2 id="zoom">Zoom</h2>', "chart.webp": "" };

test("accepts links to pages, headings, files and other sites", async () => {
  const page = `
    <a href="/viewer/use/">page</a>
    <a href="/viewer/use/#zoom">heading</a>
    <a href="use/">relative</a>
    <a href="https://elsewhere.example/missing">other site</a>
    <img src="/viewer/chart.webp" alt="A chart">`;
  assert.deepEqual(await problemsOf({ ...target, "index.html": page }), []);
});

test("reports a link to a missing page", async () => {
  const problems = await problemsOf({ ...target, "index.html": '<a href="/viewer/run/">run</a>' });
  assert.deepEqual(problems, ["/viewer/: /viewer/run/ leads to no file"]);
});

test("reports a link to a missing heading", async () => {
  const problems = await problemsOf({ ...target, "index.html": '<a href="use/#pan">pan</a>' });
  assert.deepEqual(problems, ["/viewer/: use/#pan leads to no heading"]);
});

test("reports a missing heading on the same page", async () => {
  const problems = await problemsOf({ "index.html": '<a href="#pan">pan</a>' });
  assert.deepEqual(problems, ["/viewer/: #pan leads to no heading"]);
});

test("reports a link that misses the base path", async () => {
  const problems = await problemsOf({ ...target, "index.html": '<a href="/use/">use</a>' });
  assert.deepEqual(problems, ["/viewer/: /use/ leaves /viewer/"]);
});

test("reports pictures and recordings without a description", async () => {
  const page = '<img src="chart.webp" alt=" "><video src="chart.webp"></video>';
  const problems = await problemsOf({ ...target, "index.html": page });
  assert.equal(problems.length, 2);
  assert.match(String(problems[0]), /has no alt$/);
  assert.match(String(problems[1]), /has no aria-label$/);
});

test("reports a document that links to a missing page of the site", async () => {
  const files = {
    ...target,
    "README.md": `[ok](${origin}/viewer/use/) [old](${origin}/viewer/old/)`,
  };
  const problems = await problemsOf(files, ["README.md"]);
  assert.equal(problems.length, 1);
  assert.match(String(problems[0]), /\/viewer\/old\/ leads to no file$/);
});

test("reports a document that links to the site under another name", async () => {
  const files = { ...target, "README.md": `[docs](${origin}/old-name/use/)` };
  const problems = await problemsOf(files, ["README.md"]);
  assert.equal(problems.length, 1);
  assert.match(String(problems[0]), /leaves \/viewer\/$/);
});
