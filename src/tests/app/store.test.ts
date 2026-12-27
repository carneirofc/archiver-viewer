import { expect, test, vi } from "vitest";
import { createStore } from "../../app/store";

test("listeners hear changes until they leave", () => {
  const store = createStore(1);
  const listener = vi.fn();
  const leave = store.subscribe(listener);
  store.set((value) => value + 1);
  store.set((value) => value);
  leave();
  store.set((value) => value + 1);
  expect(store.get()).toBe(3);
  expect(listener).toHaveBeenCalledTimes(1);
});
