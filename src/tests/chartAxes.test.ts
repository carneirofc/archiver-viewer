import type { ArchiverMetadata, DBRType } from "../data-access/interface";
import { FIXED_NOW, rawData, rawMetadata, rawPoint } from "./support/fixtures";
import { loadApp } from "./support/loadApp";

const FIRST_COLOR = "rgba(0, 0, 128, 1.0)";
const SECOND_COLOR = "rgba(60, 180, 75, 1.0)";
const THIRD_COLOR = "rgba(230, 25, 75, 1.0)";
const PALETTE_SIZE = 24;

const UNTOUCHED_TOOLTIP_COLORS = { labelColors: ["kept"], labelTextColors: ["kept"] };

async function settle() {
  for (let round = 0; round < 8; round++) {
    await jest.advanceTimersByTimeAsync(0);
  }
}

async function openViewer() {
  const app = loadApp();
  const chart = app.mountChart();
  const { archiver, control, store } = app;
  const metadata: Record<string, Record<string, string>> = {};
  archiver.handle(({ url }) => {
    const pv = new URL(url).searchParams.get("pv");
    return url.includes("getMetadata")
      ? { body: rawMetadata(pv, metadata[pv]) }
      : {
          body: rawData(pv, [
            rawPoint("2024-03-10T14:50:00Z", 1),
            rawPoint("2024-03-10T14:55:17Z", 2),
            rawPoint("2024-03-10T15:00:00Z", 3),
          ]),
        };
  });
  await control.updateStartAndEnd(FIXED_NOW);
  await control.updateRef(FIXED_NOW);
  control.updateTimeAxis();

  const plot = async (name: string, extra: Record<string, string> = {}, color?: string) => {
    metadata[name] = extra;
    require("../use-cases/PlotPVs").default.plotPV({ name, optimize: false, diff: false, color });
    await settle();
  };
  const dataAxes = () => chart.options.scales.yAxes.slice(1);
  const axes = () => ({
    chart: dataAxes().map(({ id, position }) => `${id} ${position}`),
    store: store.getState().chart.dataAxis.map(({ id, position }) => `${id} ${position}`),
  });
  const axis = (axisId: string) => dataAxes().find(({ id }) => id === axisId);
  const storedAxis = (axisId: string) => store.getState().chart.dataAxis.find(({ id }) => id === axisId);
  const scale = (axisId: string) => (chart as unknown as DrawnChart).scales[axisId];
  const formatTicks = (axisId: string, values: number[]) =>
    values.map((value, index) => axis(axisId).ticks.callback(value, index, values));
  const label = (datasetIndex: number, yLabel: number) =>
    chart.options.tooltips.callbacks.label({ datasetIndex, yLabel }, chart.data);
  const colors = () => chart.data.datasets.map(({ backgroundColor }) => backgroundColor);
  const chartController = require("../controllers/Chart").default as typeof import("../controllers/Chart").default;

  return { ...app, chart, chartController, plot, axes, axis, storedAxis, scale, formatTicks, label, colors };
}

interface CanvasEvent {
  type: string;
  props: { value?: string; x?: number; y?: number };
}

interface DrawnChart {
  scales: Record<string, { type: string; min: number; max: number }>;
  chartArea: { top: number; bottom: number };
  ctx: { __getEvents(): CanvasEvent[]; __clearEvents(): void };
  tooltip: {
    _model: { x: number; caretSize: number; title: string[]; body: { lines: string[] }[] };
    _options: { position: string };
  };
  getDatasetMeta(index: number): { data: { _model: { x: number; y: number } }[] };
  eventHandler(event: { type: string; x: number; y: number; native: MouseEvent }): void;
}

jest.setTimeout(30000);

beforeEach(() => {
  jest.useFakeTimers({ now: FIXED_NOW });
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  document.body.style.padding = "";
  document.body.innerHTML = "";
});

