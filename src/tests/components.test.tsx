import "@testing-library/jest-dom";
import React from "react";
import type { RawPoint } from "./support/fixtures";
import { FIXED_NOW, rawData, rawMetadata, rawPoint } from "./support/fixtures";
import { loadApp } from "./support/loadApp";

process.env.RTL_SKIP_AUTO_CLEANUP = "true";
jest.setTimeout(30000);

const CHECKED_COLOUR = "background: blue";
const UNCHECKED_COLOUR = "background: papayawhip";
const HIGHLIGHTED = "font-weight: 700";
const PLAIN = "font-weight: 500";
const MODAL_FADE_MS = 250;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

interface ArchivedPV {
  name: string;
  points?: RawPoint[];
  metadata?: Record<string, string>;
}

let app: ReturnType<typeof loadApp>;
let ui: typeof import("@testing-library/react");
let dispatchers: typeof import("../utility/Dispatchers");

const elapse = (milliseconds: number) =>
  ui.act(async () => {
    await jest.advanceTimersByTimeAsync(milliseconds);
  });

const click = async (element: Element) => {
  ui.fireEvent.click(element);
  await elapse(0);
};

const component = (name: string) => require(`../components/${name}`).default as React.ComponentType;

const show = async (name: string) => {
  const { Provider } = require("react-redux") as typeof import("react-redux");
  const Shown = component(name);
  ui.render(
    <Provider store={app.store}>
      <Shown />
    </Provider>
  );
  await elapse(0);
};

const withBareNumberWords = (body: unknown) => JSON.stringify(body).replace(/"(NaN|-?Infinity)"/g, "$1");

const archive = (...pvs: ArchivedPV[]) =>
  app.archiver.handle(({ url }) => {
    const requested = new URL(url).searchParams.get("pv").replace(/^optimized_\d+\((.*)\)$/, "$1");
    const {
      name,
      points = [rawPoint("2024-03-10T14:55:00.000Z", 1)],
      metadata,
    } = pvs.find((pv) => pv.name === requested);
    return url.includes("getMetadata")
      ? { body: rawMetadata(name, metadata) }
      : { body: withBareNumberWords(rawData(name, points)) };
  });

const plot = async (...pvs: ArchivedPV[]) => {
  archive(...pvs);
  const plotPVs = require("../use-cases/PlotPVs").default as typeof import("../use-cases/PlotPVs").default;
  for (const { name } of pvs) {
    plotPVs.plotPV({ name, optimize: false, diff: false, color: "rgb(1, 2, 3)" });
    await elapse(0);
  }
};

const mountChart = async () => {
  const chart = app.mountChart();
  await app.control.updateStartAndEnd(FIXED_NOW);
  await app.control.updateRef(FIXED_NOW);
  return chart;
};

const chartState = () => app.store.getState().chart;
const windowLength = () => app.control.getEnd().getTime() - app.control.getStart().getTime();

beforeEach(() => {
  jest.useFakeTimers({ now: FIXED_NOW });
  app = loadApp();
  ui = require("@testing-library/react");
  dispatchers = require("../utility/Dispatchers");
});

afterEach(() => {
  ui.cleanup();
  jest.useRealTimers();
  document.body.innerHTML = "";
  document.head.innerHTML = "";
});

