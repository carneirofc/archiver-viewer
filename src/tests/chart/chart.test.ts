// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { type Chart, createChart } from "../../chart/chart";
import type { ChartScene } from "../../chart/scene";
import { stubDrawingSurface } from "./drawingSurface";
import { recordingContext } from "./recordingContext";
import { axisOf, seriesOf } from "./scene";
import { themeOf } from "./theme";

const LENGTH = 60_000;
const NOW = 10 * LENGTH;
const window_ = { start: 5 * LENGTH, end: 6 * LENGTH };

const sceneOf = (change: Partial<ChartScene> = {}): ChartScene => ({
  window: window_,
  axes: [axisOf([seriesOf([[window_.start, 5]])])],
  separate: true,
  reference: null,
  theme: themeOf(),
  ...change,
});

const frame = () => new Promise((resolve) => setTimeout(resolve, 5));

function layerOf(host: HTMLElement, name: string): HTMLElement {
  const layer = host.querySelector<HTMLElement>(`.${name}`);
  if (layer === null) {
    throw new Error(`The chart has no ${name}`);
  }
  return layer;
}

let chart: Chart | null = null;
beforeEach(stubDrawingSurface);
afterEach(() => {
  chart?.destroy();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function start(scene = sceneOf()) {
  const host = document.createElement("div");
  document.body.append(host);
  const events = {
    onLayout: vi.fn(),
    onCursor: vi.fn(),
    onPanning: vi.fn(),
    onPanned: vi.fn(),
    onSelected: vi.fn(),
    onClicked: vi.fn(),
    onFailed: vi.fn(),
    onRecovered: vi.fn(),
  };
  const created = createChart(host, events, { latestTime: () => NOW, formatCursor: String });
  chart = created;
  created.update(scene);
  await frame();
  const surface = layerOf(host, "cursor-layer");
  const pointer = (kind: "down" | "move" | "up" | "cancel", x: number, pointerId = 1) =>
    surface.dispatchEvent(new PointerEvent(`pointer${kind}`, { button: 0, pointerId, clientX: x, clientY: 100 }));
  return { chart: created, events, surface, pointer, layer: layerOf(host, "trace-layer") };
}

const cursorTime = (events: { onCursor: ReturnType<typeof vi.fn> }) =>
  (events.onCursor.mock.lastCall?.[0] as { time: number } | null)?.time;

describe("panning", () => {
  test("a cancelled pan returns to where it began", async () => {
    const { events, pointer } = await start();
    pointer("down", 300);
    pointer("move", 500);
    await frame();
    expect(events.onPanning.mock.lastCall?.[0]).toBeLessThan(0);
    pointer("cancel", 500);
    expect(events.onPanning.mock.lastCall).toEqual([0]);
    expect(events.onPanned).not.toHaveBeenCalled();
  });

  test("a second finger neither moves nor ends the pan of the first", async () => {
    const { events, pointer } = await start();
    pointer("down", 300);
    pointer("move", 400);
    await frame();
    const before = events.onPanning.mock.lastCall;
    pointer("down", 800, 2);
    pointer("move", 900, 2);
    pointer("up", 900, 2);
    await frame();
    expect(events.onPanning.mock.lastCall).toEqual(before);
    expect([events.onPanned, events.onClicked].map(({ mock }) => mock.calls.length)).toEqual([0, 0]);
    pointer("up", 400);
    expect(events.onPanned).toHaveBeenCalledTimes(1);
  });

  test("moves of the keyboard are collected until the keys are released", async () => {
    const { chart: shown, events } = await start();
    shown.nudge(-100);
    shown.nudge(-100);
    await frame();
    expect(events.onPanned).not.toHaveBeenCalled();
    shown.finishNudge();
    shown.finishNudge();
    expect(events.onPanned).toHaveBeenCalledTimes(1);
    expect(events.onPanned.mock.lastCall?.[0]).toBeLessThan(0);
  });

  test("the lines are drawn again before their edge comes into sight", async () => {
    const { layer, pointer } = await start();
    pointer("down", 100);
    for (const x of [500, 900, 1300, 1700, 2100, 2500]) {
      pointer("move", x);
      await frame();
    }
    const shift = Number(/translateX\((-?[\d.]+)px\)/.exec(layer.style.transform)?.[1]);
    const width = Number.parseFloat(layer.style.width);
    expect(width).toBeGreaterThan(0);
    expect(Math.abs(shift)).toBeLessThanOrEqual(width / 3);
  });
});

describe("selecting", () => {
  test("the end of the mode ends the selection", async () => {
    const { chart: shown, events, pointer } = await start();
    shown.setMode("select");
    pointer("down", 300);
    pointer("move", 500);
    shown.setMode("pan");
    pointer("up", 500);
    expect(events.onSelected).not.toHaveBeenCalled();
    expect(events.onClicked).not.toHaveBeenCalled();
  });

  test("an empty plot has nothing to select", async () => {
    const { chart: shown, events, pointer } = await start(sceneOf({ axes: [] }));
    shown.setMode("select");
    pointer("down", 300);
    pointer("move", 500);
    pointer("up", 500);
    expect(events.onSelected).not.toHaveBeenCalled();
  });
});

describe("the crosshair", () => {
  const later = sceneOf({ window: { start: 6 * LENGTH, end: 7 * LENGTH } });

  test("under the pointer it keeps its place when the window moves", async () => {
    const { chart: shown, events, pointer } = await start();
    pointer("move", 500);
    await frame();
    const before = cursorTime(events) ?? 0;
    shown.update(later);
    await frame();
    expect(cursorTime(events)).toBeCloseTo(before + LENGTH);
  });

  test("placed by the keyboard it keeps its time", async () => {
    const { chart: shown, events } = await start();
    shown.showCursor(window_.start + 1000);
    await frame();
    expect(cursorTime(events)).toBe(window_.start + 1000);
    shown.update(later);
    await frame();
    expect(events.onCursor.mock.lastCall).toEqual([null]);
  });
});

test("a pan and a selection give whole milliseconds", async () => {
  const { chart: shown, events, pointer } = await start();
  pointer("down", 500);
  pointer("move", 533.3);
  await frame();
  pointer("up", 533.3);
  shown.setMode("select");
  pointer("down", 300.7);
  pointer("move", 401.3);
  pointer("up", 401.3);
  const [panned] = events.onPanned.mock.lastCall as [number];
  const [selected] = events.onSelected.mock.lastCall as [{ start: number; end: number }];
  expect([panned, selected.start, selected.end].map(Number.isInteger)).toEqual([true, true, true]);
});

describe("clicks", () => {
  test("a click tells the time and the closest line", async () => {
    const { events, pointer } = await start();
    pointer("down", 500);
    pointer("move", 501);
    pointer("up", 501);
    const [point] = events.onClicked.mock.lastCall as [{ time: number; nearest: { name: string } | null }];
    expect(point.time).toBeGreaterThan(window_.start);
    expect(point.nearest?.name).toBe("FAKE:Demo");
    expect(events.onPanned).not.toHaveBeenCalled();
  });

  test("other buttons do nothing", async () => {
    const { events, surface } = await start();
    surface.dispatchEvent(new PointerEvent("pointerdown", { button: 2, clientX: 300 }));
    surface.dispatchEvent(new PointerEvent("pointerup", { button: 2, clientX: 300 }));
    expect(events.onClicked).not.toHaveBeenCalled();
  });

  test("the crosshair disappears with the pointer", async () => {
    const { events, pointer, surface } = await start();
    pointer("move", 500);
    await frame();
    expect(cursorTime(events)).toBeDefined();
    surface.dispatchEvent(new PointerEvent("pointerleave"));
    await frame();
    expect(events.onCursor.mock.lastCall).toEqual([null]);
  });
});

test("a selection gives the period between both ends", async () => {
  const { chart: shown, events, pointer } = await start();
  shown.setMode("select");
  pointer("down", 700);
  pointer("move", 500);
  await frame();
  pointer("up", 500);
  const [selected] = events.onSelected.mock.lastCall as [{ start: number; end: number }];
  expect(selected.start).toBeGreaterThan(window_.start);
  expect(selected.end).toBeGreaterThan(selected.start);
  expect(selected.end).toBeLessThan(window_.end);
});

test("a new pixel ratio draws the plot again", async () => {
  const queries: EventTarget[] = [];
  vi.stubGlobal("matchMedia", () => {
    queries.push(new EventTarget());
    return queries.at(-1);
  });
  const { events } = await start();
  const count = events.onLayout.mock.calls.length;
  queries[0].dispatchEvent(new Event("change"));
  await frame();
  expect(events.onLayout.mock.calls.length).toBeGreaterThan(count);
  expect(queries).toHaveLength(2);
});

test("a chart that failed is drawn again after the keyboard tried to move it", async () => {
  const { chart: created, events } = await start();
  const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext");
  context.mockImplementation(() => {
    throw new Error("Broken");
  });
  created.update(sceneOf());
  await frame();
  expect(events.onFailed).toHaveBeenCalledOnce();
  created.nudge(50);
  created.finishNudge();
  context.mockImplementation(() => recordingContext().context);
  created.update(sceneOf());
  await frame();
  expect(events.onRecovered).toHaveBeenCalledOnce();
  expect(events.onPanned).not.toHaveBeenCalled();
});
