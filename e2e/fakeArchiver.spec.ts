import { expect, test } from "@playwright/test";
import { FakeArchiver } from "./support/fakeArchiver";
import { CURRENT, FAST, MODE, PAUSED, type ProcessVariable, WITHOUT_OPTIMISED_DATA } from "./support/processVariables";
import { utc } from "./support/time";

interface Sample {
  secs: number;
  nanos: number;
  val: number | number[];
  severity: number;
  status: number;
  fields?: Record<string, string>;
}

const secondsAt = (clock: string): number => Date.parse(utc(clock)) / 1000;

const firstOf = (value: number | number[]): number => (Array.isArray(value) ? value[0] : value);

function ask(path: string, parameters: Record<string, string>, variable?: ProcessVariable) {
  const archiver = new FakeArchiver();
  if (variable !== undefined) {
    archiver.variables.set(variable.name, variable);
  }
  const query = new URLSearchParams(parameters).toString();
  return archiver.answer(new URL(`https://archiver.example/retrieval/${path}?${query}`));
}

const detailsOf = ({ name }: ProcessVariable) =>
  JSON.parse(ask("bpl/getMetadata", { pv: name }).body) as Record<string, string>;

function samplesOf(pv: string, from: string, to: string, variable?: ProcessVariable): Sample[] {
  const { body } = ask("data/getData.json", { pv, from: utc(from), to: utc(to) }, variable);
  const [series] = JSON.parse(body) as { data: Sample[] }[];
  return series.data;
}

test("details have the names of the appliance", () => {
  const details = detailsOf(CURRENT);

  expect(details).toMatchObject({ hostName: "fake-host-01", elementCount: "1", units: "mA", EGU: "mA" });
  expect(details).not.toHaveProperty("hostname");
  expect(details).not.toHaveProperty("NELM");
});

test("an enum has no host name and no unit", () => {
  const details = detailsOf(MODE);

  for (const missing of ["hostName", "units", "EGU"]) {
    expect(details).not.toHaveProperty(missing);
  }
});

test("a paused variable has samples, but its details are an empty reply", () => {
  const { status, body } = ask("bpl/getMetadata", { pv: PAUSED.name });

  expect([status, body]).toEqual([200, ""]);
  expect(samplesOf(PAUSED.name, "14:00:00", "14:00:30")).toHaveLength(4);
});

for (const path of ["bpl/getMetadata", "data/getData.json"]) {
  test(`an unknown variable gives a page that says 404, from ${path}`, () => {
    const { status, contentType, body } = ask(path, { pv: "FAKE:Missing", from: utc("14:00:00"), to: utc("14:10:00") });

    expect(status).toBe(404);
    expect(contentType).toBe("text/html;charset=utf-8");
    expect(body).toContain("<h1>HTTP Status 404 – Not Found</h1>");
  });
}

test("the status fits the severity", () => {
  const alarming = { ...CURRENT, severityAt: (seconds: number) => (seconds / 10) % 4 };
  const samples = samplesOf(CURRENT.name, "14:00:00", "14:00:30", alarming);

  const pairs = samples.map(({ severity, status }) => [severity, status]);
  expect(pairs.sort()).toEqual([
    [0, 0],
    [1, 4],
    [2, 3],
    [3, 17],
  ]);
});

test("raw data starts with the sample in force at the start", () => {
  const timesFrom = (from: string) => samplesOf(CURRENT.name, from, "14:10:25").map(({ secs }) => secs);

  expect(timesFrom("14:10:05")).toEqual(["14:10:00", "14:10:10", "14:10:20"].map(secondsAt));
  expect(timesFrom("14:10:10")).toEqual(["14:10:10", "14:10:20"].map(secondsAt));
  expect(timesFrom("14:10:24")).toEqual([secondsAt("14:10:20")]);
});

test("only samples after a lost connection have fields", () => {
  const [first, ...others] = samplesOf(CURRENT.name, "14:00:00", "14:10:00");
  const reconnected = String(secondsAt("14:00:00"));

  expect(first.fields).toMatchObject({ cnxregainedepsecs: reconnected });
  expect(others.filter(({ fields }) => fields !== undefined)).toEqual([]);
});

test("averages are plain values unless there are more samples than bins", () => {
  const plain = samplesOf(CURRENT.name, "14:10:05", "14:12:05");
  expect(plain).toHaveLength(13);

  expect(samplesOf(`optimized_13(${CURRENT.name})`, "14:10:05", "14:12:05")).toEqual(plain);
  const averaged = samplesOf(`optimized_12(${CURRENT.name})`, "14:10:05", "14:12:05");
  expect(averaged.every(({ val }) => Array.isArray(val))).toBe(true);
});

test("a bin has mean, deviation, lowest, highest and count at its middle", () => {
  const counting = { ...FAST, valueAt: (seconds: number) => seconds - secondsAt("14:00:00") };
  const samples = samplesOf(`optimized_10(${FAST.name})`, "14:00:00", "14:02:00", counting);

  expect(samples).toHaveLength(11);
  expect(samples[0]).toMatchObject({ secs: secondsAt("14:00:06"), nanos: 0, fields: { connectionChange: "true" } });
  expect(samples[1]).toEqual({
    secs: secondsAt("14:00:18"),
    nanos: 0,
    val: [17.5, expect.closeTo(3.605551275463989, 12), 12, 23, 12],
    severity: 0,
    status: 0,
  });
});

test("a bin of an odd length has its middle at half a second", () => {
  const [, second] = samplesOf(`optimized_200(${FAST.name})`, "14:00:00", "14:10:00");

  expect(second).toMatchObject({ secs: secondsAt("14:00:04"), nanos: 5e8 });
});

test("an average has the worst severity and no status", () => {
  const alarming = { ...FAST, severityAt: (seconds: number) => (seconds % 12 === 5 ? 2 : 0) };
  const samples = samplesOf(`optimized_10(${FAST.name})`, "14:00:00", "14:02:00", alarming);

  expect(samples[0]).toMatchObject({ severity: 2, status: 0 });
});

test("a bin without samples repeats the one before it", () => {
  const rare = { ...CURRENT, sampleEvery: 60, valueAt: (seconds: number) => seconds - secondsAt("14:00:00") };
  const samples = samplesOf(`optimized_4(${CURRENT.name})`, "14:10:05", "14:14:05", rare);

  expect(samples.map(({ secs, val }) => [secs - secondsAt("14:00:00"), firstOf(val)])).toEqual([
    [570, 600],
    [630, 600],
    [690, 660],
    [750, 720],
    [810, 780],
    [870, 840],
  ]);
});

test("averages start with the one in force at the start", () => {
  const rare = { ...CURRENT, sampleEvery: 60 };
  const samples = samplesOf(`optimized_4(${CURRENT.name})`, "14:10:40", "14:14:40", rare);

  expect(samples.map(({ secs }) => secs)).toEqual(
    ["14:10:30", "14:11:30", "14:12:30", "14:13:30", "14:14:30"].map(secondsAt)
  );
});

test("a variable without averages has no series", () => {
  const pv = `optimized_800(${WITHOUT_OPTIMISED_DATA.name})`;
  const { status, body } = ask("data/getData.json", { pv, from: utc("14:00:00"), to: utc("14:10:00") });

  expect([status, body]).toEqual([200, "[]"]);
});
