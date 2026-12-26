import "@testing-library/jest-dom";
import React from "react";
import { FIXED_NOW, rawData, rawMetadata, rawPoint } from "./support/fixtures";
import { loadApp } from "./support/loadApp";

process.env.RTL_SKIP_AUTO_CLEANUP = "true";
jest.setTimeout(30000);

const ACTIVE = "color: grey";
const RESTING = "color: black";
const ALERT_LIFETIME_MS = 3000;
const ALERT_FADE_MS = 500;

interface DrawnChart {
  tooltip: { _model: { y: number; height: number } };
  getDatasetMeta(index: number): { data: { _model: { x: number; y: number } }[] };
  eventHandler(event: { type: string; x: number; y: number; native: MouseEvent }): void;
}

let app: ReturnType<typeof loadApp>;
let ui: typeof import("@testing-library/react");

const at = (isoTime: string) => new Date(isoTime);
const range = () => ({ start: app.control.getStart(), end: app.control.getEnd() });

const elapse = (milliseconds: number) =>
  ui.act(async () => {
    await jest.advanceTimersByTimeAsync(milliseconds);
  });

const show = async (name: "Controls" | "AlertDisplay") => {
  const { Provider } = require("react-redux") as typeof import("react-redux");
  const Shown = require(`../components/${name}`).default as React.ComponentType;
  ui.render(
    <Provider store={app.store}>
      <Shown />
    </Provider>
  );
  await elapse(0);
};

beforeEach(async () => {
  jest.useFakeTimers({ now: FIXED_NOW });
  app = loadApp();
  ui = require("@testing-library/react");
  app.mountChart();
  await app.control.updateStartAndEnd(FIXED_NOW);
  await app.control.updateRef(FIXED_NOW);
});

afterEach(() => {
  ui.cleanup();
  jest.clearAllTimers();
  jest.useRealTimers();
  document.body.style.padding = "";
  document.body.innerHTML = "";
  document.head.innerHTML = "";
});

describe("toolbar", () => {
  const icon = (title: string) => ui.screen.getByTitle(title).closest("svg");
  const press = async (title: string) => {
    ui.fireEvent.click(icon(title));
    await elapse(0);
  };
  const typeDate = async (field: string, text: string) => {
    ui.fireEvent.change(ui.screen.getByTitle(field), { target: { value: text } });
    await elapse(0);
  };

  beforeEach(() => show("Controls"));

  it("moves one window back, forward and to the present", async () => {
    await press("Backward");
    expect(range()).toEqual({ start: at("2024-03-10T14:40:00Z"), end: at("2024-03-10T14:50:00Z") });
    await press("Backward");
    expect(range()).toEqual({ start: at("2024-03-10T14:30:00Z"), end: at("2024-03-10T14:40:00Z") });
    await press("Forward");
    expect(range()).toEqual({ start: at("2024-03-10T14:40:00Z"), end: at("2024-03-10T14:50:00Z") });
    await press("Now");
    expect(range()).toEqual({ start: at("2024-03-10T14:50:00Z"), end: FIXED_NOW });
  });

  it("undoes and redoes a window", async () => {
    app.handlers.updateTimeWindow(14);
    await elapse(0);
    await press("Undo action");
    expect(app.control.getWindowTime()).toBe(16);
    await press("Redo action");
    expect(app.control.getWindowTime()).toBe(14);
  });

  it("highlights only the button of the mode that is on", async () => {
    expect(icon("Zoom")).toHaveStyle(RESTING);
    expect(icon("Auto scroll")).toHaveStyle(RESTING);
    await press("Zoom");
    expect(icon("Zoom")).toHaveStyle(ACTIVE);
    expect(icon("Auto scroll")).toHaveStyle(RESTING);
    await press("Zoom");
    await press("Auto scroll");
    expect(icon("Zoom")).toHaveStyle(RESTING);
    expect(icon("Auto scroll")).toHaveStyle(ACTIVE);
  });

  it("switches between one tooltip value and all of them", async () => {
    expect(icon("Show all in tooltip")).toHaveStyle(ACTIVE);
    await press("Show all in tooltip");
    expect(app.control.isSingleTipEnabled()).toBe(false);
    expect(icon("Show all in tooltip")).toHaveStyle(RESTING);
  });

  it("opens the shortcut information", async () => {
    await press("Shortcuts information");
    expect(app.store.getState().shortcuts.info).toBe(true);
  });

  it("asks for an export, which is refused during auto scroll", async () => {
    await press("Auto scroll");
    await press("Export as xlsx");
    expect(app.store.getState().status.entries.map(({ title, message }) => ({ title, message }))).toEqual([
      { title: "Data export", message: "Cannot export data while auto is enabled" },
    ]);
  });

  it("moves the range but not the comparison time when an end date is typed", async () => {
    await typeDate("Start/end timestamp", "01/03/24 05:00:00");
    expect(range()).toEqual({ start: at("2024-03-01T07:50:00Z"), end: at("2024-03-01T08:00:00Z") });
    expect(app.control.getRefDiff()).toEqual(FIXED_NOW);
  });

  it("moves the comparison time but not the range when a diff date is typed", async () => {
    await typeDate("Diff timestamp", "01/03/24 05:00:00");
    expect(app.control.getRefDiff()).toEqual(at("2024-03-01T08:00:00Z"));
    expect(range()).toEqual({ start: at("2024-03-10T14:50:00Z"), end: FIXED_NOW });
  });

  it("shows the number of pending requests and nothing when there are none", async () => {
    const { RequestsDispatcher } = require("../utility/Dispatchers") as typeof import("../utility/Dispatchers");
    const counter = ui.screen.getByPlaceholderText("Search ...").previousElementSibling;
    expect(counter.textContent).toBe("");
    await ui.act(async () => {
      RequestsDispatcher.IncrementActiveRequests();
      RequestsDispatcher.IncrementActiveRequests();
    });
    expect(counter.textContent).toBe("2");
  });
});

