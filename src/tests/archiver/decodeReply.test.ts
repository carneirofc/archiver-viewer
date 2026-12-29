import { describe, expect, test } from "vitest";
import { decodeReply, MalformedReply, quoteBareWords } from "../../archiver/decodeReply";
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