describe("Series", () => {
  let chart: import("chart.js");

  const ENTER = 13;
  const TAB = 9;
  const seriesOf = (axisId: string) => ui.within(ui.screen.getByText(axisId).parentElement);
  const logBox = (axisId: string) => seriesOf(axisId).getAllByTestId("checkbox")[0];
  const manualBox = (axisId: string) => seriesOf(axisId).getAllByTestId("checkbox")[1];
  const limitInput = (axisId: string, limit: "yMin" | "yMax") =>
    seriesOf(axisId).getByPlaceholderText(new RegExp(`^${limit}`)) as HTMLInputElement;
  const enterLimit = async (axisId: string, limit: "yMin" | "yMax", text: string, keyCode = ENTER) => {
    ui.fireEvent.change(limitInput(axisId, limit), { target: { value: text } });
    ui.fireEvent.keyDown(limitInput(axisId, limit), { keyCode });
    await elapse(0);
  };
  const chartAxis = (axisId: string) => chart.options.scales.yAxes.find(({ id }) => id === axisId);
  const chartLimits = (axisId: string) => [chartAxis(axisId).ticks.min, chartAxis(axisId).ticks.max];
  const storedLimits = (axisId: string) => {
    const { yMin, yMax } = chartState().dataAxis.find(({ id }) => id === axisId);
    return [yMin, yMax];
  };

  beforeEach(async () => {
    chart = await mountChart();
    await plot({ name: "A", metadata: { EGU: "mA" } }, { name: "B", metadata: { EGU: "V" } });
    await show("Series");
  });

  it("shows one entry per axis with automatic linear scaling", () => {
    expect(ui.screen.getAllByText(/^Chart Series:/).map(({ textContent }) => textContent)).toEqual([
      expect.stringMatching(/^Chart Series: mA/),
      expect.stringMatching(/^Chart Series: V/),
    ]);
    expect(logBox("mA")).toHaveStyle(UNCHECKED_COLOUR);
    expect(manualBox("mA")).toHaveStyle(UNCHECKED_COLOUR);
    expect(limitInput("mA", "yMin")).toHaveStyle("display: none");
    expect(limitInput("mA", "yMax")).toHaveStyle("display: none");
  });

  it("switches only the chosen axis to a logarithmic scale and back", async () => {
    await click(logBox("V"));
    expect([chartAxis("mA").type, chartAxis("V").type]).toEqual(["linear", "logarithmic"]);
    expect(logBox("V")).toHaveStyle(CHECKED_COLOUR);
    expect(logBox("mA")).toHaveStyle(UNCHECKED_COLOUR);
    await click(logBox("V"));
    expect(chartAxis("V").type).toBe("linear");
    expect(logBox("V")).toHaveStyle(UNCHECKED_COLOUR);
  });

  it("reveals the limit fields of the axis that is switched to manual", async () => {
    await click(manualBox("mA"));
    expect(limitInput("mA", "yMin")).toHaveStyle("display: inline-block");
    expect(limitInput("mA", "yMax")).toHaveStyle("display: inline-block");
    expect(limitInput("V", "yMin")).toHaveStyle("display: none");
    expect(chartLimits("mA")).toEqual([undefined, undefined]);
  });

  it("applies each limit to its axis when Enter is pressed", async () => {
    await click(manualBox("mA"));
    await enterLimit("mA", "yMin", "-2.5");
    expect(chartLimits("mA")).toEqual([-2.5, undefined]);
    await enterLimit("mA", "yMax", "40");
    expect(chartLimits("mA")).toEqual([-2.5, 40]);
    expect(storedLimits("mA")).toEqual([-2.5, 40]);
    expect(limitInput("mA", "yMin").placeholder).toBe("yMin -2.5");
    expect(limitInput("mA", "yMax").placeholder).toBe("yMax 40");
    expect(chartLimits("V")).toEqual([undefined, undefined]);
  });

  it("ignores limits that are not confirmed with Enter or are not numbers", async () => {
    await click(manualBox("mA"));
    for (const limit of ["yMin", "yMax"] as const) {
      await enterLimit("mA", limit, "5", TAB);
      await enterLimit("mA", limit, "abc");
      await enterLimit("mA", limit, "");
    }
    expect(chartLimits("mA")).toEqual([undefined, undefined]);
    expect(storedLimits("mA")).toEqual(["", ""]);
  });

  it("uses the number at the start of a limit with trailing text", async () => {
    await click(manualBox("mA"));
    await enterLimit("mA", "yMax", "12abc");
    expect(chartLimits("mA")).toEqual([undefined, 12]);
  });

  it("returns to automatic limits when manual is switched off", async () => {
    await click(manualBox("mA"));
    await enterLimit("mA", "yMin", "1");
    await enterLimit("mA", "yMax", "2");
    await click(manualBox("mA"));
    expect(chartLimits("mA")).toEqual([undefined, undefined]);
    expect(storedLimits("mA")).toEqual(["", ""]);
    expect(manualBox("mA")).toHaveStyle(UNCHECKED_COLOUR);
  });

  describe("known bug: a limit of zero is not shown as the current limit", () => {
    it("applies zero but leaves the hint empty", async () => {
      await click(manualBox("mA"));
      await enterLimit("mA", "yMin", "0");
      expect(chartLimits("mA")).toEqual([0, undefined]);
      expect(limitInput("mA", "yMin").placeholder).toBe("yMin ");
    });
  });

  describe("known bug: all axes share the same limit fields", () => {
    it("repeats the text typed for one axis in the fields of the others", async () => {
      await click(manualBox("mA"));
      await click(manualBox("V"));
      ui.fireEvent.change(limitInput("mA", "yMin"), { target: { value: "7" } });
      expect(limitInput("V", "yMin").value).toBe("7");
    });
  });
});

