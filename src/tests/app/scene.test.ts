import type { ChartTheme } from "../../chart/scene";
import { expect, test } from "vitest";
import { buildScene, readingAt } from "../../app/scene";
import { createViewer } from "../../app/viewer";
import { samplesOf } from "../core/columns";
import { FakeAddress, FakeArchiver, FakeClock, FakePreferences, NOW } from "./fakes";
import { metadataOf } from "../archiver/metadata";

const theme: ChartTheme = {
  plot: "#fcfcf9",
  line: "#d0d2c8",
  divider: "",
  edge: "#767a6e",
  ink: "#1a1c17",
  quietInk: "#4e5249",
  severities: [],
  font: "12px monospace",
  strongFont: "600 12px monospace",
};

async function open(query: string, prepare: (archiver: FakeArchiver) => void = () => undefined) {
  const archiver = new FakeArchiver();
  prepare(archiver);
  const viewer = createViewer({
    archiver,
    clock: new FakeClock(NOW),
    address: new FakeAddress(query),
    preferences: new FakePreferences(),
  });
  await viewer.open();
  return { viewer, scene: () => buildScene(viewer.state.get(), theme) };
}

const UNITS: Record<string, string> = { A: "mA", B: "mBar", C: "mA", D: "" };
const withUnits = (archiver: FakeArchiver) => {
  archiver.answerMetadata = (name) => metadataOf(name, { EGU: UNITS[name] });
};

test("variables share an axis by unit and keep their number when others are hidden", async () => {
  const { viewer, scene } = await open("?pv=A&pv=B&pv=C&pv=D", withUnits);
  const axes = () => scene().axes.map(({ id, series }) => [id, series.map(({ number }) => number)]);
  expect(axes()).toEqual([
    ["mA", [1, 3]],
    ["mBar", [2]],
    ["D", [4]],
  ]);
  await viewer.change("B", { visible: false });
  expect(axes()).toEqual([
    ["mA", [1, 3]],
    ["D", [4]],
  ]);
});

test("the settings of an axis return with its last variable", async () => {
  const { viewer, scene } = await open("?pv=A", withUnits);
  viewer.changeAxis("mA", { logarithmic: true });
  expect(scene().axes[0].settings.logarithmic).toBe(true);
});

test("the reference is shown only while a difference is drawn", async () => {
  const { viewer, scene } = await open("?pv=A&pv=B_diff", withUnits);
  expect(scene().reference).toBe(NOW);
  await viewer.change("B", { visible: false });
  expect(scene().reference).toBeNull();
});

test("a value is described as the archiver defines it", async () => {
  const { scene } = await open("?pv=A", (archiver) => {
    archiver.answerSamples = () => samplesOf([NOW - 1000, 1.23456], [NOW - 500, "off"], [NOW - 200, null]);
  });
  const { axes, window } = scene();
  const describe = (time: number) => readingAt(axes[0].series[0], time, window);
  expect([NOW - 700, NOW - 500, NOW].map(describe)).toEqual([
    { text: "1.235", time: NOW - 1000, severity: 0 },
    { text: "off", time: NOW - 500, severity: 0 },
    { text: "no data", time: null, severity: -1 },
  ]);
});
