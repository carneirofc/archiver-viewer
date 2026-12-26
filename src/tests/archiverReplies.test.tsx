import "@testing-library/jest-dom";
import React from "react";
import type { CellObject, WorkBook } from "xlsx";
import type { ArchiverDataPoint, DBRType } from "../data-access/interface";
import type { ArchivedPV, ArchivedSample } from "./support/archiverReplies";
import {
  ALL_TYPES,
  doubleReply,
  ERROR_PAGES,
  FEWER_SAMPLES_THAN_BINS,
  FIVE_REQUESTED_BINS,
  matchingNamesReply,
  metadataFromArchiver21,
  metadataReply,
  metadataWhileDisconnected,
  METADATA_OF_A_PAUSED_PV,
  nameOfType,
  newlyArchivedReply,
  NO_SERIES,
  PV_OF_TYPE,
  RAW_SAMPLES,
  twoSeriesReply,
} from "./support/archiverReplies";
import type { ArchiverReply } from "./support/fakeArchiver";
import { FIXED_NOW } from "./support/fixtures";
import { loadApp } from "./support/loadApp";

jest.mock("file-saver", () => ({ saveAs: jest.fn() }));

process.env.RTL_SKIP_AUTO_CLEANUP = "true";
jest.setTimeout(30000);

const CURRENT = "FAKE:Demo-Beam:Current";
const LIFETIME = "FAKE:Demo-Beam:Lifetime";
const NOT_DRAWN = "not drawn";
const OPTIMISED_WARNING = "Data is being optimized";
const FETCH_ALERT = "Append PV: Fetch data";
const METADATA_PATH = "/retrieval/bpl/getMetadata";
const DATA_PATH = "/retrieval/data/getData.json";

interface DrawnChart {
  getDatasetMeta(index: number): { yAxisID: string; data: { _model: { skip: boolean; y: number } }[] };
  scales: Record<string, { getLabelForIndex(index: number, datasetIndex: number): number }>;
}

let app: ReturnType<typeof loadApp>;
let chart: import("chart.js");
let ui: typeof import("@testing-library/react");

const settle = () =>
  ui.act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });

const archive = (...pvs: ArchivedPV[]) =>
  app.archiver.handle(({ url }) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname.endsWith("getMatchingPVs")) {
      return matchingNamesReply(...pvs.map(({ name }) => name));
    }
    const requested = searchParams.get("pv");
    const plainName = requested.replace(/^optimized_\d+\((.*)\)$/, "$1");
    const pv = pvs.find(({ name }) => name === plainName);
    if (pv === undefined) {
      return ERROR_PAGES.unknownPV;
    }
    if (pathname.endsWith("getMetadata")) {
      return pv.metadata;
    }
    return requested === plainName ? pv.raw : pv.optimised;
  });

const archivedCurrent = (raw: ArchiverReply, changes: Partial<ArchivedPV> = {}): ArchivedPV => ({
  name: CURRENT,
  metadata: metadataReply(CURRENT),
  raw,
  ...changes,
});

const plotNamed = async (name: string, optimize = false) => {
  const plotPVs = (require("../use-cases/PlotPVs") as typeof import("../use-cases/PlotPVs")).default;
  plotPVs.plotPV({ name, optimize, diff: false, bins: optimize ? 5 : undefined });
  await settle();
};

const plot = async (pv: ArchivedPV, optimize = false) => {
  archive(pv);
  await plotNamed(pv.name, optimize);
};

const search = async () => {
  const queryPVs = (require("../use-cases/QueryPVs") as typeof import("../use-cases/QueryPVs")).default;
  const done = queryPVs("FAKE:*");
  await settle();
  await done;
  return app.store.getState().search.results;
};

const alerts = () => app.store.getState().status.entries.map(({ level, title }) => [level, title]);
const requests = () =>
  app.archiver.urls().map((url) => {
    const { pathname, searchParams } = new URL(url);
    return `${pathname} ${searchParams.get("pv")}`;
  });
