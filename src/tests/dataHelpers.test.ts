import Chart from "chart.js";
import type { ArchiverDataPoint } from "../data-access/interface";
import { TIME_AXIS_PREFERENCES, TIME_IDS } from "../lib/timeAxisPreferences";
import chartUtils, { DefaultBinSize, findAxisIndexById } from "../utility/chartUtils";
import { colorStack, randomColorGenerator } from "../utility/color";
import { fixOutOfRangeData } from "../utility/data";
import { eguNormalize } from "../utility/egu";
import {
  DataAccessError,
  DiffDataError,
  EmptyDataError,
  InvalidParameterError,
  OptimizeDataError,
  OutOfSyncDatasetError,
} from "../utility/errors";
import { TimeAxisID, TimeAxisIndex, TimeID, TimeUnits } from "../utility/TimeAxis/TimeAxisConstants";
import TimeAxisPreference from "../utility/TimeAxis/TimeAxisPreference";

const SECOND = 1000;
const MINUTE = 60000;
const HOUR = 3600000;
const DAY = 86400000;
const WEEK = 604800000;
const MONTH = 2592000000;
const YEAR = 31536000000;

describe("extending data to the edges of the range", () => {
  const start = new Date("2024-03-10T14:00:00Z");
  const end = new Date("2024-03-10T15:00:00Z");
  const point = (time: string, y: number, severity = 0, status = 0): ArchiverDataPoint => ({
    x: new Date(`2024-03-10T${time}Z`),
    y,
    severity,
    status,
  });

  it("repeats the first point at the start and the last point at the end", () => {
    const data = [point("14:10:00", 1, 1, 4), point("14:50:00", 2, 2, 3)];
    expect(fixOutOfRangeData(data, start, end)).toEqual([
      { x: start, y: 1, severity: 1, status: 4 },
      point("14:10:00", 1, 1, 4),
      point("14:50:00", 2, 2, 3),
      { x: end, y: 2, severity: 2, status: 3 },
    ]);
  });

  it("extends a single point to both edges", () => {
    expect(fixOutOfRangeData([point("14:30:00", 7)], start, end)).toEqual([
      point("14:00:00", 7),
      point("14:30:00", 7),
      point("15:00:00", 7),
    ]);
  });

  it("changes and returns the given array", () => {
    const data = [point("14:30:00", 7)];
    expect(fixOutOfRangeData(data, start, end)).toBe(data);
    expect(data).toHaveLength(3);
  });

  it.each([
    ["on the edges", "14:00:00", "15:00:00"],
    ["beyond the edges", "13:59:59", "15:00:01"],
  ])("adds nothing when the points are %s", (_description, first, last) => {
    expect(fixOutOfRangeData([point(first, 1), point(last, 2)], start, end)).toEqual([point(first, 1), point(last, 2)]);
  });

  it("keeps an empty series empty", () => {
    expect(fixOutOfRangeData([], start, end)).toEqual([]);
  });
});

describe("engineering units", () => {
  it.each([
    ["MBAR", "mBar"],
    ["mBar", "mBar"],
    ["volt", "V"],
    ["Volt", "V"],
    ["v", "V"],
    ["V", "V"],
    ["mbar", "mbar"],
    ["VOLT", "VOLT"],
    ["mA", "mA"],
    ["?C", "oC"],
    ["?C/?C", "oC/?C"],
    [" ", " "],
  ])("shows the unit '%s' as '%s'", (egu, expected) => {
    expect(eguNormalize(egu, "SI:Current")).toBe(expected);
  });

  it.each([
    ["", "SI:Current", "SI:Current"],
    [undefined, "SI:Current", "SI:Current"],
    ["", "volt", "volt"],
    ["", "SI?Current", "SIoCurrent"],
  ])("shows the PV name when the unit is %p", (egu, pvName, expected) => {
    expect(eguNormalize(egu, pvName)).toBe(expected);
  });
});