describe("vertical axes", () => {
  it("adds one axis per unit, alternating between left and right", async () => {
    const { chart, plot, axes } = await openViewer();
    await plot("PV:1", { EGU: "mA" });
    await plot("PV:2", { EGU: "V" });
    await plot("PV:3", { EGU: "mA" });
    await plot("PV:4", { EGU: "K" });
    const expected = ["mA left", "V right", "K left"];
    expect(axes()).toEqual({ chart: expected, store: expected });
    expect(chart.data.datasets.map(({ yAxisID }) => yAxisID)).toEqual(["mA", "V", "mA", "K"]);
  });

  it("starts linear, visible, named after the unit and without manual limits", async () => {
    const { plot, axis, storedAxis } = await openViewer();
    await plot("PV:1", { EGU: "mA" });
    expect(axis("mA")).toMatchObject({
      type: "linear",
      display: true,
      scaleLabel: { display: true, labelString: "mA" },
    });
    expect(storedAxis("mA")).toEqual({
      id: "mA",
      counter: 1,
      ticksPrecision: 3,
      type: "linear",
      display: true,
      position: "left",
      scaleLabel: { display: true, labelString: "mA" },
      isLog: false,
      yLimitManual: false,
      yMin: null,
      yMax: null,
    });
  });

  it("keeps a hidden default axis in front of the PV axes", async () => {
    const { chart, plot } = await openViewer();
    await plot("PV:1");
    expect(chart.options.scales.yAxes[0]).toMatchObject({ id: "y-axis-0", display: false });
  });

  it("keeps a shared axis until its last PV is removed", async () => {
    const { control, plot, axes } = await openViewer();
    await plot("PV:1", { EGU: "mA" });
    await plot("PV:2", { EGU: "mA" });
    control.removeDatasetByName("PV:1");
    expect(axes()).toEqual({ chart: ["mA left"], store: ["mA left"] });
    control.removeDatasetByName("PV:2");
    expect(axes()).toEqual({ chart: [], store: [] });
  });

  it("keeps a shared axis when a PV is removed after it was hidden and shown again", async () => {
    const { control, plot, axes } = await openViewer();
    await plot("PV:1", { EGU: "mA" });
    await plot("PV:2", { EGU: "mA" });
    control.hideDataset("PV:1");
    control.hideDataset("PV:1");
    control.removeDatasetByName("PV:1");
    expect(axes()).toEqual({ chart: ["mA left"], store: ["mA left"] });
  });

  it("continues the alternation after an axis is removed", async () => {
    const { control, plot, axes } = await openViewer();
    await plot("PV:1", { EGU: "mA" });
    await plot("PV:2", { EGU: "V" });
    control.removeDatasetByName("PV:2");
    await plot("PV:3", { EGU: "K" });
    expect(axes().chart).toEqual(["mA left", "K left"]);
  });

  it("joins equivalent units and names an axis after the PV when it has no unit", async () => {
    const { chart, plot } = await openViewer();
    await plot("PV:1", { EGU: "MBAR" });
    await plot("PV:2", { EGU: "mBar" });
    await plot("PV:3", { EGU: "volt" });
    await plot("PV:4", { EGU: "?C" });
    await plot("PV:5", { EGU: "" });
    expect(chart.data.datasets.map(({ yAxisID }) => yAxisID)).toEqual(["mBar", "mBar", "V", "oC", "PV:5"]);
  });
});

describe("known bug: removing a visible PV drops the axis that a hidden PV still uses", () => {
  it("fails and leaves the removed PV in the store", async () => {
    const { chart, control, store, plot, axes } = await openViewer();
    await plot("PV:1", { EGU: "mA" });
    await plot("PV:2", { EGU: "mA" });
    control.hideDataset("PV:1");
    expect(() => control.removeDatasetByName("PV:2")).toThrow(TypeError);
    expect(axes()).toEqual({ chart: [], store: ["mA left"] });
    expect(chart.data.datasets.map(({ label }) => label)).toEqual(["PV:1"]);
    expect(store.getState().chart.datasets.map(({ label }) => label)).toEqual(["PV:1", "PV:2"]);
  });
});

