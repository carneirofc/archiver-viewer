import { describe, expect, test } from "vitest";
import { type ColumnSummary, summarizeColumns } from "../../core/columnSummary";
import { samplesOf } from "./columns";

const drawn = ({ count, columns, lows, highs, lasts }: ColumnSummary) =>
  Array.from({ length: count }, (_, index) => [columns[index], lows[index], highs[index], lasts[index]]);

const window = { start: 0, end: 100 };

describe("samples summarised by column", () => {
  test("each column keeps its lowest, highest and last value", () => {
    const samples = samplesOf([0, 5], [3, 1], [9, 3], [10, 7], [55, 2]);
    expect(drawn(summarizeColumns(samples, window, 10))).toEqual([
      [0, 1, 5, 3],
      [1, 7, 7, 7],
      [5, 2, 2, 2],
    ]);
  });

  test.each([
    ["the last sample before it", samplesOf([-30, 4], [-20, 6], [50, 1]), 6],
    ["nothing after a text", samplesOf([-20, 6], [-10, "off"], [50, 1]), NaN],
    ["the first sample when none is earlier", samplesOf([50, 1], [60, 2]), 1],
    ["nothing when every sample is later", samplesOf([150, 1]), NaN],
    ["nothing without samples", samplesOf(), NaN],
  ])("the start holds %s", (_description, samples, before) => {
    expect(summarizeColumns(samples, window, 10).before).toBe(before);
  });

  test("a sample at the end is in the last column and later ones are left out", () => {
    expect(drawn(summarizeColumns(samplesOf([99, 1], [100, 9], [101, 50]), window, 10))).toEqual([[9, 1, 9, 9]]);
  });

  test("a text has no height and ends the value held before it", () => {
    expect(drawn(summarizeColumns(samplesOf([1, "off"], [12, 3], [13, "off"]), window, 10))).toEqual([
      [0, NaN, NaN, NaN],
      [1, 3, 3, NaN],
    ]);
  });

  test("a spike of one sample among many is kept", () => {
    const rows = Array.from({ length: 100_000 }, (_, index) => [index / 1000, index === 54_321 ? 99 : 0] as const);
    const { highs, columns, count } = summarizeColumns(samplesOf(...rows), window, 100);
    const spike = highs.slice(0, count).indexOf(99);
    expect(columns[spike]).toBe(54);
  });

  test("no column appears twice, whatever the length of the window", () => {
    const repeated = Array.from({ length: 300 }, (_, index) => {
      const start = 1_710_082_800_000 + index * 7;
      const end = start + 600_000 + index * 13;
      const rows = Array.from(
        { length: 2_000 },
        (_unused, row) => [start + (row * (end - start)) / 1_999, row] as const
      );
      const { columns, count } = summarizeColumns(samplesOf(...rows), { start, end }, 977);
      return count - new Set(columns.slice(0, count)).size;
    });
    expect(Math.max(...repeated)).toBe(0);
  });
});