describe("application errors", () => {
  it.each([
    [
      "InvalidParameterError",
      new InvalidParameterError("bad"),
      [InvalidParameterError],
      [DataAccessError, OutOfSyncDatasetError],
      "bad",
    ],
    [
      "OutOfSyncDatasetError",
      new OutOfSyncDatasetError("late"),
      [OutOfSyncDatasetError],
      [DataAccessError, InvalidParameterError],
      "late",
    ],
    [
      "DataAccessError",
      new DataAccessError("down"),
      [DataAccessError],
      [EmptyDataError, OptimizeDataError, DiffDataError],
      "down",
    ],
    [
      "EmptyDataError",
      new EmptyDataError("PV", "extra"),
      [EmptyDataError, DataAccessError],
      [OptimizeDataError, DiffDataError],
      "Request returned and empty array, PV extra",
    ],
    [
      "OptimizeDataError",
      new OptimizeDataError("PV", 800, "url"),
      [OptimizeDataError, DataAccessError],
      [EmptyDataError, DiffDataError],
      "Optimize request returned and empty array, PV bins 800, url",
    ],
    [
      "DiffDataError",
      new DiffDataError("PV", "url"),
      [DiffDataError, DataAccessError],
      [EmptyDataError, OptimizeDataError],
      "Diff request returned and empty array, PV, url",
    ],
  ])("identifies %s by its class and message", (_name, error, ownClasses, otherClasses, message) => {
    expect(error).toBeInstanceOf(Error);
    ownClasses.forEach((ownClass) => expect(error).toBeInstanceOf(ownClass));
    otherClasses.forEach((otherClass) => expect(error).not.toBeInstanceOf(otherClass));
    expect(error.message).toBe(message);
    expect(`${error}`).toBe(`Error: ${message}`);
  });

  it("writes undefined for details that are left out", () => {
    expect(new OptimizeDataError("PV", 800).message).toBe(
      "Optimize request returned and empty array, PV bins 800, undefined"
    );
    expect(new DiffDataError("PV").message).toBe("Diff request returned and empty array, PV, undefined");
  });
});

describe("series colours", () => {
  it("lists the predefined colours in order", () => {
    expect(colorStack).toEqual([
      "rgba(255, 0, 0, 1.0)",
      "rgba(0, 255, 0, 1.0)",
      "rgba(0, 0, 255, 1.0)",
      "rgba(255, 10, 0, 1.0)",
      "rgba(10, 255, 0, 1.0)",
      "rgba(10, 10, 255, 1.0)",
      "rgba(245, 130, 48, 1.0)",
      "rgba(145, 30, 180, 1.0)",
      "rgba(70, 240, 240, 1.0)",
      "rgba(240, 50, 230 ,1.0)",
      "rgba(210, 245, 60, 1.0)",
      "rgba(250, 190, 190, 1.0)",
      "rgba(0, 128, 128, 1.0)",
      "rgba(230, 190, 255, 1.0)",
      "rgba(170, 110, 40, 1.0)",
      "rgba(128, 0, 0, 1.0)",
      "rgba(170, 255, 195, 1.0)",
      "rgba(255, 225, 25, 1.0)",
      "rgba(0, 130, 200, 1.0)",
      "rgba(128, 128, 128, 1.0)",
      "rgba(0, 0, 0, 1.0)",
      "rgba(230, 25, 75, 1.0)",
      "rgba(60, 180, 75, 1.0)",
      "rgba(0, 0, 128, 1.0)",
    ]);
  });

  it.each([
    [0, "#000000"],
    [0.5, "#800000"],
    [0.0625, "#100000"],
    [0.2, "#333333"],
    [0.9999999999, "#ffffff"],
  ])("turns the random number %d into the colour %s", (random, expected) => {
    jest.spyOn(Math, "random").mockReturnValue(random);
    expect(randomColorGenerator()).toBe(expected);
  });
});

