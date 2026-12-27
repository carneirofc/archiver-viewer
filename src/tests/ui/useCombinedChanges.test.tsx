import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type DelayOf, useCombinedChanges } from "../../ui/plot/useCombinedChanges";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const waits: DelayOf<object> = (_value, { waited }) => 200 - waited;
const doesNotWait = () => 0;

function start(delayOf: DelayOf<{ id: number }>) {
  const values = Array.from({ length: 11 }, (_, id) => ({ id }));
  const applied: number[] = [];
  const apply = ({ id }: { id: number }): void => void applied.push(id);
  const hook = renderHook(({ id, wait }) => useCombinedChanges(values[id], wait, apply), {
    initialProps: { id: 1, wait: delayOf },
  });
  const change = (id: number, wait = delayOf): void => hook.rerender({ id, wait });
  return { change, applied, unmount: hook.unmount };
}

test("a change is applied at once when it may not wait", () => {
  const { change, applied } = start(doesNotWait);
  change(2);
  expect(applied).toEqual([1, 2]);
});

test("changes that may wait are applied together, 200 ms after the first one", () => {
  const { change, applied } = start(waits);
  for (let id = 2; id <= 10; id++) {
    vi.advanceTimersByTime(24);
    change(id);
  }
  expect(applied).toEqual([9]);
  vi.advanceTimersByTime(200);
  expect(applied).toEqual([9, 10]);
});

test("a change that may not wait takes the waiting ones along", () => {
  const { change, applied } = start(waits);
  change(2);
  change(3, doesNotWait);
  vi.advanceTimersByTime(1000);
  expect(applied).toEqual([3]);
});

test("the same value is applied once", () => {
  const { change, applied } = start(doesNotWait);
  change(1, waits);
  change(1, () => 0);
  vi.advanceTimersByTime(1000);
  expect(applied).toEqual([1]);
});

test("the last applied value decides as well", () => {
  const { change, applied } = start((next, { applied: last, waited }) =>
    next.id > (last?.id ?? 0) + 1 ? 200 - waited : 0
  );
  change(2);
  change(4);
  expect(applied).toEqual([1, 2]);
  vi.advanceTimersByTime(200);
  expect(applied).toEqual([1, 2, 4]);
});

test("nothing is applied after the end", () => {
  const { applied, unmount } = start(waits);
  unmount();
  vi.advanceTimersByTime(1000);
  expect(applied).toEqual([]);
});