const plottedNames = () => chart.data.datasets.map(({ label }) => label);
const plottedSamples = () => (chart.data.datasets[0].data as unknown) as ArchiverDataPoint[];
const values = () => plottedSamples().map(({ y }) => y);
const timesAndValues = () => plottedSamples().map(({ x, y }) => [x.toISOString(), y]);
const withoutEdges = <T,>(points: T[]) => points.slice(1, -1);

const drawnLabels = () => {
  const drawn = (chart as unknown) as DrawnChart;
  const { data, yAxisID } = drawn.getDatasetMeta(0);
  const prefix = `${chart.data.datasets[0].label}: `;
  return data.map(({ _model }, index) => {
    if (_model.skip || !Number.isFinite(_model.y)) {
      return NOT_DRAWN;
    }
    const yLabel = drawn.scales[yAxisID].getLabelForIndex(index, 0);
    const label = chart.options.tooltips.callbacks.label({ datasetIndex: 0, yLabel }, chart.data);
    return String(label).replace(prefix, "");
  });
};

const openPreview = async () => {
  const { Provider } = require("react-redux") as typeof import("react-redux");
  const Entries = (require("../components/Entries") as { default: React.ComponentType }).default;
  ui.render(
    <Provider store={app.store}>
      <Entries />
    </Provider>
  );
  ui.fireEvent.click(ui.screen.getByTitle("View Data"));
  await settle();
};

const previewRows = () =>
  Array.from(document.querySelectorAll<HTMLTableRowElement>("tbody tr")).map((row) =>
    Array.from(row.cells).map(({ textContent }) => textContent)
  );
const previewValues = () => previewRows().map(([, value]) => value);

const readBytes = (blob: Blob) =>
  new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });

const exportWorkbook = async (): Promise<WorkBook> => {
  await app.handlers.exportAsXlsx();
  const { saveAs } = require("file-saver") as typeof import("file-saver");
  const [[blob]] = ((saveAs as unknown) as jest.Mock<void, [Blob]>).mock.calls;
  jest.useRealTimers();
  const { read } = require("xlsx") as typeof import("xlsx");
  return read(await readBytes(blob), { type: "array" });
};

const exportedRows = ({ Sheets, SheetNames }: WorkBook, sheet = SheetNames[0]) => {
  const { utils } = require("xlsx") as typeof import("xlsx");
  return utils.sheet_to_json<Record<string, unknown>>(Sheets[sheet]);
};
const exportedValues = async () => exportedRows(await exportWorkbook()).map(({ y }) => y);

beforeEach(async () => {
  jest.useFakeTimers({ now: FIXED_NOW });
  jest.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  jest.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  document.body.style.padding = "0px";
  app = loadApp();
  ui = require("@testing-library/react") as typeof ui;
  chart = app.mountChart();
  await app.control.updateStartAndEnd(FIXED_NOW);
  await app.control.updateRef(FIXED_NOW);
  app.control.updateTimeAxis();
});

afterEach(() => {
  ui.cleanup();
  jest.clearAllTimers();
  jest.useRealTimers();
  document.body.style.padding = "";
  document.body.innerHTML = "";
  document.head.innerHTML = "";
});