describe("Intervals", () => {
  const preset = (name: string) => ui.screen.getByRole("button", { name });
  const highlighted = () =>
    ui.screen
      .getAllByRole("button")
      .filter((button) => getComputedStyle(button).fontWeight === "700")
      .map(({ textContent }) => textContent);
  const amount = () => ui.screen.getByRole("spinbutton") as HTMLInputElement;
  const unit = () => ui.screen.getByRole("combobox") as HTMLSelectElement;
  const custom = () => [amount().value, unit().value];
  const typeAmount = (value: string) => ui.fireEvent.change(amount(), { target: { value } });
  const pressKey = async (key: string) => {
    ui.fireEvent.keyDown(amount(), { key });
    await elapse(0);
  };

  beforeEach(async () => {
    await mountChart();
    await show("Intervals");
  });

  it("offers twenty presets and highlights thirty minutes at first", () => {
    expect(ui.screen.getAllByRole("button").map(({ textContent }) => textContent)).toEqual(
      "1Y 9M 6M 3M 1M 2w 1w 2.5d 1d 18h 12h 8h 4h 2h 1h 30m 10m 5m 1m 30s".split(" ")
    );
    expect(preset("30m")).toHaveStyle(HIGHLIGHTED);
    expect(preset("1h")).toHaveStyle(PLAIN);
    expect(highlighted()).toEqual(["30m"]);
    expect(custom()).toEqual(["30", "minute"]);
  });

  it.each<[string, number, [string, string]]>([
    ["1Y", 365 * DAY, ["1", "year"]],
    ["9M", 270 * DAY, ["9", "month"]],
    ["2w", 14 * DAY, ["2", "week"]],
    ["1d", DAY, ["1", "day"]],
    ["8h", 8 * HOUR, ["8", "hour"]],
    ["5m", 5 * MINUTE, ["5", "minute"]],
    ["30s", 30 * 1000, ["30", "second"]],
  ])("moves the start so the window lasts %s", async (name, milliseconds, fields) => {
    await click(preset(name));
    expect(app.control.getEnd()).toEqual(FIXED_NOW);
    expect(windowLength()).toBe(milliseconds);
    expect(highlighted()).toEqual([name]);
    expect(custom()).toEqual(fields);
  });

  it("can undo a preset", async () => {
    await click(preset("1d"));
    await click(preset("1h"));
    await ui.act(async () => app.handlers.undoHandler());
    expect(windowLength()).toBe(DAY);
    expect(highlighted()).toEqual(["1d"]);
  });

  it("offers every unit, with capitals for years and months", () => {
    expect(Array.from(unit().options).map(({ value, textContent }) => [value, textContent])).toEqual([
      ["year", "Y"],
      ["month", "M"],
      ["week", "w"],
      ["day", "d"],
      ["hour", "h"],
      ["minute", "m"],
      ["second", "s"],
    ]);
  });

  it("applies a custom amount only when Enter is pressed", async () => {
    const before = windowLength();
    typeAmount("45");
    await pressKey("5");
    expect(windowLength()).toBe(before);
    await pressKey("Enter");
    expect(windowLength()).toBe(45 * MINUTE);
    expect(chartState().interval).toBe(45 * MINUTE);
    expect(highlighted()).toEqual([]);
  });

  it("applies the current amount as soon as another unit is chosen", async () => {
    typeAmount("3");
    ui.fireEvent.change(unit(), { target: { value: "hour" } });
    await elapse(0);
    expect(windowLength()).toBe(3 * HOUR);
    expect(custom()).toEqual(["3", "hour"]);
    expect(highlighted()).toEqual([]);
  });

  it("highlights a different preset chosen after a custom interval", async () => {
    typeAmount("45");
    await pressKey("Enter");
    await click(preset("1h"));
    expect(highlighted()).toEqual(["1h"]);
    expect(custom()).toEqual(["1", "hour"]);
  });

  describe("known bug: an empty amount jumps to one unit on any key", () => {
    it("changes the window before Enter is pressed", async () => {
      typeAmount("");
      await pressKey("4");
      expect(windowLength()).toBe(MINUTE);
    });

    it("uses the unit of the last preset and not the one shown", async () => {
      ui.fireEvent.change(unit(), { target: { value: "hour" } });
      await elapse(0);
      typeAmount("");
      await pressKey("4");
      expect(unit().value).toBe("hour");
      expect(windowLength()).toBe(MINUTE);
    });
  });

  describe("known bug: going back to the preset used before a custom interval is not shown", () => {
    it("changes the window but keeps the custom amount and highlights nothing", async () => {
      typeAmount("45");
      await pressKey("Enter");
      await click(preset("30m"));
      expect(windowLength()).toBe(30 * MINUTE);
      expect(highlighted()).toEqual([]);
      expect(custom()).toEqual(["45", "minute"]);
    });
  });

  describe("known bug: the two and a half day preset is shown as two days", () => {
    it("drops the fraction in the amount field", async () => {
      await click(preset("2.5d"));
      expect(windowLength()).toBe(2.5 * DAY);
      expect(custom()).toEqual(["2", "day"]);
    });
  });
});

