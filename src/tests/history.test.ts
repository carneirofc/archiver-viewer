import { StackActionEnum } from "../entities/Chart/StackAction/constants";
import { FIXED_NOW, rawData, rawMetadata, rawPoint } from "./support/fixtures";
import { loadApp } from "./support/loadApp";

const PV = "SI:Current";
const OTHER_PV = "SI:Lifetime";
const MINUTE = 60 * 1000;

const today = (time: string) => new Date(`2024-03-10T${time}Z`);

async function settle() {
  for (let round = 0; round < 8; round++) {
    await jest.advanceTimersByTimeAsync(0);
  }
}

async function openViewer() {
  const app = loadApp();
  const chart = app.mountChart();
  const { archiver, control, handlers, store } = app;
  archiver.handle(({ url }) => {
    const query = new URL(url).searchParams;
    const pv = query.get("pv");
    return url.includes("getMetadata")
      ? { body: rawMetadata(pv) }
      : { body: rawData(pv, [rawPoint(query.get("from"), 1), rawPoint(query.get("to"), 2)]) };
  });
  await control.updateStartAndEnd(FIXED_NOW);
  await control.updateRef(FIXED_NOW);
  control.updateTimeAxis();

  const plot = async (name: string, options: { optimize?: boolean; diff?: boolean } = {}) => {
    require("../use-cases/PlotPVs").default.plotPV({ name, optimize: false, diff: false, ...options });
    await settle();
  };
  const undo = async () => {
    await handlers.undoHandler();
    await settle();
  };
  const redo = async () => {
    await handlers.redoHandler();
    await settle();
  };
  const chooseWindow = async (id: number) => {
    handlers.updateTimeWindow(id);
    await settle();
  };
  const range = () =>
    [control.getStart(), control.getEnd()].map((date) => date.toISOString().slice(11, 19)).join(" to ");
  const plotted = () => chart.data.datasets.map(({ label }) => label);
  const settings = () =>
    store.getState().chart.datasets.map(({ label, pv: { optimized, diff } }) => ({ label, optimized, diff }));
  const drawnTimes = (index: number) =>
    (chart.data.datasets[index].data as unknown as { x: Date }[]).map(({ x }) => x.toISOString().slice(11, 19));
  const dataRequests = () =>
    archiver
      .urls()
      .filter((url) => url.includes("getData.json"))
      .map((url) => {
        const query = new URL(url).searchParams;
        return `${query.get("pv")} ${query.get("from").slice(11, 19)} ${query.get("to").slice(11, 19)}`;
      });
  const alerts = () => store.getState().status.entries.map(({ level, title, message }) => ({ level, title, message }));

  const zoomTo = async (start: Date, end: Date) => {
    control.undoStackPush({
      action: StackActionEnum.ZOOM,
      startTime: control.getStart(),
      endTime: control.getEnd(),
      windowTime: control.getWindowTime(),
    });
    control.setStart(start);
    control.setEnd(end);
    await control.updateTimeWindow(control.getNewTimeWindow());
    await settle();
  };

  return {
    ...app,
    chart,
    plot,
    undo,
    redo,
    chooseWindow,
    zoomTo,
    range,
    plotted,
    settings,
    drawnTimes,
    dataRequests,
    alerts,
  };
}

jest.setTimeout(30000);

