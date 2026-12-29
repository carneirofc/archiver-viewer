import type { ChartTheme } from "../../chart/scene";
import { expect, test } from "vitest";
import { buildScene, readingAt } from "../../app/scene";
import { createViewer } from "../../app/viewer";
import { samplesOf } from "../core/columns";
import { everyMinute, FakeAddress, FakeArchiver, FakeClock, FakePreferences, MINUTE, NOW } from "./fakes";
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

test.each([
  ["the hidden one", "A", ["C"]],
  ["the other one", "C", ["A"]],
])("an axis stays as long as a variable uses it, after hiding one and removing %s", async (_which, removed, left) => {
  const { viewer, scene } = await open("?pv=A&pv=C", withUnits);
  const names = () => viewer.state.get().history.present.variables.map(({ name }) => name);
  await viewer.change("A", { visible: false });
  await viewer.remove(removed);
  expect(names()).toEqual(left);
  await viewer.change(left[0], { visible: true });
  expect(scene().axes.map(({ id, series }) => [id, series.length])).toEqual([["mA", 1]]);
  await viewer.remove(left[0]);
  expect([names(), scene().axes]).toEqual([[], []]);
});

test("samples that a move adds to a difference are differences too", async () => {
  const minutes = (time: number) => (time - NOW) / MINUTE;
  const { viewer, scene } = await open("?pv=A_diff&from=2024-03-10T14:50:00Z&to=2024-03-10T15:00:00Z", (archiver) => {
    archiver.answerSamples = (request) =>
      samplesOf(...Array.from(everyMinute(request).times, (time) => [time, minutes(time)] as const));
  });
  await viewer.setReference(NOW - 5 * MINUTE);
  await viewer.panBy(-5 * MINUTE);
  const { window, axes } = scene();
  const readAt = (minute: number) => readingAt(axes[0].series[0], NOW + minute * MINUTE, window).text;
  expect([-15, -12, -10, -5].map(readAt)).toEqual(["-10.000", "-7.000", "-5.000", "0.000e+0"]);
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
