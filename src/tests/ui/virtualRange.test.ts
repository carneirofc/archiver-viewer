import { describe, expect, test } from "vitest";
import { scrollTopOfRow, TALLEST_CONTENT, virtualRange } from "../../ui/controls/virtualRange";

const heightOf = ({ first, last, before, after }: ReturnType<typeof virtualRange>, rowHeight: number) =>
  before + (last - first) * rowHeight + after;

describe("a table that fits in the page", () => {
  const table = { count: 1000, rowHeight: 26, visible: 20 };

  test.each([0, 26 * 500, 26 * 980])("at %i pixels the rows in sight are drawn", (scrollTop) => {
    const range = virtualRange(table, scrollTop);
    const top = scrollTop / 26;
    expect(range.first).toBeLessThanOrEqual(top);
    expect(range.last).toBeGreaterThanOrEqual(Math.min(1000, top + 20));
    expect(range.before).toBe(range.first * 26);
    expect(heightOf(range, 26)).toBe(26_000);
  });
});

describe("a table taller than a browser can scroll", () => {
  const table = { count: 2_000_000, rowHeight: 26, visible: 20 };
  const end = TALLEST_CONTENT - 20 * 26;

  test.each([0, 1234, end / 2, end])("at %d pixels it is not taller and the view is full", (scrollTop) => {
    const range = virtualRange(table, scrollTop);
    expect(heightOf(range, 26)).toBeCloseTo(TALLEST_CONTENT);
    expect(range.before).toBeLessThanOrEqual(scrollTop);
    expect(range.before + (range.last - range.first) * 26).toBeGreaterThanOrEqual(scrollTop + 20 * 26 - 1);
  });

  test("the first and the last row can be reached", () => {
    expect([virtualRange(table, 0).first, virtualRange(table, end).last]).toEqual([0, 2_000_000]);
  });

  test("scrolling to a row brings it into the page", () => {
    const { first, last } = virtualRange(table, scrollTopOfRow(table, 1_500_000));
    expect(first <= 1_500_000 && last > 1_500_000).toBe(true);
  });
});
