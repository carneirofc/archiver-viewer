import { afterEach, expect, test, vi } from "vitest";
import { onFontsLoaded } from "../../ui/theme";

afterEach(() => Reflect.deleteProperty(document, "fonts"));

test("the chart is drawn again when its font arrives, until the viewer closes", () => {
  const fonts = new EventTarget();
  Object.defineProperty(document, "fonts", { value: fonts, configurable: true });
  const redraw = vi.fn();
  const stop = onFontsLoaded(redraw);
  fonts.dispatchEvent(new Event("loadingdone"));
  expect(redraw).toHaveBeenCalledTimes(1);
  stop();
  fonts.dispatchEvent(new Event("loadingdone"));
  expect(redraw).toHaveBeenCalledTimes(1);
});

test("a browser that cannot report its fonts still opens the viewer", () => {
  expect(() => onFontsLoaded(vi.fn())()).not.toThrow();
});
