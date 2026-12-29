import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { formatStamp } from "../../domain/timestamp";
import { type FakeArchiver, MINUTE, NOW } from "../app/fakes";
import { metadataOf } from "../archiver/metadata";
import { samplesOf } from "../core/columns";
import { open, rowOf } from "./openApp";

const plot = () => screen.getByRole("application", { name: "Plot" });
const surface = () => plot().querySelector(".cursor-layer") as HTMLElement;

function drag(from: number, to: number): void {
  fireEvent.pointerDown(surface(), { button: 0, clientX: from, clientY: 100 });
  fireEvent.pointerMove(surface(), { clientX: to, clientY: 100 });
  fireEvent.pointerUp(surface(), { button: 0, clientX: to, clientY: 100 });
}

describe("the table of plotted variables", () => {
  test("it shows the last value, its unit and its alarm", async () => {
    await open("?pv=FAKE:A", (archiver) => {
      archiver.answerSamples = () => samplesOf([NOW - MINUTE, 1.23456, 1]);
    });
    const row = within(rowOf("FAKE:A"));
    expect(row.getByText("1.235")).toBeVisible();
    expect(row.getByText("mA")).toBeVisible();
    expect(row.getByText("MINOR")).toBeVisible();
  });

  test("a variable is hidden, averaged, compared and removed", async () => {
    const { user, view } = await open("?pv=FAKE:A&pv=FAKE:B");
    const row = within(rowOf("FAKE:A"));
    await user.click(row.getByRole("button", { name: "Dataset visibility, FAKE:A" }));
    await user.click(row.getByRole("checkbox", { name: "Optimize?" }));
    await user.click(row.getByRole("checkbox", { name: "Diff?" }));
    const points = row.getByRole("spinbutton");
    await user.clear(points);
    await user.type(points, "50{Enter}");
    expect(view().variables[0]).toMatchObject({ visible: false, optimized: true, difference: true, bins: 50 });
    await user.click(row.getByRole("button", { name: "Remove, FAKE:A" }));
    expect(view().variables.map(({ name }) => name)).toEqual(["FAKE:B"]);
    await user.click(screen.getByRole("button", { name: "Undo action" }));
    expect(rowOf("FAKE:A")).toBeVisible();
  });

  test("a failed variable can be tried again", async () => {
    const { user, archiver } = await open("?pv=FAKE:A", (prepared) => {
      prepared.answerSamples = () => null;
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Failed to retrieve data for FAKE:A");
    archiver.answerSamples = () => samplesOf([NOW - MINUTE, 7]);
    await user.click(screen.getByRole("button", { name: "Retry FAKE:A" }));
    expect(await within(rowOf("FAKE:A")).findByText("7.000")).toBeVisible();
  });

  test("a colour is saved when the picker closes", async () => {
    const { view } = await open("?pv=FAKE:A");
    const picker = screen.getByLabelText<HTMLInputElement>("Color of FAKE:A");
    picker.value = "#123456";
    fireEvent(picker, new Event("change", { bubbles: true }));
    expect(view().variables[0].color).toBe("#123456");
  });
});

describe("the samples of a variable", () => {
  test("only the rows in sight are in the page", async () => {
    const { user } = await open("?pv=FAKE:A", (archiver) => {
      const rows = Array.from({ length: 50_000 }, (_, index) => [NOW - 500_000 + index * 10, index] as const);
      archiver.answerSamples = () => samplesOf(...rows);
    });
    await user.click(screen.getByRole("button", { name: "View Data, FAKE:A" }));
    const dialog = within(screen.getByRole("dialog", { name: "FAKE:A" }));
    expect(dialog.getByText(/50002 samples/)).toBeVisible();
    expect(dialog.getAllByRole("row").length).toBeLessThan(80);
    const samples = dialog.getByRole("region");
    samples.scrollTop = 26 * 30_000;
    fireEvent.scroll(samples);
    expect(dialog.getAllByRole("row")[1].getAttribute("aria-rowindex")).toMatch(/^299\d\d$/);
    await user.click(dialog.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("the whole row of a sample with an alarm has its severity, others have none", async () => {
    const { user } = await open("?pv=FAKE:A", (archiver) => {
      archiver.answerSamples = () =>
        samplesOf(...[0, 1, 2, 3].map((severity) => [NOW - (9 - severity) * MINUTE, severity, severity, 0] as const));
    });
    await user.click(screen.getByRole("button", { name: "View Data, FAKE:A" }));
    const rows = within(screen.getByRole("dialog", { name: "FAKE:A" }))
      .getAllByRole<HTMLTableRowElement>("row")
      .slice(1);
    const severities = new Map(rows.map((row) => [row.cells[2].textContent, row.dataset.severity]));
    expect(Object.fromEntries(severities)).toEqual({ NO_ALARM: "0", MINOR: "1", MAJOR: "2", INVALID: "3" });
  });
});

describe("explanations", () => {
  test.each([
    ["Diff?", "Subtracts the value at Diff Time from every value"],
    ["Optimize?", "Shows averages. Uncheck if you want raw data from the server"],
    ["Log", "Logarithmic axis"],
    ["Manual Y Limit", "Manually define Y limits"],
  ])("%s says what it does", async (name, explanation) => {
    await open("?pv=FAKE:A");
    expect(screen.getByRole("checkbox", { name })).toHaveAccessibleDescription(explanation);
  });
});

describe("searching", () => {
  const NAMES = ["FAKE:A", "FAKE:PAUSED", "FAKE:WAVEFORM", "FAKE:B"];
  const withNames = (archiver: FakeArchiver) => {
    archiver.searchNames = () => Promise.resolve(NAMES);
    archiver.answerMetadata = (name) =>
      metadataOf(name, { paused: name === "FAKE:PAUSED", scalar: name !== "FAKE:WAVEFORM" });
  };

  test("the whole search works from the keyboard", async () => {
    const { user, view } = await open("", withNames);
    await user.keyboard("/");
    await user.keyboard("FAKE*{Enter}");
    const results = within(await screen.findByRole("dialog", { name: "Search results" }));
    await waitFor(() => expect(results.getByText("Paused")).toBeVisible());
    await user.keyboard("{ArrowDown}");
    for (const name of ["FAKE:PAUSED", "FAKE:B"]) {
      await user.keyboard("{ArrowDown}");
      await waitFor(() => expect(results.getByRole("checkbox", { name: `Select ${name}` })).toHaveFocus());
      await user.keyboard(" ");
    }
    await user.keyboard("{Enter}");
    expect(view().variables.map(({ name }) => name)).toEqual(["FAKE:PAUSED", "FAKE:B"]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(plot()).toHaveFocus();
  });

  test("the results are numbered in their order, with the rate next to the sampling method", async () => {
    const periods: Record<string, number> = { "FAKE:A": 0.1, "FAKE:B": 1, "FAKE:C": 3, "FAKE:D": 0, "FAKE:E": NaN };
    const { user } = await open("", (archiver) => {
      archiver.searchNames = () => Promise.resolve(Object.keys(periods));
      archiver.answerMetadata = (name) => metadataOf(name, { samplingPeriod: periods[name] });
    });
    await user.type(screen.getByPlaceholderText("Search ..."), "FAKE*{Enter}");
    const results = within(await screen.findByRole("dialog", { name: "Search results" }));
    await waitFor(() => expect(results.getAllByText(/^MONITOR/)).toHaveLength(5));
    const titles = results.getAllByRole("columnheader").map(({ textContent }) => textContent);
    const texts = results
      .getAllByRole<HTMLTableRowElement>("row")
      .map(({ cells }) => ["No.", "Name", "Sampling"].map((title) => cells[titles.indexOf(title)].textContent));
    expect(texts.slice(1)).toEqual([
      ["1", "FAKE:A", "MONITOR 10 Hz"],
      ["2", "FAKE:B", "MONITOR 1 Hz"],
      ["3", "FAKE:C", "MONITOR 0.333 Hz"],
      ["4", "FAKE:D", "MONITOR"],
      ["5", "FAKE:E", "MONITOR"],
    ]);
  });

  test("Enter plots the choice after a click in the list", async () => {
    const { user, view } = await open("", withNames);
    await user.type(screen.getByPlaceholderText("Search ..."), "FAKE*{Enter}");
    await user.click(await screen.findByText("FAKE:B"));
    await user.keyboard("{Enter}");
    expect(view().variables.map(({ name }) => name)).toEqual(["FAKE:B"]);
  });

  test("Escape closes the list after a click in it", async () => {
    const { user } = await open("", withNames);
    await user.type(screen.getByPlaceholderText("Search ..."), "FAKE*{Enter}");
    await user.click(await screen.findByText("FAKE:B"));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("a new search starts at the top of its list", async () => {
    const { user } = await open("", (archiver) => {
      const names = Array.from({ length: 500 }, (_, index) => `FAKE:${index}`);
      archiver.searchNames = () => Promise.resolve(names);
    });
    const field = screen.getByPlaceholderText("Search ...");
    await user.type(field, "FAKE*{Enter}");
    await screen.findByText("FAKE:0");
    const list = screen.getByText("FAKE:0").closest(".scroll") as HTMLElement;
    list.scrollTop = 30 * 400;
    fireEvent.scroll(list);
    expect(screen.queryByText("FAKE:0")).toBeNull();
    await user.type(field, "{Enter}");
    expect(await screen.findByText("FAKE:0")).toBeVisible();
  });

  test("Escape closes the list and plots nothing", async () => {
    const { user, view } = await open("", withNames);
    await user.type(screen.getByPlaceholderText("Search ..."), "FAKE*{Enter}");
    await screen.findByText("4 names, 0 selected");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(view().variables).toEqual([]);
  });
});

describe("time", () => {
  test("writing an end moves the window and keeps its length", async () => {
    const { user, minutes } = await open("?pv=FAKE:A");
    const end = screen.getByTitle("End timestamp");
    await user.clear(end);
    await user.type(end, `${formatStamp(NOW - 60 * MINUTE)}{Enter}`);
    expect(minutes()).toEqual([-70, -60]);
  });

  test.each(["nonsense", formatStamp(NOW + 60 * MINUTE)])("%s is refused until it is corrected", async (text) => {
    const { user, minutes } = await open("");
    const start = screen.getByTitle("Start timestamp");
    await user.clear(start);
    await user.type(start, `${text}{Enter}`);
    expect(start).toBeInvalid();
    expect(minutes()).toEqual([-10, 0]);
    await user.keyboard("{Escape}");
    expect(start).toHaveValue(formatStamp(NOW - 10 * MINUTE));
  });

  test("presets and intervals change the length", async () => {
    const { user, minutes } = await open("");
    await user.click(screen.getByRole("button", { name: "1h" }));
    expect(minutes()).toEqual([-60, 0]);
    await user.selectOptions(screen.getByRole("combobox", { name: "Interval unit" }), "day");
    expect(minutes()).toEqual([-24 * 60, 0]);
    expect(screen.getByRole("button", { name: "1d" })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("the length of the window", () => {
  const amount = () => screen.getByRole("spinbutton", { name: "Interval" });
  const pressed = () =>
    within(screen.getByRole("group", { name: "Presets" }))
      .queryAllByRole("button", { pressed: true })
      .map(({ textContent }) => textContent);

  test("the presets and the interval always show the one of the chart", async () => {
    const { user } = await open("");
    expect([pressed(), amount()]).toEqual([["10m"], expect.objectContaining({ value: "10" })]);
    await user.clear(amount());
    await user.type(amount(), "20{Enter}");
    expect(pressed()).toEqual([]);
    await user.click(screen.getByRole("button", { name: "10m" }));
    expect([pressed(), amount()]).toEqual([["10m"], expect.objectContaining({ value: "10" })]);
    await user.click(screen.getByRole("button", { name: "2.5d" }));
    expect(pressed()).toEqual(["2.5d"]);
    expect(amount()).toHaveValue(60);
    expect(screen.getByRole("combobox", { name: "Interval unit" })).toHaveValue("hour");
  });

  test("a date that the clocks skip is refused, and the message says why", async () => {
    const { user, minutes, viewer } = await open("");
    const end = screen.getByRole("textbox", { name: "End" });
    await user.clear(end);
    await user.type(end, "04/11/2018 00:30:00{Enter}");
    expect(minutes()).toEqual([-10, 0]);
    expect(end).toBeInvalid();
    expect(viewer.state.get().alerts[0].message).toBe(
      "End was not changed. 04/11/2018 00:30:00 does not exist, because the clocks go forward at that time."
    );
  });

  test.each(["{Enter}", "0{Enter}"])("an interval of %j is refused and moves nothing", async (text) => {
    const { user, minutes, viewer } = await open("");
    await user.clear(amount());
    await user.type(amount(), text);
    expect(minutes()).toEqual([-10, 0]);
    expect(amount()).toBeInvalid();
    expect(viewer.state.get().alerts[0].message).toContain("The interval was not changed");
    await user.click(screen.getByRole("button", { name: "Backward" }));
    expect(minutes()).toEqual([-20, -10]);
  });
});

describe("fields", () => {
  test("a number written before its unit is used with the unit", async () => {
    const { user, minutes } = await open("");
    const amount = screen.getByRole("spinbutton", { name: "Interval" });
    await user.clear(amount);
    await user.type(amount, "2");
    const unit = screen.getByRole("combobox", { name: "Interval unit" });
    await user.click(unit);
    expect(minutes()).toEqual([-10, 0]);
    await user.selectOptions(unit, "hour");
    expect(minutes()).toEqual([-120, 0]);
  });

  test("a number is used when the interval is left", async () => {
    const { user, minutes } = await open("");
    const amount = screen.getByRole("spinbutton", { name: "Interval" });
    await user.clear(amount);
    await user.type(amount, "20");
    await user.click(screen.getByTitle("End timestamp"));
    expect(minutes()).toEqual([-20, 0]);
  });

  test("a corrected text is no longer marked and is used when the field is left", async () => {
    const { user, minutes } = await open("?pv=FAKE:A");
    const end = screen.getByTitle("End timestamp");
    await user.clear(end);
    await user.type(end, "nonsense{Enter}");
    expect(end).toBeInvalid();
    await user.clear(end);
    expect(end).toBeValid();
    await user.type(end, formatStamp(NOW - 60 * MINUTE));
    await user.tab();
    expect(minutes()).toEqual([-70, -60]);
  });

  test("a closed dialog gives the focus back", async () => {
    const { user } = await open("");
    const opener = screen.getByRole("button", { name: "Shortcuts information" });
    await user.click(opener);
    await user.click(within(screen.getByRole("dialog")).getByRole("button"));
    expect(opener).toHaveFocus();
  });
});

describe("the plot", () => {
  test("Escape switches Zoom off, wherever the focus is", async () => {
    const { user, viewer } = await open("?pv=FAKE:A");
    await user.click(screen.getByRole("button", { name: "Zoom" }));
    await user.keyboard("{Escape}");
    expect(viewer.state.get().isZooming).toBe(false);
  });

  test("holding Shift and an arrow is one move to undo", async () => {
    const { user, viewer, minutes } = await open("?pv=FAKE:A");
    act(() => plot().focus());
    await user.keyboard("{Shift>}{ArrowLeft>3/}{/Shift}");
    await waitFor(() => expect(minutes()).toEqual([-13, -3]));
    expect(viewer.state.get().history.past).toHaveLength(1);
  });

  test("dragging pans and the dates follow", async () => {
    const { minutes } = await open("?pv=FAKE:A");
    act(() => drag(300, 500));
    await waitFor(() => expect(minutes()[1]).toBeLessThan(-1));
    const [start, end] = minutes();
    expect(end - start).toBeCloseTo(10);
    expect(screen.getByTitle("End timestamp")).toHaveValue(formatStamp(NOW + end * MINUTE));
  });

  test.each([
    ["towards the future", 500, 300],
    ["by a few pixels", 500, 510],
  ])("a drag %s does not end Auto scroll", async (_description, from, to) => {
    const app = await open("?pv=FAKE:A");
    await app.startFollowing();
    await act(async () => {
      drag(from, to);
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    expect(app.viewer.state.get().isAutoScrolling).toBe(true);
    expect(app.minutes()).toEqual([-10, 0]);
  });

  test("a longer drag into the past ends Auto scroll and says so", async () => {
    const app = await open("?pv=FAKE:A");
    await app.startFollowing();
    act(() => drag(300, 500));
    await waitFor(() => expect(app.minutes()[1]).toBeLessThan(-1));
    expect(app.viewer.state.get().isAutoScrolling).toBe(false);
    expect(screen.getByRole("alert")).toHaveTextContent("Auto scroll");
  });

  test("dragging with Zoom on selects a period and switches Zoom off", async () => {
    const { user, minutes } = await open("?pv=FAKE:A");
    await user.click(screen.getByRole("button", { name: "Zoom" }));
    act(() => drag(300, 500));
    await waitFor(() => expect(minutes()[0]).toBeGreaterThan(-10));
    expect(minutes()[1]).toBeLessThan(0);
    expect(screen.getByRole("button", { name: "Zoom" })).toHaveAttribute("aria-pressed", "false");
  });

  test("the crosshair shows the value under the pointer", async () => {
    await open("?pv=FAKE:A", (archiver) => {
      archiver.answerSamples = () => samplesOf([NOW - 9 * MINUTE, 1], [NOW - MINUTE, 2]);
    });
    expect(within(rowOf("FAKE:A")).getByText("2.000")).toBeVisible();
    fireEvent.pointerMove(surface(), { clientX: 500, clientY: 100 });
    await waitFor(() => expect(within(rowOf("FAKE:A")).getByText("1.000")).toBeVisible());
    fireEvent.pointerLeave(surface());
    await waitFor(() => expect(within(rowOf("FAKE:A")).getByText("2.000")).toBeVisible());
  });

  test.each([
    ["r", () => 0],
    ["f", () => 1],
  ])("Shift, %s and a click act on the closest line", async (key, expectedCount) => {
    const { view } = await open("?pv=FAKE:A");
    fireEvent.keyDown(window, { key: key.toUpperCase(), shiftKey: true });
    fireEvent.pointerDown(surface(), { button: 0, clientX: 500, clientY: 100 });
    fireEvent.pointerUp(surface(), { button: 0, clientX: 500, clientY: 100, shiftKey: true });
    await waitFor(() =>
      expect(view().variables.filter(({ optimized }) => optimized || key === "r")).toHaveLength(expectedCount())
    );
  });

  test("the arrow keys move the crosshair and, with Shift, the window", async () => {
    const { user, services, minutes } = await open("?pv=FAKE:A");
    act(() => plot().focus());
    await user.keyboard("{ArrowLeft}");
    await waitFor(() => expect(services.cursor.get()?.time).toBeLessThan(NOW));
    await user.keyboard("{Shift>}{ArrowLeft}{/Shift}");
    expect(minutes()).toEqual([-11, -1]);
  });

  test("limits of an axis are written by hand", async () => {
    const { user, view } = await open("?pv=FAKE:A");
    const axis = within(screen.getByRole("group", { name: "Axis mA" }));
    await user.click(axis.getByRole("checkbox", { name: "Manual Y Limit" }));
    const high = axis.getByRole("textbox", { name: "yMax of mA" });
    await user.clear(high);
    await user.type(high, "500{Enter}");
    expect(view().axes.mA).toMatchObject({ manual: true, high: 500 });
    await user.clear(high);
    await user.type(high, "-500{Enter}");
    expect(high).toBeInvalid();
    expect(view().axes.mA.high).toBe(500);
  });
});

test("the theme is remembered", async () => {
  const { user } = await open("");
  await user.click(screen.getByRole("button", { name: "Light theme" }));
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(localStorage.getItem("viewer-theme")).toBe("light");
});

test("the shortcuts and the alerts open and close", async () => {
  const { user } = await open("");
  await user.click(screen.getByRole("button", { name: "Shortcuts information" }));
  expect(screen.getByText("Remove PV from Chart")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await user.click(screen.getByRole("button", { name: "Alerts (0)" }));
  expect(screen.getByText("No alerts in this session.")).toBeVisible();
});

test("the export button writes the current view", async () => {
  const { user, services, viewer } = await open("?pv=FAKE:A");
  await user.click(screen.getByRole("button", { name: "Export as xlsx" }));
  expect(services.exportFile).toHaveBeenCalledWith(viewer);
});