describe("raw samples of each PV type", () => {
  type Shown = [type: DBRType, drawn: string[], previewed: string[], exported: unknown[]];

  const SHOWN: Shown[] = [
    [
      "DBR_SCALAR_STRING",
      [NOT_DRAWN, NOT_DRAWN],
      ["Injecting", 'a "quoted" / text'],
      ["Injecting", 'a "quoted" / text'],
    ],
    ["DBR_SCALAR_SHORT", ["-32768", "0", "32767"], ["-32768", "0", "32767"], [-32768, 0, 32767]],
    ["DBR_SCALAR_FLOAT", ["0.10", "-1.50e-5", "100.00"], ["0.10", "-1.50e-5", "1.00e+2"], [0.1, -0.000015, 100]],
    ["DBR_SCALAR_ENUM", ["0", "1", "2"], ["0", "1", "2"], [0, 1, 2]],
    ["DBR_SCALAR_BYTE", ["-128", "0", "127"], ["-128", "0", "127"], [-128, 0, 127]],
    [
      "DBR_SCALAR_INT",
      ["-2147483648", "0", "2147483647"],
      ["-2147483648", "0", "2147483647"],
      [-2147483648, 0, 2147483647],
    ],
    [
      "DBR_SCALAR_DOUBLE",
      ["99.988", "1.000e-10", "-2.500e+7"],
      ["99.988", "1.000e-10", "-2.500e+7"],
      [99.98765, 1e-10, -25000000],
    ],
    ["DBR_WAVEFORM_STRING", [NOT_DRAWN, NOT_DRAWN], ["first", ""], ["first", undefined]],
    ["DBR_WAVEFORM_SHORT", ["7.0000", NOT_DRAWN], ["7", ""], [7, undefined]],
    ["DBR_WAVEFORM_FLOAT", ["0.5000", NOT_DRAWN], ["0.5", ""], [0.5, undefined]],
    ["DBR_WAVEFORM_ENUM", ["1.0000", NOT_DRAWN], ["1", ""], [1, undefined]],
    ["DBR_WAVEFORM_BYTE", ["72.0000", NOT_DRAWN], ["72", ""], [72, undefined]],
    ["DBR_WAVEFORM_INT", ["1.2346e+5", NOT_DRAWN], ["123456", ""], [123456, undefined]],
    ["DBR_WAVEFORM_DOUBLE", ["1.000e-10", NOT_DRAWN, NOT_DRAWN], ["1e-10", "NaN", ""], [1e-10, "NaN", undefined]],
  ];

  it("covers every type except structures, which are covered as a known bug", () => {
    expect([...SHOWN.map(([type]) => type), "DBR_V4_GENERIC_BYTES"]).toEqual(ALL_TYPES);
  });

  it.each(SHOWN)("draws, previews and exports %s", async (type, drawn, previewed, exported) => {
    await plot(PV_OF_TYPE[type]);
    expect(alerts()).toEqual([]);
    expect(withoutEdges(drawnLabels())).toEqual(drawn);
    await openPreview();
    expect(withoutEdges(previewValues())).toEqual(previewed);
    expect(withoutEdges(await exportedValues())).toEqual(exported);
  });

  describe("known bug: the samples of a structured PV cannot be seen anywhere", () => {
    beforeEach(() => plot(PV_OF_TYPE.DBR_V4_GENERIC_BYTES));

    it("draws nothing and raises no alert", () => {
      expect(drawnLabels()).toEqual([NOT_DRAWN, NOT_DRAWN, NOT_DRAWN]);
      expect(alerts()).toEqual([]);
    });

    it("cannot open the preview", async () => {
      await openPreview();
      expect(ui.screen.getByRole("alert")).toHaveTextContent("Could not show this data.");
    });

    it("exports the times without the values", async () => {
      expect(await exportedValues()).toEqual([undefined, undefined, undefined]);
    });
  });

  describe("known bug: an empty text is drawn as zero", () => {
    it("draws it although the other texts are left out", async () => {
      const metadata = metadataReply(CURRENT, { EGU: "", PREC: "0.0" }, "DBR_SCALAR_STRING");
      await plot(archivedCurrent(doubleReply(CURRENT, RAW_SAMPLES.endingInEmptyText), { metadata }));
      expect(values()).toEqual(["Injecting", "Injecting", "", ""]);
      expect(drawnLabels()).toEqual([NOT_DRAWN, NOT_DRAWN, "0.0000e+0", "0.0000e+0"]);
    });
  });
});