describe("Entries", () => {
  let chart: import("chart.js");

  const entry = (pv: string) => ui.within(ui.screen.getByText(pv, { selector: "p" }).parentElement);
  const names = () => ui.screen.queryAllByTitle("PV name").map(({ textContent }) => textContent);
  const diffBox = (pv: string) => entry(pv).getAllByTestId("checkbox")[0];
  const optimizeBox = (pv: string) => entry(pv).getAllByTestId("checkbox")[1];
  const iconPath = (pv: string) => entry(pv).getByTitle("Dataset visibility").innerHTML;
  const dataUrls = () => app.archiver.urls().filter((url) => url.includes("getData.json"));
  const openPreview = (pv: string) => click(entry(pv).getByTitle("View Data"));
  const previewRows = () =>
    Array.from(document.querySelectorAll("tbody tr")).map((row) => ({
      colour: getComputedStyle(row).backgroundColor,
      cells: Array.from((row as HTMLTableRowElement).cells).map(({ textContent }) => textContent),
    }));
  const previewValues = () => previewRows().map(({ cells }) => cells[1]);

  beforeEach(async () => {
    chart = await mountChart();
  });

  it("lists each PV with its colour and unit", async () => {
    await plot({ name: "A", metadata: { EGU: "mA" } }, { name: "B", metadata: { EGU: "V" } });
    await show("Entries");
    expect(names()).toEqual(["A", "B"]);
    expect(entry("A").getByTitle("y axis label").textContent).toBe("mA");
    expect(entry("A").getByTitle("Dataset visibility")).toHaveStyle("background-color: rgb(1, 2, 3)");
  });

  it("leaves the unit empty when the axis is named after the PV", async () => {
    await plot({ name: "A", metadata: { EGU: "" } });
    await show("Entries");
    expect(chartState().datasets[0].yAxisID).toBe("A");
    expect(entry("A").getByTitle("y axis label").textContent).toBe("");
  });

  it("hides and shows the line of the clicked PV", async () => {
    await plot({ name: "A" }, { name: "B" });
    await show("Entries");
    const visibleIcon = iconPath("A");

    await click(entry("A").getByTitle("Dataset visibility"));
    expect([0, 1].map((index) => chart.isDatasetVisible(index))).toEqual([false, true]);
    expect(iconPath("A")).not.toBe(visibleIcon);
    expect(iconPath("B")).toBe(visibleIcon);

    await click(entry("A").getByTitle("Dataset visibility"));
    expect(chart.isDatasetVisible(0)).toBe(true);
    expect(iconPath("A")).toBe(visibleIcon);
  });

  it("removes the PV and can undo it", async () => {
    await plot({ name: "A" }, { name: "B" });
    await show("Entries");
    await click(entry("A").getByTitle("Remove dataset"));
    expect(names()).toEqual(["B"]);
    expect(chart.data.datasets.map(({ label }) => label)).toEqual(["B"]);

    await ui.act(async () => app.handlers.undoHandler());
    await elapse(0);
    expect(names()).toEqual(["B", "A"]);
  });

  it("requests averaged data and shows the number of points when optimised", async () => {
    await plot({ name: "A" });
    await show("Entries");
    expect(entry("A").queryByTitle("Number of points when optimizing")).toBeNull();
    app.archiver.requests.length = 0;

    await click(optimizeBox("A"));
    expect(dataUrls()).toEqual([expect.stringContaining("?pv=optimized_800(A)&")]);
    expect(optimizeBox("A")).toHaveStyle(CHECKED_COLOUR);
    expect(entry("A").getByTitle("Number of points when optimizing").textContent).toBe("800");

    await click(optimizeBox("A"));
    expect(dataUrls()[1]).toContain("?pv=A&");
    expect(optimizeBox("A")).toHaveStyle(UNCHECKED_COLOUR);
  });

  it("plots the difference to the reference time and back", async () => {
    await plot({
      name: "A",
      points: [rawPoint("2024-03-10T14:50:00.000Z", 5), rawPoint("2024-03-10T15:00:00.000Z", 8)],
    });
    await show("Entries");
    const values = () => (chart.data.datasets[0].data as { y: number }[]).map(({ y }) => y);

    await click(diffBox("A"));
    expect(values()).toEqual([-3, 0]);
    expect(diffBox("A")).toHaveStyle(CHECKED_COLOUR);

    await click(diffBox("A"));
    expect(values()).toEqual([5, 8]);
    expect(diffBox("A")).toHaveStyle(UNCHECKED_COLOUR);
  });

  describe("data preview", () => {
    const START = "2024-03-10T14:50:00.000Z";
    const END = "2024-03-10T15:00:00.000Z";

    const previewOf = async (values: RawPoint["val"][], metadata: Record<string, string> = {}) => {
      const points = values.map((value, index) => rawPoint(`2024-03-10T14:5${index}:00.000Z`, value));
      await plot({ name: "A", points, metadata });
      await show("Entries");
      await openPreview("A");
      return previewValues().slice(0, values.length);
    };

    it("shows time, severity and status of each point in the severity colour", async () => {
      const severities = [0, 1, 2, 3, 4];
      const statuses = [0, 3, 17, 21, 22];
      const times = severities.map((index) => `2024-03-10T14:5${index}:00.000Z`);
      const points = severities.map((severity, index) =>
        rawPoint(times[index], 1, { severity, status: statuses[index] })
      );
      await plot({ name: "A", points });
      await show("Entries");
      await openPreview("A");

      const localTime = (isoTime: string) => new Date(isoTime).toLocaleString();
      expect(ui.screen.getAllByRole("columnheader").map(({ textContent }) => textContent)).toEqual([
        "Timestamp",
        "Value",
        "Severity",
        "Status",
      ]);
      expect(previewRows()).toEqual([
        { colour: "rgb(235, 235, 235)", cells: [localTime(times[0]), "1.000", "NO_ALARM", "NO_ALARM"] },
        { colour: "rgb(235, 235, 0)", cells: [localTime(times[1]), "1.000", "MINOR", "HIHI"] },
        { colour: "rgb(255, 0, 0)", cells: [localTime(times[2]), "1.000", "MAJOR", "UDF"] },
        { colour: "rgb(235, 0, 235)", cells: [localTime(times[3]), "1.000", "INVALID", "WRITE_ACCESS"] },
        { colour: "rgb(235, 235, 235)", cells: [localTime(times[4]), "1.000", "UNKNOWN", "UNKNOWN"] },
        { colour: "rgb(235, 235, 235)", cells: [localTime(END), "1.000", "UNKNOWN", "UNKNOWN"] },
      ]);
    });

    it("uses fixed decimals between a hundredth and a hundred and exponents outside", async () => {
      expect(await previewOf([0.01, 100, 0.0099, 100.5, 0, -5])).toEqual([
        "0.010",
        "100.000",
        "9.900e-3",
        "1.005e+2",
        "0.000e+0",
        "-5.000e+0",
      ]);
    });

    it("shows four decimals when the PV has a precision of zero", async () => {
      expect(await previewOf([1.23456], { PREC: "0" })).toEqual(["1.2346"]);
    });

    it("shows the plain value when the PV has no usable precision", async () => {
      expect(await previewOf([1.23456], { PREC: "none" })).toEqual(["1.23456"]);
    });

    it("shows the plain value of types that are not floating point", async () => {
      expect(await previewOf([1234, 2], { DBRType: "DBR_SCALAR_INT" })).toEqual(["1234", "2"]);
    });

    it("describes the PV above the table", async () => {
      await previewOf([1]);
      const heading = ui.screen.getByRole("button", { name: "Fechar" }).parentElement;
      const texts = () => Array.from(heading.querySelectorAll("span")).map(({ textContent }) => textContent);
      expect(texts()).toEqual(["A", "mA", "", "", "DBR_SCALAR_DOUBLE"]);
    });

    it("mentions difference and optimisation above the table", async () => {
      await plot({ name: "A", points: [rawPoint(START, 1)] });
      await show("Entries");
      await click(diffBox("A"));
      await click(optimizeBox("A"));
      await openPreview("A");
      const heading = ui.screen.getByRole("button", { name: "Fechar" }).parentElement;
      expect(Array.from(heading.querySelectorAll("span")).map(({ textContent }) => textContent)).toEqual([
        "A",
        "mA",
        "Diff",
        "Optimized",
        "DBR_SCALAR_DOUBLE",
      ]);
    });

    it("closes with its button or a click outside, but not a click inside", async () => {
      await previewOf([1]);
      await click(ui.screen.getByRole("table"));
      expect(ui.screen.getByRole("table")).toBeInTheDocument();
      await click(ui.screen.getByRole("button", { name: "Fechar" }));
      expect(ui.screen.queryByRole("table")).toBeNull();

      await openPreview("A");
      const panel = ui.screen.getByRole("button", { name: "Fechar" }).parentElement.parentElement.parentElement;
      await click(panel.parentElement);
      expect(ui.screen.queryByRole("table")).toBeNull();
    });

    describe("values that are not finite", () => {
      it.each(["NaN", "Infinity", "-Infinity"])("shows %s without removing the list", async (value) => {
        await plot({ name: "A", points: [rawPoint(START, value)] });
        await show("Entries");
        await openPreview("A");
        expect(previewValues().slice(0, 1)).toEqual([value]);
        expect(names()).toEqual(["A"]);
      });

      it("can close a broken preview and open another entry", async () => {
        await plot(
          { name: "A", points: [rawPoint(START, 1)], metadata: { PREC: "101" } },
          { name: "B", points: [rawPoint(START, 2)] }
        );
        await show("Entries");
        const reported = jest.spyOn(console, "error").mockImplementation(() => {});
        try {
          await openPreview("A");
          expect(ui.screen.getByRole("alert")).toHaveTextContent("Could not show this data.");
        } finally {
          reported.mockRestore();
        }
        await click(ui.screen.getByRole("button", { name: "Fechar" }));
        expect(ui.screen.queryByRole("alert")).toBeNull();
        expect(names()).toEqual(["A", "B"]);
        await openPreview("B");
        expect(previewValues()[0]).toEqual("2.000");
      });
    });

    describe("known bug: an open preview closes when any entry changes", () => {
      it("disappears when another PV is hidden", async () => {
        await plot({ name: "A" }, { name: "B" });
        await show("Entries");
        await openPreview("A");
        expect(ui.screen.getByRole("table")).toBeInTheDocument();
        await ui.act(async () => app.control.hideDataset("B"));
        expect(ui.screen.queryByRole("table")).toBeNull();
      });
    });
  });
});