const TIME_WINDOWS: [number, string, string, string, string, number, number, boolean, number][] = [
  [0, "YEAR", "1Y", "year", "month", 2, 31536000000, true, 2000],
  [1, "MONTH_9", "9M", "month", "day", 4, 23328000000, true, 1200],
  [2, "MONTH_6", "6M", "month", "day", 4, 15552000000, true, 1200],
  [3, "MONTH_3", "3M", "month", "day", 4, 7776000000, true, 1200],
  [4, "MONTH_1", "1M", "month", "day", 4, 2592000000, true, 800],
  [5, "WEEK2", "2w", "week", "day", 2, 1209600000, true, 800],
  [6, "WEEK1", "1w", "week", "day", 2, 604800000, true, 800],
  [7, "DAY25", "2.5d", "day", "hour", 12, 216000000, true, 800],
  [8, "DAY1", "1d", "day", "hour", 3, 86400000, true, 800],
  [9, "HOUR18", "18h", "hour", "hour", 2, 64800000, true, 800],
  [10, "HOUR12", "12h", "hour", "hour", 2, 43200000, true, 800],
  [11, "HOUR_8", "8h", "hour", "hour", 2, 28800000, true, 800],
  [12, "HOUR_4", "4h", "hour", "hour", 2, 14400000, true, 400],
  [13, "HOUR2", "2h", "hour", "minute", 15, 7200000, true, 400],
  [14, "HOUR1", "1h", "hour", "minute", 15, 3600000, false, 200],
  [15, "MIN_30", "30m", "minute", "minute", 3, 1800000, false, 200],
  [16, "MIN10", "10m", "minute", "minute", 2, 600000, false, 50],
  [17, "MIN_5", "5m", "minute", "second", 30, 300000, false, 50],
  [18, "MIN1", "1m", "minute", "second", 15, 60000, false, 50],
  [19, "SEG_30", "30s", "second", "second", 3, 30000, false, 50],
];

describe("time window preferences", () => {
  it("defines exactly the known windows", () => {
    expect(TIME_AXIS_PREFERENCES).toHaveLength(TIME_WINDOWS.length);
    expect(Object.keys(TIME_IDS)).toEqual(TIME_WINDOWS.map(([, name]) => name));
  });

  it.each(TIME_WINDOWS)(
    "stores window %d (%s, %s) at the index of its id",
    (id, name, text, totalUnit, unit, unitStepSize, milliseconds, optimized, bins) => {
      expect(TIME_IDS[name as keyof typeof TIME_IDS]).toBe(id);
      expect(TIME_AXIS_PREFERENCES[id]).toEqual({
        id,
        text,
        totalUnit,
        unit,
        unitStepSize,
        milliseconds,
        optimized,
        diff: true,
        bins,
      });
    }
  );

  it("is shared with the chart utilities", () => {
    expect(chartUtils.timeAxisPreferences).toBe(TIME_AXIS_PREFERENCES);
    expect(chartUtils.timeIDs).toBe(TIME_IDS);
    expect(chartUtils.timeAxisID).toBe("x-axis-0");
    expect(DefaultBinSize).toBe(800);
  });
});

describe("time unit conversion", () => {
  it.each([
    ["second", SECOND],
    ["minute", MINUTE],
    ["hour", HOUR],
    ["day", DAY],
    ["week", WEEK],
    ["month", MONTH],
    ["year", YEAR],
  ])("converts a %s to %d milliseconds", (unit, expected) => {
    expect(chartUtils.getMilliseconds(1, unit)).toBe(expected);
    expect(chartUtils.getMilliseconds(2.5, unit)).toBe(2.5 * expected);
    expect(chartUtils.getMilliseconds(0, unit)).toBe(0);
  });

  it.each(["millisecond", "Hour", "", undefined])("throws plain text for the unit %p", (unit) => {
    let reason: unknown;
    try {
      chartUtils.getMilliseconds(1, unit);
    } catch (thrown) {
      reason = thrown;
    }
    expect(reason).toBe("Milliseconds conversion not impplemented");
  });

  it.each([
    [SECOND, "1", "second"],
    [MINUTE - 1, "59.999", "second"],
    [MINUTE, "1", "minute"],
    [HOUR - MINUTE, "59", "minute"],
    [HOUR, "1", "hour"],
    [DAY - HOUR, "23", "hour"],
    [DAY, "1", "day"],
    [2.5 * DAY, "2.5", "day"],
    [WEEK - DAY, "6", "day"],
    [WEEK, "1", "week"],
    [4 * WEEK, "4", "week"],
    [MONTH, "1", "month"],
    [12 * MONTH, "12", "month"],
    [YEAR, "1", "year"],
    [10 * YEAR, "10", "year"],
  ])("describes %d ms as %s %s", (milliseconds, value, unit) => {
    expect(chartUtils.millisecondsToValUnit(milliseconds)).toEqual([value, unit]);
  });

  it.each([
    [MINUTE, "second"],
    [HOUR, "minute"],
    [DAY, "hour"],
    [WEEK, "day"],
    [MONTH, "week"],
    [YEAR, "month"],
  ])("uses the smaller unit one millisecond below %d ms", (milliseconds, smallerUnit) => {
    expect(chartUtils.millisecondsToValUnit(milliseconds - 1)[1]).toBe(smallerUnit);
  });

  describe("known bug: intervals below one second have no unit", () => {
    it.each([SECOND - 1, 1, 0, -MINUTE])("describes %d ms as one of a blank unit", (milliseconds) => {
      expect(chartUtils.millisecondsToValUnit(milliseconds)).toEqual(["1", " "]);
    });

    it("cannot choose axis steps for the blank unit", () => {
      expect(() => chartUtils.getUnit(1, " ")).toThrow("Unit conversion not impplemented");
      expect(() => chartUtils.getUnitStepSize(1, " ")).toThrow("Unit conversion not impplemented");
    });
  });
});