beforeEach(() => {
  jest.useFakeTimers({ now: FIXED_NOW });
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe("empty history", () => {
  it("does nothing on undo and redo", async () => {
    const { store, plot, undo, redo, range, dataRequests } = await openViewer();
    await plot(PV);
    const initial = store.getState();
    await undo();
    await redo();
    expect(store.getState()).toBe(initial);
    expect(range()).toBe("14:50:00 to 15:00:00");
    expect(dataRequests()).toHaveLength(1);
  });

  it("does not record a plotted PV or a chosen date", async () => {
    const { handlers, plot, undo, plotted, range } = await openViewer();
    await plot(PV);
    await handlers.onChangeDateHandler(today("10:00:00"));
    await settle();
    await undo();
    expect(plotted()).toEqual([PV]);
    expect(range()).toBe("09:50:00 to 10:00:00");
  });
});

describe("removing a PV", () => {
  it("is undone with the same optimization and difference settings", async () => {
    const { control, plot, undo, settings, dataRequests } = await openViewer();
    await plot(PV, { optimize: true, diff: true });
    await plot(OTHER_PV);
    control.removeDatasetByName(PV);
    expect(settings()).toEqual([{ label: OTHER_PV, optimized: false, diff: false }]);
    await undo();
    expect(settings()).toEqual([
      { label: OTHER_PV, optimized: false, diff: false },
      { label: PV, optimized: true, diff: true },
    ]);
    expect(dataRequests().slice(-1)).toEqual([`optimized_800(${PV}) 14:50:00 15:00:00`]);
  });

  it("is redone and can be undone again", async () => {
    const { control, plot, undo, redo, plotted } = await openViewer();
    await plot(PV);
    control.removeDatasetByName(PV);
    await undo();
    expect(plotted()).toEqual([PV]);
    await redo();
    expect(plotted()).toEqual([]);
    await undo();
    expect(plotted()).toEqual([PV]);
  });

  it("is undone in the reverse order of the removals", async () => {
    const { control, plot, plotted, handlers } = await openViewer();
    await plot(PV);
    await plot(OTHER_PV);
    control.removeDataset(0);
    control.removeDataset(0);
    expect(plotted()).toEqual([]);
    await handlers.undoHandler();
    await settle();
    expect(plotted()).toEqual([OTHER_PV]);
  });

  it("is not recorded when the removal is itself an undo", async () => {
    const { control, plot, undo, plotted } = await openViewer();
    await plot(PV);
    control.removeDataset(0, true);
    await undo();
    expect(plotted()).toEqual([]);
  });
});

describe("adding a PV", () => {
  it("is redone with its optimization and difference settings", async () => {
    const { control, redo, settings } = await openViewer();
    control.redoStackPush({ action: StackActionEnum.APPEND_PV, pv: PV, optimized: true, diff: true });
    await redo();
    expect(settings()).toEqual([{ label: PV, optimized: true, diff: true }]);
  });
});

describe("known bug: undoing the addition of a PV fails", () => {
  it("throws, keeps the PV and leaves nothing to redo", async () => {
    const { control, handlers, plot, redo, plotted } = await openViewer();
    await plot(PV);
    control.undoStackPush({ action: StackActionEnum.APPEND_PV, pv: PV });
    await expect(handlers.undoHandler()).rejects.toThrow("Cannot read properties of undefined (reading 'optimized')");
    expect(plotted()).toEqual([PV]);
    await redo();
    expect(plotted()).toEqual([PV]);
  });

  it("happens on the second undo after a PV is removed", async () => {
    const { control, handlers, plot, undo, plotted } = await openViewer();
    await plot(PV);
    await plot(OTHER_PV);
    control.removeDatasetByName(PV);
    control.removeDatasetByName(OTHER_PV);
    await undo();
    await expect(handlers.undoHandler()).rejects.toThrow(TypeError);
    expect(plotted()).toEqual([OTHER_PV]);
  });
});

describe("changing the window", () => {
  it("is undone and redone step by step", async () => {
    const { control, store, plot, undo, redo, chooseWindow, range, drawnTimes } = await openViewer();
    const current = () => ({
      window: control.getWindowTime(),
      stored: store.getState().chart.windowTime,
      range: range(),
      drawn: drawnTimes(0).join(" to "),
    });
    const step = (window: number, expectedRange: string) => ({
      window,
      stored: window,
      range: expectedRange,
      drawn: expectedRange,
    });
    await plot(PV);
    await chooseWindow(14);
    await chooseWindow(17);
    expect(current()).toEqual(step(17, "14:55:00 to 15:00:00"));
    await undo();
    expect(current()).toEqual(step(14, "14:00:00 to 15:00:00"));
    await undo();
    expect(current()).toEqual(step(16, "14:50:00 to 15:00:00"));
    await redo();
    expect(current()).toEqual(step(14, "14:00:00 to 15:00:00"));
    await redo();
    expect(current()).toEqual(step(17, "14:55:00 to 15:00:00"));
  });
});

describe("known bug: a redone window cannot be undone", () => {
  it("stays on the redone window", async () => {
    const { control, undo, redo, chooseWindow } = await openViewer();
    await chooseWindow(14);
    await undo();
    await redo();
    await undo();
    expect(control.getWindowTime()).toBe(14);
  });
});

describe("known bug: a new action keeps the old redo steps", () => {
  it("jumps to a window from before the new action", async () => {
    const { control, undo, redo, chooseWindow } = await openViewer();
    await chooseWindow(14);
    await undo();
    await chooseWindow(17);
    await redo();
    expect(control.getWindowTime()).toBe(14);
  });
});

describe("known bug: undoing a custom interval goes to 30 seconds", () => {
  it("does not return to the window that was shown", async () => {
    const { control, handlers, undo, chooseWindow, range } = await openViewer();
    await chooseWindow(14);
    handlers.updateTimeWindowCustom(45, "minute");
    await settle();
    expect(control.getIntervalTime()).toBe(45 * MINUTE);
    await undo();
    expect(control.getWindowTime()).toBe(19);
    expect(range()).toBe("14:59:30 to 15:00:00");
  });

  it("returns to a preset instead of the custom interval after another window is chosen", async () => {
    const { control, handlers, undo, chooseWindow } = await openViewer();
    handlers.updateTimeWindowCustom(45, "minute");
    await settle();
    await chooseWindow(14);
    await undo();
    expect(control.getIntervalTime()).toBe(10 * MINUTE);
  });
});

describe("changing the end", () => {
  it("is undone, makes the end the reference and refreshes the data", async () => {
    const { control, store, plot, undo, range, drawnTimes } = await openViewer();
    await plot(PV);
    control.updateTimeReference(0);
    control.undoStackPush({ action: StackActionEnum.CHANGE_END_TIME, endTime: today("10:00:00") });
    await undo();
    expect(range()).toBe("09:50:00 to 10:00:00");
    expect(drawnTimes(0)).toEqual(["09:50:00", "10:00:00"]);
    expect(store.getState().chart.timeReferenceEnd).toBe(true);
  });

  it("is redone and can be undone again", async () => {
    const { control, plot, undo, redo, range, drawnTimes } = await openViewer();
    await plot(PV);
    control.undoStackPush({ action: StackActionEnum.CHANGE_END_TIME, endTime: today("10:00:00") });
    await undo();
    await redo();
    expect(range()).toBe("14:50:00 to 15:00:00");
    expect(drawnTimes(0)).toEqual(["14:50:00", "15:00:00"]);
    await undo();
    expect(range()).toBe("09:50:00 to 10:00:00");
  });
});

describe("changing the start", () => {
  it("is undone and redone with the start as the reference", async () => {
    const { control, store, plot, undo, redo, range, drawnTimes } = await openViewer();
    await plot(PV);
    control.undoStackPush({ action: StackActionEnum.CHANGE_START_TIME, startTime: today("10:00:00") });
    await undo();
    expect(range()).toBe("10:00:00 to 10:10:00");
    expect(drawnTimes(0)).toEqual(["10:00:00", "10:10:00"]);
    expect(store.getState().chart.timeReferenceEnd).toBe(false);
    control.updateTimeReference(1);
    await redo();
    expect(range()).toBe("14:50:00 to 15:00:00");
    expect(drawnTimes(0)).toEqual(["14:50:00", "15:00:00"]);
    expect(store.getState().chart.timeReferenceEnd).toBe(false);
  });
});

describe("known bug: undoing a change of the range records a new undo step", () => {
  it.each([
    ["end", { action: StackActionEnum.CHANGE_END_TIME, endTime: today("10:00:00") }, "09:50:00 to 10:00:00"],
    ["start", { action: StackActionEnum.CHANGE_START_TIME, startTime: today("10:00:00") }, "10:00:00 to 10:10:00"],
  ])("alternates between two ranges and never reaches older steps, %s", async (_name, step, undoneRange) => {
    const { control, undo, chooseWindow, range } = await openViewer();
    await chooseWindow(14);
    await chooseWindow(16);
    control.undoStackPush(step);
    const visited: string[] = [];
    for (let count = 0; count < 4; count++) {
      await undo();
      visited.push(range());
    }
    const originalRange = "14:50:00 to 15:00:00";
    expect(visited).toEqual([undoneRange, originalRange, undoneRange, originalRange]);
  });
});

describe("zooming", () => {
  it("is undone to the previous range and window", async () => {
    const { control, plot, undo, chooseWindow, zoomTo, range, drawnTimes } = await openViewer();
    await plot(PV);
    await chooseWindow(14);
    await zoomTo(today("14:20:00"), today("14:25:00"));
    expect(range()).toBe("14:20:00 to 14:25:00");
    expect(control.getWindowTime()).toBe(17);
    await undo();
    expect(range()).toBe("14:00:00 to 15:00:00");
    expect(control.getWindowTime()).toBe(14);
    expect(drawnTimes(0)).toEqual(["14:00:00", "15:00:00"]);
  });

  it("is redone on the time axis", async () => {
    const { chart, undo, redo, chooseWindow, zoomTo, range } = await openViewer();
    await chooseWindow(14);
    await zoomTo(today("14:20:00"), today("14:25:00"));
    await undo();
    await redo();
    expect(range()).toBe("14:20:00 to 14:25:00");
    const { min, max } = chart.options.scales.xAxes[0].ticks;
    expect([new Date(min), new Date(max)]).toEqual([today("14:20:00"), today("14:25:00")]);
  });
});

describe("known bug: redoing a zoom restores only the time axis", () => {
  it("keeps the previous window, requests no data and cannot be undone to the previous range", async () => {
    const { control, plot, undo, redo, chooseWindow, zoomTo, range, drawnTimes, dataRequests } = await openViewer();
    await plot(PV);
    await chooseWindow(14);
    await zoomTo(today("14:20:00"), today("14:25:00"));
    await undo();
    const alreadyRequested = dataRequests().length;
    await redo();
    expect(control.getWindowTime()).toBe(14);
    expect(dataRequests()).toHaveLength(alreadyRequested);
    expect(drawnTimes(0)).toEqual(["14:00:00", "15:00:00"]);
    await undo();
    expect(range()).toBe("13:25:00 to 14:25:00");
  });
});

describe("known bug: undoing a zoom with the start as the reference shows another range", () => {
  it("starts where the previous range ended", async () => {
    const { control, handlers, undo, zoomTo, range } = await openViewer();
    await control.updateStartAndEnd(today("10:10:00"));
    handlers.updateReferenceTime(false);
    expect(range()).toBe("10:00:00 to 10:10:00");
    await zoomTo(today("10:02:00"), today("10:03:00"));
    await undo();
    expect(range()).toBe("10:10:00 to 10:20:00");
  });
});

describe("history during auto update", () => {
  it("ignores undo and redo without losing the steps", async () => {
    const { control, handlers, undo, redo } = await openViewer();
    control.undoStackPush({ action: StackActionEnum.CHANGE_WINDOW_TIME, windowTime: 14 });
    control.redoStackPush({ action: StackActionEnum.CHANGE_WINDOW_TIME, windowTime: 17 });
    await handlers.autoUpdateHandler();
    await undo();
    await redo();
    expect(control.getWindowTime()).toBe(16);
    expect(control.redoStackPop()).toEqual({ action: StackActionEnum.CHANGE_WINDOW_TIME, windowTime: 17 });
    expect(control.redoStackPop()).toBeUndefined();
    expect(control.undoStackPop()).toEqual({ action: StackActionEnum.CHANGE_END_TIME, endTime: FIXED_NOW });
    expect(control.undoStackPop()).toEqual({ action: StackActionEnum.CHANGE_WINDOW_TIME, windowTime: 14 });
  });
});

describe("known bug: auto update fills the undo history", () => {
  it("undoes five seconds of auto update instead of the last action", async () => {
    const { control, handlers, undo, chooseWindow, range } = await openViewer();
    await chooseWindow(15);
    await handlers.autoUpdateHandler();
    await jest.advanceTimersByTimeAsync(10000);
    await handlers.autoUpdateHandler();
    expect(range()).toBe("14:30:10 to 15:00:10");
    await undo();
    expect(range()).toBe("14:30:05 to 15:00:05");
    expect(control.getWindowTime()).toBe(15);
  });
});

describe("zoom button", () => {
  it("switches zoom selection on and off", async () => {
    const { control, handlers, store } = await openViewer();
    handlers.zoomClickHandler();
    expect(control.getZoomFlags()).toEqual({ isZooming: true, hasBegan: false });
    expect(store.getState().chart.zooming).toBe(true);
    handlers.zoomClickHandler();
    expect(control.getZoomFlags()).toEqual({ isZooming: false, hasBegan: false });
    expect(store.getState().chart.zooming).toBe(false);
  });

  it("is refused with an alert while auto update is enabled", async () => {
    const { control, handlers, store, alerts } = await openViewer();
    await handlers.autoUpdateHandler();
    handlers.zoomClickHandler();
    expect(control.getZoomFlags().isZooming).toBe(false);
    expect(store.getState().chart.zooming).toBe(false);
    expect(alerts()).toEqual([
      { level: "warn", title: "Zoom disabled", message: "Cannot zoom while auto update is enabled" },
    ]);
  });
});
