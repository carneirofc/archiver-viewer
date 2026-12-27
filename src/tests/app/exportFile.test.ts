import { expect, test, vi } from "vitest";
import { createFileExport } from "../../app/exportFile";
import { createViewer } from "../../app/viewer";
import { samplesOf } from "../core/columns";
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
  return viewer;
}

test("every plotted variable is exported as it is drawn, hidden ones too", async () => {
  const viewer = await openViewer();
  const build = vi.fn(() => Promise.resolve(new ArrayBuffer(2)));
  const save = vi.fn();
  await createFileExport(build, save, viewer.notify)(viewer);
  expect(build).toHaveBeenCalledWith({
    window: { start: NOW - 600_000, end: NOW },
    variables: [expect.objectContaining({ name: "A", offset: 0 }), expect.objectContaining({ name: "B", offset: 5 })],
  });
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ size: 2 }), "export.xlsx");
});

test("a failed export is reported and saves nothing", async () => {
  const viewer = await openViewer();
  const save = vi.fn();
  const build = () => Promise.reject(new Error("same name twice"));
  await createFileExport(build, save, viewer.notify)(viewer);
  expect(save).not.toHaveBeenCalled();
  expect(viewer.state.get().alerts[0]).toMatchObject({ level: "error", title: "Data export" });
});