describe("averaged samples of each PV type", () => {
  it.each<[DBRType, number, string]>([
    ["DBR_SCALAR_SHORT", -0.5, "-1"],
    ["DBR_SCALAR_FLOAT", 0.10000000149011612, "0.10"],
    ["DBR_SCALAR_ENUM", 1.5, "2"],
    ["DBR_SCALAR_BYTE", 65, "65"],
    ["DBR_SCALAR_INT", 3.4, "3"],
    ["DBR_SCALAR_DOUBLE", 99.5, "99.500"],
    ["DBR_WAVEFORM_SHORT", 7, "7.0000"],
    ["DBR_WAVEFORM_FLOAT", 0.5, "0.5000"],
    ["DBR_WAVEFORM_ENUM", 1, "1.0000"],
    ["DBR_WAVEFORM_BYTE", 72, "72.0000"],
    ["DBR_WAVEFORM_INT", 123456, "1.2346e+5"],
    ["DBR_WAVEFORM_DOUBLE", 1.25, "1.250"],
  ])("draws the mean of a %s", async (type, mean, label) => {
    await plot(PV_OF_TYPE[type], true);
    expect(requests()).toEqual([
      `${METADATA_PATH} ${nameOfType(type)}`,
      `${DATA_PATH} optimized_5(${nameOfType(type)})`,
    ]);
    expect(withoutEdges(values())).toEqual([mean]);
    expect(withoutEdges(drawnLabels())).toEqual([label]);
    expect(alerts()).toEqual([["warn", OPTIMISED_WARNING]]);
  });

  it.each<DBRType>(["DBR_SCALAR_STRING", "DBR_WAVEFORM_STRING", "DBR_V4_GENERIC_BYTES"])(
    "asks for raw samples of a %s, which has no averages",
    async (type) => {
      await plot(PV_OF_TYPE[type], true);
      expect(requests().slice(1)).toEqual([
        `${DATA_PATH} optimized_5(${nameOfType(type)})`,
        `${DATA_PATH} ${nameOfType(type)}`,
      ]);
      expect(plottedNames()).toEqual([nameOfType(type)]);
      expect(alerts()).toEqual([["warn", FETCH_ALERT]]);
    }
  );
});

describe("averages over a window", () => {
  const plotAverages = (samples: ArchivedSample[]) =>
    plot(archivedCurrent(NO_SERIES, { optimised: doubleReply(CURRENT, samples) }), true);

  it("keeps the bins before the start and after the end, and the repeated ones", async () => {
    await plotAverages(FIVE_REQUESTED_BINS);
    expect(timesAndValues()).toEqual([
      ["2024-03-10T14:49:00.000Z", 5],
      ["2024-03-10T14:51:00.000Z", 10.5],
      ["2024-03-10T14:53:00.000Z", 10.5],
      ["2024-03-10T14:55:00.000Z", "NaN"],
      ["2024-03-10T14:57:00.000Z", 7],
      ["2024-03-10T14:59:00.000Z", 7],
      ["2024-03-10T15:01:00.000Z", 7],
    ]);
  });

  it("leaves a gap for a bin that has only NaN samples", async () => {
    await plotAverages(FIVE_REQUESTED_BINS);
    expect(drawnLabels()).toEqual(["5.000", "10.500", "10.500", NOT_DRAWN, "7.000", "7.000", "7.000"]);
  });

  it("previews the highest severity of each bin", async () => {
    await plotAverages(FIVE_REQUESTED_BINS);
    await openPreview();
    expect(previewRows().map(([, value, severity, status]) => [value, severity, status])).toEqual([
      ["5.000", "NO_ALARM", "NO_ALARM"],
      ["10.500", "MAJOR", "NO_ALARM"],
      ["10.500", "MAJOR", "NO_ALARM"],
      ["NaN", "INVALID", "NO_ALARM"],
      ["7.000", "NO_ALARM", "NO_ALARM"],
      ["7.000", "NO_ALARM", "NO_ALARM"],
      ["7.000", "NO_ALARM", "NO_ALARM"],
    ]);
  });

  it("draws the raw samples sent when there are fewer than the bins, still marked as averages", async () => {
    await plotAverages(FEWER_SAMPLES_THAN_BINS);
    expect(values()).toEqual([1.25, 1.25, 2.5, 2.5]);
    expect(alerts()).toEqual([["warn", OPTIMISED_WARNING]]);
  });
});

