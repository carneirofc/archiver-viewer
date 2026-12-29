import { afterEach, describe, expect, test, vi } from "vitest";
import { type CellObject, read, utils } from "xlsx";
import { makeSamples, MISSING_CODE } from "../../core/samples";
import { createExporter, type ExportWorker } from "../../export/exporter";
import type { ExportRequest } from "../../export/protocol";
import { buildWorkbook, type ExportedVariable } from "../../export/workbook";
import { metadataOf } from "../archiver/metadata";
import { type Row, samplesOf } from "../core/columns";

const START = Date.UTC(2024, 2, 10, 14, 50);
const window = { start: START, end: START + 600_000 };

function exported(name: string, rows: readonly Row[], offset = 0, answeredUntil = window.end): ExportedVariable {
  const reply = metadataOf(name);
  if (reply.kind !== "found") {
    throw new Error("The fake metadata is missing");
  }
  return { name, metadata: reply.metadata, samples: samplesOf(...rows), offset, answeredUntil };
}

const text = (time: number): string => {
  const date = new Date(time);
  const zone = new Intl.DateTimeFormat("en-US", { timeZoneName: "longOffset" }).formatToParts(date);
  const offset = zone.find(({ type }) => type === "timeZoneName")?.value.slice(3, 9) ?? "";
  return `${date.toLocaleString("pt-BR")}.${date.toISOString().slice(-4, -1)} ${offset}`;
};

const open = (...variables: ExportedVariable[]) => read(buildWorkbook(variables, window).workbook, { type: "array" });
const table = (book: ReturnType<typeof open>, sheet: string) =>
  utils.sheet_to_json<unknown[]>(book.Sheets[sheet], { header: 1 });

test("a sheet lists the samples and the points added at the edges", () => {
  const book = open(
    exported("FAKE:Demo", [
      [START + 60_250, 1.5, 2, 3],
      [START + 150_000, -2e-9, 1, 4],
    ])
  );
  expect(table(book, "FAKE_Demo")).toEqual([
    ["x", "y", "status", "severity"],
    [text(START), 1.5, 3, 2],
    [text(START + 60_250), 1.5, 3, 2],
    [text(START + 150_000), -2e-9, 4, 1],
    [text(START + 600_000), -2e-9, 4, 1],
  ]);
});

test.each([
  [0, "000"],
  [5, "005"],
  [50, "050"],
  [500, "500"],
])("%i milliseconds are written as .%s", (milliseconds, written) => {
  const book = open(exported("A", [[START + milliseconds, 7]]));
  expect(table(book, "A")[milliseconds === 0 ? 1 : 2][0]).toMatch(new RegExp(`:\\d\\d\\.${written} -03:00$`));
});

test.each([
  ["the afternoon", "2025-03-04T14:00:00", "04/03/2025, 14:00:00.000 -03:00"],
  ["midnight", "2025-12-31T00:00:00", "31/12/2025, 00:00:00.000 -03:00"],
  ["single digits", "2024-02-01T01:02:03.004", "01/02/2024, 01:02:03.004 -03:00"],
  ["summer time", "2018-01-02T03:04:05", "02/01/2018, 03:04:05.000 -02:00"],
  ["a year of three digits", "0987-10-11T12:13:14", "11/10/987, 12:13:14.000 -03:06"],
])("a time is written as in a Brazilian browser: %s", (_description, local, written) => {
  const time = Date.parse(local);
  const { workbook } = buildWorkbook([exported("A", [[time, 7]], 0, time)], { start: time, end: time });
  expect(table(read(workbook, { type: "array" }), "A")[1][0]).toBe(written);
  expect(text(time)).toBe(written);
});

test("the last value is not carried past the time that was answered", () => {
  const book = open(exported("A", [[START, 7]], 0, START + 60_000));
  expect(table(book, "A").slice(1)).toEqual([
    [text(START), 7, 0, 0],
    [text(START + 60_000), 7, 0, 0],
  ]);
  expect(table(open(exported("A", [[START - 5, 7]], 0, START - 1)), "A")).toEqual([]);
});

test("texts stay texts and what the archiver did not send stays blank", () => {
  const rows: Row[] = [
    [START, "NaN"],
    [START + 1, null],
    [START + 600_000, 5, MISSING_CODE, MISSING_CODE],
  ];
  expect(table(open(exported("A", rows)), "A").slice(1)).toEqual([
    [text(START), "NaN", 0, 0],
    [text(START + 1), undefined, 0, 0],
    [text(START + 600_000), 5],
  ]);
});

