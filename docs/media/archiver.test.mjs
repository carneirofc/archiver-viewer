import assert from "node:assert/strict";
import { test } from "node:test";
import { answer } from "./archiver.mjs";

const HOUR = "from=2024-03-10T14:00:00Z&to=2024-03-10T15:00:00Z";

/** @param {string} path */
const ask = (path) => answer(new URL(path, "http://archiver.example"));

/** @param {string} query @returns {import("./archiver.mjs").Sample[]} */
const samplesOf = (query) => {
  const { body } = ask(`/retrieval/data/getData.json?${query}`);
  return /** @type {[{ data: import("./archiver.mjs").Sample[] }]} */ (body)[0].data;
};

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

test("details have the names of the appliance", () => {
  const { body } = ask("/retrieval/bpl/getMetadata?pv=FAKE:Demo-Beam:Current");
  const details = /** @type {Record<string, string>} */ (body);
  assert.equal(details.hostName, "fake-host");
  assert.equal(details.elementCount, "1");
  assert.equal(details.units, "mA");
  assert.ok(!("hostname" in details || "NELM" in details));
});

test("an unknown PV gives a page that says 404", () => {
  for (const path of ["bpl/getMetadata", "data/getData.json"]) {
    const { status, body } = ask(`/retrieval/${path}?pv=FAKE:Missing&${HOUR}`);
    assert.equal(status, 404);
    assert.match(/** @type {string} */ (body), /<h1>HTTP Status 404 – Not Found<\/h1>/);
  }
});

test("averages are plain values unless there are more samples than bins", () => {
  const plain = samplesOf(`pv=FAKE:Demo-Beam:Current&${HOUR}`);
  /** @param {number} bins */
  const inBins = (bins) =>
    samplesOf(`pv=optimized_${String(bins)}(FAKE:Demo-Beam:Current)&${HOUR}`);
  assert.deepEqual(inBins(plain.length), plain);
  const averaged = inBins(plain.length - 1);
  assert.ok(averaged.every(({ val }) => Array.isArray(val)));
});

test("a bin has mean, deviation, lowest, highest and count at its middle", () => {
  const [bin] = samplesOf(`pv=optimized_10(FAKE:Toy-Tunnel:Temperature)&${HOUR}`);
  const values = samplesOf(
    "pv=FAKE:Toy-Tunnel:Temperature&from=2024-03-10T14:00:00Z&to=2024-03-10T14:05:59Z",
  ).map(({ val }) => Number(val));
  const [mean = NaN, deviation = NaN, lowest = NaN, highest = NaN, count] =
    /** @type {number[]} */ (bin?.val ?? []);
  assert.equal(new Date(Number(bin?.secs) * 1000).toISOString(), "2024-03-10T14:03:00.000Z");
  assert.equal(count, values.length);
  assert.equal(lowest, Math.min(...values));
  assert.equal(highest, Math.max(...values));
  assert.ok(mean > lowest && mean < highest);
  assert.ok(deviation > 0);
});

test("an average has the worst severity and no status", () => {
  const averaged = samplesOf(`pv=optimized_10(FAKE:Toy-Tunnel:Temperature)&${HOUR}`);
  assert.ok(averaged.some(({ severity }) => severity === 2));
  assert.ok(averaged.every(({ status }) => status === 0));
});

test("only samples after a lost connection have fields", () => {
  const [first, ...others] = samplesOf(
    "pv=FAKE:Demo-Beam:Current&from=2024-03-10T14:00:00Z&to=2024-03-10T14:59:00Z",
  );
  assert.equal(first?.fields?.cnxregainedepsecs, String(first?.secs));
  assert.ok(others.every(({ fields }) => fields === undefined));
});