describe("logarithmic scale", () => {
  it("switches one axis to logarithmic and back", async () => {
    const { chartController, plot, axis, storedAxis, scale } = await openViewer();
    await plot("PV:1", { EGU: "mA" });
    await plot("PV:2", { EGU: "V" });
    chartController.toggleAxisType("mA");
    expect(axis("mA").type).toBe("logarithmic");
    expect(scale("mA").type).toBe("logarithmic");
    expect(storedAxis("mA")).toMatchObject({ isLog: true, type: "logarithmic" });
    expect(axis("V").type).toBe("linear");
    expect(storedAxis("V")).toMatchObject({ isLog: false, type: "linear" });
    chartController.toggleAxisType("mA");
    expect(scale("mA").type).toBe("linear");
    expect(storedAxis("mA")).toMatchObject({ isLog: false, type: "linear" });
  });

  it("ignores an unknown axis", async () => {
    const { chartController, store, plot } = await openViewer();
    await plot("PV:1", { EGU: "mA" });
    const initial = store.getState();
    chartController.toggleAxisType("unknown");
    expect(store.getState()).toBe(initial);
  });
});

describe("manual limits", () => {
  it("applies each limit to the drawn axis and to the store", async () => {
    const { chartController, plot, scale, storedAxis } = await openViewer();
    await plot("PV:1", { EGU: "mA" });
    chartController.setAxisYMin("mA", -5);
    chartController.setAxisYMax("mA", 20);
    expect(scale("mA")).toMatchObject({ min: -5, max: 20 });
    expect(storedAxis("mA")).toMatchObject({ yMin: -5, yMax: 20 });
    chartController.setAxisYMax("mA", 30);
    expect(scale("mA")).toMatchObject({ min: -5, max: 30 });
  });

  it("clears one limit when its value is undefined", async () => {
    const { chartController, plot, axis, storedAxis } = await openViewer();
    await plot("PV:1", { EGU: "mA" });
    chartController.setAxisYMin("mA", -5);
    chartController.setAxisYMax("mA", 20);
    chartController.setAxisYMin("mA", undefined);
    expect(axis("mA").ticks).not.toHaveProperty("min");
    expect(axis("mA").ticks.max).toBe(20);
    chartController.setAxisYMax("mA", undefined);
    expect(axis("mA").ticks).not.toHaveProperty("max");
    expect(storedAxis("mA").yMin).toBeUndefined();
    expect(storedAxis("mA").yMax).toBeUndefined();
  });

  it("keeps the drawn limits when manual mode starts and removes them when it ends", async () => {
    const { chartController, plot, axis, storedAxis } = await openViewer();
    await plot("PV:1", { EGU: "mA" });
    chartController.setAxisYMin("mA", -5);
    chartController.setAxisYMax("mA", 20);
    chartController.setAxisYManual("mA", true);
    expect(axis("mA").ticks).toMatchObject({ min: -5, max: 20 });
    expect(storedAxis("mA")).toMatchObject({ yLimitManual: true, yMin: "", yMax: "" });
    chartController.setAxisYManual("mA", false);
    expect(axis("mA").ticks).not.toHaveProperty("min");
    expect(axis("mA").ticks).not.toHaveProperty("max");
    expect(storedAxis("mA").yLimitManual).toBe(false);
  });

  it("changes only the named axis and ignores an unknown one", async () => {
    const { chartController, plot, axis } = await openViewer();
    await plot("PV:1", { EGU: "mA" });
    await plot("PV:2", { EGU: "V" });
    chartController.setAxisYMin("V", 1);
    chartController.setAxisYMin("unknown", 2);
    chartController.setAxisYMax("unknown", 3);
    chartController.setAxisYManual("unknown", false);
    expect(axis("mA").ticks).not.toHaveProperty("min");
    expect(axis("V").ticks.min).toBe(1);
    expect(axis("V").ticks).not.toHaveProperty("max");
  });
});