describe("Info", () => {
  it("is absent until asked for, fades in and closes with Cancel", async () => {
    await show("Info");
    expect(ui.screen.queryByText("Shortcuts Information")).toBeNull();

    await ui.act(async () => app.handlers.showInfo());
    const background = ui.screen.getByText("Shortcuts Information").parentElement.parentElement.parentElement;
    expect(background).toHaveStyle("opacity: 0");
    await elapse(MODAL_FADE_MS);
    expect(background).toHaveStyle("opacity: 1");

    await click(ui.screen.getByRole("button", { name: "Cancel" }));
    expect(ui.screen.queryByText("Shortcuts Information")).toBeNull();
    expect(app.store.getState().shortcuts.info).toBe(false);
  });

  it("lists every shortcut with its keys", async () => {
    dispatchers.ShortcutsDispatcher.setInfoVisible(true);
    await show("Info");
    const rows = Array.from(ui.screen.getByText("Action").parentElement.parentElement.children);
    expect(rows.map((row) => Array.from(row.children).map(({ textContent }) => textContent))).toEqual([
      ["Action", "Shortcut"],
      ["Set Difference Reference Date", "Control + CLICK (On the desired data)"],
      ["Remove PV from Chart", "Shift + R + CLICK (Near the desired axis)"],
      ["Hide PV from Chart", "Shift + V + CLICK (Near the desired axis)"],
      ["Set/Unset Optimization function to the PV", "Shift + F + CLICK (Near the desired axis)"],
      ["Set/Unset Difference function to the PV", "Shift + D + CLICK (Near the desired axis)"],
    ]);
  });
});

