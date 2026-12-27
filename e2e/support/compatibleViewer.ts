import type { Page } from "@playwright/test";
import { readFile, utils } from "xlsx";
import type { ProcessVariable } from "./processVariables";
import type { Entry, Viewer } from "./viewer";

type Edge = "Start" | "End";

interface Sample {
  time: string;
  value: number | string;
  severity: string;
  status: string;
}

export interface CompatibleViewer {
  open(link: string): Promise<void>;
  settled(): Promise<void>;
  preset(text: string): Promise<void>;
  interval(value: string, unit: string): Promise<void>;
  moveEdge(edge: Edge, date: string): Promise<void>;
  keepEdge(edge: Edge): Promise<void>;
  press(control: string): Promise<void>;
  zoom(from: string, to: string): Promise<void>;
  drag(shareOfWindow: number): Promise<void>;
  remove(variable: ProcessVariable): Promise<void>;
  toggle(variable: ProcessVariable, option: "Diff?" | "Optimize?" | "Visible"): Promise<void>;
  plotFromSearch(glob: string): Promise<void>;
  range(): Promise<string>;
  entries(): Promise<Entry[]>;
  samples(variable: ProcessVariable): Promise<Sample[]>;
  exportedSheets(file: string): Promise<Record<string, unknown[]>>;
  followAlerts(): Promise<Set<string>>;
}

const numberIn = (text: string): number | string => (text === "" || Number.isNaN(Number(text)) ? text : Number(text));

async function followTexts(page: Page, selector: string): Promise<Set<string>> {
  const texts = new Set<string>();
  await page.exposeFunction("recordAlerts", (shown: string[]) => shown.forEach((text) => texts.add(text)));
  await page.addInitScript((alertSelector) => {
    const { recordAlerts } = window as unknown as { recordAlerts: (shown: string[]) => Promise<void> };
    new MutationObserver(() => {
      const shown = [...document.querySelectorAll(alertSelector)].map(({ textContent }) => textContent ?? "");
      if (shown.length > 0) {
        void recordAlerts(shown);
      }
    }).observe(document, { childList: true, subtree: true, characterData: true });
  }, selector);
  return texts;
}

export function releasedInterface(viewer: Viewer): CompatibleViewer {
  const { page } = viewer;
  return {
    open: (link) => viewer.open(link),
    settled: () => viewer.settled(),
    preset: (text) => viewer.preset(text).click(),
    async interval(value, unit) {
      await viewer.intervalUnit.selectOption(unit);
      await viewer.settled();
      await viewer.intervalValue.fill(value);
      await viewer.intervalValue.press("Enter");
    },
    async moveEdge(edge, date) {
      await viewer.timeReference.selectOption(edge);
      await viewer.dateInput.fill(date);
      await viewer.dateInput.press("Enter");
    },
    async keepEdge(edge) {
      await viewer.timeReference.selectOption(edge);
    },
    press: (control) => viewer.control(control).click(),
    async zoom(from, to) {
      await viewer.control("Zoom").click();
      await viewer.dragBetweenTimes(from, to);
    },
    async drag(shareOfWindow) {
      const { width } = await viewer.canvasBox();
      await viewer.dragByPixels(width * shareOfWindow);
    },
    remove: ({ name }) => viewer.entry(name).getByRole("button", { name: "Remove" }).click(),
    async toggle({ name }, option) {
      await (option === "Visible"
        ? viewer.entry(name).getByTitle("Dataset visibility").click()
        : viewer.entryCheckbox(name, option).click());
    },
    async plotFromSearch(glob) {
      await viewer.searchFor(glob);
      await page.getByRole("button", { name: "Select All", exact: true }).click();
      await viewer.dialogOk.click();
    },
    async range() {
      const text = (await page.getByText(/^from.+to.+/).textContent()) ?? "";
      return text.replace(/^from/, "").replace("to", " to ");
    },
    entries: () => viewer.entries(),
    async samples({ name }) {
      const samples = await viewer.samples(name);
      return samples.map((sample) => ({ ...sample, value: numberIn(sample.value) }));
    },
    async exportedSheets(file) {
      const downloading = page.waitForEvent("download");
      await viewer.control("Export as xlsx").click();
      await (await downloading).saveAs(file);
      const { SheetNames, Sheets } = readFile(file);
      return Object.fromEntries(SheetNames.map((name) => [name, utils.sheet_to_json(Sheets[name])]));
    },
    followAlerts: () => followTexts(page, "[data-testid=wrapper]"),
  };
}
