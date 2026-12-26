import { TIME_AXIS_PREFERENCES } from "../lib/timeAxisPreferences";
import { FIXED_NOW, rawData, rawMetadata, rawPoint } from "./support/fixtures";
import { loadApp } from "./support/loadApp";

const REFERENCE_START = 0;
const REFERENCE_END = 1;

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

type WindowRow = [id: number, text: string, milliseconds: number, unit: string, stepSize: number];

const WINDOWS: WindowRow[] = [
  [0, "1Y", 365 * DAY, "month", 2],
  [1, "9M", 270 * DAY, "day", 4],
  [2, "6M", 180 * DAY, "day", 4],
  [3, "3M", 90 * DAY, "day", 4],
  [4, "1M", 30 * DAY, "day", 4],
  [5, "2w", 14 * DAY, "day", 2],
  [6, "1w", 7 * DAY, "day", 2],
  [7, "2.5d", 2.5 * DAY, "hour", 3],
  [8, "1d", DAY, "hour", 3],
  [9, "18h", 18 * HOUR, "hour", 2],
  [10, "12h", 12 * HOUR, "hour", 2],
  [11, "8h", 8 * HOUR, "hour", 2],
  [12, "4h", 4 * HOUR, "hour", 2],
  [13, "2h", 2 * HOUR, "minute", 15],
  [14, "1h", HOUR, "minute", 15],
  [15, "30m", 30 * MINUTE, "minute", 3],
  [16, "10m", 10 * MINUTE, "minute", 3],
  [17, "5m", 5 * MINUTE, "second", 15],
  [18, "1m", MINUTE, "second", 15],
  [19, "30s", 30 * SECOND, "second", 3],
];

const at = (isoTime: string) => new Date(isoTime);
const before = (date: Date, milliseconds: number) => new Date(date.getTime() - milliseconds);
const after = (date: Date, milliseconds: number) => new Date(date.getTime() + milliseconds);

async function settle() {
  for (let round = 0; round < 8; round++) {
    await jest.advanceTimersByTimeAsync(0);
  }
}

async function openViewer() {
  const app = loadApp();
  const chart = app.mountChart();
  const { control, store, archiver } = app;

  const answer = (url: string) => {
    const query = new URL(url).searchParams;
    const pv = query.get("pv");
    return url.includes("getMetadata")
      ? { body: rawMetadata(pv) }
      : { body: rawData(pv, [rawPoint(query.get("from"), 7), rawPoint(query.get("to"), 7)]) };
  };
  archiver.handle(({ url }) => answer(url));

  await control.updateStartAndEnd(FIXED_NOW);
  await control.updateRef(FIXED_NOW);
  control.updateTimeAxis();

  const range = () => ({ start: control.getStart(), end: control.getEnd() });
  const timeAxis = () => {
    const axis = chart.options.scales.xAxes[0];
    return {
      unit: axis.time.unit,
      stepSize: axis.time.stepSize,
      min: new Date(axis.ticks.min),
      max: new Date(axis.ticks.max),
    };
  };
  const plot = async (name: string) => {
    require("../use-cases/PlotPVs").default.plotPV({ name, optimize: false, diff: false });
    await settle();
  };
  const dataRequests = () =>
    archiver
      .urls()
      .filter((url) => url.includes("getData.json"))
      .map((url) => {
        const query = new URL(url).searchParams;
        return `${query.get("pv")} ${query.get("from")} ${query.get("to")}`;
      });
  const alerts = () => store.getState().status.entries.map(({ level, title, message }) => ({ level, title, message }));

  return { ...app, chart, answer, range, timeAxis, plot, dataRequests, alerts };
}

jest.setTimeout(30000);

