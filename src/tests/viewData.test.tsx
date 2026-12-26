import "@testing-library/jest-dom";
import React from "react";
import type { RawPoint } from "./support/fixtures";
import { FIXED_NOW, rawData, rawMetadata, rawPoint } from "./support/fixtures";
import { loadApp } from "./support/loadApp";

process.env.RTL_SKIP_AUTO_CLEANUP = "true";
jest.setTimeout(30000);

const CURRENT = "FAKE:Demo-Beam:Current";
const LIFETIME = "FAKE:Demo-Beam:Lifetime";
const WINDOW_START = "2024-03-10T14:50:00.000Z";
const WINDOW_END = "2024-03-10T15:00:00.000Z";
const FLOATING_POINT_TYPES = ["DBR_SCALAR_DOUBLE", "DBR_SCALAR_FLOAT"];
const NOT_FINITE = [NaN, Infinity, -Infinity];
const MODAL_BACKGROUND = "rgba(128, 128, 128, 0.3)";
const WHITE = "rgb(235, 235, 235)";
const YELLOW = "rgb(235, 235, 0)";
const RED = "rgb(255, 0, 0)";
const MAGENTA = "rgb(235, 0, 235)";

interface ArchivedPV {
  name: string;
  points: RawPoint[];
  metadata?: Record<string, string>;
}

let app: ReturnType<typeof loadApp>;
let ui: typeof import("@testing-library/react");

const settle = () =>
  ui.act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });

const click = async (element: Element) => {
  ui.fireEvent.click(element);
  await settle();
};

const show = async (name: "App" | "Entries") => {
  const { Provider } = require("react-redux") as typeof import("react-redux");
  const Shown = require(`../components/${name}`).default as React.ComponentType;
  ui.render(
    <Provider store={app.store}>
      <Shown />
    </Provider>
  );
  await settle();
};

const minute = (index: number) => `2024-03-10T14:5${index}:00.000Z`;
const samples = (...values: RawPoint["val"][]) => values.map((value, index) => rawPoint(minute(index), value));

const isNotFinite = (value: unknown) => typeof value === "number" && !Number.isFinite(value);
const asArchiverText = (body: unknown) =>
  JSON.stringify(body, (_, value) => (isNotFinite(value) ? String(value) : value)).replace(/"(NaN|-?Infinity)"/g, "$1");

const plot = async (...pvs: ArchivedPV[]) => {
  app.archiver.handle(({ url }) => {
    const requested = new URL(url).searchParams.get("pv").replace(/^optimized_\d+\((.*)\)$/, "$1");
    const { name, points, metadata } = pvs.find((pv) => pv.name === requested);
    return url.includes("getMetadata")
      ? { body: rawMetadata(name, metadata) }
      : { body: asArchiverText(rawData(name, points)) };
  });
  const plotPVs = require("../use-cases/PlotPVs").default as typeof import("../use-cases/PlotPVs").default;
  for (const { name } of pvs) {
    await ui.act(async () => {
      plotPVs.plotPV({ name, optimize: false, diff: false, color: "rgb(1, 2, 3)" });
      await jest.advanceTimersByTimeAsync(0);
    });
  }
};

const listedPVs = () => ui.screen.queryAllByTitle("PV name").map(({ textContent }) => textContent);
const entry = (pv: string) => ui.within(ui.screen.getByText(pv, { selector: "p" }).parentElement);
const diffBox = (pv: string) => entry(pv).getAllByTestId("checkbox")[0];
const optimizeBox = (pv: string) => entry(pv).getAllByTestId("checkbox")[1];
const openPreview = (pv: string) => click(entry(pv).getByTitle("View Data"));
const closeButton = () => ui.screen.getByRole("button", { name: "Fechar" });
const isPreviewOpen = () => ui.screen.queryByRole("button", { name: "Fechar" }) !== null;
const previewRows = () =>
  Array.from(document.querySelectorAll<HTMLTableRowElement>("tbody tr")).map((row) => ({
    colour: getComputedStyle(row).backgroundColor,
    cells: Array.from(row.cells).map(({ textContent }) => textContent),
  }));
