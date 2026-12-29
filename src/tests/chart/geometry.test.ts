import { describe, expect, test } from "vitest";
import { alarmRuns } from "../../chart/alarmRuns";
import { drag, IDLE, press } from "../../chart/gesture";
import { layOut, timeOfX, xOfTime } from "../../chart/layout";
import { nearestSeries, valueAt } from "../../chart/nearest";
import type { Scale } from "../../chart/scale";
import { type PathSink, traceSteps } from "../../chart/tracePath";
import { summarizeColumns } from "../../core/columnSummary";
import type { Samples } from "../../core/samples";
import { LOST_UNKNOWN, lostAt, type Row, samplesOf, withLosses } from "../core/columns";
import { axisOf, seriesOf } from "./scene";

const window = { start: 0, end: 100 };

describe("layout", () => {
  test("each axis has its own strip when there is room", () => {
    const { separate, lanes, floor } = layOut(1000, 626, 3, true);
    expect(separate).toBe(true);
    expect(lanes.map(({ laneTop }) => laneTop)).toEqual([0, 200, 400]);
    expect(lanes.every(({ top, bottom }) => top < bottom && bottom < floor)).toBe(true);
  });

  test("axes share the plot when the strips would be too low", () => {
    const { separate, lanes, left } = layOut(1000, 326, 5, true);
    expect(separate).toBe(false);
    expect(new Set(lanes.map(({ top }) => top)).size).toBe(1);
    expect(lanes.map(({ labelRight }) => labelRight)).toEqual([342, 274, 206, 138, 70]);
    expect(left).toBe(350);
  });

  test("labels never take more than two fifths of the width", () => {
    const { lanes, left } = layOut(500, 400, 9, false);
    expect(left).toBeLessThan(500 * 0.4);
    expect(lanes.filter(({ labelRight }) => labelRight !== null)).toHaveLength(2);
  });

  test("a very small plot still has a drawable area", () => {
    const { left, right, lanes } = layOut(10, 10, 1, true);
    expect(right).toBeGreaterThan(left);
    expect(lanes[0].bottom).toBeGreaterThan(lanes[0].top);
  });

  test("positions and times are each other's inverse and stay inside", () => {
    const layout = layOut(1000, 626, 1, true);
    expect(timeOfX(layout, window, xOfTime(layout, window, 40))).toBeCloseTo(40);
    expect(timeOfX(layout, window, 0)).toBe(0);
    expect(timeOfX(layout, window, 5000)).toBe(100);
  });
});

describe("gestures", () => {
  test("a small move is still a click", () => {
    expect(drag(press(50), 53, "pan")).toEqual(press(50));
  });

  test("a longer move pans or selects", () => {
    expect(drag(press(50), 54, "pan")).toEqual({ kind: "panning", from: 50, to: 54 });
    expect(drag(press(50), 40, "select")).toEqual({ kind: "selecting", from: 50, to: 40 });
  });

  test("a drag keeps its kind when the mode changes or it returns", () => {
    expect(drag(drag(press(50), 60, "pan"), 51, "select")).toEqual({ kind: "panning", from: 50, to: 51 });
  });

  test("nothing is dragged without a press", () => {
    expect(drag(IDLE, 60, "pan")).toBe(IDLE);
  });
});