describe("Loading", () => {
  it("is visible only while requests are pending", async () => {
    await show("Loading");
    const indicator = document.querySelector("body > div > div");
    const { RequestsDispatcher } = dispatchers;
    expect(indicator).toHaveStyle("display: none");
    await ui.act(async () => {
      RequestsDispatcher.IncrementActiveRequests();
      RequestsDispatcher.IncrementActiveRequests();
    });
    expect(indicator).toHaveStyle("display: block");
    await ui.act(async () => RequestsDispatcher.DecrementActiveRequests());
    expect(indicator).toHaveStyle("display: block");
    await ui.act(async () => RequestsDispatcher.DecrementActiveRequests());
    expect(indicator).toHaveStyle("display: none");
  });
});

describe("Footer", () => {
  it("shows the build date and commit", async () => {
    await show("Footer");
    expect(ui.screen.getByText(/^Version:/).textContent).toMatch(/^Version: \d{4}-\d{2}-\d{2}-[0-9a-f]{7,}$/);
  });
});

describe("Modal", () => {
  const renderModal = (props: { visible: boolean; bgOnClick?: () => void }) => {
    const Modal = require("../components/Modal").default as typeof import("../components/Modal").default;
    return ui.render(
      <Modal {...props}>
        <p>content</p>
      </Modal>
    );
  };
  const panel = () => ui.screen.getByText("content").parentElement;
  const background = () => panel().parentElement;

  it("is transparent but still present while it is not visible", () => {
    renderModal({ visible: false });
    expect(background()).toHaveStyle("opacity: 0");
    expect(ui.screen.getByText("content")).toBeInTheDocument();
  });

  it("becomes opaque when visible", () => {
    renderModal({ visible: true });
    expect(background()).toHaveStyle("opacity: 1");
  });

  it("reports clicks on the background but not on the panel", () => {
    const bgOnClick = jest.fn();
    renderModal({ visible: true, bgOnClick });
    ui.fireEvent.click(panel());
    expect(bgOnClick).toHaveBeenCalledTimes(0);
    ui.fireEvent.click(background());
    expect(bgOnClick).toHaveBeenCalledTimes(1);
  });

  it("accepts background clicks that nobody listens to", () => {
    renderModal({ visible: true });
    ui.fireEvent.click(background());
    expect(background()).toHaveStyle("opacity: 1");
  });
});