const previewValues = () => previewRows().map(({ cells }) => cells[1]);
const sampleValues = (count: number) => previewValues().slice(0, count);
const localTime = (isoTime: string) => new Date(isoTime).toLocaleString();

const backgroundAround = (element: Element) => {
  const ancestors: Element[] = [];
  for (let node = element; node; node = node.parentElement) {
    ancestors.push(node);
  }
  return ancestors.find((node) => getComputedStyle(node).backgroundColor === MODAL_BACKGROUND);
};

const previewOf = async (values: RawPoint["val"][], metadata: Record<string, string> = {}) => {
  await plot({ name: CURRENT, points: samples(...values), metadata });
  await show("Entries");
  await openPreview(CURRENT);
  return sampleValues(values.length);
};

const plottedOnFixedWindow = async () => {
  app.mountChart();
  await app.control.updateStartAndEnd(FIXED_NOW);
  await app.control.updateRef(FIXED_NOW);
};

beforeEach(() => {
  jest.useFakeTimers({ now: FIXED_NOW });
  app = loadApp();
  ui = require("@testing-library/react");
});

afterEach(() => {
  ui.cleanup();
  jest.useRealTimers();
  document.body.innerHTML = "";
  document.head.innerHTML = "";
});

describe("viewing the data of a PV", () => {
  beforeEach(plottedOnFixedWindow);

  describe.each(FLOATING_POINT_TYPES)("with samples that are not finite in a %s PV", (DBRType) => {
    it.each(NOT_FINITE)("shows %s as text", async (value) => {
      expect(await previewOf([value], { DBRType })).toEqual([String(value)]);
    });

    it("shows them next to finite samples that keep their format", async () => {
      expect(await previewOf([1.5, NaN, 2500, Infinity, 0.0001, -Infinity, -4], { DBRType })).toEqual([
        "1.500",
        "NaN",
        "2.500e+3",
        "Infinity",
        "1.000e-4",
        "-Infinity",
        "-4.000e+0",
      ]);
    });
  });

  it("repeats a sample that is not finite at both ends of the window", async () => {
    await plot({ name: CURRENT, points: [rawPoint(minute(3), NaN), rawPoint(minute(6), Infinity)] });
    await show("Entries");
    await openPreview(CURRENT);
    expect(previewRows().map(({ cells }) => cells.slice(0, 2))).toEqual([
      [localTime(WINDOW_START), "NaN"],
      [localTime(minute(3)), "NaN"],
      [localTime(minute(6)), "Infinity"],
      [localTime(WINDOW_END), "Infinity"],
    ]);
  });

  it("keeps time, severity, status and colour of samples that are not finite", async () => {
    await plot({
      name: CURRENT,
      points: [
        rawPoint(minute(0), 7),
        rawPoint(minute(1), NaN, { severity: 3, status: 17 }),
        rawPoint(minute(2), Infinity, { severity: 2, status: 3 }),
        rawPoint(minute(3), -Infinity, { severity: 1, status: 6 }),
      ],
    });
    await show("Entries");
    await openPreview(CURRENT);
    expect(previewRows()).toEqual([
      { colour: WHITE, cells: [localTime(minute(0)), "7.000", "NO_ALARM", "NO_ALARM"] },
      { colour: MAGENTA, cells: [localTime(minute(1)), "NaN", "INVALID", "UDF"] },
      { colour: RED, cells: [localTime(minute(2)), "Infinity", "MAJOR", "HIHI"] },
      { colour: YELLOW, cells: [localTime(minute(3)), "-Infinity", "MINOR", "LOW"] },
      { colour: YELLOW, cells: [localTime(WINDOW_END), "-Infinity", "MINOR", "LOW"] },
    ]);
  });

  describe("with finite samples", () => {
    it.each(FLOATING_POINT_TYPES)("formats each magnitude of a %s PV with three decimals", async (DBRType) => {
      expect(await previewOf([0.01, 100, 0.00999, 100.01, 0, -0.5, -250, 12.3456], { DBRType })).toEqual([
        "0.010",
        "100.000",
        "9.990e-3",
        "1.000e+2",
        "0.000e+0",
        "-5.000e-1",
        "-2.500e+2",
        "12.346",
      ]);
    });

    it("moves the limits of the fixed format with the precision of the PV", async () => {
      expect(await previewOf([0.1, 10, 0.099, 10.1], { PREC: "2" })).toEqual(["0.10", "10.00", "9.90e-2", "1.01e+1"]);
    });

    it("uses four decimals when the precision is zero", async () => {
      expect(await previewOf([1.23456, 1000, 1001, 0, -2], { PREC: "0" })).toEqual([
        "1.2346",
        "1000.0000",
        "1.0010e+3",
        "0.0000e+0",
        "-2.0000e+0",
      ]);
    });

    it("shows the unformatted value when the precision is missing", async () => {
      expect(await previewOf([1.23456, 0, -2, 1e-7, 123456], { PREC: undefined })).toEqual([
        "1.23456",
        "0",
        "-2",
        "1e-7",
        "123456",
      ]);
    });

    it("shows the unformatted value of an integer PV", async () => {
      expect(await previewOf([12345, 0, -2], { DBRType: "DBR_SCALAR_INT" })).toEqual(["12345", "0", "-2"]);
    });
  });

  it.each(["0", undefined])("shows samples that are not finite when the precision is %s", async (PREC) => {
    expect(await previewOf(NOT_FINITE, { PREC })).toEqual(NOT_FINITE.map(String));
  });

  describe("as the difference to the reference time", () => {
    const differenceOf = async (...values: RawPoint["val"][]) => {
      await plot({ name: CURRENT, points: samples(...values) });
      await show("Entries");
      await click(diffBox(CURRENT));
      await openPreview(CURRENT);
      expect(closeButton().parentElement).toHaveTextContent("Diff");
      return sampleValues(values.length);
    };

    it("subtracts a finite reference from every sample", async () => {
      expect(await differenceOf(9.5, NaN, Infinity, -Infinity, 8)).toEqual([
        "1.500",
        "NaN",
        "Infinity",
        "-Infinity",
        "0.000e+0",
      ]);
    });

    it("shows that nothing can be compared with a reference that is not a number", async () => {
      expect(await differenceOf(9.5, Infinity, NaN)).toEqual(["NaN", "NaN", "NaN"]);
    });

    it("shows an infinite difference to an infinite reference", async () => {
      expect(await differenceOf(9.5, -Infinity, Infinity)).toEqual(["-Infinity", "-Infinity", "NaN"]);
    });
  });

  it("shows averages that are not finite in optimised data", async () => {
    const bin = (average: number) => [average, 0, 0, 0, 5];
    await plot({ name: CURRENT, points: samples(bin(1.5), bin(NaN), bin(Infinity), bin(-Infinity), bin(2500)) });
    await show("Entries");
    await click(optimizeBox(CURRENT));
    await openPreview(CURRENT);
    expect(closeButton().parentElement).toHaveTextContent("Optimized");
    expect(sampleValues(5)).toEqual(["1.500", "NaN", "Infinity", "-Infinity", "2.500e+3"]);
  });

  it("leaves the other PVs in the list usable", async () => {
    await plot({ name: CURRENT, points: samples(NaN) }, { name: LIFETIME, points: samples(12.5) });
    await show("Entries");
    await openPreview(CURRENT);
    expect(sampleValues(1)).toEqual(["NaN"]);
    expect(listedPVs()).toEqual([CURRENT, LIFETIME]);
    await click(closeButton());

    await openPreview(LIFETIME);
    expect(sampleValues(1)).toEqual(["12.500"]);
    await click(closeButton());

    await click(optimizeBox(LIFETIME));
    expect(entry(LIFETIME).getByTitle("Number of points when optimizing")).toHaveTextContent("800");
    await click(entry(LIFETIME).getByTitle("Remove dataset"));
    expect(listedPVs()).toEqual([CURRENT]);
  });

  it("shows the same samples after closing with the button or the background and opening again", async () => {
    expect(await previewOf([NaN, 1])).toEqual(["NaN", "1.000"]);
    await click(closeButton());
    expect(isPreviewOpen()).toBe(false);
    expect(previewRows()).toEqual([]);

    await openPreview(CURRENT);
    expect(sampleValues(2)).toEqual(["NaN", "1.000"]);
    await click(backgroundAround(closeButton()));
    expect(isPreviewOpen()).toBe(false);

    await openPreview(CURRENT);
    expect(sampleValues(2)).toEqual(["NaN", "1.000"]);
    expect(listedPVs()).toEqual([CURRENT]);
  });
});