describe("the path of a line", () => {
  const pathBetween = (from: number, to: number, ...rows: Row[]) => {
    const points: string[] = [];
    const sink: PathSink = { moveTo: (x, y) => points.push(`M${x},${y}`), lineTo: (x, y) => points.push(`L${x},${y}`) };
    traceSteps(summarizeColumns(samplesOf(...rows), window, 10), (value) => value, { from, to }, sink);
    return points.join(" ");
  };
  const pathOf = (...rows: Row[]) => pathBetween(0, 10, ...rows);

  test("a single sample between two gaps can be seen", () => {
    expect(pathOf([40, "off"], [52, 5], [54, "off"])).toBe("M5.5,5 L6.5,5");
  });

  test("a value holds until the next one", () => {
    expect(pathOf([0, 5], [50, 8])).toBe("M0,5 L0.5,5 L0.5,5 L5.5,5 L5.5,8 L10,8");
  });

  test("the value held at the start enters from the left", () => {
    expect(pathOf([-5, 5], [50, 8])).toBe("M0,5 L5.5,5 L5.5,8 L10,8");
  });

  test("several values in a column draw its whole height and leave from the last", () => {
    expect(pathOf([50, 5], [51, 9], [52, 1], [53, 4])).toBe("M0,5 L5.5,5 L5.5,9 L5.5,1 L5.5,4 L10,4");
  });

  test("a sample without a number leaves a gap until the next number", () => {
    expect(pathOf([0, 5], [30, "NaN"], [70, 8])).toBe("M0,5 L0.5,5 L0.5,5 L3.5,5 M7.5,8 L10,8");
  });

  const pathWithLoss = (samples: Samples) => {
    const points: string[] = [];
    const sink: PathSink = {
      moveTo: (x, y) => points.push(`M${x},${y}`),
      lineTo: (x, y) => points.push(`L${x},${y}`),
    };
    traceSteps(summarizeColumns(samples, window, 10), (value) => value, { from: 0, to: 10 }, sink);
    return points.join(" ");
  };

  test("it ends where the archiver lost the PV and goes on at the next sample", () => {
    const samples = samplesOf([-5, 5], [70, 8]);
    expect(pathWithLoss(withLosses(samples, [1, lostAt(32)]))).toBe("M0,5 L3.2,5 M7.5,8 L10,8");
  });

  test("without the time of the loss it ends at the last sample, which can still be seen", () => {
    const samples = samplesOf([-5, 5], [20, 6], [70, 8]);
    expect(pathWithLoss(withLosses(samples, [2, LOST_UNKNOWN]))).toBe("M0,5 L2.5,5 L2.5,6 L3.5,6 M7.5,8 L10,8");
  });

  test("a loss before the start or until after the end is a gap too", () => {
    expect(pathWithLoss(withLosses(samplesOf([-50, 5], [70, 8]), [1, lostAt(-20)]))).toBe("M7.5,8 L10,8");
    expect(pathWithLoss(withLosses(samplesOf([20, 5], [170, 8]), [1, lostAt(60)]))).toBe("M0,5 L2.5,5 L2.5,5 L6,5");
    expect(pathWithLoss(withLosses(samplesOf([-50, 5], [170, 8]), [1, LOST_UNKNOWN]))).toBe("");
  });

  test("a sample that is older than the loss was valid until the next one", () => {
    const samples = samplesOf([0, 5], [50, 8]);
    expect(pathWithLoss(withLosses(samples, [1, lostAt(60)]))).toBe(pathOf([0, 5], [50, 8]));
  });

  test("it begins and ends where the answers do", () => {
    expect(pathBetween(2, 7, [30, 5], [50, 8])).toBe("M2,5 L3.5,5 L3.5,5 L5.5,5 L5.5,8 L7,8");
    expect(pathBetween(0, 7, [-5, 5])).toBe("M0,5 L7,5");
  });

  test("nothing is drawn without answers", () => {
    expect(pathBetween(0, 0, [-5, 5])).toBe("");
  });

  test("a gap can reach both ends", () => {
    expect(pathOf([-5, "off"], [30, 5], [50, "off"])).toBe("M3.5,5 L5.5,5");
  });

  test("nothing is drawn without values", () => {
    expect(pathOf([50, "off"])).toBe("");
  });
});

