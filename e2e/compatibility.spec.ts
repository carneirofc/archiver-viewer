import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { type CompatibleViewer, releasedInterface } from "./support/compatibleViewer";
import { evidenceDirectory } from "./support/environment";
import type { FakeArchiver } from "./support/fakeArchiver";
import { compressedLink, inTestWindow, plainLink, readConfig } from "./support/links";
import {
  BEAMLINE,
  CURRENT,
  FAILING,
  FAST,
  INJECTION,
  MODE,
  PRESSURE,
  WITHOUT_OPTIMISED_DATA,
  WITHOUT_SAMPLES,
} from "./support/processVariables";
import { expect, test } from "./support/test";
import { NOW, utc } from "./support/time";

type Action = (viewer: CompatibleViewer) => Promise<unknown>;

interface Scenario {
  title: string;
  link: string;
  actions?: [title: string, action: Action][];
}

const plotted = compressedLink(inTestWindow(CURRENT.name, PRESSURE.name));

const SCENARIOS: Scenario[] = [
  { title: "empty viewer", link: "/" },
  {
    title: "plain link",
    link: plainLink(inTestWindow(CURRENT.name, PRESSURE.name, MODE.name, BEAMLINE.name)),
    actions: [CURRENT, PRESSURE, MODE, BEAMLINE].map((variable) => [
      `samples of ${variable.name}`,
      (viewer) => viewer.samples(variable),
    ]),
  },
  {
    title: "compressed link with options",
    link: compressedLink(
      inTestWindow(`optimized_200(${FAST.name})__rgba(1, 2, 3, 1.0)`, `${INJECTION.name}_diff__rgba(200, 100, 50, 1.0)`)
    ),
    actions: [
      ["samples of the difference", (viewer) => viewer.samples(INJECTION)],
      ["samples of the averages", (viewer) => viewer.samples(FAST)],
    ],
  },
  {
    title: "variables that cannot be plotted",
    link: plainLink(
      inTestWindow(CURRENT.name, FAILING.name, WITHOUT_SAMPLES.name, `optimized_800(${WITHOUT_OPTIMISED_DATA.name})`)
    ),
  },
  { title: "link without dates", link: plainLink([`pv=${CURRENT.name}`]) },
  { title: "link with only a start", link: plainLink([`pv=${CURRENT.name}`, `from=${utc("12:00:00")}`]) },
  { title: "link with only an end", link: plainLink([`pv=${CURRENT.name}`, `to=${utc("12:00:00")}`]) },
  {
    title: "presets",
    link: plotted,
    actions: ["1h", "1w", "1Y", "30s"].map((text) => [text, (viewer) => viewer.preset(text)]),
  },
  {
    title: "presets that keep the start",
    link: plotted,
    actions: [
      ["keep the start", (viewer) => viewer.keepEdge("Start")],
      ["30m", (viewer) => viewer.preset("30m")],
      ["2h ends in the future", (viewer) => viewer.preset("2h")],
    ],
  },
  { title: "custom interval", link: plotted, actions: [["25 minutes", (viewer) => viewer.interval("25", "minute")]] },
  {
    title: "written dates",
    link: plotted,
    actions: [
      ["end", (viewer) => viewer.moveEdge("End", "10/03/24 09:30:00")],
      ["start", (viewer) => viewer.moveEdge("Start", "10/03/24 08:00:00")],
    ],
  },
  {
    title: "steps in time",
    link: plotted,
    actions: ["Backward", "Forward", "Forward", "Now", "Forward"].map((name) => [name, (viewer) => viewer.press(name)]),
  },
  {
    title: "zoom, undo and redo",
    link: plotted,
    actions: [
      ["zoom", (viewer) => viewer.zoom("11:03:00", "11:08:00")],
      ["undo", (viewer) => viewer.press("Undo action")],
      ["redo", (viewer) => viewer.press("Redo action")],
    ],
  },
  {
    title: "pan and undo",
    link: plotted,
    actions: [
      ["pan to the past", (viewer) => viewer.drag(0.2)],
      ["undo", (viewer) => viewer.press("Undo action")],
    ],
  },
  {
    title: "options of a variable",
    link: plotted,
    actions: [
      ["optimise", (viewer) => viewer.toggle(CURRENT, "Optimize?")],
      ["no longer optimise", (viewer) => viewer.toggle(CURRENT, "Optimize?")],
      ["difference", (viewer) => viewer.toggle(CURRENT, "Diff?")],
      ["hide", (viewer) => viewer.toggle(PRESSURE, "Visible")],
      ["remove", (viewer) => viewer.remove(CURRENT)],
      ["undo", (viewer) => viewer.press("Undo action")],
    ],
  },
  {
    title: "search",
    link: plotted,
    actions: [["plot every result", (viewer) => viewer.plotFromSearch("FAKE:Demo-Beam:*")]],
  },
  {
    title: "export",
    link: plotted,
    actions: [["workbook", (viewer) => viewer.exportedSheets(join(evidenceDirectory, "compatibility.xlsx"))]],
  },
];

function requestsByVariable(archiver: FakeArchiver): Record<string, string[]> {
  const requests: Record<string, string[]> = {};
  const add = (name: string, text: string): void => {
    (requests[name] ??= []).push(text);
  };
  for (const request of archiver.metadataRequests()) {
    const [appliance, name] = request.split(" ");
    add(name, `metadata from ${appliance}`);
  }
  for (const { pv, from, to } of archiver.dataRequests()) {
    const name = /^optimized_-?\d+\((.*)\)$/.exec(pv)?.[1] ?? pv;
    add(name, `${pv === name ? "raw" : pv.slice(0, pv.indexOf("("))} from ${from} to ${to}`);
  }
  for (const search of archiver.searchRequests()) {
    add("search", search);
  }
  return Object.fromEntries(Object.entries(requests).sort(([one], [other]) => (one < other ? -1 : 1)));
}

for (const { title, link, actions = [] } of SCENARIOS) {
  test(title, async ({ page, viewer: driver, archiver, uncaughtErrors }) => {
    const viewer = releasedInterface(driver);
    const alerts = await viewer.followAlerts();
    const steps: Record<string, unknown>[] = [];
    const perform = async (step: string, action: Action): Promise<void> => {
      archiver.forgetRequests();
      alerts.clear();
      const result = await action(viewer);
      await viewer.settled();
      steps.push({
        step,
        requests: requestsByVariable(archiver),
        address: readConfig(page.url()),
        range: await viewer.range(),
        entries: await viewer.entries(),
        alerts: [...alerts].sort(),
        errors: uncaughtErrors.splice(0),
        ...(result !== undefined && { result }),
      });
    };

    await page.clock.setFixedTime(NOW);
    await perform("open", () => viewer.open(link));
    for (const [step, action] of actions) {
      await perform(step, action);
    }

    expect(steps).toHaveLength(actions.length + 1);
    const directory = join(evidenceDirectory, "compatibility");
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      join(directory, `${title.replace(/\W+/g, "-")}.json`),
      `${JSON.stringify({ title, steps }, null, 2)}\n`
    );
  });
}
