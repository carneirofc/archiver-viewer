// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from "vitest";
import { browserAddress, cookiePreferences, downloadFile } from "../../app/browser";
import { systemClock } from "../../app/clock";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.cookie = "singleTip=; max-age=0";
});

test("the address is added to the history or replaced", () => {
  const before = history.length;
  browserAddress.push("?pv=FAKE:A");
  expect([browserAddress.read(), history.length]).toEqual(["?pv=FAKE:A", before + 1]);
  browserAddress.replace("?pv=FAKE:B");
  expect([browserAddress.read(), history.length]).toEqual(["?pv=FAKE:B", before + 1]);
});

describe("the tooltip choice", () => {
  test("it is one PV until something else is chosen", () => {
    expect(cookiePreferences.isSingleTooltip()).toBe(true);
    cookiePreferences.setSingleTooltip(false);
    expect(cookiePreferences.isSingleTooltip()).toBe(false);
    cookiePreferences.setSingleTooltip(true);
    expect(cookiePreferences.isSingleTooltip()).toBe(true);
  });

  test("other cookies do not matter", () => {
    document.cookie = "notsingleTip=false";
    expect(cookiePreferences.isSingleTooltip()).toBe(true);
  });
});

test("a file is downloaded under its name and released later", () => {
  vi.useFakeTimers();
  const revoke = vi.fn();
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:fake", revokeObjectURL: revoke }));
  const names: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function click(this: HTMLAnchorElement) {
    names.push(`${this.download} ${this.href}`);
  });
  downloadFile(new Blob(["x"]), "export.xlsx");
  expect([names, revoke.mock.calls.length]).toEqual([["export.xlsx blob:fake"], 0]);
  vi.runAllTimers();
  expect(revoke).toHaveBeenCalledWith("blob:fake");
});

test("the clock runs a task later, unless it is stopped", () => {
  vi.useFakeTimers();
  const [kept, stopped] = [vi.fn(), vi.fn()];
  const start = systemClock.now();
  systemClock.after(1000, kept);
  systemClock.after(1000, stopped)();
  vi.advanceTimersByTime(1000);
  expect([kept.mock.calls.length, stopped.mock.calls.length, systemClock.now() - start]).toEqual([1, 0, 1000]);
});