describe("axis ticks", () => {
  it.each([
    ["3", ["0.000", "5.000e-4", "0.001", "5.432", "-12345.678"]],
    ["4", ["0.0000", "0.0005", "0.0010", "5.4321", "-12345.6780"]],
    ["0", ["0.0000", "0.0005", "0.0010", "5.4321", "-12345.6780"]],
    ["1", ["0.0", "5.0e-4", "1.0e-3", "5.4", "-12345.7"]],
    ["6", ["0.000e+0", "5.000e-4", "1.000e-3", "5.432e+0", "-1.235e+4"]],
  ])("follow a precision of %s", async (PREC, expected) => {
    const { plot, formatTicks } = await openViewer();
    await plot("PV:1", { PREC });
    expect(formatTicks("mA", [0, 0.0005, 0.001, 5.4321, -12345.678])).toEqual(expected);
  });

  it("follow the precision of the first PV on a shared axis", async () => {
    const { plot, formatTicks } = await openViewer();
    await plot("PV:1", { PREC: "2" });
    await plot("PV:2", { PREC: "4" });
    expect(formatTicks("mA", [5.4321])).toEqual(["5.43"]);
  });
});

describe("known bug: a PV without a precision is shown without decimals", () => {
  it("ignores the default of four decimals in ticks and tooltips", async () => {
    const { plot, formatTicks, label } = await openViewer();
    await plot("PV:1", { PREC: undefined });
    expect(formatTicks("mA", [5.4321])).toEqual(["5"]);
    expect(label(0, 5.4321)).toBe("PV:1: 5");
  });
});

describe("line colors", () => {
  it("come from the palette, last color first", async () => {
    const { store, plot, colors } = await openViewer();
    await plot("PV:1");
    await plot("PV:2");
    await plot("PV:3");
    expect(colors()).toEqual([FIRST_COLOR, SECOND_COLOR, THIRD_COLOR]);
    expect(store.getState().chart.datasets.map(({ backgroundColor }) => backgroundColor)).toEqual(colors());
    expect(store.getState().chart.datasets.map(({ borderColor }) => borderColor)).toEqual(colors());
  });

  it("are reused after a PV is removed", async () => {
    const { control, plot, colors } = await openViewer();
    await plot("PV:1");
    await plot("PV:2");
    control.removeDatasetByName("PV:1");
    await plot("PV:3");
    await plot("PV:4");
    expect(colors()).toEqual([SECOND_COLOR, FIRST_COLOR, THIRD_COLOR]);
  });

  it("can be chosen", async () => {
    const { plot, colors } = await openViewer();
    await plot("PV:1", {}, "#123456");
    await plot("PV:2");
    expect(colors()).toEqual(["#123456", FIRST_COLOR]);
  });

  it("come from the palette when the chosen color is the text undefined", async () => {
    const { plot, colors } = await openViewer();
    await plot("PV:1", {}, "undefined");
    expect(colors()).toEqual([FIRST_COLOR]);
  });

  it("are not repeated after one from the palette is chosen", async () => {
    const { plot, colors } = await openViewer();
    await plot("PV:1", {}, SECOND_COLOR);
    await plot("PV:2");
    await plot("PV:3");
    expect(colors().slice(0, 2)).toEqual([SECOND_COLOR, FIRST_COLOR]);
    expect(colors()[2]).not.toBe(SECOND_COLOR);
  });

  it("are random once the palette is used up", async () => {
    const { control, colors } = await openViewer();
    jest.spyOn(Math, "random").mockReturnValue(0.5);
    for (let index = 0; index <= PALETTE_SIZE; index++) {
      const metadata = { pvName: `PV:${index}`, EGU: "mA", PREC: 3 } as ArchiverMetadata;
      control.appendDataset([], false, false, 800, undefined, metadata);
    }
    expect(new Set(colors()).size).toBe(PALETTE_SIZE + 1);
    expect(colors()[PALETTE_SIZE - 1]).toBe("rgba(255, 0, 0, 1.0)");
    expect(colors()[PALETTE_SIZE]).toBe("#800000");
  });
});

describe("known bug: choosing a palette color makes a later PV random", () => {
  it("uses a random color although the palette is not used up", async () => {
    const { plot, colors } = await openViewer();
    jest.spyOn(Math, "random").mockReturnValue(0.5);
    await plot("PV:1", {}, SECOND_COLOR);
    await plot("PV:2");
    await plot("PV:3");
    await plot("PV:4");
    expect(colors()).toEqual([SECOND_COLOR, FIRST_COLOR, "#800000", THIRD_COLOR]);
  });
});