test("a difference is exported as it is drawn", () => {
  const book = open(
    exported(
      "A",
      [
        [START, 7],
        [START + 600_000, 9],
      ],
      5
    )
  );
  expect(
    table(book, "A")
      .slice(1)
      .map((row) => row[1])
  ).toEqual([2, 4]);
});

describe("a text that is longer than a cell", () => {
  const LONGEST = 32_767;
  const build = (...variables: ExportedVariable[]) => {
    const { workbook, cut } = buildWorkbook(variables, window);
    return { book: read(workbook, { type: "array" }), cut };
  };

  test("is cut and marked, and its variable is named once", () => {
    const long = "x".repeat(LONGEST + 1);
    const { book, cut } = build(
      exported("A", [
        [START, long],
        [START + 1, long],
      ]),
      exported("B", [[START, "x".repeat(LONGEST)]])
    );
    const cells = table(book, "A").map((row) => row[1]);
    expect(cells[1]).toHaveLength(LONGEST);
    expect(cells[1]).toMatch(/^x+ \[cut, the text has 32,768 characters\]$/);
    expect(cells[2]).toBe(cells[1]);
    expect(table(book, "B")[1][1]).toBe("x".repeat(LONGEST));
    expect(cut).toEqual(["A"]);
  });

  test("is not cut in the middle of a character", () => {
    const [even, odd] = ["", "x"].map((start) => {
      const { book } = build(exported("A", [[START, start + "😀".repeat(LONGEST)]]));
      return String(table(book, "A")[1][1]).split(" [cut")[0];
    });
    expect(even).toMatch(/^(😀)+$/u);
    expect(odd).toMatch(/^x(😀)+$/u);
  });

  test("is also cut among the details of the variable", () => {
    const variable = exported("A", []);
    const { book, cut } = build({
      ...variable,
      metadata: { ...variable.metadata, EGU: "m".repeat(LONGEST + 5) },
    });
    expect(table(book, "Sheet Info")[1][6]).toHaveLength(LONGEST);
    expect(cut).toEqual(["A"]);
  });
});

describe("sheets", () => {
  test("they follow the order of the variables and end with the information", () => {
    expect(open(exported("B", []), exported("A", [])).SheetNames).toEqual(["B", "A", "Sheet Info"]);
    expect(open().SheetNames).toEqual(["Sheet Info"]);
  });

  test("a name of more than 31 characters becomes its position", () => {
    const longest = "A".repeat(31);
    expect(open(exported(longest, []), exported(`${longest}A`, [])).SheetNames).toEqual([longest, "2", "Sheet Info"]);
  });

  test.each([
    ["characters that Excel refuses", ["A", "B[0]/C"], ["A", "2"]],
    ["an apostrophe at an edge", ["'A", "B'"], ["1", "2"]],
    ["a name that is taken", ["A:B", "A_B"], ["A_B", "2"]],
    ["a name that differs only in capitals", ["a", "A"], ["a", "2"]],
    ["the name of the information", ["sheet info"], ["1"]],
    ["the name that Excel keeps for itself", ["History"], ["1"]],
    ["a position that is the name of a variable", ["2", "A?", "2_1"], ["2", "2_2", "2_1"]],
  ])("%s", (_description, names, expected) => {
    const book = open(...names.map((name) => exported(name, [])));
    expect(book.SheetNames).toEqual([...expected, "Sheet Info"]);
    const listed = table(book, "Sheet Info").slice(1);
    expect(listed.map(([sheet, name]) => [sheet, name])).toEqual(names.map((name, index) => [expected[index], name]));
  });

  test("the information keeps its columns in order", () => {
    expect(table(open(exported("FAKE:Demo", [])), "Sheet Info")).toEqual([
      [
        "Sheet Name",
        "PV Name",
        "pvName",
        "DBRType",
        "NELM",
        "PREC",
        "EGU",
        "scalar",
        "applianceIdentity",
        "computedEventRate",
        "hostName",
        "paused",
        "samplingMethod",
        "samplingPeriod",
      ],
      [
        "FAKE_Demo",
        "FAKE:Demo",
        "FAKE:Demo",
        "DBR_SCALAR_DOUBLE",
        1,
        3,
        "mA",
        true,
        "fake-appliance",
        0.1,
        "fake-host-01",
        false,
        "MONITOR",
        1,
      ],
    ]);
  });
});

test("what is not known about a variable stays blank in the information", () => {
  const { metadata } = exported("A", []);
  const unknown = { ...metadata, DBRType: undefined, NELM: NaN, PREC: NaN };
  const sheet = open({ ...exported("A", []), metadata: unknown }).Sheets["Sheet Info"];
  const valuesOfRow = (row: number) =>
    ["D", "E", "F", "G"].map((column) => (sheet[`${column}${row}`] as CellObject | undefined)?.v);
  expect(valuesOfRow(1)).toEqual(["DBRType", "NELM", "PREC", "EGU"]);
  expect(valuesOfRow(2)).toEqual([undefined, undefined, undefined, "mA"]);
});

