import { decompressFromEncodedURIComponent } from "lz-string";
import type { ArchiverReply, ArchiverRequest } from "./support/fakeArchiver";
import { FIXED_NOW, rawData, rawMetadata, rawPoint } from "./support/fixtures";
import { loadApp } from "./support/loadApp";

const PV = "SI:Current";
const OTHER_PV = "SI:Lifetime";
const FIRST_COLOR = "rgba(0, 0, 128, 1.0)";
const SECOND_COLOR = "rgba(60, 180, 75, 1.0)";
const OPTIMIZED_ALERT = {
  level: "warn",
  title: "Data is being optimized",
  message:
    "In order to reduce the data amount retrieved from server, an optimization is used. Each point corresponds to an average calculated over its neighborhood.",
};
const DIFF_ALERT = {
  level: "warn",
  title: "Data is being differenciated",
  message:
    "In order to reduce show the difference of the data from a value in a certain time point, a differentiation is used. Each point corresponds to the real value subtracted the comparison value.",
};

type Sample = [time: string, value: number];

const EVERY_TWO_MINUTES: Sample[] = [
  ["14:42:00", 42],
  ["14:44:00", 44],
  ["14:46:00", 46],
  ["14:48:00", 48],
  ["14:50:00", 50],
  ["14:52:00", 52],
  ["14:54:00", 54],
  ["14:56:00", 56],
  ["14:58:00", 58],
];

const HUNDRED_HIGHER = EVERY_TWO_MINUTES.map(([time, value]): Sample => [time, value + 100]);

const today = (time: string) => new Date(`2024-03-10T${time}Z`);

function answerLikeTheArchiver(samples: Sample[], url: string): ArchiverReply {
  const query = new URL(url).searchParams;
  const requested = query.get("pv");
  if (url.includes("getMetadata")) {
    return { body: rawMetadata(requested) };
  }
  const optimized = /^optimized_\d+\((.*)\)$/.exec(requested);
  const from = new Date(query.get("from"));
  const to = new Date(query.get("to"));
  const upToTheEnd = samples.filter(([time]) => today(time) <= to);
  const heldAtTheStart = upToTheEnd.filter(([time]) => today(time) <= from).slice(-1);
  const insideTheRange = upToTheEnd.filter(([time]) => today(time) > from);
  const points = [...heldAtTheStart, ...insideTheRange].map(([time, value]) =>
    rawPoint(today(time).toISOString(), optimized ? [value + 0.5, 0, value, value + 1, 2] : value)
  );
  return { body: rawData(optimized ? optimized[1] : requested, points) };
}

async function settle() {
  for (let round = 0; round < 8; round++) {
    await jest.advanceTimersByTimeAsync(0);
  }
}

async function openViewer(samples: Sample[] = EVERY_TWO_MINUTES) {
  const app = loadApp();
  const chart = app.mountChart();
  const { archiver, control, store } = app;
  const answerAll = () => archiver.handle(({ url }) => answerLikeTheArchiver(samples, url));
  answerAll();
  await control.updateStartAndEnd(FIXED_NOW);
  await control.updateRef(FIXED_NOW);
  control.updateTimeAxis();

  const pointsOf = (name: string) => {
    const dataset = chart.data.datasets.find(({ label }) => label === name);
    return (dataset.data as unknown as { x: Date; y: number }[]).map(
      ({ x, y }) => `${x.toISOString().slice(11, 19)}=${y}`
    );
  };
  const plot = async (name: string, options: { optimize?: boolean; diff?: boolean; bins?: number } = {}) => {
    require("../use-cases/PlotPVs").default.plotPV({ name, optimize: false, diff: false, ...options });
    await settle();
  };
  const dataRequests = () =>
    archiver
      .urls()
      .filter((url) => url.includes("getData.json"))
      .map((url) => {
        const query = new URL(url).searchParams;
        return `${query.get("pv")} ${query.get("from").slice(11, 19)} ${query.get("to").slice(11, 19)}`;
      });
  const holdAnswers = () => {
    const releases: (() => void)[] = [];
    archiver.handle(
      ({ url }: ArchiverRequest) =>
        new Promise<ArchiverReply>((resolve) => {
          releases.push(() => resolve(answerLikeTheArchiver(samples, url)));
        })
    );
    return releases;
  };
  const alerts = () => store.getState().status.entries.map(({ level, title, message }) => ({ level, title, message }));
  const pending = () => store.getState().requests.pending;
  const plotted = () => ({
    chart: chart.data.datasets.map(({ label }) => label),
    store: store.getState().chart.datasets.map(({ label }) => label),
  });
  const chartController = require("../controllers/Chart").default as typeof import("../controllers/Chart").default;

  return {
    ...app,
    chart,
    chartController,
    answerAll,
    pointsOf,
    plot,
    dataRequests,
    holdAnswers,
    alerts,
    pending,
    plotted,
  };
}

