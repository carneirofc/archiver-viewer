import { vi } from "vitest";
import { recordingContext } from "./recordingContext";

const PLOT_WIDTH = 1000;
const PLOT_HEIGHT = 500;

class IdleResizeObserver implements ResizeObserver {
  observe(): void {}

  unobserve(): void {}

  disconnect(): void {}
}

class EmptyPath {
  moveTo(): void {}

  lineTo(): void {}
}

export function stubDrawingSurface(): void {
  vi.stubGlobal("ResizeObserver", IdleResizeObserver);
  vi.stubGlobal("Path2D", EmptyPath);
  vi.stubGlobal("matchMedia", () => new EventTarget());
  vi.stubGlobal("requestAnimationFrame", (task: FrameRequestCallback) => setTimeout(() => task(0), 0));
  vi.stubGlobal("cancelAnimationFrame", (frame: number) => clearTimeout(frame));
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(PLOT_WIDTH);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(PLOT_HEIGHT);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => recordingContext().context);
  HTMLElement.prototype.setPointerCapture = () => undefined;
}
