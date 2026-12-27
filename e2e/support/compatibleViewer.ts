import type { Locator, Page } from "@playwright/test";
import { readFile, utils } from "xlsx";
import type { ProcessVariable } from "./processVariables";

export type Edge = "Start" | "End";

export interface Entry {
  name: string;
  unit: string;
  color: string;
  visible: boolean;
  diff: boolean;
  optimised: boolean;
  bins: string | null;
}

export interface Sample {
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
  newAlerts(): Promise<string[]>;
}

export const numberIn = (text: string): number | string =>
  text === "" || Number.isNaN(Number(text)) ? text : Number(text);

export async function downloadedSheets(page: Page, button: Locator, file: string): Promise<Record<string, unknown[]>> {
  const downloading = page.waitForEvent("download");
  await button.click();
  await (await downloading).saveAs(file);
  const { SheetNames, Sheets } = readFile(file);
  return Object.fromEntries(SheetNames.map((name) => [name, utils.sheet_to_json(Sheets[name])]));
}