describe("tooltip values", () => {
  it("are whole numbers or follow the precision, depending on the record type", async () => {
    const { plot, label } = await openViewer();
    const expected: Record<DBRType, string> = {
      DBR_SCALAR_BYTE: "5",
      DBR_SCALAR_ENUM: "5",
      DBR_SCALAR_INT: "5",
      DBR_SCALAR_SHORT: "5",
      DBR_WAVEFORM_STRING: "5",
      DBR_SCALAR_DOUBLE: "5.432",
      DBR_SCALAR_FLOAT: "5.432",
      DBR_SCALAR_STRING: "5.432",
      DBR_V4_GENERIC_BYTES: "5.432",
      DBR_WAVEFORM_BYTE: "5.432",
      DBR_WAVEFORM_DOUBLE: "5.432",
      DBR_WAVEFORM_ENUM: "5.432",
      DBR_WAVEFORM_FLOAT: "5.432",
      DBR_WAVEFORM_INT: "5.432",
      DBR_WAVEFORM_SHORT: "5.432",
    };
    const types = Object.keys(expected);
    for (const type of types) {
      await plot(type, { DBRType: type });
    }
    expect(types.map((_type, index) => label(index, 5.4321))).toEqual(
      Object.entries(expected).map(([type, value]) => `${type}: ${value}`)
    );
  });

  it.each([
    [0, "0.000e+0"],
    [0.001, "1.000e-3"],
    [-0.001, "-1.000e-3"],
    [0.0011, "0.001"],
    [1000, "1000.000"],
    [1000.1, "1.000e+3"],
    [-2500, "-2.500e+3"],
    [NaN, "NaN"],
  ])("show %d as %s for a floating point PV", async (value, expected) => {
    const { plot, label } = await openViewer();
    await plot("PV:1");
    expect(label(0, value)).toBe(`PV:1: ${expected}`);
  });

  it("follow the precision of each PV", async () => {
    const { plot, label } = await openViewer();
    await plot("PV:1", { PREC: "1" });
    await plot("PV:2", { PREC: "0" });
    expect([label(0, 5.4321), label(1, 5.4321)]).toEqual(["PV:1: 5.4", "PV:2: 5.4321"]);
  });
});