beforeEach(() => {
  jest.useFakeTimers({ now: FIXED_NOW });
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe("time range when the viewer opens", () => {
  it("covers the last ten minutes and compares against the present", async () => {
    const { control, range } = await openViewer();
    expect(range()).toEqual({ start: at("2024-03-10T14:50:00Z"), end: FIXED_NOW });
    expect(control.getRefDiff()).toEqual(FIXED_NOW);
    expect(control.getReference()).toBe(REFERENCE_END);
    expect(control.getWindowTime()).toBe(16);
    expect(control.getIntervalTime()).toBe(10 * MINUTE);
  });

  it("uses the present for a missing date and a missing comparison time", async () => {
    const { control, range } = await openViewer();
    jest.setSystemTime(at("2024-03-10T16:00:00Z"));
    await control.updateStartAndEnd(null);
    await control.updateRef(undefined);
    expect(range()).toEqual({ start: at("2024-03-10T15:50:00Z"), end: at("2024-03-10T16:00:00Z") });
    expect(control.getRefDiff()).toEqual(at("2024-03-10T16:00:00Z"));
  });

  it("publishes the range and the comparison time to the store in local time", async () => {
    const { store } = await openViewer();
    const { timeStart, timeEnd, selectedTime, timeReferenceEnd } = store.getState().chart;
    expect(timeStart).toMatch(/^Sun Mar 10 2024 11:50:00 GMT-0300/);
    expect(timeEnd).toMatch(/^Sun Mar 10 2024 12:00:00 GMT-0300/);
    expect(selectedTime).toMatch(/^Sun Mar 10 2024 12:00:00 GMT-0300/);
    expect(timeReferenceEnd).toBe(true);
  });
});

describe("known bug: the store starts with a different window than the chart", () => {
  it("reports 30 minutes in the store while the chart shows 10 minutes", async () => {
    const { control, store } = await openViewer();
    expect(control.getIntervalTime()).toBe(10 * MINUTE);
    expect(store.getState().chart.windowTime).toBe(15);
    expect(store.getState().chart.interval).toBe(30 * MINUTE);
  });
});

describe("choosing a preset time window", () => {
  it.each(WINDOWS)(
    "window %i (%s) keeps the end and moves the start when the end is the reference",
    async (id, _text, milliseconds, unit, stepSize) => {
      const { control, handlers, store, range, timeAxis } = await openViewer();
      handlers.updateTimeWindow(id);
      await settle();
      const expected = { start: before(FIXED_NOW, milliseconds), end: FIXED_NOW };
      expect(range()).toEqual(expected);
      expect(timeAxis()).toEqual({ unit, stepSize, min: expected.start, max: expected.end });
      expect(control.getIntervalTime()).toBe(milliseconds);
      expect(store.getState().chart.windowTime).toBe(id);
    }
  );

  it.each(WINDOWS)(
    "window %i (%s) keeps the start and moves the end when the start is the reference",
    async (id, _text, milliseconds, unit, stepSize) => {
      const { control, handlers, range, timeAxis } = await openViewer();
      const start = at("2021-06-01T00:00:00Z");
      handlers.updateReferenceTime(false);
      control.setStart(start);
      handlers.updateTimeWindow(id);
      await settle();
      const expected = { start, end: after(start, milliseconds) };
      expect(range()).toEqual(expected);
      expect(timeAxis()).toEqual({ unit, stepSize, min: expected.start, max: expected.end });
    }
  );

  it("stops at the present, leaving a shorter range, when the start is the reference", async () => {
    const { handlers, range } = await openViewer();
    handlers.updateReferenceTime(false);
    handlers.updateTimeWindow(14);
    await settle();
    expect(range()).toEqual({ start: at("2024-03-10T14:50:00Z"), end: FIXED_NOW });
  });

  it("requests the new range once for each plotted PV", async () => {
    const { handlers, plot, dataRequests } = await openViewer();
    await plot("SI:Current");
    const alreadyRequested = dataRequests().length;
    handlers.updateTimeWindow(17);
    await settle();
    expect(dataRequests().slice(alreadyRequested)).toEqual([
      "optimized_800(SI:Current) 2024-03-10T14:55:00.000Z 2024-03-10T15:00:00.000Z",
    ]);
  });
});

describe("time axis steps of the presets", () => {
  it("are the same for all 20 windows when only the window and the axis are updated", async () => {
    const { control, timeAxis } = await openViewer();
    const drawn = WINDOWS.map(([id, text]) => {
      control.updateTimeWindowOnly(id);
      control.updateTimeAxis();
      const { unit, stepSize } = timeAxis();
      return `${text}: ${stepSize} ${unit}`;
    });
    expect(drawn).toEqual(WINDOWS.map(([, text, , unit, stepSize]) => `${text}: ${stepSize} ${unit}`));
  });
});

describe("known bug: three presets do not use the axis step from their preferences", () => {
  it("differs for 2.5 days, 10 minutes and 5 minutes and matches for the other 17", async () => {
    const { control, timeAxis } = await openViewer();
    const differences = TIME_AXIS_PREFERENCES.map(({ id, text, unit, unitStepSize }) => {
      control.updateTimeWindowOnly(id);
      control.updateTimeAxis();
      const drawn = timeAxis();
      return { text, preferred: `${unitStepSize} ${unit}`, drawn: `${drawn.stepSize} ${drawn.unit}` };
    }).filter(({ preferred, drawn }) => preferred !== drawn);
    expect(TIME_AXIS_PREFERENCES).toHaveLength(20);
    expect(differences).toEqual([
      { text: "2.5d", preferred: "12 hour", drawn: "3 hour" },
      { text: "10m", preferred: "2 minute", drawn: "3 minute" },
      { text: "5m", preferred: "30 second", drawn: "15 second" },
    ]);
  });
});

describe("known bug: the time axis ignores the fraction of the 2.5 day window", () => {
  it("steps by 3 hours for the preset but by 12 hours for the same custom interval", async () => {
    const { control, timeAxis } = await openViewer();
    await control.updateTimeWindow(7);
    expect(timeAxis().stepSize).toBe(3);
    await control.updateTimeWindowCustom(2.5, "day");
    expect(timeAxis().stepSize).toBe(12);
    control.updateTimeAxis();
    expect(timeAxis().stepSize).toBe(3);
  });
});

describe("known bug: a preset window leaves the previous interval in the store", () => {
  it("keeps the custom interval in the store after a preset is chosen", async () => {
    const { control, store } = await openViewer();
    await control.updateTimeWindowCustom(45, "minute");
    await control.updateTimeWindow(14);
    expect(control.getIntervalTime()).toBe(HOUR);
    expect(store.getState().chart.interval).toBe(45 * MINUTE);
  });
});

describe("choosing the preset that fits a range", () => {
  it.each([
    ["two years", 730 * DAY, 0],
    ["one year", 365 * DAY, 0],
    ["just under one year", 365 * DAY - 1, 1],
    ["three days", 3 * DAY, 7],
    ["one hour", HOUR, 14],
    ["seven minutes", 7 * MINUTE, 17],
    ["thirty seconds", 30 * SECOND, 19],
    ["one second", SECOND, 19],
  ])("picks the largest window that is not longer than %s", async (_text, milliseconds, expected) => {
    const { control } = await openViewer();
    control.setStart(before(FIXED_NOW, milliseconds));
    expect(control.getNewTimeWindow()).toBe(expected);
  });
});

describe("choosing a custom interval", () => {
  it.each([
    [1, "year", 365 * DAY, "month", 2],
    [2, "month", 60 * DAY, "day", 4],
    [3, "week", 21 * DAY, "day", 2],
    [2, "day", 2 * DAY, "hour", 3],
    [3, "day", 3 * DAY, "hour", 12],
    [4, "hour", 4 * HOUR, "hour", 2],
    [3, "hour", 3 * HOUR, "minute", 15],
    [10, "minute", 10 * MINUTE, "minute", 3],
    [9, "minute", 9 * MINUTE, "second", 15],
    [45, "second", 45 * SECOND, "second", 3],
  ])("shows %i %s before the end", async (value, unit, milliseconds, axisUnit, stepSize) => {
    const { control, handlers, store, range, timeAxis } = await openViewer();
    handlers.updateTimeWindowCustom(value, unit);
    await settle();
    const expected = { start: before(FIXED_NOW, milliseconds), end: FIXED_NOW };
    expect(range()).toEqual(expected);
    expect(timeAxis()).toEqual({ unit: axisUnit, stepSize, min: expected.start, max: expected.end });
    expect(control.getIntervalTime()).toBe(milliseconds);
    expect(store.getState().chart.interval).toBe(milliseconds);
  });

  it("extends forward from the start when the start is the reference", async () => {
    const { control, handlers, range } = await openViewer();
    handlers.updateReferenceTime(false);
    control.setStart(at("2024-03-10T10:00:00Z"));
    handlers.updateTimeWindowCustom(90, "minute");
    await settle();
    expect(range()).toEqual({ start: at("2024-03-10T10:00:00Z"), end: at("2024-03-10T11:30:00Z") });
  });

  it("stops at the present when the start is the reference", async () => {
    const { control, handlers, range } = await openViewer();
    handlers.updateReferenceTime(false);
    control.setStart(at("2024-03-10T14:00:00Z"));
    handlers.updateTimeWindowCustom(2, "hour");
    await settle();
    expect(range()).toEqual({ start: at("2024-03-10T14:00:00Z"), end: FIXED_NOW });
  });

  it("does not change which preset is selected", async () => {
    const { control, handlers, store } = await openViewer();
    handlers.updateTimeWindow(14);
    handlers.updateTimeWindowCustom(45, "minute");
    await settle();
    expect(control.getWindowTime()).toBe(14);
    expect(store.getState().chart.windowTime).toBe(14);
  });

  it("rejects an unknown unit and keeps the range", async () => {
    const { control, range } = await openViewer();
    await expect(control.updateTimeWindowCustom(1, "fortnight")).rejects.toBe(
      "Milliseconds conversion not impplemented"
    );
    expect(range()).toEqual({ start: at("2024-03-10T14:50:00Z"), end: FIXED_NOW });
  });
});

describe("known bug: a custom interval of zero breaks the time axis", () => {
  it("accepts zero and then fails on the next move", async () => {
    const { handlers, range } = await openViewer();
    handlers.updateTimeWindowCustom(0, "second");
    await settle();
    expect(range()).toEqual({ start: FIXED_NOW, end: FIXED_NOW });
    await expect(handlers.forwTimeWindow()).rejects.toBe("Unit conversion not impplemented");
  });
});

describe("choosing a date", () => {
  it("ends the range at the date when the end is the reference", async () => {
    const { handlers, range, timeAxis } = await openViewer();
    await handlers.onChangeDateHandler(at("2024-03-01T08:00:00Z"));
    expect(range()).toEqual({ start: at("2024-03-01T07:50:00Z"), end: at("2024-03-01T08:00:00Z") });
    expect(timeAxis()).toMatchObject({ min: at("2024-03-01T07:50:00Z"), max: at("2024-03-01T08:00:00Z") });
  });

  it("starts the range at the date when the start is the reference", async () => {
    const { handlers, range } = await openViewer();
    handlers.updateReferenceTime(false);
    await handlers.onChangeDateHandler(at("2024-03-01T08:00:00Z"));
    expect(range()).toEqual({ start: at("2024-03-01T08:00:00Z"), end: at("2024-03-01T08:10:00Z") });
  });

  it.each([
    ["end", true],
    ["start", false],
  ])("falls back to the latest full window for a future date when the %s is the reference", async (_name, isEnd) => {
    const { handlers, range } = await openViewer();
    handlers.updateReferenceTime(isEnd);
    await handlers.onChangeDateHandler(at("2030-01-01T00:00:00Z"));
    expect(range()).toEqual({ start: at("2024-03-10T14:50:00Z"), end: FIXED_NOW });
  });

  it("falls back to the latest full window when a start date is too recent to fill the window", async () => {
    const { handlers, range } = await openViewer();
    handlers.updateReferenceTime(false);
    await handlers.onChangeDateHandler(at("2024-03-10T14:55:00Z"));
    expect(range()).toEqual({ start: at("2024-03-10T14:50:00Z"), end: FIXED_NOW });
  });

  it("requests the plotted PVs again for the chosen date", async () => {
    const { handlers, plot, dataRequests } = await openViewer();
    await plot("SI:Current");
    await handlers.onChangeDateHandler(at("2024-03-01T08:00:00Z"));
    await settle();
    expect(dataRequests()).toEqual([
      "SI:Current 2024-03-10T14:50:00.000Z 2024-03-10T15:00:00.000Z",
      "SI:Current 2024-03-01T07:50:00.000Z 2024-03-01T08:00:00.000Z",
    ]);
  });
});

describe("choosing the comparison time", () => {
  it("stores the time, keeps the range and requests the plotted PVs again", async () => {
    const { control, handlers, store, range, plot, dataRequests } = await openViewer();
    await plot("SI:Current");
    await handlers.onChangeSelectedTime(at("2024-03-10T14:52:00Z"));
    await settle();
    expect(control.getRefDiff()).toEqual(at("2024-03-10T14:52:00Z"));
    expect(store.getState().chart.selectedTime).toMatch(/^Sun Mar 10 2024 11:52:00 GMT-0300/);
    expect(range()).toEqual({ start: at("2024-03-10T14:50:00Z"), end: FIXED_NOW });
    expect(dataRequests()).toHaveLength(2);
  });
});

describe("choosing the reference", () => {
  it("switches between start and end without moving the range", async () => {
    const { control, handlers, store, range } = await openViewer();
    const initial = range();
    handlers.updateReferenceTime(false);
    expect(control.getReference()).toBe(REFERENCE_START);
    expect(store.getState().chart.timeReferenceEnd).toBe(false);
    handlers.updateReferenceTime(true);
    expect(control.getReference()).toBe(REFERENCE_END);
    expect(store.getState().chart.timeReferenceEnd).toBe(true);
    expect(range()).toEqual(initial);
  });
});

describe("moving back, forward and to the present", () => {
  it.each([
    ["end", true],
    ["start", false],
  ])("moves one window back and forward when the %s is the reference", async (_name, isEnd) => {
    const { handlers, range, timeAxis } = await openViewer();
    handlers.updateReferenceTime(isEnd);
    await handlers.backTimeWindow();
    expect(range()).toEqual({ start: at("2024-03-10T14:40:00Z"), end: at("2024-03-10T14:50:00Z") });
    await handlers.backTimeWindow();
    expect(range()).toEqual({ start: at("2024-03-10T14:30:00Z"), end: at("2024-03-10T14:40:00Z") });
    expect(timeAxis()).toMatchObject({ min: at("2024-03-10T14:30:00Z"), max: at("2024-03-10T14:40:00Z") });
    await handlers.forwTimeWindow();
    expect(range()).toEqual({ start: at("2024-03-10T14:40:00Z"), end: at("2024-03-10T14:50:00Z") });
    expect(timeAxis()).toMatchObject({ min: at("2024-03-10T14:40:00Z"), max: at("2024-03-10T14:50:00Z") });
  });

  it("moves by the custom interval when one is set", async () => {
    const { handlers, range } = await openViewer();
    handlers.updateTimeWindowCustom(3, "hour");
    await settle();
    await handlers.backTimeWindow();
    expect(range()).toEqual({ start: at("2024-03-10T09:00:00Z"), end: at("2024-03-10T12:00:00Z") });
  });

  it("does not move forward past the present", async () => {
    const { control, handlers, range } = await openViewer();
    await control.updateStartAndEnd(at("2024-03-10T14:57:00Z"));
    await handlers.forwTimeWindow();
    expect(range()).toEqual({ start: at("2024-03-10T14:50:00Z"), end: FIXED_NOW });
  });

  it("returns to the present and makes the end the reference", async () => {
    const { control, handlers, store, range, timeAxis } = await openViewer();
    handlers.updateReferenceTime(false);
    await handlers.onChangeDateHandler(at("2024-01-01T00:00:00Z"));
    jest.setSystemTime(at("2024-03-10T15:30:00Z"));
    await handlers.updateEndNow();
    expect(range()).toEqual({ start: at("2024-03-10T15:20:00Z"), end: at("2024-03-10T15:30:00Z") });
    expect(timeAxis()).toMatchObject({ min: at("2024-03-10T15:20:00Z"), max: at("2024-03-10T15:30:00Z") });
    expect(control.getReference()).toBe(REFERENCE_END);
    expect(store.getState().chart.timeReferenceEnd).toBe(true);
  });
});

describe("auto update", () => {
  it("moves to the present at once and then every five seconds", async () => {
    const { control, handlers, store, range, timeAxis } = await openViewer();
    jest.setSystemTime(at("2024-03-10T15:01:00Z"));
    await handlers.autoUpdateHandler();
    await settle();
    expect(control.isAutoUpdateEnabled()).toBe(true);
    expect(store.getState().chart.autoScroll).toBe(true);
    expect(range()).toEqual({ start: at("2024-03-10T14:51:00Z"), end: at("2024-03-10T15:01:00Z") });

    await jest.advanceTimersByTimeAsync(4999);
    expect(range().end).toEqual(at("2024-03-10T15:01:00Z"));
    await jest.advanceTimersByTimeAsync(1);
    expect(range()).toEqual({ start: at("2024-03-10T14:51:05Z"), end: at("2024-03-10T15:01:05Z") });
    expect(timeAxis()).toMatchObject({ min: at("2024-03-10T14:51:05Z"), max: at("2024-03-10T15:01:05Z") });
    await jest.advanceTimersByTimeAsync(10000);
    expect(range().end).toEqual(at("2024-03-10T15:01:15Z"));
  });

  it("requests only the time that passed for a PV that is not optimized", async () => {
    const { handlers, plot, dataRequests } = await openViewer();
    await plot("SI:Current");
    await handlers.autoUpdateHandler();
    await jest.advanceTimersByTimeAsync(10000);
    expect(dataRequests()).toEqual([
      "SI:Current 2024-03-10T14:50:00.000Z 2024-03-10T15:00:00.000Z",
      "SI:Current 2024-03-10T15:00:00.000Z 2024-03-10T15:00:05.000Z",
      "SI:Current 2024-03-10T15:00:05.000Z 2024-03-10T15:00:10.000Z",
    ]);
  });

  it("requests the whole range again for an optimized PV and warns on every pass", async () => {
    const { control, handlers, plot, dataRequests, alerts } = await openViewer();
    await plot("SI:Current");
    await control.optimizePlot("SI:Current", true);
    await settle();
    const alreadyRequested = dataRequests().length;
    await handlers.autoUpdateHandler();
    await jest.advanceTimersByTimeAsync(5000);
    expect(dataRequests().slice(alreadyRequested)).toEqual([
      "optimized_800(SI:Current) 2024-03-10T14:50:00.000Z 2024-03-10T15:00:00.000Z",
      "optimized_800(SI:Current) 2024-03-10T14:50:05.000Z 2024-03-10T15:00:05.000Z",
    ]);
    expect(alerts().map(({ title }) => title)).toEqual(["Data is being optimized", "Data is being optimized"]);
  });

  it("requests the whole range again for a PV shown as a difference", async () => {
    const { control, handlers, plot, dataRequests } = await openViewer();
    await plot("SI:Current");
    await control.diffPlot("SI:Current", true);
    await settle();
    const alreadyRequested = dataRequests().length;
    await handlers.autoUpdateHandler();
    await settle();
    expect(dataRequests().slice(alreadyRequested)).toEqual([
      "SI:Current 2024-03-10T14:50:00.000Z 2024-03-10T15:00:00.000Z",
    ]);
  });

  it("counts the five seconds from the end of a slow answer", async () => {
    const { archiver, handlers, answer, plot, dataRequests } = await openViewer();
    await plot("SI:Current");
    archiver.handle(
      ({ url }) => new Promise((resolve) => setTimeout(() => resolve(answer(url)), 3000)) as Promise<{ body: unknown }>
    );
    jest.setSystemTime(after(FIXED_NOW, 1000));
    await handlers.autoUpdateHandler();
    await settle();
    expect(dataRequests()).toHaveLength(2);
    await jest.advanceTimersByTimeAsync(7999);
    expect(dataRequests()).toHaveLength(2);
    await jest.advanceTimersByTimeAsync(1);
    expect(dataRequests()).toHaveLength(3);
  });

  it("stops when it is switched off", async () => {
    const { control, handlers, store, range } = await openViewer();
    await handlers.autoUpdateHandler();
    await jest.advanceTimersByTimeAsync(5000);
    await handlers.autoUpdateHandler();
    await jest.advanceTimersByTimeAsync(60000);
    expect(control.isAutoUpdateEnabled()).toBe(false);
    expect(store.getState().chart.autoScroll).toBe(false);
    expect(range().end).toEqual(at("2024-03-10T15:00:05Z"));
  });

  it("does not schedule another pass when it is switched off during one", async () => {
    const { handlers, range } = await openViewer();
    handlers.autoUpdateHandler();
    handlers.autoUpdateHandler();
    await jest.advanceTimersByTimeAsync(60000);
    expect(range().end).toEqual(FIXED_NOW);
  });

  it("makes the end the reference", async () => {
    const { control, handlers, store } = await openViewer();
    handlers.updateReferenceTime(false);
    await handlers.autoUpdateHandler();
    await settle();
    expect(control.getReference()).toBe(REFERENCE_END);
    expect(store.getState().chart.timeReferenceEnd).toBe(true);
  });

  it("warns and keeps running when an update fails", async () => {
    const { archiver, control, handlers, answer, range, plot, alerts } = await openViewer();
    await plot("SI:Current");
    await handlers.autoUpdateHandler();
    await settle();
    archiver.handle(() => ({ status: 503, body: [] }));
    await jest.advanceTimersByTimeAsync(5000);
    expect(alerts()).toEqual([
      {
        level: "warn",
        title: "Auto update",
        message: "Failed to update all plots Error: Request failed with status code 503",
      },
    ]);
    archiver.handle(({ url }) => answer(url));
    await jest.advanceTimersByTimeAsync(5000);
    expect(control.isAutoUpdateEnabled()).toBe(true);
    expect(range().end).toEqual(at("2024-03-10T15:00:10Z"));
    expect(alerts()).toHaveLength(1);
  });

  it("ignores back, forward and now while it is enabled", async () => {
    const { handlers, range } = await openViewer();
    await handlers.autoUpdateHandler();
    await settle();
    const initial = range();
    jest.setSystemTime(after(FIXED_NOW, 2000));
    await handlers.backTimeWindow();
    await handlers.forwTimeWindow();
    await handlers.updateEndNow();
    expect(range()).toEqual(initial);
  });

  it("still accepts a new date, which lasts until the next pass", async () => {
    const { control, handlers, range } = await openViewer();
    await handlers.autoUpdateHandler();
    await settle();
    await handlers.onChangeDateHandler(at("2024-01-01T00:00:00Z"));
    expect(range().end).toEqual(at("2024-01-01T00:00:00Z"));
    expect(control.isAutoUpdateEnabled()).toBe(true);
    await jest.advanceTimersByTimeAsync(5000);
    expect(range().end).toEqual(at("2024-03-10T15:00:05Z"));
  });

  it("survives windows of up to 30 minutes and is switched off by longer ones", async () => {
    const { control, handlers, store } = await openViewer();
    const surviving: string[] = [];
    for (const [id, text] of WINDOWS) {
      if (!control.isAutoUpdateEnabled()) {
        await handlers.autoUpdateHandler();
        await settle();
      }
      handlers.updateTimeWindow(id);
      await settle();
      expect(store.getState().chart.autoScroll).toBe(control.isAutoUpdateEnabled());
      if (control.isAutoUpdateEnabled()) {
        surviving.push(text);
      }
    }
    expect(surviving).toEqual(["30m", "10m", "5m", "1m", "30s"]);
  });

  it.each([
    [29, "second", false],
    [30, "second", true],
    [1, "year", true],
  ])("after a custom interval of %i %s auto update enabled is %s", async (value, unit, staysEnabled) => {
    const { control, handlers, store } = await openViewer();
    await handlers.autoUpdateHandler();
    await settle();
    handlers.updateTimeWindowCustom(value, unit);
    await settle();
    expect(control.isAutoUpdateEnabled()).toBe(staysEnabled);
    expect(store.getState().chart.autoScroll).toBe(staysEnabled);
  });
});

describe("known bug: switching auto update off and on during a pass starts a second loop", () => {
  it("runs one more pass after auto update is switched off", async () => {
    const { control, handlers, range } = await openViewer();
    handlers.autoUpdateHandler();
    handlers.autoUpdateHandler();
    handlers.autoUpdateHandler();
    await settle();
    handlers.autoUpdateHandler();
    expect(control.isAutoUpdateEnabled()).toBe(false);
    await jest.advanceTimersByTimeAsync(5000);
    expect(range().end).toEqual(at("2024-03-10T15:00:05Z"));
    await jest.advanceTimersByTimeAsync(60000);
    expect(range().end).toEqual(at("2024-03-10T15:00:05Z"));
  });
});

describe("server date", () => {
  const DATE_URL = "http://ais-eng-srv-ca.cnpem.br/archiver-generic-backend/date";

  async function openWithServerDate() {
    const viewer = await openViewer();
    (viewer.control as unknown as { serverDateEnabled: boolean }).serverDateEnabled = true;
    return viewer;
  }

  it("is off by default, so the local clock decides the present", async () => {
    const { archiver, control } = await openViewer();
    expect(control.isServerDateEnabled()).toBe(false);
    await expect(control.getDateNow()).resolves.toEqual(FIXED_NOW);
    expect(archiver.urls()).toEqual([]);
  });

  it("uses the server clock as the present when it is on", async () => {
    const { archiver, handlers, range } = await openWithServerDate();
    archiver.handle(() => ({ body: "2024-03-10T14:00:00.000Z" }));
    await handlers.updateEndNow();
    expect(range()).toEqual({ start: at("2024-03-10T13:50:00Z"), end: at("2024-03-10T14:00:00Z") });
    expect(archiver.urls()).toEqual([DATE_URL]);
  });

  it("repeats the same server date for thirty seconds and then asks again", async () => {
    const { archiver, control } = await openWithServerDate();
    archiver.handle(() => ({ body: "2024-03-10T14:00:00.000Z" }));
    await control.getDateNow();
    archiver.handle(() => ({ body: "2024-03-10T14:00:31.000Z" }));
    await jest.advanceTimersByTimeAsync(30000);
    await expect(control.getDateNow()).resolves.toEqual(at("2024-03-10T14:00:00Z"));
    expect(archiver.urls()).toEqual([DATE_URL]);
    await jest.advanceTimersByTimeAsync(1000);
    await expect(control.getDateNow()).resolves.toEqual(at("2024-03-10T14:00:31Z"));
    expect(archiver.urls()).toEqual([DATE_URL, DATE_URL]);
  });

  it("switches itself off and uses the local clock when the server fails", async () => {
    const { archiver, control } = await openWithServerDate();
    archiver.handle(() => ({ status: 500 }));
    await expect(control.getDateNow()).resolves.toEqual(FIXED_NOW);
    expect(control.isServerDateEnabled()).toBe(false);
    await control.getDateNow();
    expect(archiver.urls()).toEqual([DATE_URL]);
  });

  it("can be switched off", async () => {
    const { archiver, control } = await openWithServerDate();
    control.disableServerDate();
    await expect(control.getDateNow()).resolves.toEqual(FIXED_NOW);
    expect(archiver.urls()).toEqual([]);
  });
});
