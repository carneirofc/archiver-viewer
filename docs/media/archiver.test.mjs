import assert from "node:assert/strict";
import { test } from "node:test";
import { answer } from "./archiver.mjs";

/** @param {string} path */
const ask = (path) => answer(new URL(path, "http://archiver.example"));

test("finds names with wildcards", () => {
  const { body } = ask("/retrieval/bpl/getMatchingPVs?pv=FAKE:Toy-V*");
  assert.deepEqual(body, ["FAKE:Toy-Vacuum:Pressure"]);
});

test("lists no more names than the limit", () => {
  const { body } = ask("/retrieval/bpl/getMatchingPVs?pv=FAKE:Magnet*&limit=500");
  assert.equal(/** @type {string[]} */ (body).length, 500);
});

test("covers the whole period with samples", () => {
  const { body } = ask(
    "/retrieval/data/getData.json?pv=FAKE:Toy-Vacuum:Pressure&from=2024-03-10T14:00:05Z&to=2024-03-10T14:01:00Z",
  );
  const [{ data }] = /** @type {[{ data: { secs: number }[] }]} */ (body);
  assert.equal(new Date(Number(data[0]?.secs) * 1000).toISOString(), "2024-03-10T14:00:00.000Z");
  assert.equal(
    new Date(Number(data.at(-1)?.secs) * 1000).toISOString(),
    "2024-03-10T14:01:00.000Z",
  );
});

test("averages into the requested number of bins", () => {
  const { body } = ask(
    "/retrieval/data/getData.json?pv=optimized_10(FAKE:Demo-Beam:Current)&from=2024-03-10T14:00:00Z&to=2024-03-10T15:00:00Z",
  );
  const [{ data }] = /** @type {[{ data: { val: number[] }[] }]} */ (body);
  assert.equal(data.length, 11);
  assert.equal(data[0]?.val.length, 5);
});

test("uses only names that are clearly fake", () => {
  const { body } = ask("/retrieval/bpl/getMatchingPVs?pv=*");
  assert.ok(/** @type {string[]} */ (body).every((name) => name.startsWith("FAKE:")));
});

test("samples above the limit of a PV are in alarm", () => {
  const { body } = ask(
    "/retrieval/data/getData.json?pv=FAKE:Toy-Tunnel:Temperature&from=2024-03-10T14:00:00Z&to=2024-03-10T15:00:00Z",
  );
  const [{ data }] =
    /** @type {[{ data: { val: number, severity: number, status: number }[] }]} */ (body);
  assert.deepEqual(new Set(data.map(({ severity }) => severity)), new Set([0, 1, 2]));
  assert.ok(data.every(({ val, severity }) => severity > 0 === val > 24.2));
  assert.ok(data.every(({ severity, status }) => severity > 0 === status > 0));
});
