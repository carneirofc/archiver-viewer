interface ProbeState {
  lastActivity: number;
  longestTask: number;
  drawnAt: Record<string, number>;
}

declare global {
  interface Window {
    benchProbe: ProbeState;
  }
}

export function installProbe(): void {
  const probe: ProbeState = { lastActivity: 0, longestTask: 0, drawnAt: {} };
  window.benchProbe = probe;

  new PerformanceObserver((list) => {
    for (const { startTime, duration } of list.getEntries()) {
      probe.lastActivity = Math.max(probe.lastActivity, startTime + duration);
      probe.longestTask = Math.max(probe.longestTask, duration);
    }
  }).observe({ type: "longtask", buffered: true });

  for (const context of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
    const prototype = context.prototype as Record<
      "stroke" | "drawImage",
      (this: CanvasRenderingContext2D, ...drawn: unknown[]) => void
    >;
    const { stroke, drawImage } = prototype;
    prototype.drawImage = function (...image) {
      drawImage.apply(this, image);
      probe.lastActivity = performance.now();
    };
    prototype.stroke = function (...path) {
      stroke.apply(this, path);
      probe.lastActivity = performance.now();
      if (typeof this.strokeStyle === "string") {
        probe.drawnAt[this.strokeStyle] ??= probe.lastActivity;
      }
    };
  }
}