describe("tooltip mode", () => {
  const optionsOf = (chart: import("chart.js")) => ({
    position: chart.options.tooltips.position,
    mode: chart.options.tooltips.mode,
    caretSize: chart.options.tooltips.caretSize,
    hoverRadius: chart.options.elements.point.hoverRadius,
  });
  const SINGLE = { position: "nearest", mode: "nearest", caretSize: 5, hoverRadius: 5 };
  const MULTIPLE = { position: "cursor", mode: "nearest", caretSize: 0, hoverRadius: 0 };

  it("starts single and is remembered in a cookie for one day when it changes", async () => {
    const writeCookie = jest.spyOn(document, "cookie", "set");
    const { chart, control, handlers, store } = await openViewer();
    expect(optionsOf(chart)).toEqual(SINGLE);
    expect(store.getState().chart.singleTooltip).toBe(true);
    await handlers.singleTipHandler();
    expect(optionsOf(chart)).toEqual(MULTIPLE);
    expect(control.isSingleTipEnabled()).toBe(false);
    expect(store.getState().chart.singleTooltip).toBe(false);
    expect(writeCookie).toHaveBeenLastCalledWith(
      "singleTip=false; expires=Mon, 11 Mar 2024 15:00:00 GMT; SameSite=Strict"
    );
    await handlers.singleTipHandler();
    expect(optionsOf(chart)).toEqual(SINGLE);
    expect(writeCookie).toHaveBeenLastCalledWith(
      "singleTip=true; expires=Mon, 11 Mar 2024 15:00:00 GMT; SameSite=Strict"
    );
  });

  it.each([
    ["false", MULTIPLE],
    ["true", SINGLE],
    ["other", MULTIPLE],
  ])("starts from a cookie with the value %s", async (value, expected) => {
    document.cookie = `singleTip=${value}`;
    const { chart, store } = await openViewer();
    expect(optionsOf(chart)).toEqual(expected);
    expect(store.getState().chart.singleTooltip).toBe(value === "true");
  });

  it.each([
    ["single", true],
    ["multiple", false],
  ])("draws values beside the cursor and a guide line only for multiple: %s", async (_mode, isSingle) => {
    document.body.style.padding = "0px";
    jest.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    jest.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    document.cookie = `singleTip=${isSingle}`;
    const { chart, plot } = await openViewer();
    await plot("PV:1");
    await plot("PV:2");
    const drawn = chart as unknown as DrawnChart;
    const { x, y } = drawn.getDatasetMeta(0).data[1]._model;
    drawn.ctx.__clearEvents();
    drawn.eventHandler({ type: "mousemove", x, y, native: new MouseEvent("mousemove") });

    const { _model, _options } = drawn.tooltip;
    expect(_model.title).toEqual(["Sun Mar 10 2024 11:55:17.0 -0300"]);
    expect(_model.body.map(({ lines }) => lines)).toEqual([["PV:1: 2.000"], ["PV:2: 2.000"]]);
    expect(_model.x).toBeCloseTo(x + 5, 5);
    expect(_options.position).toBe(isSingle ? "nearest" : "cursor");

    const events = drawn.ctx.__getEvents();
    const redStroke = events.findIndex(({ type, props }) => type === "strokeStyle" && props.value === "#ff0000");
    const guideLine = redStroke === -1 ? [] : [events[redStroke - 1], events[redStroke + 1]];
    expect(guideLine.map(({ type, props }) => ({ type, ...props }))).toEqual(
      isSingle
        ? []
        : [
            { type: "moveTo", x, y: drawn.chartArea.top },
            { type: "lineTo", x, y: drawn.chartArea.bottom },
          ]
    );
  });
});