const withoutRepeats = (points: string[]) => Array.from(new Set(points));

const sharedAddress = () =>
  decompressFromEncodedURIComponent(new URLSearchParams(window.location.search).get("pvConfig"));

const timespan = (from: string, to: string, ref = "15:00:00") =>
  [`from=${from}`, `to=${to}`, `ref=${ref}`]
    .map((parameter) => parameter.replace("=", "=2024-03-10T").replace(/:/g, "%3A").concat(".000Z"))
    .join("&");

jest.setTimeout(30000);

beforeEach(() => {
  jest.useFakeTimers({ now: FIXED_NOW });
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe("plotting a PV", () => {
  it("draws the samples and extends the last value to the end of the range", async () => {
    const { chart, plot, pointsOf, plotted } = await openViewer();
    await plot(PV);
    expect(pointsOf(PV)).toEqual([
      "14:50:00=50",
      "14:52:00=52",
      "14:54:00=54",
      "14:56:00=56",
      "14:58:00=58",
      "15:00:00=58",
    ]);
    expect(plotted()).toEqual({ chart: [PV], store: [PV] });
    expect(chart.data.datasets[0]).toMatchObject({
      label: PV,
      xAxisID: "x-axis-0",
      yAxisID: "mA",
      backgroundColor: FIRST_COLOR,
      borderColor: FIRST_COLOR,
      borderWidth: 1.5,
      fill: false,
      pointRadius: 0,
      showLine: true,
      steppedLine: true,
    });
  });

  it("extends the first value back to the start of the range", async () => {
    const { plot, pointsOf } = await openViewer([
      ["14:53:00", 3],
      ["14:57:00", 7],
    ]);
    await plot(PV);
    expect(pointsOf(PV)).toEqual(["14:50:00=3", "14:53:00=3", "14:57:00=7", "15:00:00=7"]);
  });

  it("keeps the sample from before the start that the archiver sends", async () => {
    const { plot, pointsOf } = await openViewer([
      ["14:30:00", 1],
      ["14:55:00", 5],
    ]);
    await plot(PV);
    expect(pointsOf(PV)).toEqual(["14:30:00=1", "14:55:00=5", "15:00:00=5"]);
  });

  it("copies the severity and status of the neighbouring sample to the added points", async () => {
    const { archiver, chart, plot } = await openViewer();
    archiver.handle(({ url }) =>
      url.includes("getMetadata")
        ? { body: rawMetadata(PV) }
        : {
            body: rawData(PV, [
              rawPoint("2024-03-10T14:52:00Z", 1, { severity: 1, status: 4 }),
              rawPoint("2024-03-10T14:55:00Z", 2, { severity: 2, status: 3 }),
            ]),
          }
    );
    await plot(PV);
    expect(chart.data.datasets[0].data).toEqual([
      { x: today("14:50:00"), y: 1, severity: 1, status: 4 },
      { x: today("14:52:00"), y: 1, severity: 1, status: 4 },
      { x: today("14:55:00"), y: 2, severity: 2, status: 3 },
      { x: today("15:00:00"), y: 2, severity: 2, status: 3 },
    ]);
  });

  it("stores the settings of the PV", async () => {
    const { control, store, plot } = await openViewer();
    await plot(PV, { optimize: true, bins: 300 });
    const settings = {
      label: PV,
      yAxisID: "mA",
      backgroundColor: FIRST_COLOR,
      borderColor: FIRST_COLOR,
      visible: true,
      pv: {
        precision: 3,
        diff: false,
        optimized: true,
        bins: 300,
        desc: "",
        egu: "mA",
        metadata: {
          pvName: PV,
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
        },
      },
    };
    expect(store.getState().chart.datasets).toEqual([settings]);
    expect(control.getDatasets()[0].metadata).toEqual(settings);
    expect(control.getDatasets()[0].data).toHaveLength(6);
  });

  it("uses 800 bins when the requested number is not positive", async () => {
    const { store, plot } = await openViewer();
    await plot(PV, { bins: -1 });
    expect(store.getState().chart.datasets[0].pv.bins).toBe(800);
  });

  it("finds a plotted PV by its plain or percent encoded name", async () => {
    const { control, plot } = await openViewer();
    await plot(OTHER_PV);
    await plot(PV);
    expect(control.getPlotIndex(PV)).toBe(1);
    expect(control.getPlotIndex("SI%3ACurrent")).toBe(1);
    expect(control.getPlotIndex("SI:Unknown")).toBeNull();
  });

  it("does not add or request a PV twice when the range did not change", async () => {
    const { plot, plotted, dataRequests } = await openViewer();
    await plot(PV);
    await plot(PV);
    expect(plotted()).toEqual({ chart: [PV], store: [PV] });
    expect(dataRequests()).toEqual([`${PV} 14:50:00 15:00:00`]);
  });

  it("draws an empty line without an alert when the archiver has no samples", async () => {
    const { plot, pointsOf, plotted, alerts } = await openViewer([]);
    await plot(PV);
    expect(plotted()).toEqual({ chart: [PV], store: [PV] });
    expect(pointsOf(PV)).toEqual([]);
    expect(alerts()).toEqual([]);
  });

  it("falls back to raw data when the optimized answer is empty", async () => {
    const { archiver, store, plot, pointsOf, dataRequests, alerts } = await openViewer();
    archiver.handle(({ url }) =>
      url.includes("optimized_") ? { body: rawData(PV, []) } : answerLikeTheArchiver([["14:55:00", 5]], url)
    );
    await plot(PV, { optimize: true });
    expect(dataRequests()).toEqual([`optimized_800(${PV}) 14:50:00 15:00:00`, `${PV} 14:50:00 15:00:00`]);
    expect(pointsOf(PV)).toEqual(["14:50:00=5", "14:55:00=5", "15:00:00=5"]);
    expect(store.getState().chart.datasets[0].pv.optimized).toBe(false);
    expect(alerts()).toEqual([
      {
        level: "warn",
        title: "Append PV: Fetch data",
        message: `Failed to retrieve optimized data for ${PV} using optimize_800 [${today("14:50:00")}, ${FIXED_NOW}]`,
      },
    ]);
  });

  it.each([
    ["an error status", { status: 500, body: [] as unknown[] }],
    ["an answer without any PV", { body: [] as unknown[] }],
    ["a bad request page", { body: "<html>Bad Request</html>" }],
  ])("raises an alert and plots nothing after %s", async (_text, reply) => {
    const { archiver, plot, plotted, alerts, pending } = await openViewer();
    archiver.handle(({ url }) => (url.includes("getMetadata") ? { body: rawMetadata(PV) } : reply));
    await plot(PV);
    expect(plotted()).toEqual({ chart: [], store: [] });
    expect(alerts()).toEqual([
      {
        level: "error",
        title: "Append PV: Fetch data",
        message: `Failed to retrieve data for ${PV} [${today("14:50:00")}, ${FIXED_NOW}]`,
      },
    ]);
    expect(pending()).toBe(0);
  });
});

describe("known bug: plotting a PV again while it loads raises a failure and moves it to another color", () => {
  it("reports that the data failed although it is on the chart", async () => {
    const { chart, control, plot, plotted, alerts } = await openViewer();
    const firstAttempt = plot(PV);
    const secondAttempt = plot(PV);
    await firstAttempt;
    await secondAttempt;
    expect(plotted()).toEqual({ chart: [PV], store: [PV] });
    expect(alerts()).toEqual([
      {
        level: "error",
        title: "Append PV: Fetch data",
        message: `Failed to retrieve data for ${PV} [${today("14:50:00")}, ${FIXED_NOW}]`,
      },
    ]);
    expect(chart.data.datasets[0].backgroundColor).toBe(FIRST_COLOR);
    expect(control.getDatasets()[0].metadata.backgroundColor).toBe(SECOND_COLOR);
  });
});

describe("hiding and removing a PV", () => {
  it("hides the line, keeps its data and shows it again", async () => {
    const { chart, chartController, store, plot, pointsOf } = await openViewer();
    await plot(PV);
    await plot(OTHER_PV);
    const visible = () => ({
      chart: [chart.isDatasetVisible(0), chart.isDatasetVisible(1)],
      store: store.getState().chart.datasets.map((dataset) => dataset.visible),
    });
    chartController.hideDataset(OTHER_PV);
    expect(visible()).toEqual({ chart: [true, false], store: [true, false] });
    expect(pointsOf(OTHER_PV)).toHaveLength(6);
    chartController.hideDataset(OTHER_PV);
    expect(visible()).toEqual({ chart: [true, true], store: [true, true] });
  });

  it("hides a line by its position", async () => {
    const { chart, control, plot } = await openViewer();
    await plot(PV);
    control.hideDatasetByIndex(0);
    expect(chart.isDatasetVisible(0)).toBe(false);
  });

  it("ignores a request to hide an unknown PV", async () => {
    const { chart, control, plot } = await openViewer();
    await plot(PV);
    control.hideDataset("SI:Unknown");
    expect(chart.isDatasetVisible(0)).toBe(true);
  });

  it("removes only the named PV from the chart, the store and the address", async () => {
    const { chartController, plot, plotted } = await openViewer();
    await plot(PV);
    await plot(OTHER_PV);
    await chartController.removeDataset(PV);
    expect(plotted()).toEqual({ chart: [OTHER_PV], store: [OTHER_PV] });
    expect(sharedAddress()).toBe(
      `pv=${encodeURIComponent(OTHER_PV)}__${SECOND_COLOR}&${timespan("14:50:00", "15:00:00")}`
    );
  });
});

describe("known bug: removing a hidden PV that shares its axis breaks the chart", () => {
  it("drops the shared axis, fails and leaves the PV in the store", async () => {
    const { chart, control, plot, plotted } = await openViewer();
    await plot(PV);
    await plot(OTHER_PV);
    control.hideDataset(PV);
    expect(() => control.removeDatasetByName(PV)).toThrow(TypeError);
    expect(plotted()).toEqual({ chart: [OTHER_PV], store: [PV, OTHER_PV] });
    expect(chart.options.scales.yAxes.map(({ id }) => id)).toEqual(["y-axis-0"]);
    expect(() => control.removeDatasetByName(OTHER_PV)).toThrow("Impossible to remove yAxis mA, axis does not exists");
  });
});

describe("optimizing a PV", () => {
  it("requests averages, shows them and updates the address", async () => {
    const { chartController, store, plot, pointsOf, dataRequests } = await openViewer();
    await plot(PV);
    await chartController.setDatasetOptimized(PV, true);
    await settle();
    expect(dataRequests()).toEqual([`${PV} 14:50:00 15:00:00`, `optimized_800(${PV}) 14:50:00 15:00:00`]);
    expect(pointsOf(PV)).toEqual([
      "14:50:00=50.5",
      "14:52:00=52.5",
      "14:54:00=54.5",
      "14:56:00=56.5",
      "14:58:00=58.5",
      "15:00:00=58.5",
    ]);
    expect(store.getState().chart.datasets[0].pv.optimized).toBe(true);
    expect(sharedAddress()).toBe(
      `pv=optimized_800(${encodeURIComponent(PV)})__${FIRST_COLOR}&${timespan("14:50:00", "15:00:00")}`
    );
  });

  it("returns to raw data when it is switched off", async () => {
    const { chartController, store, plot, pointsOf } = await openViewer();
    await plot(PV, { optimize: true });
    await chartController.setDatasetOptimized(PV, false);
    await settle();
    expect(pointsOf(PV)[0]).toBe("14:50:00=50");
    expect(store.getState().chart.datasets[0].pv.optimized).toBe(false);
  });

  it("switches itself off and requests raw data when the averages are empty", async () => {
    const { archiver, chartController, store, plot, pointsOf, dataRequests, pending } = await openViewer();
    await plot(PV);
    archiver.handle(({ url }) =>
      url.includes("optimized_") ? { body: rawData(PV, []) } : answerLikeTheArchiver([["14:55:00", 5]], url)
    );
    await chartController.setDatasetOptimized(PV, true);
    await settle();
    expect(dataRequests().slice(1)).toEqual([`optimized_800(${PV}) 14:50:00 15:00:00`, `${PV} 14:50:00 15:00:00`]);
    expect(pointsOf(PV)).toEqual(["14:50:00=5", "14:55:00=5", "15:00:00=5"]);
    expect(store.getState().chart.datasets[0].pv.optimized).toBe(false);
    expect(pending()).toBe(0);
  });

  it("changes only the chosen PV", async () => {
    const { chartController, store, plot, dataRequests } = await openViewer();
    await plot(PV);
    await plot(OTHER_PV);
    await chartController.setDatasetOptimized(OTHER_PV, true);
    await settle();
    expect(store.getState().chart.datasets.map(({ pv }) => pv.optimized)).toEqual([false, true]);
    expect(dataRequests()).toHaveLength(3);
  });

  it("estimates 800 bins only when a PV that is not an enum would send more than 800 samples", async () => {
    const { control } = await openViewer();
    const estimate = (DBRType: "DBR_SCALAR_DOUBLE" | "DBR_SCALAR_ENUM", computedEventRate: number) =>
      control.shouldOptimizeRequest({ DBRType, computedEventRate } as Parameters<
        typeof control.shouldOptimizeRequest
      >[0]);
    expect(estimate("DBR_SCALAR_DOUBLE", 800 / 600)).toBe(-1);
    expect(estimate("DBR_SCALAR_DOUBLE", 1.4)).toBe(800);
    expect(estimate("DBR_SCALAR_ENUM", 100)).toBe(-1);
  });
});

describe("known bug (issue 16): changing the window optimizes every PV", () => {
  it.each(["DBR_SCALAR_DOUBLE", "DBR_SCALAR_ENUM"])("optimizes a slow %s in a 30 second window", async (DBRType) => {
    const { archiver, handlers, store, plot, dataRequests, alerts } = await openViewer();
    archiver.handle(({ url }) =>
      url.includes("getMetadata")
        ? { body: rawMetadata(PV, { DBRType, computedEventRate: "0.0001" }) }
        : answerLikeTheArchiver(EVERY_TWO_MINUTES, url)
    );
    await plot(PV);
    handlers.updateTimeWindow(19);
    await settle();
    expect(dataRequests().slice(-1)).toEqual([`optimized_800(${PV}) 14:59:30 15:00:00`]);
    expect(store.getState().chart.datasets[0].pv.optimized).toBe(true);
    expect(alerts()).toEqual([OPTIMIZED_ALERT]);
  });
});

describe("showing a PV as a difference", () => {
  it("subtracts the value closest to the comparison time and updates the address", async () => {
    const { control, chartController, store, plot, pointsOf } = await openViewer();
    await plot(PV);
    control.setRefDiff(today("14:53:30"));
    await chartController.setDatasetDiff(PV, true);
    await settle();
    expect(pointsOf(PV)).toEqual([
      "14:50:00=-4",
      "14:52:00=-2",
      "14:54:00=0",
      "14:56:00=2",
      "14:58:00=4",
      "15:00:00=4",
    ]);
    expect(store.getState().chart.datasets[0].pv.diff).toBe(true);
    expect(sharedAddress()).toBe(
      `pv=${encodeURIComponent(PV)}_diff__${FIRST_COLOR}&${timespan("14:50:00", "15:00:00", "14:53:30")}`
    );
  });

  it("returns to the real values when it is switched off", async () => {
    const { chartController, store, plot, pointsOf } = await openViewer();
    await plot(PV, { diff: true });
    expect(pointsOf(PV)[0]).toBe("14:50:00=-8");
    await chartController.setDatasetDiff(PV, false);
    await settle();
    expect(pointsOf(PV)[0]).toBe("14:50:00=50");
    expect(store.getState().chart.datasets[0].pv.diff).toBe(false);
  });

  it("compares again when the comparison time changes", async () => {
    const { handlers, plot, pointsOf } = await openViewer();
    await plot(PV, { diff: true });
    await handlers.onChangeSelectedTime(today("14:50:00"));
    await settle();
    expect(pointsOf(PV)[0]).toBe("14:50:00=0");
  });

  it("warns each time the plots are refreshed", async () => {
    const { control, plot, alerts } = await openViewer();
    await plot(PV, { diff: true });
    await control.updateAllPlots(true);
    expect(alerts()).toEqual([DIFF_ALERT, DIFF_ALERT]);
  });

  it("stays a difference when the window changes", async () => {
    const { handlers, store, plot, pointsOf } = await openViewer();
    await plot(PV, { diff: true });
    handlers.updateTimeWindow(17);
    await settle();
    expect(store.getState().chart.datasets[0].pv.diff).toBe(true);
    expect(pointsOf(PV)).toEqual(["14:54:00=-4", "14:56:00=-2", "14:58:00=0", "15:00:00=0"]);
  });
});

describe("moving the range without a reset", () => {
  it("requests only the missing end and drops the samples from before the start", async () => {
    const { control, plot, pointsOf, dataRequests } = await openViewer([...EVERY_TWO_MINUTES, ["15:03:00", 63]]);
    await plot(PV);
    jest.setSystemTime(today("15:04:00"));
    await control.updateStartAndEnd(today("15:04:00"));
    await control.updateAllPlots(false);
    expect(dataRequests()).toEqual([`${PV} 14:50:00 15:00:00`, `${PV} 15:00:00 15:04:00`]);
    expect(pointsOf(PV)).toEqual([
      "14:54:00=54",
      "14:56:00=56",
      "14:58:00=58",
      "15:00:00=58",
      "15:03:00=63",
      "15:04:00=63",
    ]);
  });

  it("does not repeat a sample taken exactly at the old end", async () => {
    const { control, plot, pointsOf, dataRequests } = await openViewer([
      ["14:55:00", 55],
      ["15:00:00", 60],
      ["15:01:00", 61],
    ]);
    await plot(PV);
    control.setEnd(today("15:02:00"));
    await control.updateAllPlots(false);
    expect(dataRequests().slice(1)).toEqual([`${PV} 15:00:00 15:02:00`]);
    expect(pointsOf(PV)).toEqual(["14:50:00=55", "14:55:00=55", "15:00:00=60", "15:01:00=61", "15:02:00=61"]);
  });

  it("requests nothing and drops the samples outside a range that shrinks", async () => {
    const { control, plot, pointsOf, dataRequests } = await openViewer();
    await plot(PV);
    control.setStart(today("14:52:00"));
    control.setEnd(today("14:56:00"));
    await control.updateAllPlots(false);
    expect(dataRequests()).toHaveLength(1);
    expect(pointsOf(PV)).toEqual(["14:52:00=52", "14:54:00=54", "14:56:00=56"]);
  });

  it("requests only the missing start when the start moves back", async () => {
    const { control, plot, pointsOf, dataRequests } = await openViewer([
      ["14:41:00", 41],
      ["14:47:00", 47],
      ["14:55:00", 55],
    ]);
    control.setStart(today("14:48:00"));
    await plot(PV);
    expect(pointsOf(PV)).toEqual(["14:47:00=47", "14:55:00=55", "15:00:00=55"]);
    control.setStart(today("14:45:00"));
    await control.updateAllPlots(false);
    expect(dataRequests()).toEqual([`${PV} 14:48:00 15:00:00`, `${PV} 14:45:00 14:47:00`]);
    expect(withoutRepeats(pointsOf(PV))).toEqual(["14:41:00=41", "14:47:00=47", "14:55:00=55", "15:00:00=55"]);
  });

  it("does not repeat the first sample when the missing start has no older one", async () => {
    const { control, plot, pointsOf, dataRequests } = await openViewer([
      ["14:50:00", 50],
      ["14:55:00", 55],
    ]);
    await plot(PV);
    control.setStart(today("14:45:00"));
    await control.updateAllPlots(false);
    expect(dataRequests().slice(1)).toEqual([`${PV} 14:45:00 14:50:00`]);
    expect(pointsOf(PV)).toEqual(["14:45:00=50", "14:50:00=50", "14:55:00=55", "15:00:00=55"]);
  });

  it("requests both ends when the range grows on both sides", async () => {
    const { control, plot, pointsOf, dataRequests } = await openViewer();
    control.setStart(today("14:52:00"));
    control.setEnd(today("14:55:00"));
    await plot(PV);
    expect(pointsOf(PV)).toEqual(["14:52:00=52", "14:54:00=54", "14:55:00=54"]);
    control.setStart(today("14:49:00"));
    control.setEnd(FIXED_NOW);
    await control.updateAllPlots(false);
    expect(dataRequests().slice(1)).toEqual([`${PV} 14:49:00 14:52:00`, `${PV} 14:55:00 15:00:00`]);
    expect(pointsOf(PV).slice(-4)).toEqual(["14:55:00=54", "14:56:00=56", "14:58:00=58", "15:00:00=58"]);
    expect(pointsOf(PV).slice(0, 2)).toEqual(["14:48:00=48", "14:50:00=50"]);
  });

  it("requests the whole range for an optimized PV", async () => {
    const { control, plot, dataRequests } = await openViewer();
    await plot(PV, { optimize: true });
    await control.updateStartAndEnd(today("14:58:00"));
    await control.updateAllPlots(false);
    expect(dataRequests().slice(1)).toEqual([`optimized_800(${PV}) 14:48:00 14:58:00`]);
  });

  it("requests the whole range for any PV after a reset", async () => {
    const { control, plot, pointsOf, dataRequests } = await openViewer();
    await plot(PV);
    await control.updateStartAndEnd(today("14:54:00"));
    await control.updateAllPlots(true);
    expect(dataRequests().slice(1)).toEqual([`${PV} 14:44:00 14:54:00`]);
    expect(pointsOf(PV)).toEqual([
      "14:44:00=44",
      "14:46:00=46",
      "14:48:00=48",
      "14:50:00=50",
      "14:52:00=52",
      "14:54:00=54",
    ]);
  });
});

describe("known bug: moving the range back without a reset keeps samples after the end", () => {
  it("leaves the old end and a repeated sample at the joint", async () => {
    const { control, plot, pointsOf } = await openViewer();
    await plot(PV);
    await control.updateStartAndEnd(today("14:55:00"));
    await control.updateAllPlots(false);
    expect(control.getEnd()).toEqual(today("14:55:00"));
    expect(pointsOf(PV)).toEqual([
      "14:44:00=44",
      "14:46:00=46",
      "14:48:00=48",
      "14:50:00=50",
      "14:50:00=50",
      "14:52:00=52",
      "14:54:00=54",
      "14:56:00=56",
      "14:58:00=58",
      "15:00:00=58",
    ]);
  });
});

describe("known bug: trimming replaces the value held at the start with the next sample", () => {
  it("shows 54 from 14:53 although the PV held 52 until 14:54", async () => {
    const { control, plot, pointsOf } = await openViewer();
    await plot(PV);
    control.setStart(today("14:53:00"));
    await control.updateAllPlots(false);
    expect(pointsOf(PV).slice(0, 2)).toEqual(["14:53:00=54", "14:54:00=54"]);
  });
});

describe("known bug: points added at the edges pile up as samples during auto update", () => {
  it("adds one invented sample on every pass", async () => {
    const { handlers, plot, pointsOf } = await openViewer();
    await plot(PV);
    handlers.autoUpdateHandler();
    await jest.advanceTimersByTimeAsync(15000);
    expect(pointsOf(PV).slice(-5)).toEqual(["14:58:00=58", "15:00:00=58", "15:00:05=58", "15:00:10=58", "15:00:15=58"]);
  });
});

describe("known bug: extending a difference adds real values to it", () => {
  it("mixes differences and real values after the PV is plotted again with an earlier start", async () => {
    const { control, plot, pointsOf } = await openViewer();
    await plot(PV, { diff: true });
    control.setStart(today("14:47:00"));
    await plot(PV, { diff: true });
    expect(pointsOf(PV).slice(0, 5)).toEqual([
      "14:46:00=46",
      "14:48:00=48",
      "14:50:00=50",
      "14:50:00=-8",
      "14:52:00=-6",
    ]);
  });
});

describe("late answers", () => {
  it("keeps the answer to the latest request when an older one arrives after it", async () => {
    const { control, handlers, plot, holdAnswers, pointsOf, alerts, pending } = await openViewer();
    await plot(PV);
    const releases = holdAnswers();
    handlers.onChangeDateHandler(today("14:52:00"));
    await jest.advanceTimersByTimeAsync(10);
    handlers.onChangeDateHandler(today("14:54:00"));
    await jest.advanceTimersByTimeAsync(10);
    expect(releases).toHaveLength(2);
    expect(pending()).toBe(2);
    releases[1]();
    await settle();
    const latest = ["14:44:00=44", "14:46:00=46", "14:48:00=48", "14:50:00=50", "14:52:00=52", "14:54:00=54"];
    expect(pointsOf(PV)).toEqual(latest);
    releases[0]();
    await settle();
    expect(control.getEnd()).toEqual(today("14:54:00"));
    expect(pointsOf(PV)).toEqual(latest);
    expect(alerts()).toEqual([]);
    expect(pending()).toBe(0);
  });

  it("ignores an older answer that arrives first and waits for the latest", async () => {
    const { handlers, plot, holdAnswers, pointsOf } = await openViewer();
    await plot(PV);
    const releases = holdAnswers();
    handlers.onChangeDateHandler(today("14:52:00"));
    await jest.advanceTimersByTimeAsync(10);
    handlers.onChangeDateHandler(today("14:54:00"));
    await jest.advanceTimersByTimeAsync(10);
    releases[0]();
    await settle();
    expect(pointsOf(PV)).toEqual([]);
    releases[1]();
    await settle();
    expect(pointsOf(PV).slice(-1)).toEqual(["14:54:00=54"]);
  });

  it("does not mix up the requests of different PVs", async () => {
    const { archiver, control, plot, pointsOf } = await openViewer();
    await plot(PV);
    await plot(OTHER_PV);
    const releases: (() => void)[] = [];
    archiver.handle(
      ({ url }) =>
        new Promise<ArchiverReply>((resolve) => {
          const samples = url.includes(OTHER_PV) ? HUNDRED_HIGHER : EVERY_TWO_MINUTES;
          releases.push(() => resolve(answerLikeTheArchiver(samples, url)));
        })
    );
    control.updateAllPlots(true);
    await settle();
    releases[1]();
    releases[0]();
    await settle();
    expect(pointsOf(PV)).toEqual([
      "14:50:00=50",
      "14:52:00=52",
      "14:54:00=54",
      "14:56:00=56",
      "14:58:00=58",
      "15:00:00=58",
    ]);
    expect(pointsOf(OTHER_PV)).toEqual([
      "14:50:00=150",
      "14:52:00=152",
      "14:54:00=154",
      "14:56:00=156",
      "14:58:00=158",
      "15:00:00=158",
    ]);
  });
});

describe("known bug: two requests in the same millisecond keep the older answer", () => {
  it("shows five minutes of data in a one minute window", async () => {
    const { control, handlers, plot, pointsOf } = await openViewer();
    await plot(PV);
    handlers.updateTimeWindow(17);
    handlers.updateTimeWindow(18);
    await settle();
    expect(control.getStart()).toEqual(today("14:59:00"));
    expect(pointsOf(PV)).toEqual(["14:54:00=54.5", "14:56:00=56.5", "14:58:00=58.5", "15:00:00=58.5"]);
  });
});

describe("failed refreshes", () => {
  it("raises an alert and leaves the line empty when a full refresh fails", async () => {
    const { archiver, control, plot, pointsOf, alerts, pending } = await openViewer();
    await plot(PV);
    archiver.handle(() => ({ status: 500, body: [] }));
    await control.updateAllPlots(true);
    expect(pointsOf(PV)).toEqual([]);
    expect(alerts()).toEqual([
      {
        level: "error",
        title: "Archiver data acquisition",
        message: `Failed to fetch ${PV} data, error Error: Request failed with status code 500`,
      },
    ]);
    expect(pending()).toBe(0);
  });

  it("refreshes the other PVs when one fails", async () => {
    const { archiver, control, plot, pointsOf } = await openViewer();
    await plot(PV);
    await plot(OTHER_PV);
    archiver.handle(({ url }) =>
      url.includes(PV) ? { status: 500, body: [] } : answerLikeTheArchiver(EVERY_TWO_MINUTES, url)
    );
    await control.updateAllPlots(true);
    expect(pointsOf(PV)).toEqual([]);
    expect(pointsOf(OTHER_PV)).toHaveLength(6);
  });

  it("loads the data again on the next refresh", async () => {
    const { archiver, control, answerAll, plot, pointsOf } = await openViewer();
    await plot(PV);
    archiver.handle(() => ({ status: 500, body: [] }));
    await control.updateAllPlots(true);
    answerAll();
    await control.updateAllPlots(false);
    expect(pointsOf(PV)).toHaveLength(6);
  });

  it("leaves the line empty without an alert when the new range has no samples", async () => {
    const { archiver, control, plot, pointsOf, alerts } = await openViewer();
    await plot(PV);
    archiver.handle(() => ({ body: rawData(PV, []) }));
    await control.updateAllPlots(true);
    expect(pointsOf(PV)).toEqual([]);
    expect(alerts()).toEqual([]);
  });

  it("extends the last value when the missing end has no samples", async () => {
    const { archiver, control, plot, pointsOf } = await openViewer();
    await plot(PV);
    archiver.handle(() => ({ body: rawData(PV, []) }));
    jest.setSystemTime(today("15:01:00"));
    await control.updateStartAndEnd(today("15:01:00"));
    await control.updateAllPlots(false);
    expect(pointsOf(PV).slice(-2)).toEqual(["15:00:00=58", "15:01:00=58"]);
  });
});

describe("known bug: a failure while extending the range is silent", () => {
  it("leaves the new end of the range without data and raises no alert", async () => {
    const { archiver, control, plot, pointsOf, alerts, pending } = await openViewer();
    await plot(PV);
    archiver.handle(() => ({ status: 500, body: [] }));
    jest.setSystemTime(today("15:01:00"));
    await control.updateStartAndEnd(today("15:01:00"));
    await control.updateAllPlots(false);
    expect(pointsOf(PV)).toEqual(["14:52:00=52", "14:54:00=54", "14:56:00=56", "14:58:00=58", "15:00:00=58"]);
    expect(alerts()).toEqual([]);
    expect(pending()).toBe(0);
  });
});

describe("pending requests", () => {
  it("counts one request per PV and returns to zero as they finish", async () => {
    const { control, plot, holdAnswers, pending } = await openViewer();
    await plot(PV);
    await plot(OTHER_PV);
    expect(pending()).toBe(0);
    const releases = holdAnswers();
    control.updateAllPlots(true);
    await settle();
    expect(pending()).toBe(2);
    releases[0]();
    await settle();
    expect(pending()).toBe(1);
    releases[1]();
    await settle();
    expect(pending()).toBe(0);
  });
});

describe("shared address", () => {
  it("lists the PVs with their colors, the range and the comparison time", async () => {
    const { plot } = await openViewer();
    await plot(PV);
    await plot(OTHER_PV, { optimize: true, bins: 300, diff: true });
    expect(window.location.pathname).toBe("/");
    expect(sharedAddress()).toBe(
      `pv=${encodeURIComponent(PV)}__${FIRST_COLOR}&` +
        `pv=optimized_300(${encodeURIComponent(OTHER_PV)})_diff__${SECOND_COLOR}&` +
        timespan("14:50:00", "15:00:00")
    );
  });

  it("follows the range", async () => {
    const { handlers, plot } = await openViewer();
    await plot(PV);
    await handlers.backTimeWindow();
    await settle();
    expect(sharedAddress()).toBe(`pv=${encodeURIComponent(PV)}__${FIRST_COLOR}&${timespan("14:40:00", "14:50:00")}`);
  });

  it("follows the comparison time", async () => {
    const { handlers } = await openViewer();
    await handlers.onChangeSelectedTime(today("14:52:00"));
    await settle();
    expect(sharedAddress()).toBe(timespan("14:50:00", "15:00:00", "14:52:00"));
  });

  it("is updated on every auto update", async () => {
    const { handlers } = await openViewer();
    handlers.autoUpdateHandler();
    await jest.advanceTimersByTimeAsync(5000);
    expect(sharedAddress()).toBe(timespan("14:50:05", "15:00:05"));
  });
});