describe("raw replies for a floating point PV", () => {
  const plotSamples = (samples: ArchivedSample[]) => plot(archivedCurrent(doubleReply(CURRENT, samples)));

  it("starts the line at the last sample from before the window", async () => {
    await plotSamples(RAW_SAMPLES.onlyBeforeTheWindow);
    expect(timesAndValues()).toEqual([
      ["2024-03-09T08:00:00.000Z", 42],
      ["2024-03-10T15:00:00.000Z", 42],
    ]);
    expect(drawnLabels()).toEqual(["42.000", "42.000"]);
  });

  it("previews the alarm of the sample taken after a disconnection and draws a line across the gap", async () => {
    await plotSamples(RAW_SAMPLES.afterReconnecting);
    expect(drawnLabels()).toEqual(["10.000", "10.000", "20.000", "30.000", "30.000"]);
    await openPreview();
    expect(withoutEdges(previewRows()).map(([, ...cells]) => cells)).toEqual([
      ["10.000", "NO_ALARM", "NO_ALARM"],
      ["20.000", "INVALID", "UDF"],
      ["30.000", "NO_ALARM", "NO_ALARM"],
    ]);
  });

  it.each(["withDailyFields", "withUserTag"] as const)("ignores what comes besides the sample: %s", async (samples) => {
    await plotSamples(RAW_SAMPLES[samples]);
    expect(plottedSamples()[1]).toEqual({ x: new Date("2024-03-10T14:51:00.123Z"), y: 10, severity: 0, status: 0 });
    expect(alerts()).toEqual([]);
  });

  it("draws the samples of a newly archived PV that has its alarm limits set", async () => {
    await plot(archivedCurrent(newlyArchivedReply(CURRENT, RAW_SAMPLES.withDailyFields, "90.0")));
    expect(values()).toEqual([10, 10, 10]);
    expect(alerts()).toEqual([]);
  });

  it("draws only the first series of a reply that has two", async () => {
    await plot(archivedCurrent(twoSeriesReply(CURRENT, LIFETIME)));
    expect(plottedNames()).toEqual([CURRENT]);
    expect(values()).toEqual([1, 1, 1]);
  });

  it("keeps bare NaN and -Infinity as text and draws only the finite sample", async () => {
    await plotSamples(RAW_SAMPLES.notFinite);
    expect(withoutEdges(values())).toEqual(["NaN", 1.5, "-Infinity"]);
    expect(withoutEdges(drawnLabels())).toEqual([NOT_DRAWN, "1.500", NOT_DRAWN]);
    await openPreview();
    expect(withoutEdges(previewValues())).toEqual(["NaN", "1.500", "-Infinity"]);
    expect(withoutEdges(await exportedValues())).toEqual(["NaN", 1.5, "-Infinity"]);
  });

  describe("known bug (issue 55): one infinite sample hides the whole line", () => {
    it("draws none of the finite samples around it", async () => {
      await plotSamples(RAW_SAMPLES.infinite);
      expect(withoutEdges(values())).toEqual([1.5, "Infinity", 2.5]);
      expect(drawnLabels()).toEqual([NOT_DRAWN, NOT_DRAWN, NOT_DRAWN, NOT_DRAWN, NOT_DRAWN]);
    });
  });

  describe("known bug (issue 41): an alarm limit that is not set prevents the PV from loading", () => {
    it.each([
      ["with a sample", doubleReply(CURRENT, RAW_SAMPLES.withUnsetAlarmLimit)],
      ["in the header of a newly archived PV", newlyArchivedReply(CURRENT, RAW_SAMPLES.withDailyFields, "NaN")],
    ])("fails on the text NaN sent %s", async (_place, reply) => {
      await plot(archivedCurrent(reply));
      expect(plottedNames()).toEqual([]);
      expect(alerts()).toEqual([["error", FETCH_ALERT]]);
    });
  });
});

describe("replies without samples", () => {
  it("raises an alert when the archiver has no series for the PV", async () => {
    await plot(archivedCurrent(NO_SERIES));
    expect(plottedNames()).toEqual([]);
    expect(alerts()).toEqual([["error", FETCH_ALERT]]);
  });

  it("draws an empty line when the series has no samples", async () => {
    await plot(archivedCurrent(doubleReply(CURRENT, [])));
    expect(plottedSamples()).toEqual([]);
    expect(alerts()).toEqual([]);
  });

  it("asks both archivers for an unknown PV and raises an alert", async () => {
    archive();
    await plotNamed(CURRENT);
    expect(requests()).toEqual([
      `${METADATA_PATH} ${CURRENT}`,
      `/archiver-beamlines${METADATA_PATH} ${CURRENT}`,
      `${DATA_PATH} ${CURRENT}`,
    ]);
    expect(plottedNames()).toEqual([]);
    expect(alerts()).toEqual([["error", FETCH_ALERT]]);
  });

  it.each(["invertedRange", "startingUp"] as const)("raises an alert for the error page: %s", async (page) => {
    await plot(archivedCurrent(ERROR_PAGES[page]));
    expect(plottedNames()).toEqual([]);
    expect(alerts()).toEqual([["error", FETCH_ALERT]]);
  });
});

