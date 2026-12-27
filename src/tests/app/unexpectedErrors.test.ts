// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { reportUnexpectedErrors } from "../../app/unexpectedErrors";

const target = new EventTarget();
const notify = vi.fn();
const stop = reportUnexpectedErrors(target, notify);
afterEach(() => notify.mockClear());

const rejection = (reason: unknown) => Object.assign(new Event("unhandledrejection"), { reason });

test("an error that nothing caught becomes one alert, however often it repeats", () => {
  target.dispatchEvent(new ErrorEvent("error", { error: new Error("Broken") }));
  target.dispatchEvent(new ErrorEvent("error", { error: new Error("Broken") }));
  target.dispatchEvent(rejection(new Error("Refused")));
  expect(notify.mock.calls).toEqual([
    ["error", "Unexpected error", "Error: Broken"],
    ["error", "Unexpected error", "Error: Refused"],
  ]);
});

test("messages of the browser without an error are left out", () => {
  target.dispatchEvent(new ErrorEvent("error", { message: "ResizeObserver loop completed" }));
  expect(notify).not.toHaveBeenCalled();
});

test("it can be stopped", () => {
  stop();
  target.dispatchEvent(rejection(new Error("Late")));
  expect(notify).not.toHaveBeenCalled();
});
