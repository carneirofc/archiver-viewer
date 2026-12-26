import "@testing-library/jest-dom";
import React from "react";
import type { ArchiverHandler, ArchiverReply } from "./support/fakeArchiver";
import type { RawPoint } from "./support/fixtures";
import { FIXED_NOW, rawData, rawMetadata, rawPoint } from "./support/fixtures";
import { loadApp } from "./support/loadApp";

process.env.RTL_SKIP_AUTO_CLEANUP = "true";
jest.setTimeout(30000);

const HOST = "http://ais-eng-srv-ca.cnpem.br";
const FALLBACK_HOST = `${HOST}/archiver-beamlines`;
const METADATA_PATH = "/retrieval/bpl/getMetadata?pv=";
const WINDOW_START = new Date("2024-03-10T14:50:00.000Z");
const WINDOW_QUERY = "&from=2024-03-10T14:50:00.000Z&to=2024-03-10T15:00:00.000Z";
const MODAL_FADE_MS = 250;

const dataUrl = (pv: string) => `${HOST}/retrieval/data/getData.json?pv=${pv}${WINDOW_QUERY}`;
const metadataUrl = (pv: string, host = HOST) => `${host}${METADATA_PATH}${pv}`;

interface ArchiverContents {
  matches?: ArchiverReply;
  metadata?: Record<string, ArchiverReply>;
  data?: Record<string, ArchiverReply>;
}

const describeArchiver =
  ({ matches, metadata = {}, data = {} }: ArchiverContents): ArchiverHandler =>
  ({ url }) => {
    const { pathname, searchParams } = new URL(url);
    const pv = searchParams.get("pv");
    if (pathname.endsWith("getMatchingPVs")) {
      return matches;
    }
    const replies = pathname.endsWith("getMetadata") ? metadata : data;
    return replies[pv] ?? { status: 404, body: null };
  };

const points = (...values: RawPoint["val"][]) =>
  values.map((value, index) => rawPoint(`2024-03-10T14:5${index + 1}:00.000Z`, value));

