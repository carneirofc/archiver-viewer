import { describe, expect, test } from "vitest";
import { contrast, inkOn, readableOn } from "../../chart/color";
import { layOut } from "../../chart/layout";
import { dashOf, paintAxes, paintCursor, paintSelection, paintTraces } from "../../chart/paint";
import { createTraceCache } from "../../chart/traceCache";
import { limitsOf, type Scale } from "../../chart/scale";
import type { ChartScene, SeriesScene } from "../../chart/scene";
import { parseColor } from "../../core/color";
import { recordingContext } from "./recordingContext";
import { axisOf, seriesOf } from "./scene";
import { themeOf } from "./theme";

const theme = themeOf();

function sceneOf(series: readonly (readonly SeriesScene[])[], change: Partial<ChartScene> = {}) {
  const scene: ChartScene = {
    window: { start: 0, end: 60_000 },
    axes: series.map((one) => axisOf(one)),
    separate: true,
    reference: null,
    theme,
    ...change,
  };
  const layout = layOut(1000, 500, scene.axes.length, scene.separate);
  const scales = scene.axes.map((axis, index): Scale => ({
    ...limitsOf(axis, scene.window),
    logarithmic: false,
    top: layout.lanes[index].top,
    bottom: layout.lanes[index].bottom,
  }));
  return { scene, layout, scales };
}

class CountedPath {
  points = 0;

  moveTo(): void {
    this.points++;
  }

  lineTo(): void {
    this.points++;
  }
}

describe("axes", () => {
  test("each strip has its own values and the times are written once", () => {
    const { scene, layout, scales } = sceneOf([
      [
        seriesOf([
          [0, 0],
          [1, 10],
        ]),
      ],
      [
        seriesOf([
          [0, 500],
          [1, 600],
        ]),
      ],
    ]);
    const { context, texts } = recordingContext();
    paintAxes(context, scene, layout, scales);
    const values = texts().map(Number);
    expect([values.some((value) => value > 0 && value < 10), values.some((value) => value > 500)]).toEqual([
      true,
      true,
    ]);
    expect(new Set(texts().filter((text) => /^\d\d:\d\d:\d\d$/.test(text))).size).toBeGreaterThan(3);
  });

  test("axes that share the plot show their values side by side and their lines above them", () => {
    const { scene, layout, scales } = sceneOf(
      [[seriesOf([[0, 5]])], [seriesOf([[0, 500]], { name: "B", number: 2 })]],
      {
        separate: false,
      }
    );
    const { context, named, texts } = recordingContext();
    paintAxes(context, scene, layout, scales);
    const columns = new Set(named("fillText").map(({ parameters }) => parameters[1]));
    expect(layout.lanes.every(({ labelRight }) => labelRight !== null && columns.has(labelRight))).toBe(true);
    expect(texts().filter((text) => text === "2")).toHaveLength(2);
  });

  test("a number of three digits fits in its tag", () => {
    const { scene, layout, scales } = sceneOf([
      [seriesOf([[0, 5]], { number: 9 }), seriesOf([[0, 500]], { number: 300 })],
    ]);
    const { context, named } = recordingContext();
    paintAxes(context, scene, layout, scales);
    const widths = named("roundRect").map(({ parameters }) => parameters[2]);
    expect(widths.sort()).toEqual([20, 26]);
  });

  test("the tags of a crowded strip stay beside it", () => {
    const crowd = Array.from({ length: 100 }, (_, index) =>
      seriesOf([[0, index]], { number: index + 1, name: String(index), color: "#abcdef" })
    );
    const { scene, layout, scales } = sceneOf([[seriesOf([[0, 5]])], crowd]);
    const { context, named } = recordingContext();
    paintAxes(context, scene, layout, scales);
    const tags = named("roundRect")
      .map(({ parameters }) => parameters[1] as number)
      .filter((top) => top > layout.lanes[1].laneTop - 100);
    const inStrip = tags.filter((top) => top + 8 >= scales[1].top && top + 8 <= scales[1].bottom);
    expect(tags).toHaveLength(named("roundRect").length - 1);
    expect(inStrip).toEqual(tags);
    expect(tags.length).toBeGreaterThan(3);
  });

  test("lines that end at the same height keep their tags apart", () => {
    const series = [1, 2, 3].map((number) => seriesOf([[0, 5]], { number, name: String(number) }));
    const { scene, layout, scales } = sceneOf([series]);
    const { context, named } = recordingContext();
    paintAxes(context, scene, layout, scales);
    const heights = named("roundRect")
      .filter(({ parameters }) => parameters[2] === 20)
      .map(({ parameters }) => Number(parameters[1]))
      .sort((one, other) => one - other);
    expect(heights).toHaveLength(3);
    expect(heights[1] - heights[0]).toBeGreaterThanOrEqual(18);
    expect(heights[2] - heights[1]).toBeGreaterThanOrEqual(18);
  });

  test("a line that is not updated has no tag, and one that is has it where the answers end", () => {
    const { scene, layout, scales } = sceneOf([
      [
        seriesOf([[0, 5]], { number: 1, isCurrent: false, answered: { start: 0, end: 30_000 } }),
        seriesOf([[0, 5]], { number: 2, name: "B", answered: { start: 0, end: 55_000 } }),
      ],
    ]);
    const { context, texts } = recordingContext();
    paintAxes(context, scene, layout, scales);
    expect(texts().filter((text) => text === "1" || text === "2")).toEqual(["2"]);
  });

  test.each([
    [30_000, true],
    [90_000, false],
  ])("a reference at %i ms is marked: %s", (reference, isMarked) => {
    const { scene, layout, scales } = sceneOf([[seriesOf([[0, 5]])]], { reference });
    const { context, texts } = recordingContext();
    paintAxes(context, scene, layout, scales);
    expect(texts().includes("Diff Time")).toBe(isMarked);
  });
});

