import { expect, test, vi } from "vitest";
import { createFileExport } from "../../app/exportFile";
import { createViewer } from "../../app/viewer";
import { samplesOf } from "../core/columns";
import { ArchiverError } from "../../archiver/errors";
import { FakeAddress, FakeArchiver, FakeClock, FakePreferences, NOW } from "./fakes";

async function openViewer() {
  const archiver = new FakeArchiver();
  archiver.answerSamples = ({ name }) => (name === "MISSING" ? null : samplesOf([NOW - 1000, 5]));
  const viewer = createViewer({
    archiver,
    clock: new FakeClock(NOW),
    address: new FakeAddress("?pv=A&pv=MISSING&pv=B_diff"),
    preferences: new FakePreferences(),
  });
  await viewer.open();
  await viewer.change("A", { visible: false });
  return { archiver, viewer };
}

test("every plotted variable is exported as it is drawn, hidden ones too", async () => {
  const { viewer } = await openViewer();
  const build = vi.fn(() => Promise.resolve(new ArrayBuffer(2)));
  const save = vi.fn();
  await createFileExport(build, save, viewer.notify)(viewer);
  expect(build).toHaveBeenCalledWith({
    window: { start: NOW - 600_000, end: NOW },
    variables: [expect.objectContaining({ name: "A", offset: 0 }), expect.objectContaining({ name: "B", offset: 5 })],
  });
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ size: 2 }), "export.xlsx");
});

test("the newest average is exported when its time is after the end of the window", async () => {
  const { archiver, viewer } = await openViewer();
  archiver.answerSamples = () => samplesOf([NOW - 1000, 5], [NOW + 300, 6]);
  await viewer.change("A", { optimized: true });
  const build = vi.fn(() => Promise.resolve(new ArrayBuffer(2)));
  await createFileExport(build, vi.fn(), viewer.notify)(viewer);
  const variables = [
    expect.objectContaining({ name: "A", answeredUntil: NOW + 300 }),
    expect.objectContaining({ name: "B", answeredUntil: NOW }),
  ];
  expect(build).toHaveBeenCalledWith(expect.objectContaining({ variables }));
});

test("a failed export is reported and saves nothing", async () => {
  const { viewer } = await openViewer();
  const save = vi.fn();
  const build = () => Promise.reject(new Error("same name twice"));
  await createFileExport(build, save, viewer.notify)(viewer);
  expect(save).not.toHaveBeenCalled();
  expect(viewer.state.get().alerts[0]).toMatchObject({ level: "error", title: "Data export" });
});

test("a file with a variable that is not updated says so", async () => {
  const { archiver, viewer } = await openViewer();
  archiver.answerSamples = ({ name }) =>
    name === "B" ? Promise.reject(new ArchiverError("network", "/data")) : samplesOf([NOW - 1000, 5]);
  await viewer.goToPresent();
  await createFileExport(() => Promise.resolve(new ArrayBuffer(2)), vi.fn(), viewer.notify)(viewer);
  const { level, title, message } = viewer.state.get().alerts[0];
  expect([level, title]).toEqual(["warning", "Data export"]);
  expect(message).toMatch(/^B is not up to date/);
});