describe("axis steps", () => {
  it.each([
    [1, "year", "month", 2],
    [1, "month", "day", 4],
    [9, "month", "day", 4],
    [1, "week", "day", 2],
    [1, "day", "hour", 3],
    [2.49, "day", "hour", 3],
    [2.5, "day", "hour", 12],
    [1, "hour", "minute", 15],
    [3.99, "hour", "minute", 15],
    [4, "hour", "hour", 2],
    [1, "minute", "second", 15],
    [9.99, "minute", "second", 15],
    [10, "minute", "minute", 3],
    [30, "second", "second", 3],
  ])("divides %d %s into %s steps of %d", (value, unit, stepUnit, stepSize) => {
    expect(chartUtils.getUnit(value, unit)).toBe(stepUnit);
    expect(chartUtils.getUnitStepSize(value, unit)).toBe(stepSize);
  });

  it.each(TIME_WINDOWS.filter(([id]) => id > 0))(
    "takes the steps of window %d (%s) from the preferences, whatever the unit",
    (id, _name, _text, _totalUnit, unit, unitStepSize) => {
      expect(chartUtils.getUnit(1, "invalid", id)).toBe(unit);
      expect(chartUtils.getUnitStepSize(1, "invalid", id)).toBe(unitStepSize);
    }
  );

  describe("known bug: the one year window has id zero and is treated as missing", () => {
    it("falls back to the value and unit", () => {
      expect(chartUtils.getUnit(1, "hour", TIME_IDS.YEAR)).toBe("minute");
      expect(chartUtils.getUnitStepSize(1, "hour", TIME_IDS.YEAR)).toBe(15);
      expect(() => chartUtils.getUnit(undefined, undefined, TIME_IDS.YEAR)).toThrow("Unit conversion not impplemented");
    });
  });
});

describe("tooltip position", () => {
  const tooltip = { width: 100, height: 40, _chart: { width: 500 } };

  it.each([
    ["to the right of the cursor", 200, 0, { x: 205, y: 85 }],
    ["to the right at the last position that fits", 390, 0, { x: 395, y: 85 }],
    ["to the left when it does not fit", 391, 0, { x: 286, y: 85 }],
    ["higher by a share of its height", 200, 0.5, { x: 205, y: 65 }],
    ["higher by its whole height", 391, 1, { x: 286, y: 45 }],
  ])("places the tooltip %s", (_description, x, factor, expected) => {
    expect(chartUtils.reboundTooltip(x, 80, tooltip, factor)).toEqual(expected);
  });

  it("registers a cursor positioner that ignores the tooltip height", () => {
    const positioner = Chart.Tooltip.positioners.cursor;
    expect(positioner.call(tooltip, [], { x: 200, y: 80 })).toEqual({ x: 205, y: 85 });
    expect(positioner.call(tooltip, [], { x: 450, y: 80 })).toEqual({ x: 345, y: 85 });
  });
});