describe("the worker", () => {
  function fakeWorker(answer: (worker: ExportWorker) => void) {
    const worker = {
      onmessage: null,
      onerror: null,
      isTerminated: false,
      postMessage: () => answer(worker),
      terminate: () => {
        worker.isTerminated = true;
      },
    } as ExportWorker & { isTerminated: boolean };
    return worker;
  }
  const request: ExportRequest = { variables: [], window };
  const explainMissingFile = () => Promise.resolve("Reload the page");

  test("its workbook is returned and it is stopped", async () => {
    const workbook = new ArrayBuffer(3);
    const worker = fakeWorker(({ onmessage }) =>
      onmessage?.(new MessageEvent("message", { data: { kind: "built", workbook, cut: ["A"] } }))
    );
    expect(await createExporter(() => worker, explainMissingFile)(request)).toMatchObject({ workbook, cut: ["A"] });
    expect(worker.isTerminated).toBe(true);
  });

  test.each([
    [
      "reports a failure",
      ({ onmessage }: ExportWorker) =>
        onmessage?.(new MessageEvent("message", { data: { kind: "failed", message: "same name twice" } })),
    ],
    ["crashes", ({ onerror }: ExportWorker) => onerror?.({ message: "same name twice" } as ErrorEvent)],
  ])("the export fails and it is stopped when it %s", async (_description, answer) => {
    const worker = fakeWorker(answer);
    await expect(createExporter(() => worker, explainMissingFile)(request)).rejects.toThrow("same name twice");
    expect(worker.isTerminated).toBe(true);
  });

  test("the export says why the file of its worker is missing", async () => {
    const worker = fakeWorker(({ onerror }) => onerror?.(new Event("error") as ErrorEvent));
    await expect(createExporter(() => worker, explainMissingFile)(request)).rejects.toThrow("Reload the page");
    expect(worker.isTerminated).toBe(true);
  });
});

test("a variable with more samples than a sheet can hold is named", () => {
  const count = 1_048_576;
  const samples = makeSamples({
    times: Float64Array.from({ length: count }, (_, index) => START + index / 2),
    values: new Float64Array(count),
    severities: new Int32Array(count),
    statuses: new Int32Array(count),
    specials: new Map(),
  });
  expect(() => buildWorkbook([{ ...exported("FAKE:Many", []), samples }], window)).toThrow(
    "FAKE:Many has more than the 1,048,575"
  );
});

test("the file is compressed, because a large one cannot be put together otherwise", () => {
  const methodOfFirstEntry = new DataView(buildWorkbook([exported("A", [[START, 7]])], window).workbook).getUint16(
    8,
    true
  );
  expect(methodOfFirstEntry).toBe(8);
});

test("more samples than one file holds are refused with advice", () => {
  const count = 800_000;
  const times = Float64Array.from({ length: count }, (_, index) => START + index / 2);
  const codes = new Int32Array(count);
  const samples = makeSamples({ times, values: times, severities: codes, statuses: codes, specials: new Map() });
  const large = ["A", "B"].map((name) => ({ ...exported(name, []), samples }));
  expect(() => buildWorkbook(large, window)).toThrow(/have 1,600,00\d samples, and one file holds 1,500,000/);
});

describe("in other time zones", () => {
  afterEach(() => void vi.unstubAllEnvs());
  const writtenIn = (timeZone: string, time: number): unknown => {
    vi.stubEnv("TZ", timeZone);
    const { workbook } = buildWorkbook([exported("A", [[time, 7]], 0, time)], { start: time, end: time });
    return table(read(workbook, { type: "array" }), "A")[1][0];
  };

  test.each([
    ["UTC", "04/03/2025, 17:00:00.000 +00:00"],
    ["Asia/Kolkata", "04/03/2025, 22:30:00.000 +05:30"],
    ["America/St_Johns", "04/03/2025, 13:30:00.000 -03:30"],
  ])("a time in %s has the offset of that zone", (timeZone, written) => {
    expect(writtenIn(timeZone, Date.UTC(2025, 2, 4, 17))).toBe(written);
  });

  test("the hour that the clocks repeat is written with two offsets", () => {
    const first = Date.UTC(2024, 10, 3, 5, 30);
    expect([first, first + 3_600_000].map((time) => writtenIn("America/New_York", time))).toEqual([
      "03/11/2024, 01:30:00.000 -04:00",
      "03/11/2024, 01:30:00.000 -05:00",
    ]);
  });
});