describe("list of values for every PV at the cursor", () => {
  const minute = (minutes: number) => new Date(FIXED_NOW.getTime() + minutes * 60000);
  const samples = (minutes: number[]) => minutes.map((value) => ({ x: minute(value), y: value * 10 }));
  const dataset = (color: string, minutes: number[]) => ({
    backgroundColor: `${color} fill`,
    borderColor: `${color} border`,
    data: samples(minutes),
  });
  const cursorItem = (datasetIndex: number, time: string) => ({
    datasetIndex,
    xLabel: `Sun Mar 10 2024 ${time}.0 -0300`,
    x: 100,
    y: 200,
  });

  async function openWithMultipleTooltips() {
    const viewer = await openViewer();
    viewer.control.setSingleTipEnabled(false);
    return viewer;
  }

  it("adds the PVs that are not under the cursor, in plotting order", async () => {
    const { handlers } = await openWithMultipleTooltips();
    const items = [cursorItem(1, "12:01:00")];
    const datasets = [dataset("red", [0, 5]), dataset("blue", [1]), dataset("green", [2, 6])];
    expect(handlers.bodyCallback(items, { datasets })).toBeUndefined();
    const xLabel = "Sun Mar 10 2024 12:01:00.0 -0300";
    expect(items).toEqual([
      {
        datasetIndex: 0,
        index: 0,
        label: minute(0).toString(),
        value: "0",
        x: 100,
        xLabel,
        y: 200,
        yLabel: 0,
        backgroundColor: "red fill",
        borderColor: "red border",
      },
      { datasetIndex: 1, xLabel, x: 100, y: 200, backgroundColor: "blue fill", borderColor: "blue border" },
      {
        datasetIndex: 2,
        index: 0,
        label: minute(2).toString(),
        value: "20",
        x: 100,
        xLabel,
        y: 200,
        yLabel: 20,
        backgroundColor: "green fill",
        borderColor: "green border",
      },
    ]);
  });

  it("corrects the value of a PV that is already in the list", async () => {
    const { handlers } = await openWithMultipleTooltips();
    const items = [cursorItem(0, "12:09:00"), { ...cursorItem(1, "12:00:00"), x: 1, y: 2 }];
    handlers.bodyCallback(items, { datasets: [dataset("red", [9]), dataset("blue", [0, 4])] });
    expect(items[1]).toEqual({
      datasetIndex: 1,
      xLabel: "Sun Mar 10 2024 12:00:00.0 -0300",
      x: 100,
      y: 40,
      yLabel: 40,
      backgroundColor: "blue fill",
      borderColor: "blue border",
    });
  });

  it("uses white for an added PV without colors", async () => {
    const { handlers } = await openWithMultipleTooltips();
    const items = [cursorItem(0, "12:00:00")];
    handlers.bodyCallback(items, { datasets: [dataset("red", [0]), { data: samples([0]) }] });
    expect(items[1]).toMatchObject({ backgroundColor: "#fff", borderColor: "#fff" });
  });

  it("says that data is loading when another PV has no samples", async () => {
    const { handlers } = await openWithMultipleTooltips();
    const datasets = [dataset("red", [0]), dataset("blue", [])];
    expect(handlers.bodyCallback([cursorItem(0, "12:00:00")], { datasets })).toBe("Loading datasets...");
  });

  it("changes nothing for a single tooltip or an empty list", async () => {
    const { control, handlers } = await openWithMultipleTooltips();
    const datasets = [dataset("red", [0]), dataset("blue", [0])];
    expect(handlers.bodyCallback([], { datasets })).toBeUndefined();
    control.setSingleTipEnabled(true);
    const items = [cursorItem(0, "12:00:00")];
    expect(handlers.bodyCallback(items, { datasets })).toBeUndefined();
    expect(items).toEqual([cursorItem(0, "12:00:00")]);
  });

  describe("known bug: the last digit of the seconds is ignored", () => {
    it("reads 12:00:59 as 12:00:05 and picks the sample from 12:00:00", async () => {
      const { handlers } = await openWithMultipleTooltips();
      const items: { datasetIndex: number; yLabel?: number }[] = [cursorItem(0, "12:00:59")];
      handlers.bodyCallback(items, { datasets: [dataset("red", [0]), dataset("blue", [0, 0.5, 0.9])] });
      expect(items[1].yLabel).toBe(0);
    });
  });

  describe("known bug: the search for the closest sample misses it", () => {
    it.each([
      ["12:01:00", "12:00:00", 0],
      ["12:02:00", "12:03:00", 30],
    ])("at %s shows the sample from %s although one matches exactly", async (time, _shownTime, shownValue) => {
      const { handlers } = await openWithMultipleTooltips();
      const items: { datasetIndex: number; yLabel?: number }[] = [cursorItem(0, time)];
      handlers.bodyCallback(items, { datasets: [dataset("red", [0]), dataset("blue", [0, 1, 2, 3, 4])] });
      expect(items[1].yLabel).toBe(shownValue);
    });
  });
});

describe("tooltip colors", () => {
  const dataPoints = [{ backgroundColor: "red", borderColor: "blue" }, undefined, {}];

  it("follow the listed PVs, with white for missing colors and texts", async () => {
    const { control, handlers } = await openViewer();
    control.setSingleTipEnabled(false);
    const tooltip = { ...UNTOUCHED_TOOLTIP_COLORS, dataPoints };
    handlers.tooltipColorHandler(tooltip);
    expect(tooltip).toEqual({
      dataPoints,
      labelColors: [
        { backgroundColor: "red", borderColor: "blue" },
        { backgroundColor: "#fff", borderColor: "#fff" },
      ],
      labelTextColors: ["#fff", "#fff"],
    });
  });

  it("are left alone for a single tooltip or a tooltip without values", async () => {
    const { control, handlers } = await openViewer();
    const single = { ...UNTOUCHED_TOOLTIP_COLORS, dataPoints };
    handlers.tooltipColorHandler(single);
    expect(single).toEqual({ ...UNTOUCHED_TOOLTIP_COLORS, dataPoints });
    control.setSingleTipEnabled(false);
    const empty = { ...UNTOUCHED_TOOLTIP_COLORS };
    handlers.tooltipColorHandler(empty);
    expect(empty).toEqual(UNTOUCHED_TOOLTIP_COLORS);
  });
});