describe("alerts on the page", () => {
  const raise = async (...titles: string[]) => {
    const { StatusDispatcher } = require("../utility/Dispatchers") as typeof import("../utility/Dispatchers");
    await ui.act(async () => titles.forEach((title) => StatusDispatcher.Info(title, `${title} message`)));
  };
  const shown = () => ui.screen.queryAllByText(/ message$/).map(({ textContent }) => textContent);

  beforeEach(() => show("AlertDisplay"));

  it("shows the two newest, newest first", async () => {
    await raise("first", "second", "third");
    expect(shown()).toEqual(["third message", "second message"]);
  });

  it("stays for three seconds and then fades out for half a second", async () => {
    await raise("first");
    const alert = ui.screen.getByTestId("wrapper");
    await elapse(ALERT_LIFETIME_MS - 1);
    expect(alert).toHaveStyle("opacity: 1");
    await elapse(1);
    expect(alert).toHaveStyle("opacity: 0");
    await elapse(ALERT_FADE_MS - 1);
    expect(shown()).toEqual(["first message"]);
    await elapse(1);
    expect(shown()).toEqual([]);
  });
});

describe("tooltip height", () => {
  it("centres the tooltip five pixels below the cursor", async () => {
    document.body.style.padding = "0px";
    jest.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    jest.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    const chart = app.mountChart();
    app.archiver.handle(({ url }) => ({
      body: url.includes("getMetadata")
        ? rawMetadata("A")
        : rawData("A", [
            rawPoint("2024-03-10T14:50:00Z", 1),
            rawPoint("2024-03-10T14:55:00Z", 2),
            rawPoint("2024-03-10T15:00:00Z", 3),
          ]),
    }));
    app.handlers.plotSelectedPVs([{ name: "A", optimize: false, diff: false }]);
    await elapse(0);
    const drawn = chart as unknown as DrawnChart;
    const { x, y } = drawn.getDatasetMeta(0).data[1]._model;
    drawn.eventHandler({ type: "mousemove", x, y, native: new MouseEvent("mousemove") });
    const { y: top, height } = drawn.tooltip._model;
    expect(height).toBeGreaterThan(0);
    expect(top + height / 2).toBeCloseTo(y + 5, 5);
  });
});