describe("metadata replies", () => {
  const oneSample = doubleReply(CURRENT, RAW_SAMPLES.withDailyFields);

  it("offers only connected scalar PVs in the search results", async () => {
    archive(
      { ...archivedCurrent(oneSample), name: LIFETIME, metadata: METADATA_OF_A_PAUSED_PV },
      archivedCurrent(oneSample),
      ...ALL_TYPES.map((type) => PV_OF_TYPE[type])
    );
    const scalarTypes = ALL_TYPES.filter((type) => type.startsWith("DBR_SCALAR"));
    expect(Object.keys(await search())).toEqual([CURRENT, ...scalarTypes.map(nameOfType)]);
    expect(alerts()).toEqual([]);
  });

  it("reads the text values of a floating point PV", async () => {
    archive(archivedCurrent(oneSample));
    expect((await search())[CURRENT]).toMatchObject({
      pvName: CURRENT,
      DBRType: "DBR_SCALAR_DOUBLE",
      PREC: 3,
      EGU: "mA",
      scalar: true,
      paused: false,
      applianceIdentity: "fake-appliance",
      computedEventRate: 1.0166667,
      samplingMethod: "MONITOR",
      samplingPeriod: 1,
    });
  });

  describe("known bug: a paused PV cannot be plotted although its samples are archived", () => {
    it("raises an alert after the samples arrive and never asks the beamline archiver", async () => {
      await plot(archivedCurrent(oneSample, { metadata: METADATA_OF_A_PAUSED_PV }));
      expect(requests()).toEqual([`${METADATA_PATH} ${CURRENT}`, `${DATA_PATH} ${CURRENT}`]);
      expect(plottedNames()).toEqual([]);
      expect(alerts()).toEqual([["error", FETCH_ALERT]]);
    });
  });

  describe("known bug: the host name is never read", () => {
    it.each([
      ["current", metadataReply],
      ["2.1", metadataFromArchiver21],
    ])("is missing from the search results of a %s archiver", async (_version, metadataOf) => {
      archive(archivedCurrent(oneSample, { metadata: metadataOf(CURRENT) }));
      expect((await search())[CURRENT].hostName).toBeUndefined();
    });
  });

  describe("known bug: the number of elements is not read from archivers after 2.1", () => {
    it.each([
      ["current", NaN, metadataReply],
      ["2.1", 1, metadataFromArchiver21],
    ])("exports the number sent by a %s archiver as %p", async (_version, elements, metadataOf) => {
      await plot(archivedCurrent(oneSample, { metadata: metadataOf(CURRENT) }));
      const workbook = await exportWorkbook();
      const { utils } = require("xlsx") as typeof import("xlsx");
      const [header] = utils.sheet_to_json<string[]>(workbook.Sheets["Sheet Info"], { header: 1 });
      const cell = utils.encode_cell({ r: 1, c: header.indexOf("NELM") });
      expect((workbook.Sheets["Sheet Info"][cell] as CellObject).v).toBe(elements);
    });
  });

  describe("known bug: a PV that is disconnected loses its unit and precision", () => {
    it("uses the PV name as the axis and shows no decimals", async () => {
      await plot(archivedCurrent(oneSample, { metadata: metadataWhileDisconnected(CURRENT) }));
      expect(app.store.getState().chart.dataAxis.slice(-1)).toMatchObject([{ id: CURRENT }]);
      expect(drawnLabels()).toEqual(["10", "10", "10"]);
    });
  });
});