describe("lines", () => {
  test("each is stroked once in its own colour, whatever the number of samples", () => {
    const many = Array.from({ length: 60_000 }, (_, index) => [index, index % 7] as const);
    const { scene, scales } = sceneOf([
      [seriesOf(many, { color: "#111111" }), seriesOf([[0, 1]], { name: "B", color: "#222222" })],
    ]);
    const { traceContext, named } = recordingContext();
    const paths = createTraceCache(() => new CountedPath());
    paintTraces(traceContext, scene, scales, scene.window, 900, paths);
    expect(named("stroke").map(({ strokeStyle }) => strokeStyle)).toEqual(["#111111", "#222222"]);
    const [path] = named("stroke").map(({ parameters }) => parameters[0] as CountedPath);
    expect(path.points).toBeLessThanOrEqual(900 * 5);
  });

  test("a line that did not change is not built again", () => {
    let built = 0;
    const paths = createTraceCache(() => {
      built++;
      return new CountedPath();
    });
    const { scene, scales } = sceneOf([[seriesOf([[0, 5]], { name: "A" }), seriesOf([[0, 6]], { name: "B" })]]);
    const [a, b] = scene.axes[0].series;
    const pathOf = (series: SeriesScene) => paths.traceOf(series, scales[0], scene.window, 900);
    const first = pathOf(a);
    pathOf(b);
    expect(pathOf(a)).toBe(first);
    expect(built).toBe(2);
    expect(pathOf({ ...a, offset: 1 })).not.toBe(first);
    paths.keepOnly(new Set(["B"]));
    pathOf(b);
    pathOf(a);
    expect(built).toBe(4);
  });

  test("alarms are drawn below the line in the colour of their severity", () => {
    const { scene, scales } = sceneOf([
      [
        seriesOf([
          [0, 5, 0],
          [15_000, 5, 2],
          [30_000, 5, 0],
        ]),
      ],
    ]);
    const { traceContext, named } = recordingContext();
    paintTraces(
      traceContext,
      scene,
      scales,
      scene.window,
      900,
      createTraceCache(() => new CountedPath())
    );
    expect(named("fillRect").map(({ fillStyle, parameters }) => [fillStyle, parameters[0], parameters[2]])).toEqual([
      ["#ff5a4f", 225, 225],
    ]);
  });
});

test("the cursor marks every line that has a value there", () => {
  const { scene, layout, scales } = sceneOf([
    [
      seriesOf([[0, 5]], { color: "#111111" }),
      seriesOf([[90_000, 5]], { name: "LATER" }),
      seriesOf([[0, "off"]], { name: "TEXT" }),
    ],
  ]);
  const { context, named, texts } = recordingContext();
  paintCursor(context, scene, layout, scales, 30_000, "11:00:30");
  expect(named("arc")).toHaveLength(1);
  expect(named("fill")[0].fillStyle).toBe("#111111");
  expect(texts()).toEqual(["11:00:30"]);
});

test("a selection stays inside the plot, whichever way it is dragged", () => {
  const { layout } = sceneOf([[seriesOf([[0, 5]])]]);
  const { context, named } = recordingContext();
  paintSelection(context, theme, layout, 5000, 400);
  expect(named("fillRect")[0].parameters).toEqual([400, 0, layout.right - 400, layout.floor]);
});

describe("colours", () => {
  test("a dark line is lightened until it can be seen on a dark plot", () => {
    const shown = readableOn("rgba(0, 0, 128, 1.0)", theme.plot, theme.ink);
    const [line, plot] = [shown, theme.plot].map(parseColor);
    expect(line && plot && contrast(line, plot)).toBeGreaterThanOrEqual(3);
  });

  test("a line that can be seen keeps its colour, and so does one of an unknown format", () => {
    expect(readableOn("#f5b72e", theme.plot, theme.ink)).toBe("#f5b72e");
    expect(readableOn("tomato", theme.plot, theme.ink)).toBe("tomato");
  });

  test("black becomes the ink of a dark plot, so that it differs from grey", () => {
    expect(readableOn("rgba(0, 0, 0, 1.0)", theme.plot, theme.ink)).toBe(theme.ink);
  });

  test("the text of a tag is the more readable of the two inks", () => {
    expect(inkOn("#f5b72e", "#131411", "#eceee6")).toBe("#131411");
    expect(inkOn("#000080", "#131411", "#eceee6")).toBe("#eceee6");
  });

  test("lines past the palette are dashed", () => {
    expect([1, 24, 25, 49, 73].map((number) => dashOf(number).length)).toEqual([0, 0, 2, 2, 0]);
  });
});
