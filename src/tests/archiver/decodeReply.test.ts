import { describe, expect, test } from "vitest";
import { decodeReply, MalformedReply, quoteBareWords, repairHead } from "../../archiver/decodeReply";
import { sampleAt } from "../../core/samples";

const reply = (...entries: string[]): string =>
  `[ \n{ "meta": { "name": "FAKE:Demo-Beam:Current" , "PREC": "3" },\n"data": [ \n${entries.join(",\n")}] }\n ]\n`;

const entry = (secs: number, val: string, { nanos = 0, severity = 0, status = 0 } = {}): string =>
  `{ "secs": ${secs}, "val": ${val}, "nanos": ${nanos}, "severity":${severity}, "status":${status} }`;

const valuesOf = (text: string) => {
  const samples = decodeReply(text);
  if (samples === null) {
    throw new Error("The reply has no series");
  }
  return Array.from({ length: samples.length }, (_, index) => {
    const { time, value } = sampleAt(samples, index);
    return [time, value, samples.values[index]];
  });
};

test("numbers, times and codes are read", () => {
  const samples = decodeReply(
    reply(entry(1, "1.5", { nanos: 999_999_999 }), entry(2, "2", { severity: 2, status: 3 }))
  );
  expect(samples && [0, 1].map((index) => sampleAt(samples, index))).toEqual([
    { time: 1999, value: 1.5, severity: 0, status: 0 },
    { time: 2000, value: 2, severity: 2, status: 3 },
  ]);
});

test.each([
  ['{ "name": "A", "EGU": "mA", "PREC": "3" }', { unit: "mA", precision: 3 }],
  ['{ "name": "A", "PREC": "0" }', { unit: undefined, precision: 0 }],
  ['{ "name": "A", "EGU": 5, "PREC": "" }', { unit: undefined, precision: NaN }],
  ["null", { unit: undefined, precision: NaN }],
])("the unit and the precision are read from the head %s", (meta, description) => {
  expect(decodeReply(`[{ "meta": ${meta}, "data": [${entry(1, "5")}] }]`)?.description).toEqual(description);
  expect(decodeReply(`[{ "meta": ${meta}, "data": [] }]`)?.description).toEqual(description);
});

test("an empty reply has no series", () => {
  expect(decodeReply("[]")).toBeNull();
});

test("a series without samples is not an empty reply", () => {
  expect(decodeReply(reply())?.length).toBe(0);
});

describe("values that are not plain numbers", () => {
  test.each([
    ["the first element of a waveform", "[7, 8, 9]", 7, 7],
    ["a number written as text", '"12.5"', "12.5", 12.5],
    ["text", '"off"', "off", NaN],
    ["empty text", '""', "", NaN],
    ["null", "null", null, NaN],
    ["an empty waveform", "[]", null, NaN],
    ["a structure", '{"a": 1}', '{"a":1}', NaN],
    ["a bare NaN", "NaN", "NaN", NaN],
    ["a bare infinity", "-Infinity", "-Infinity", NaN],
  ])("%s", (_description, val, value, plotted) => {
    expect(valuesOf(reply(entry(1, val)))).toEqual([[1000, value, plotted]]);
  });

  test("a sample without a value is missing", () => {
    expect(valuesOf(reply('{ "secs": 1, "nanos": 0 }'))).toEqual([[1000, null, NaN]]);
  });
});

describe("bare words the archiver writes", () => {
  test.each([
    ['{"a": NaN}', '{"a": "NaN"}'],
    ["[Infinity, -Infinity]", '["Infinity", "-Infinity"]'],
    ['{"a": "NaN", "b": NaN}', '{"a": "NaN", "b": "NaN"}'],
    ['{"a": "say \\"NaN\\"", "b": NaN}', '{"a": "say \\"NaN\\"", "b": "NaN"}'],
    ['{"a": "ends with \\\\", "b": NaN}', '{"a": "ends with \\\\", "b": "NaN"}'],
  ])("%s", (text, quoted) => {
    expect(quoteBareWords(text)).toBe(quoted);
  });

  test("a value that contains the word keeps its text", () => {
    expect(valuesOf(reply(entry(1, '"BaNaNa NaN"'), entry(2, "NaN")))).toEqual([
      [1000, "BaNaNa NaN", NaN],
      [2000, "NaN", NaN],
    ]);
  });
});

test("samples out of order are sorted with their texts and codes", () => {
  const samples = decodeReply(reply(entry(3, "3"), entry(1, '"off"', { severity: 1 }), entry(2, "2")));
  expect(samples && [0, 1, 2].map((index) => sampleAt(samples, index))).toEqual([
    { time: 1000, value: "off", severity: 1, status: 0 },
    { time: 2000, value: 2, severity: 0, status: 0 },
    { time: 3000, value: 3, severity: 0, status: 0 },
  ]);
});

test("entries without a usable time are skipped", () => {
  expect(valuesOf(reply("null", '{ "val": 1 }', '{ "secs": 1e30, "nanos": 0, "val": 1 }', entry(1, "5")))).toEqual([
    [1000, 5, 5],
  ]);
});

test.each([["not json"], ["{}"], ["null"], ["[1]"], ['[{"meta": {}}]']])("%s is refused as malformed", (text) => {
  expect(() => decodeReply(text)).toThrow(MalformedReply);
});