describe("a preview that cannot be drawn", () => {
  const unsupportedPrecision: ArchivedPV = { name: CURRENT, points: samples(1), metadata: { PREC: "101" } };
  const healthy: ArchivedPV = { name: LIFETIME, points: samples(12.5) };

  describe("in the list of PVs", () => {
    beforeEach(async () => {
      await plottedOnFixedWindow();
      await plot(unsupportedPrecision, healthy);
      await show("Entries");
      await openPreview(CURRENT);
    });

    it("announces the failure instead of a table and keeps the list", () => {
      expect(ui.screen.getByRole("alert")).not.toBeEmptyDOMElement();
      expect(ui.screen.queryByRole("table")).toBeNull();
      expect(listedPVs()).toEqual([CURRENT, LIFETIME]);
    });

    it("closes with its button", async () => {
      await click(closeButton());
      expect(ui.screen.queryByRole("alert")).toBeNull();
      expect(isPreviewOpen()).toBe(false);
    });

    it("closes with a click on the background but not on the message", async () => {
      await click(ui.screen.getByRole("alert"));
      expect(ui.screen.getByRole("alert")).toBeInTheDocument();
      await click(backgroundAround(ui.screen.getByRole("alert")));
      expect(ui.screen.queryByRole("alert")).toBeNull();
    });

    it("fails in the same contained way when opened again", async () => {
      await click(closeButton());
      await openPreview(CURRENT);
      expect(ui.screen.getByRole("alert")).toBeInTheDocument();
      expect(listedPVs()).toEqual([CURRENT, LIFETIME]);
    });

    it("does not affect the preview of another PV", async () => {
      await click(closeButton());
      await openPreview(LIFETIME);
      expect(ui.screen.queryByRole("alert")).toBeNull();
      expect(sampleValues(1)).toEqual(["12.500"]);
    });

    it("lets the failing PV be removed", async () => {
      await click(closeButton());
      await click(entry(CURRENT).getByTitle("Remove dataset"));
      expect(listedPVs()).toEqual([LIFETIME]);
    });
  });

  it("leaves the rest of the page in place", async () => {
    await show("App");
    await plot(unsupportedPrecision, healthy);
    await openPreview(CURRENT);
    expect(ui.screen.getByRole("alert")).toBeInTheDocument();
    expect(listedPVs()).toEqual([CURRENT, LIFETIME]);
    expect(document.querySelectorAll("canvas")).toHaveLength(1);
    expect(ui.screen.getByPlaceholderText("Search ...")).toBeInTheDocument();
    expect(ui.screen.getByRole("button", { name: "30m" })).toBeInTheDocument();
    expect(ui.screen.getByText(/^Version:/)).toBeInTheDocument();
    await click(closeButton());
    expect(ui.screen.queryByRole("alert")).toBeNull();
  });
});