describe("axis lookup", () => {
  const chart = {
    options: { scales: { yAxes: [{ id: "default" }, { id: "mA" }, { id: "V" }] } },
  } as unknown as Chart;

  it("finds the position of an added axis", () => {
    expect(findAxisIndexById(chart, "mA")).toBe(1);
    expect(findAxisIndexById(chart, "V")).toBe(2);
  });

  it.each(["default", "missing"])("reports the %s axis as not found", (axisId) => {
    expect(findAxisIndexById(chart, axisId)).toBeNull();
    expect(console.error).toHaveBeenCalledWith(`Failed to find index of axis ${axisId}`);
  });
});

describe("time axis preference objects", () => {
  it.each([
    [TimeUnits.Month, 9, "9M", "month", 23328000000],
    [TimeUnits.Week, 2, "2w", "week", 1209600000],
    [TimeUnits.Day, 1, "1d", "day", 86400000],
    [TimeUnits.Hour, 18, "18h", "hour", 64800000],
    [TimeUnits.Minute, 30, "30m", "minute", 1800000],
    [TimeUnits.Second, 30, "30s", "second", 30000],
  ])("describes an interval in units of %s", (timeUnit, interval, text, unit, milliseconds) => {
    const preference = new TimeAxisPreference(timeUnit, interval, 4, true, false, 1200);
    expect(preference.getText()).toBe(text);
    expect(preference.getUnit()).toBe(unit);
    expect(preference.getTimeInMilliseconds()).toBe(milliseconds);
    expect(preference.getUnitStepSize()).toBe(4);
    expect(preference.getBins()).toBe(1200);
    expect(preference.isOptimized()).toBe(true);
    expect(preference.isdiffted()).toBe(false);
  });

  it("changes the optimise and difference flags independently", () => {
    const preference = new TimeAxisPreference(TimeUnits.Hour, 1, 2, true, false, 400);
    preference.setOptimized(false);
    expect([preference.isOptimized(), preference.isdiffted()]).toEqual([false, false]);
    preference.setdiffted(true);
    expect([preference.isOptimized(), preference.isdiffted()]).toEqual([false, true]);
  });

  it("rejects an unknown unit", () => {
    expect(() => new TimeAxisPreference("decade" as TimeUnits, 1, 2, true, false, 400)).toThrow(
      "Conversion not impplemented for time unit decade"
    );
  });

  describe("known bug: yearly intervals cannot be created", () => {
    it("throws for a preference in years", () => {
      expect(() => new TimeAxisPreference(TimeUnits.Year, 1, 2, true, false, 2000)).toThrow(
        "Conversion not impplemented for time unit year"
      );
    });

    it("prevents the preferences map from loading", () => {
      expect(() => require("../utility/TimeAxis")).toThrow("Conversion not impplemented for time unit year");
    });
  });
});

describe("time axis constants", () => {
  it("identifies the time axis of the chart", () => {
    expect(TimeAxisID).toBe("x-axis-0");
    expect(TimeAxisIndex).toBe(0);
  });

  it("lists the units from the longest to the shortest", () => {
    expect(Object.entries(TimeUnits)).toEqual([
      ["Year", "year"],
      ["Month", "month"],
      ["Week", "week"],
      ["Day", "day"],
      ["Hour", "hour"],
      ["Minute", "minute"],
      ["Second", "second"],
    ]);
  });

  it("numbers its own window ids, which differ from the preferences after 30 minutes", () => {
    expect(Object.values(TimeID).filter((value) => typeof value === "string")).toEqual([
      "YEAR",
      "MONTH_9",
      "MONTH_6",
      "MONTH_3",
      "MONTH_1",
      "WEEK_2",
      "WEEK_1",
      "DAY_25",
      "DAY_1",
      "HOUR_18",
      "HOUR_12",
      "HOUR_8",
      "HOUR_4",
      "HOUR_2",
      "HOUR_1",
      "MIN_30",
      "MIN_5",
      "SEG_30",
    ]);
    expect([TimeID.MIN_30, TimeID.MIN_5, TimeID.SEG_30]).toEqual([15, 16, 17]);
  });
});
