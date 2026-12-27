import { expect, test } from "vitest";
import { buildPyramid, readExtent } from "../../core/pyramid";

const LENGTH = 5000;
const values = Float64Array.from({ length: LENGTH }, (_, index) =>
  index % 97 === 0 ? NaN : Math.sin(index * 12.9898) * 1000
);

function scannedExtent(from: number, to: number) {
  const finite = [...values.slice(from, to)].filter(Number.isFinite);
  return { low: Math.min(...finite), high: Math.max(...finite) };
}

function extentBetween(from: number, to: number) {
  const extent = { low: 0, high: 0 };
  readExtent(buildPyramid(values), from, to, extent);
  return extent;
}

test.each([
  [0, LENGTH],
  [0, 16],
  [1, 15],
  [15, 17],
  [16, 32],
  [255, 257],
  [256, 4096],
  [3, 4999],
  [4095, 4097],
  [4999, 5000],
])("the extent from %i to %i is the one a full scan finds", (from, to) => {
  expect(extentBetween(from, to)).toEqual(scannedExtent(from, to));
});

test("an empty range has no extent", () => {
  expect(extentBetween(7, 7)).toEqual({ low: Infinity, high: -Infinity });
});

test("a range without numbers has no extent", () => {
  expect(extentBetween(97, 98)).toEqual({ low: Infinity, high: -Infinity });
});

test("a range is read in few steps however long it is", () => {
  const million = buildPyramid(new Float64Array(1_000_000));
  let reads = 0;
  const counted = million.map(({ lows, highs }) => ({
    lows: new Proxy(lows, {
      get: (target, key) => {
        reads++;
        return Reflect.get(target, key, target) as unknown;
      },
    }),
    highs,
  }));
  readExtent(counted, 1, 999_999, { low: 0, high: 0 });
  expect(reads).toBeLessThan(500);
});