const deferred = <T,>() => {
  let resolve: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

let app: ReturnType<typeof loadApp>;
let chart: import("chart.js");

const settle = () => jest.advanceTimersByTimeAsync(0);
const alerts = () =>
  app.store.getState().status.entries.map(({ level, title, message }) => ({ level, title, message }));
const pending = () => app.store.getState().requests.pending;
const search = () => app.store.getState().search;
const plotted = () =>
  chart.data.datasets.map(({ label, data }) => ({
    label,
    points: (data as { x: Date; y: number }[]).map(({ x, y }) => [x.toISOString().slice(11, 19), y]),
  }));
const plottedNames = () => plotted().map(({ label }) => label);
const plottedFlags = () =>
  app.store.getState().chart.datasets.map(({ pv }) => [Boolean(pv.optimized), Boolean(pv.diff)]);

beforeEach(async () => {
  jest.useFakeTimers({ now: FIXED_NOW });
  app = loadApp();
  chart = app.mountChart();
  await app.control.updateStartAndEnd(FIXED_NOW);
  await app.control.updateRef(FIXED_NOW);
});

afterEach(() => {
  jest.useRealTimers();
  document.body.innerHTML = "";
  document.head.innerHTML = "";
});

describe("querying PVs", () => {
  const query = async (text: string) => {
    const queryPVs = require("../use-cases/QueryPVs").default as typeof import("../use-cases/QueryPVs").default;
    const done = queryPVs(text);
    await settle();
    await done;
  };

  it("asks the archiver for at most 500 matches and encodes the search text", async () => {
    app.archiver.handle(describeArchiver({ matches: { body: [] } }));
    await query("SI-*:A&B 1");
    expect(app.archiver.urls()).toEqual([`${HOST}/retrieval/bpl/getMatchingPVs?pv=SI-*%3AA%26B+1&limit=500`]);
    expect(app.archiver.requests[0].config.timeout).toBe(10000);
  });

  it("opens an empty result list when nothing matches", async () => {
    app.archiver.handle(describeArchiver({ matches: { body: [] } }));
    await query("none");
    expect(search()).toEqual({ visible: true, results: {} });
    expect(alerts()).toEqual([]);
  });

  it("offers the parsed metadata of a match without selecting it", async () => {
    app.archiver.handle(describeArchiver({ matches: { body: ["A"] }, metadata: { A: { body: rawMetadata("A") } } }));
    await query("A");
    expect(search().results).toEqual({
      A: {
        pvName: "A",
        DBRType: "DBR_SCALAR_DOUBLE",
        NELM: 1,
        PREC: 3,
        EGU: "mA",
        scalar: true,
        applianceIdentity: "appliance0",
        computedEventRate: 0.1,
        hostName: "ioc-01",
        paused: false,
        samplingMethod: "MONITOR",
        samplingPeriod: 1,
        optimize: false,
        selected: false,
      },
    });
  });

  it("leaves out paused, non-scalar, null and failed metadata without an alert", async () => {
    app.archiver.handle(
      describeArchiver({
        matches: { body: ["paused", "waveform", "empty", "broken", "good"] },
        metadata: {
          paused: { body: rawMetadata("paused", { paused: "true" }) },
          waveform: { body: rawMetadata("waveform", { scalar: "false" }) },
          empty: { body: null },
          broken: { status: 500, body: rawMetadata("broken") },
          good: { body: rawMetadata("good") },
        },
      })
    );
    await query("*");
    expect(Object.keys(search().results)).toEqual(["good"]);
    expect(search().visible).toBe(true);
    expect(alerts()).toEqual([]);
    expect(pending()).toBe(0);
  });

  it("asks the beamline appliance only for metadata the main one does not have", async () => {
    app.archiver.handle(({ url }) => {
      if (url.includes("getMatchingPVs")) {
        return { body: ["A", "B"] };
      }
      return url === metadataUrl("B") ? { status: 404, body: null } : { body: rawMetadata(url.split("pv=")[1]) };
    });
    await query("*");
    expect(app.archiver.urls().slice(1)).toEqual([metadataUrl("A"), metadataUrl("B"), metadataUrl("B", FALLBACK_HOST)]);
    expect(Object.keys(search().results)).toEqual(["A", "B"]);
  });

  it("suggests optimisation when more than 800 samples are expected in the time window", async () => {
    const rate = (computedEventRate: string, DBRType = "DBR_SCALAR_DOUBLE") => ({
      body: rawMetadata("", { computedEventRate, DBRType }),
    });
    const metadata = {
      above: rate("1.34"),
      below: rate("1.33"),
      enumeration: rate("100", "DBR_SCALAR_ENUM"),
      unknown: rate("not a number"),
    };
    app.archiver.handle(({ url }) => {
      const pv = url.split("pv=")[1] as keyof typeof metadata;
      return url.includes("getMatchingPVs")
        ? { body: Object.keys(metadata) }
        : { body: { ...metadata[pv].body, pvName: pv } };
    });
    await query("*");
    expect(Object.values(search().results).map(({ pvName, optimize }) => [pvName, optimize])).toEqual([
      ["above", true],
      ["below", false],
      ["enumeration", false],
      ["unknown", false],
    ]);
  });

  it("counts one pending request until the results are ready", async () => {
    const reply = deferred<ArchiverReply>();
    app.archiver.handle(() => reply.promise);
    const done = query("A");
    await settle();
    expect(pending()).toBe(1);
    expect(search().visible).toBe(false);
    reply.resolve({ body: [] });
    await done;
    expect(pending()).toBe(0);
    expect(search().visible).toBe(true);
  });

  it("raises an alert and keeps the earlier results when the search fails", async () => {
    app.archiver.handle(describeArchiver({ matches: { body: ["A"] }, metadata: { A: { body: rawMetadata("A") } } }));
    await query("A");
    app.store.dispatch({ type: "search/setSearchResultsVisible", payload: false });

    app.archiver.handle(describeArchiver({ matches: { status: 500, body: [] } }));
    await query("B");
    expect(alerts()).toEqual([
      {
        level: "error",
        title: "Query PV",
        message: "Failed to search PVs using B Error: Request failed with status code 500",
      },
    ]);
    expect(Object.keys(search().results)).toEqual(["A"]);
    expect(search().visible).toBe(false);
    expect(pending()).toBe(0);
  });

  it("raises an alert when the archiver answers with something that is not a list", async () => {
    app.archiver.handle(describeArchiver({ matches: { body: { error: "busy" } } }));
    await query("A");
    expect(alerts()).toEqual([
      {
        level: "error",
        title: "Query PV",
        message: expect.stringMatching(/^Failed to search PVs using A TypeError: /),
      },
    ]);
    expect(pending()).toBe(0);
  });

  describe("known bug: a slow earlier search replaces the results of a later one", () => {
    it("shows the results of whichever search answers last", async () => {
      const slow = deferred<ArchiverReply>();
      app.archiver.handle(({ url }) => {
        if (url.includes("getMetadata")) {
          return { body: rawMetadata(url.split("pv=")[1]) };
        }
        return url.includes("pv=first") ? slow.promise : { body: ["second"] };
      });
      const first = query("first");
      await query("second");
      expect(Object.keys(search().results)).toEqual(["second"]);

      slow.resolve({ body: ["first"] });
      await first;
      expect(Object.keys(search().results)).toEqual(["first"]);
    });
  });
});

describe("plotting PVs", () => {
  const plotPVs = () => require("../use-cases/PlotPVs").default as typeof import("../use-cases/PlotPVs").default;
  const failureMessage = (pv: string) => `Failed to retrieve data for ${pv} [${WINDOW_START}, ${FIXED_NOW}]`;
  const failureAlert = (pv: string) => ({
    level: "error",
    title: "Append PV: Fetch data",
    message: failureMessage(pv),
  });
  const archiveOf = (pv: string, ...values: RawPoint["val"][]): ArchiverContents => ({
    metadata: { [pv]: { body: rawMetadata(pv) } },
    data: { [pv]: { body: rawData(pv, points(...values)) } },
  });

  it("requests metadata, then raw data for the window, and stretches the line to both edges", async () => {
    app.archiver.handle(describeArchiver(archiveOf("A", 10, 20)));
    plotPVs().plot([{ name: "A", optimize: false, diff: false }]);
    await settle();
    expect(app.archiver.urls()).toEqual([metadataUrl("A"), dataUrl("A")]);
    expect(plotted()).toEqual([
      {
        label: "A",
        points: [
          ["14:50:00", 10],
          ["14:51:00", 10],
          ["14:52:00", 20],
          ["15:00:00", 20],
        ],
      },
    ]);
    expect(alerts()).toEqual([]);
    expect(pending()).toBe(0);
  });

  it("records the plotted PV, its axis and its colour in the store", async () => {
    app.archiver.handle(describeArchiver(archiveOf("A", 10)));
    plotPVs().plotPV({ name: "A", optimize: false, diff: false, color: "rgba(1, 2, 3, 1.0)" });
    await settle();
    const [dataset] = app.store.getState().chart.datasets;
    expect(dataset).toMatchObject({
      label: "A",
      yAxisID: "mA",
      backgroundColor: "rgba(1, 2, 3, 1.0)",
      borderColor: "rgba(1, 2, 3, 1.0)",
      visible: true,
      pv: { precision: 3, optimized: false, diff: false, bins: 800, egu: "mA" },
    });
    expect(app.store.getState().chart.dataAxis.map(({ id }) => id)).toEqual(["mA"]);
  });

  it("puts the plotted PV in the page address", async () => {
    app.archiver.handle(describeArchiver(archiveOf("A", 10)));
    plotPVs().plotPV({ name: "A", optimize: false, diff: false, color: "red" });
    await settle();
    const { decompressFromEncodedURIComponent } = require("lz-string") as typeof import("lz-string");
    const pvConfig = window.location.search.replace("?pvConfig=", "");
    expect(decompressFromEncodedURIComponent(pvConfig)).toBe(
      "pv=A__red&from=2024-03-10T14%3A50%3A00.000Z&to=2024-03-10T15%3A00%3A00.000Z&ref=2024-03-10T15%3A00%3A00.000Z"
    );
  });

  it("counts a pending request while the data is on its way", async () => {
    const reply = deferred<ArchiverReply>();
    app.archiver.handle(({ url }) => (url.includes("getMetadata") ? { body: rawMetadata("A") } : reply.promise));
    plotPVs().plotPV({ name: "A", optimize: false, diff: false });
    await settle();
    expect(pending()).toBe(1);
    reply.resolve({ body: rawData("A", points(1)) });
    await settle();
    expect(pending()).toBe(0);
  });

  it("requests averaged data with the chosen number of bins and warns about it", async () => {
    app.archiver.handle(
      describeArchiver({
        metadata: { A: { body: rawMetadata("A") } },
        data: { "optimized_50(A)": { body: rawData("A", points([7, 1, 5, 9, 4])) } },
      })
    );
    plotPVs().plotPV({ name: "A", optimize: true, diff: false, bins: 50 });
    await settle();
    expect(app.archiver.urls()[1]).toBe(dataUrl("optimized_50(A)"));
    expect(plotted()[0].points.map(([, value]) => value)).toEqual([7, 7, 7]);
    expect(plottedFlags()).toEqual([[true, false]]);
    expect(alerts().map(({ level, title }) => [level, title])).toEqual([["warn", "Data is being optimized"]]);
  });

  it("uses 800 bins when none are chosen", async () => {
    app.archiver.handle(describeArchiver({ metadata: { A: { body: rawMetadata("A") } } }));
    plotPVs().plotPV({ name: "A", optimize: true, diff: false });
    await settle();
    expect(app.archiver.urls()[1]).toBe(dataUrl("optimized_800(A)"));
  });

  it("subtracts the value at the reference time and warns about it", async () => {
    app.control.setRefDiff(new Date("2024-03-10T14:52:10.000Z"));
    app.archiver.handle(describeArchiver(archiveOf("A", 10, 30, 25)));
    plotPVs().plotPV({ name: "A", optimize: false, diff: true });
    await settle();
    expect(plotted()[0].points.map(([, value]) => value)).toEqual([-20, -20, 0, -5, -5]);
    expect(plottedFlags()).toEqual([[false, true]]);
    expect(alerts().map(({ level, title }) => [level, title])).toEqual([["warn", "Data is being differenciated"]]);
  });

  it("falls back to raw data and warns when there is no optimised data", async () => {
    app.archiver.handle(
      describeArchiver({
        metadata: { A: { body: rawMetadata("A") } },
        data: { "optimized_800(A)": { body: [] }, A: { body: rawData("A", points(10)) } },
      })
    );
    plotPVs().plotPV({ name: "A", optimize: true, diff: false });
    await settle();
    expect(app.archiver.urls()).toEqual([metadataUrl("A"), dataUrl("optimized_800(A)"), dataUrl("A")]);
    expect(plottedNames()).toEqual(["A"]);
    expect(plottedFlags()).toEqual([[false, false]]);
    expect(alerts()).toEqual([
      {
        level: "warn",
        title: "Append PV: Fetch data",
        message: `Failed to retrieve optimized data for A using optimize_800 [${WINDOW_START}, ${FIXED_NOW}]`,
      },
    ]);
    expect(pending()).toBe(0);
  });

  it("reports both failures when the raw fallback fails too", async () => {
    app.archiver.handle(
      describeArchiver({
        metadata: { A: { body: rawMetadata("A") } },
        data: { "optimized_800(A)": { body: [{ meta: {}, data: [] }] }, A: { status: 500, body: [] } },
      })
    );
    plotPVs().plotPV({ name: "A", optimize: true, diff: false });
    await settle();
    expect(plotted()).toEqual([]);
    expect(alerts().map(({ level }) => level)).toEqual(["error", "warn"]);
    expect(alerts()[0]).toEqual(failureAlert("A"));
    expect(pending()).toBe(0);
  });

  it.each<[string, ArchiverReply]>([
    ["the archiver answers with an error", { status: 500, body: [] }],
    ["the archiver has no entry for the range", { body: [] }],
    ["the archiver calls it a bad request", { body: "<h1>Bad Request</h1>" }],
  ])("raises an alert and plots nothing when %s", async (_reason, reply) => {
    app.archiver.handle(describeArchiver({ metadata: { A: { body: rawMetadata("A") } }, data: { A: reply } }));
    plotPVs().plotPV({ name: "A", optimize: false, diff: false });
    await settle();
    expect(plotted()).toEqual([]);
    expect(alerts()).toEqual([failureAlert("A")]);
    expect(pending()).toBe(0);
  });

  it("raises a data alert when only the metadata is missing", async () => {
    app.archiver.handle(describeArchiver({ data: { A: { body: rawData("A", points(10)) } } }));
    plotPVs().plotPV({ name: "A", optimize: false, diff: false });
    await settle();
    expect(app.archiver.urls()).toEqual([metadataUrl("A"), metadataUrl("A", FALLBACK_HOST), dataUrl("A")]);
    expect(plotted()).toEqual([]);
    expect(alerts()).toEqual([failureAlert("A")]);
  });

  it("plots the PVs that work when another one fails", async () => {
    app.archiver.handle(describeArchiver(archiveOf("A", 10)));
    plotPVs().plot([
      { name: "missing", optimize: false, diff: false },
      { name: "A", optimize: false, diff: false },
    ]);
    await settle();
    expect(plottedNames()).toEqual(["A"]);
    expect(alerts()).toEqual([failureAlert("missing")]);
    expect(pending()).toBe(0);
  });

  describe("a PV that is already plotted", () => {
    beforeEach(async () => {
      app.archiver.handle(describeArchiver(archiveOf("A", 10, 20)));
      plotPVs().plot([{ name: "A", optimize: false, diff: false }]);
      await settle();
      app.archiver.requests.length = 0;
    });

    it("is neither duplicated nor requested again while the window is covered", async () => {
      plotPVs().plot([{ name: "A", optimize: false, diff: false }]);
      await settle();
      expect(plottedNames()).toEqual(["A"]);
      expect(app.archiver.urls()).toEqual([]);
      expect(alerts()).toEqual([]);
    });

    it("keeps its settings when asked for again as optimised and differentiated", async () => {
      plotPVs().plot([{ name: "A", optimize: true, diff: true }]);
      await settle();
      expect(plottedFlags()).toEqual([[false, false]]);
      expect(app.archiver.urls()).toEqual([]);
    });

    it("requests only the part of the window it does not cover yet", async () => {
      jest.setSystemTime(new Date("2024-03-10T15:02:00.000Z"));
      await app.control.updateStartAndEnd(new Date("2024-03-10T15:02:00.000Z"));
      app.archiver.handle(() => ({ body: rawData("A", [rawPoint("2024-03-10T15:01:00.000Z", 30)]) }));
      plotPVs().plot([{ name: "A", optimize: false, diff: false }]);
      await settle();
      expect(app.archiver.urls()).toEqual([
        `${HOST}/retrieval/data/getData.json?pv=A&from=2024-03-10T15:00:00.000Z&to=2024-03-10T15:02:00.000Z`,
      ]);
      expect(plotted()[0].points).toEqual([
        ["14:52:00", 20],
        ["15:00:00", 20],
        ["15:01:00", 30],
        ["15:02:00", 30],
      ]);
    });
  });

  describe("known bug: asking twice for a PV before it loads leaves an axis that cannot be removed", () => {
    beforeEach(async () => {
      app.archiver.handle(describeArchiver(archiveOf("A", 10)));
      plotPVs().plot([{ name: "A", optimize: false, diff: false }]);
      plotPVs().plot([{ name: "A", optimize: false, diff: false }]);
      await settle();
    });

    it("plots the PV once and raises a misleading data alert", () => {
      expect(plottedNames()).toEqual(["A"]);
      expect(alerts()).toEqual([failureAlert("A")]);
    });

    it("keeps the empty axis after the PV is removed", () => {
      app.control.removeDatasetByName("A");
      expect(plotted()).toEqual([]);
      expect(chart.options.scales.yAxes.map(({ id }) => id)).toEqual(["y-axis-0", "mA"]);
      expect(app.store.getState().chart.dataAxis.map(({ id }) => id)).toEqual(["mA"]);
    });
  });
});

describe("search and plot from the page", () => {
  type TestingLibrary = typeof import("@testing-library/react");
  let ui: TestingLibrary;

  const CHECKED_COLOUR = "background: blue";
  const UNCHECKED_COLOUR = "background: papayawhip";

  const elapse = (milliseconds: number) =>
    ui.act(async () => {
      await jest.advanceTimersByTimeAsync(milliseconds);
    });
  const button = (name: string) => ui.screen.getByRole("button", { name });
  const press = async (name: string) => {
    ui.fireEvent.click(button(name));
    await elapse(0);
  };
  const cells = (pv: string) => Array.from(rowByName(pv).cells).map(({ textContent }) => textContent);
  const rowByName = (pv: string) => {
    const match = Array.from(document.querySelectorAll("tbody tr")).find(
      (candidate) => (candidate as HTMLTableRowElement).cells[4].textContent === pv
    );
    return match as HTMLTableRowElement;
  };
  const checkbox = (pv: string, name: "select" | "optimize" | "diff") =>
    ui.within(rowByName(pv)).getAllByTestId("checkbox")[["select", "optimize", "diff"].indexOf(name)];
  const input = () => ui.screen.getByPlaceholderText("Search ...") as HTMLInputElement;
  const searchFor = async (text: string) => {
    ui.fireEvent.change(input(), { target: { value: text } });
    ui.fireEvent.keyDown(input(), { key: "Enter" });
    await elapse(0);
  };

  beforeEach(() => {
    ui = require("@testing-library/react");
    const { Provider } = require("react-redux") as typeof import("react-redux");
    const Search = require("../components/Search").default as React.FC;
    const SearchResults = require("../components/SearchResults").default as React.FC;
    const contents = (pv: string, extra = {}) => ({ body: rawMetadata(pv, extra) });
    app.archiver.handle(
      describeArchiver({
        matches: { body: ["A", "B", "C"] },
        metadata: { A: contents("A"), B: contents("B", { computedEventRate: "10" }), C: contents("C") },
        data: {
          A: { body: rawData("A", points(1)) },
          B: { body: rawData("B", points(2)) },
          C: { body: rawData("C", points(3)) },
          "optimized_800(A)": { body: rawData("A", points([4, 0, 0, 0, 1])) },
          "optimized_800(B)": { body: rawData("B", points([5, 0, 0, 0, 1])) },
        },
      })
    );
    ui.render(
      <Provider store={app.store}>
        <Search />
        <SearchResults />
      </Provider>
    );
  });

  afterEach(() => {
    ui.cleanup();
  });

  it("searches only when Enter is pressed and keeps the text", async () => {
    ui.fireEvent.change(input(), { target: { value: "SI" } });
    ui.fireEvent.keyDown(input(), { key: "a" });
    await elapse(0);
    expect(app.archiver.urls()).toEqual([]);

    ui.fireEvent.keyDown(input(), { key: "Enter" });
    await elapse(0);
    expect(app.archiver.urls()[0]).toBe(`${HOST}/retrieval/bpl/getMatchingPVs?pv=SI&limit=500`);
    expect(input().value).toBe("SI");
  });

  it("lists each result with its metadata", async () => {
    expect(ui.screen.queryByRole("table")).toBeNull();
    await searchFor("*");
    expect(ui.screen.getAllByRole("columnheader").map(({ textContent }) => textContent)).toEqual([
      "n",
      "Select",
      "Optimize",
      "Diff",
      "Name",
      "EGU",
      "PREC",
      "Hostname",
      "DBRType",
      "Sampling",
      "Appliance",
    ]);
    expect(cells("A")).toEqual(["A", "", "", "", "A", "mA", "3", "ioc-01", "DBR_SCALAR_DOUBLE", "1 Hz", "appliance0"]);
  });

  it("starts with nothing selected and the suggested optimisation checked", async () => {
    await searchFor("*");
    for (const pv of ["A", "B", "C"]) {
      expect(checkbox(pv, "select")).toHaveStyle(UNCHECKED_COLOUR);
      expect(checkbox(pv, "diff")).toHaveStyle(UNCHECKED_COLOUR);
    }
    expect(checkbox("A", "optimize")).toHaveStyle(UNCHECKED_COLOUR);
    expect(checkbox("B", "optimize")).toHaveStyle(CHECKED_COLOUR);
  });

  it("toggles each checkbox of a row on its own", async () => {
    await searchFor("*");
    for (const name of ["select", "optimize", "diff"] as const) {
      ui.fireEvent.click(checkbox("A", name));
      expect(checkbox("A", name)).toHaveStyle(CHECKED_COLOUR);
      expect(checkbox("C", name)).toHaveStyle(UNCHECKED_COLOUR);
      ui.fireEvent.click(checkbox("A", name));
      expect(checkbox("A", name)).toHaveStyle(UNCHECKED_COLOUR);
    }
  });

  it("selects and deselects every result", async () => {
    await searchFor("*");
    await press("Select All");
    ["A", "B", "C"].forEach((pv) => expect(checkbox(pv, "select")).toHaveStyle(CHECKED_COLOUR));
    await press("Deselect All");
    ["A", "B", "C"].forEach((pv) => expect(checkbox(pv, "select")).toHaveStyle(UNCHECKED_COLOUR));
  });

  it("plots only the selected results with their options when Ok is pressed", async () => {
    await searchFor("*");
    ui.fireEvent.click(checkbox("A", "select"));
    ui.fireEvent.click(checkbox("A", "optimize"));
    ui.fireEvent.click(checkbox("C", "select"));
    ui.fireEvent.click(checkbox("C", "diff"));
    app.archiver.requests.length = 0;
    await press("Ok");
    expect(app.archiver.urls().filter((url) => url.includes("getData.json"))).toEqual([
      dataUrl("optimized_800(A)"),
      dataUrl("C"),
    ]);
    expect(plottedNames()).toEqual(["A", "C"]);
    expect(plottedFlags()).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  it("closes the list a quarter of a second after Ok", async () => {
    await searchFor("*");
    await press("Ok");
    await elapse(MODAL_FADE_MS - 1);
    expect(ui.screen.getByRole("table")).toBeInTheDocument();
    await elapse(1);
    expect(ui.screen.queryByRole("table")).toBeNull();
    expect(search().visible).toBe(false);
    expect(plotted()).toEqual([]);
  });

  it("closes the list without plotting when Cancel is pressed", async () => {
    await searchFor("*");
    await press("Select All");
    app.archiver.requests.length = 0;
    await press("Cancel");
    await elapse(MODAL_FADE_MS);
    expect(ui.screen.queryByRole("table")).toBeNull();
    expect(app.archiver.urls()).toEqual([]);
    expect(plotted()).toEqual([]);
  });

  it("forgets the selection when the same search runs again", async () => {
    await searchFor("*");
    await press("Select All");
    await press("Cancel");
    await elapse(MODAL_FADE_MS);
    await searchFor("*");
    expect(checkbox("A", "select")).toHaveStyle(UNCHECKED_COLOUR);
  });

  describe("known bug: pressing Ok twice while the list fades out requests every PV twice", () => {
    it("raises an error alert although the PV is plotted", async () => {
      await searchFor("*");
      ui.fireEvent.click(checkbox("A", "select"));
      ui.fireEvent.click(button("Ok"));
      ui.fireEvent.click(button("Ok"));
      await elapse(0);
      expect(app.archiver.urls().filter((url) => url === dataUrl("A"))).toHaveLength(2);
      expect(plottedNames()).toEqual(["A"]);
      expect(alerts().map(({ level, title }) => [level, title])).toEqual([["error", "Append PV: Fetch data"]]);
    });
  });
});
