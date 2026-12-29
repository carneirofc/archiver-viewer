import { describe, expect, test } from "vitest";
import {
  closestIndex,
  firstIndexAfter,
  firstIndexFrom,
  gapBefore,
  heldIndexAt,
  joinSamples,
  NO_SAMPLES,
  replaceSamplesFrom,
  sampleAt,
  samplesWithin,
  sliceSamples,
} from "../../core/samples";
import { LOST_UNKNOWN, lostAt, samplesOf, withLosses } from "./columns";

const samples = samplesOf([10, 1], [20, 2], [20, 3], [30, "off", 2, 7], [40, null, 3, 9]);

describe("finding a sample by its time", () => {
  test.each([
    [5, 0],
    [10, 0],
    [20, 1],
    [21, 3],
    [41, 5],
  ])("the first sample at or after %i is number %i", (time, index) => {
    expect(firstIndexFrom(samples, time)).toBe(index);
  });

  test.each([
    [5, 0],
    [10, 1],
    [20, 3],
    [40, 5],
  ])("the first sample after %i is number %i", (time, index) => {
    expect(firstIndexAfter(samples, time)).toBe(index);
  });

  test("the last of the samples at the same time is the one that holds", () => {
    expect(heldIndexAt(samples, 25)).toBe(2);
  });

  test("nothing holds before the first sample", () => {
    expect(heldIndexAt(samples, 9)).toBe(-1);
  });

  test.each([
    [0, 0],
    [14, 0],
    [15, 0],
    [16, 1],
    [99, 4],
  ])("the sample closest to %i is number %i", (time, index) => {
    expect(closestIndex(samples, time)).toBe(index);
  });

  test("no sample is close when there are none", () => {
    expect(closestIndex(NO_SAMPLES, 10)).toBe(-1);
  });
});

test("a sample keeps the text and the codes the archiver sent", () => {
  expect([0, 3, 4].map((index) => sampleAt(samples, index))).toEqual([
    { time: 10, value: 1, severity: 0, status: 0 },
    { time: 30, value: "off", severity: 2, status: 7 },
    { time: 40, value: null, severity: 3, status: 9 },
  ]);
});

describe("cutting", () => {
  test("a part keeps its texts at their new places", () => {
    const part = sliceSamples(samples, 2, 4);
    expect([0, 1].map((index) => sampleAt(part, index).value)).toEqual([3, "off"]);
    expect(part.length).toBe(2);
    expect(part.specials.size).toBe(1);
  });

  test("the whole is returned without a copy", () => {
    expect(sliceSamples(samples, 0, 5)).toBe(samples);
  });

  test("a window includes the sample that holds at its start and the one at its end", () => {
    expect([...samplesWithin(samples, { start: 25, end: 40 }).times]).toEqual([20, 30, 40]);
  });
});

describe("joining", () => {
  test("later samples follow and repeated ones are dropped", () => {
    const later = samplesOf([30, "off", 2, 7], [40, null, 3, 9], [50, "on"], [60, 6]);
    const joined = joinSamples(samples, later);
    expect([...joined.times]).toEqual([10, 20, 20, 30, 40, 50, 60]);
    expect([...joined.specials]).toEqual([
      [3, "off"],
      [4, null],
      [5, "on"],
    ]);
    expect([...joined.severities]).toEqual([0, 0, 0, 2, 3, 0, 0]);
  });

  test("joining with nothing copies nothing", () => {
    expect(joinSamples(NO_SAMPLES, samples)).toBe(samples);
    expect(joinSamples(samples, NO_SAMPLES)).toBe(samples);
    expect(joinSamples(samples, samples)).toBe(samples);
  });
});

describe("a reply that repeats the end", () => {
  const held = samplesOf([1, 10], [5, 50], [9, 90]);

  test("it replaces what was held from there on", () => {
    const joined = replaceSamplesFrom(held, 5, samplesOf([1, 10], [6, 60], [9, "off"], [12, 120, 2]));
    expect(Array.from(joined.times)).toEqual([1, 6, 9, 12]);
    expect(Array.from(joined.severities)).toEqual([0, 0, 0, 2]);
    expect([sampleAt(joined, 1).value, sampleAt(joined, 2).value]).toEqual([60, "off"]);
  });

  test("a sample before that time which was not known is added", () => {
    expect(Array.from(replaceSamplesFrom(held, 9, samplesOf([8, 80], [9, 90])).times)).toEqual([1, 5, 8, 9]);
  });

  test("two samples of the same millisecond are kept", () => {
    const joined = replaceSamplesFrom(held, 9, samplesOf([9, 90], [9, 91]));
    expect(Array.from(joined.values)).toEqual([10, 50, 90, 91]);
  });

  test("the same samples again change nothing", () => {
    expect(replaceSamplesFrom(held, 5, samplesOf([5, 50], [9, 90]))).toBe(held);
    expect(replaceSamplesFrom(held, 5, samplesOf())).toBe(held);
    const text = samplesOf([1, 1], [5, "on"]);
    expect(replaceSamplesFrom(text, 5, samplesOf([5, "on"]))).toBe(text);
    expect(replaceSamplesFrom(text, 5, samplesOf([5, "off"]))).not.toBe(text);
  });

  test("a held sample that the reply no longer has disappears with its text", () => {
    const joined = replaceSamplesFrom(samplesOf([1, 1], [5, "off"], [9, 9]), 4, samplesOf([1, 1], [9, 9]));
    expect([Array.from(joined.times), joined.specials.size]).toEqual([[1, 9], 0]);
  });
});

describe("a sample after a loss", () => {
  const samples = withLosses(samplesOf([1, 5], [2, 6], [9, 7]), [2, lostAt(4)]);

  test("has a gap before it, from the loss on", () => {
    expect(gapBefore(samples, 2)).toEqual({ start: 4, end: 9, isRecorded: true });
    expect(gapBefore(withLosses(samples, [2, LOST_UNKNOWN]), 2)).toEqual({ start: 2, end: 9, isRecorded: false });
    expect(gapBefore(samples, 1)).toBeNull();
    expect(gapBefore(withLosses(samples, [0, LOST_UNKNOWN]), 0)).toBeNull();
  });

  test("keeps it when samples are cut and joined", () => {
    const gap = { start: 4, end: 9, isRecorded: true };
    expect(gapBefore(sliceSamples(samples, 1, 3), 1)).toEqual(gap);
    expect(gapBefore(joinSamples(samplesOf([0, 1]), samples), 3)).toEqual(gap);
    expect(gapBefore(joinSamples(samples, samplesOf([10, 1])), 2)).toEqual(gap);
    expect(gapBefore(replaceSamplesFrom(samplesOf([1, 5], [2, 6]), 2, sliceSamples(samples, 1, 3)), 2)).toEqual(gap);
  });
});