describe("the closest series", () => {
  const scale: Scale = { low: 0, high: 10, logarithmic: false, top: 0, bottom: 100 };
  const low = seriesOf([[0, 1]], { name: "LOW" });
  const high = seriesOf([[0, 9]], { name: "HIGH" });
  const text = seriesOf([[0, "off"]], { name: "TEXT" });

  test("it is chosen by height on a shared plot", () => {
    const layout = layOut(1000, 400, 2, false);
    const closest = (y: number) =>
      nearestSeries([axisOf([low]), axisOf([high])], [scale, scale], layout, window, 50, y)?.name;
    expect([15, 85].map(closest)).toEqual(["HIGH", "LOW"]);
  });

  test("it belongs to the strip under the pointer", () => {
    const layout = layOut(1000, 626, 2, true);
    const closest = (y: number) =>
      nearestSeries([axisOf([low]), axisOf([high])], [scale, scale], layout, window, 50, y)?.name;
    expect([15, 500].map(closest)).toEqual(["LOW", "HIGH"]);
  });

  test("a series without a number is at the bottom", () => {
    const layout = layOut(1000, 400, 1, false);
    expect(nearestSeries([axisOf([high, text])], [scale], layout, window, 50, 99)?.name).toBe("TEXT");
    expect(nearestSeries([], [], layout, window, 50, 99)).toBeNull();
  });

  test("its value is the number, the text or nothing", () => {
    expect(valueAt(seriesOf([[0, 9]], { offset: 4 }), 50, window)).toBe(5);
    expect(valueAt(text, 50, window)).toBe("off");
    expect(valueAt(seriesOf([]), 50, window)).toBeNull();
  });

  test("it has no value while the archiver had lost it", () => {
    const series = { ...seriesOf([]), samples: withLosses(samplesOf([0, 5], [70, 8]), [1, lostAt(30)]) };
    expect([30, 31, 69, 70].map((time) => valueAt(series, time, window))).toEqual([5, null, null, 8]);
  });

  test("it has no value outside the time that was answered", () => {
    const known = seriesOf([[10, 9]], { answered: { start: 5, end: 40 } });
    expect([4, 5, 40, 41].map((time) => valueAt(known, time, window))).toEqual([null, 9, 9, null]);
  });

  test("the first value holds back to the start, but not from a later window", () => {
    const inside = seriesOf([[60, 9]]);
    expect(valueAt(inside, 10, window)).toBe(9);
    expect(valueAt(inside, 10, { start: 0, end: 50 })).toBeNull();
  });
});

describe("alarm runs", () => {
  test("samples of the same severity are one run until the next sample", () => {
    const samples = samplesOf([-10, 0, 1], [20, 0, 1], [30, 0, 2], [40, 0, 0], [90, 0, 3]);
    expect(alarmRuns(samples, window, 100)).toEqual([
      { severity: 1, from: 0, to: 30 },
      { severity: 2, from: 30, to: 40 },
      { severity: 3, from: 90, to: 100 },
    ]);
  });

  test("runs too close to tell apart are drawn as one", () => {
    const samples = samplesOf([10, 0, 1], [20, 0, 0], [21, 0, 1], [30, 0, 0]);
    expect(alarmRuns(samples, window, 20)).toEqual([{ severity: 1, from: 2, to: 6 }]);
  });

  test("codes the archiver did not send are not alarms", () => {
    expect(alarmRuns(samplesOf([10, 0, -1]), window, 100)).toEqual([]);
  });

  test("an alarm is not carried into the time that the archiver had lost the PV", () => {
    const samples = withLosses(samplesOf([0, 1, 2], [70, 1, 0]), [1, lostAt(30)]);
    expect(alarmRuns(samples, window, 10)).toEqual([{ severity: 2, from: 0, to: 3 }]);
  });

  test("an alarm is not carried past the time that was answered", () => {
    expect(alarmRuns(samplesOf([10, 0, 2]), window, 100, 40)).toEqual([{ severity: 2, from: 10, to: 40 }]);
  });

  test("a column shows only its highest severity, however many samples it holds", () => {
    const samples = samplesOf(...Array.from({ length: 50_000 }, (_, index) => [index / 500, 0, index % 4] as const));
    expect(alarmRuns(samples, window, 200)).toEqual([{ severity: 3, from: 0, to: 200 }]);
  });
});