test.each([
  ["waveforms", ["[1.0,2.0]", "[1.0,2.0,3.0]"], 3],
  ["waveforms with one element", ["[1.0]"], undefined],
  ["empty waveforms", ["[]"], undefined],
  ["numbers", ["5"], undefined],
])("the description counts the elements of %s", (_values, values, elements) => {
  const data = values.map((value, index) => entry(index, value)).join();
  expect(decodeReply(`[{ "meta": {}, "data": [${data}] }]`)?.description?.elements).toBe(elements);
});

describe("what the archiver says about its connection", () => {
  const marked = (secs: number, val: string, fields: object): string =>
    `${entry(secs, val).slice(0, -2)}, "fields": ${JSON.stringify(fields)} }`;
  const lossesOf = (...entries: string[]) => [...(decodeReply(reply(...entries))?.losses ?? [])];

  test("the first sample after a loss has the time of the loss", () => {
    const fields = { cnxlostepsecs: "4", cnxregainedepsecs: "9" };
    expect(lossesOf(entry(1, "5"), marked(8, "6", fields))).toEqual([[1, { from: 4000, isRecorded: true }]]);
  });

  test.each([
    { cnxlostepsecs: "0", startup: "true", cnxregainedepsecs: "9" },
    { cnxlostepsecs: "4", startup: "true", cnxregainedepsecs: "9" },
    { cnxlostepsecs: "0", cnxregainedepsecs: "9" },
    { cnxlostepsecs: "soon", cnxregainedepsecs: "9" },
  ])("without a usable time, nothing is known since the sample before: %o", (fields) => {
    expect(lossesOf(entry(1, "5"), marked(8, "6", fields))).toEqual([[1, { from: null, isRecorded: false }]]);
  });

  test("other fields do not mean a loss", () => {
    expect(lossesOf(marked(1, "5", { DESC: "a", HIHI: "9" }))).toEqual([]);
  });

  test("a mark moves with its sample when they are sorted", () => {
    const fields = { cnxlostepsecs: "4", cnxregainedepsecs: "9" };
    expect(lossesOf(marked(8, "6", fields), entry(1, "5"))).toEqual([[1, { from: 4000, isRecorded: true }]]);
  });

  const change = { connectionChange: "true" };
  const steady = Array.from({ length: 5 }, (_, index) => entry(10 * index, `[${index},1,0,9,10]`));

  test("averages that repeat before a mark are bins without samples", () => {
    const silent = [50, 60, 70].map((secs) => entry(secs, "[4,1,0,9,10]"));
    const marks = lossesOf(...steady, ...silent, marked(80, "[7,1,0,9,3]", change));
    expect(marks).toEqual([[8, { from: 50_000, isRecorded: false }]]);
  });

  test("a mark that the archiver repeats for bins without samples counts once", () => {
    const repeated = [60, 70].map((secs) => marked(secs, "[7,1,0,9,3]", change));
    const marks = lossesOf(...steady, marked(50, "[7,1,0,9,3]", change), ...repeated);
    expect(marks).toEqual([[5, { from: null, isRecorded: false }]]);
  });

  test("a PV that is silent for as long at other times may have been connected", () => {
    const silent = (from: number, value: number) => [0, 10, 20].map((secs) => entry(from + secs, `[${value},0,1,1,1]`));
    const marks = lossesOf(...silent(0, 1), ...silent(30, 2), marked(60, "[3,0,3,3,1]", change));
    expect(marks).toEqual([[6, { from: null, isRecorded: false }]]);
  });
});

describe("a head that the archiver wrote without escaping its values", () => {
  const replyWith = (unit: string, ...entries: string[]): string =>
    `[ \n{ "meta": { "name": "FAKE:Audit:Inch" , "EGU": "${unit}" , "PREC": "1" },\n"data": [ \n${entries.join(",\n")}\n] }\n ]\n`;

  test.each(['"Hg', 'in"', '"', '6" pipe', 'a", b', "a\\c", "tab\there", '"" } ]'])(
    "the unit %s is read as it is",
    (unit) => {
      const samples = decodeReply(replyWith(unit, entry(1, "29.9"), entry(2, "30")));
      expect(samples?.description).toMatchObject({ unit, precision: 1 });
      expect([...(samples?.values ?? [])]).toEqual([29.9, 30]);
    }
  );

  test("the samples can have bare words and texts with quotes as well", () => {
    const text = replyWith('"Hg', entry(1, "NaN"), entry(2, '"say \\"NaN\\""'), entry(3, "-Infinity"));
    expect(valuesOf(text).map(([, value]) => value)).toEqual(["NaN", 'say "NaN"', "-Infinity"]);
  });

  test("a valid head is not written again", () => {
    const text = replyWith("a\\\\b \\u00b0", entry(1, "NaN"));
    expect(repairHead(text)).toBe(text);
    expect(decodeReply(text)?.description?.unit).toBe("a\\b \u00b0");
  });

  test("a reply that was cut is not taken for a complete one, wherever it ends", () => {
    const text = replyWith('"Hg', entry(1, "29.9"), entry(2, "30")).trimEnd();
    for (let length = 1; length < text.length; length++) {
      expect(() => decodeReply(text.slice(0, length)), text.slice(0, length)).toThrow(MalformedReply);
    }
  });

  test.each([
    ["another form of the head", '[{"meta":{"name":"A","EGU":""Hg"},"data":[]}]'],
    ["a broken sample", replyWith("mA", '{ "secs": 1, "val": "a"b" }')],
    ["text before the reply", `<html>${replyWith('"Hg', entry(1, "5"))}`],
  ])("%s is not repaired", (_description, text) => {
    expect(() => decodeReply(text)).toThrow(MalformedReply);
  });
});
