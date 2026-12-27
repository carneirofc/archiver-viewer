import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import * as scenes from "../../app/scene";
import * as dialogs from "../../ui/channels/DataDialog";
import { ErrorBoundary } from "../../ui/controls/ErrorBoundary";
import * as rails from "../../ui/time/TimeRail";
import { recordingContext } from "../chart/recordingContext";
import { open, rowOf } from "./openApp";

vi.mock("../../app/scene", { spy: true });
vi.mock("../../ui/time/TimeRail", { spy: true });
vi.mock("../../ui/channels/DataDialog", { spy: true });

const broken = (): never => {
  throw new Error("Broken");
};

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

test("a part of the page that fails leaves the others and can be tried again", async () => {
  const rail = vi.mocked(rails.TimeRail).mockImplementation(broken);
  const { user } = await open("?pv=FAKE:A");
  expect(screen.getByText("The time range could not be shown.")).toBeVisible();
  expect(rowOf("FAKE:A")).toBeVisible();
  expect(screen.getByRole("application", { name: "Plot" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Alerts (1)" })).toBeVisible();

  rail.mockRestore();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(screen.queryByText("The time range could not be shown.")).toBeNull();
});

test("a scene that cannot be built takes only the chart", async () => {
  const scene = vi.mocked(scenes.buildScene);
  const { viewer, user, services } = await open("?pv=FAKE:A");
  act(() => services.panned.set(() => 1000));
  scene.mockImplementation(broken);
  act(() => viewer.toggleSeparateAxes());
  expect(screen.getByText("The chart could not be shown.")).toBeVisible();
  expect([services.cursor.get(), services.panned.get(), services.plotLayout.get()]).toEqual([null, 0, null]);
  expect(rowOf("FAKE:A")).toBeVisible();
  scene.mockRestore();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(screen.getByRole("application", { name: "Plot" })).toBeVisible();
});

test("a dialog that fails can be closed", async () => {
  vi.mocked(dialogs.DataDialog).mockImplementation(broken);
  const { user } = await open("?pv=FAKE:A");
  await user.click(screen.getByRole("button", { name: "View Data, FAKE:A" }));
  expect(rowOf("FAKE:A")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByText("The samples could not be shown.")).toBeNull();
});

test("a chart that cannot be drawn says so once and comes back", async () => {
  const { viewer, user } = await open("?pv=FAKE:A");
  const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext");
  context.mockImplementation(broken);
  act(() => viewer.toggleSeparateAxes());
  expect(await screen.findByText("The chart could not be drawn.")).toBeVisible();
  act(() => viewer.toggleSeparateAxes());
  await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
  expect(viewer.state.get().alerts.map(({ title, message }) => `${title}: ${message}`)).toEqual([
    "Chart: The chart could not be drawn, error Error: Broken",
  ]);

  context.mockImplementation(() => recordingContext().context);
  await user.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.queryByText("The chart could not be drawn.")).toBeNull());
});

test("a boundary does what its button says", () => {
  const reload = vi.fn();
  const Broken = (): never => broken();
  render(
    <ErrorBoundary name="viewer" action={{ text: "Reload", run: reload }}>
      <Broken />
    </ErrorBoundary>
  );
  fireEvent.click(screen.getByRole("button", { name: "Reload" }));
  expect(reload).toHaveBeenCalledOnce();
});