describe("App", () => {
  it("starts with an empty chart, every control and no open window", async () => {
    await show("App");
    expect(document.querySelectorAll("canvas")).toHaveLength(1);
    expect(document.querySelectorAll("img")).toHaveLength(2);
    expect(ui.screen.getByRole("button", { name: "30m" })).toBeInTheDocument();
    expect(ui.screen.getByPlaceholderText("Search ...")).toBeInTheDocument();
    expect(ui.screen.getByText(/^Version:/)).toBeInTheDocument();
    expect(ui.screen.queryByRole("table")).toBeNull();
    expect(ui.screen.queryByText("Shortcuts Information")).toBeNull();
    expect(app.control.getChart().data.datasets).toEqual([]);
    expect(app.archiver.urls()).toEqual([]);
  });

  it("plots the PV named in the address for the requested time", async () => {
    window.history.replaceState({}, "", "/?pv=A&from=2024-03-10T13:00:00.000Z&to=2024-03-10T14:00:00.000Z");
    archive({ name: "A", points: [rawPoint("2024-03-10T13:30:00.000Z", 1)] });
    await show("App");
    expect(ui.screen.getByTitle("PV name").textContent).toBe("A");
    expect(ui.screen.getByText(/^Chart Series:/).textContent).toMatch(/^Chart Series: mA/);
    expect(app.archiver.urls()[1]).toContain("?pv=A&from=2024-03-10T13:00:00.000Z&to=2024-03-10T14:00:00.000Z");
    expect(ui.screen.getByRole("button", { name: "1h" })).toHaveStyle(HIGHLIGHTED);
  });

  it("tracks the keys held anywhere on the page", async () => {
    await show("App");
    const heldKeys = () => {
      const { stKey, ndKey } = app.store.getState().shortcuts;
      return [stKey, ndKey];
    };
    ui.fireEvent.keyDown(document.body, { key: "Shift" });
    ui.fireEvent.keyDown(document.body, { key: "R" });
    expect(heldKeys()).toEqual(["R", "Shift"]);
    ui.fireEvent.keyUp(document.body, { key: "R" });
    expect(heldKeys()).toEqual(["Shift", null]);
  });

  describe("known bug: the first window is shorter than the highlighted interval", () => {
    it("highlights thirty minutes while showing ten", async () => {
      await show("App");
      expect(windowLength()).toBe(10 * MINUTE);
      expect(ui.screen.getByRole("button", { name: "30m" })).toHaveStyle(HIGHLIGHTED);
      expect(ui.screen.getByRole("button", { name: "10m" })).toHaveStyle(PLAIN);
    });
  });
});
