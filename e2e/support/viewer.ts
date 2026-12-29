import { join } from "path";
import { expect, type Locator, type Page } from "@playwright/test";
import type { CanvasDrawing, DrawnText } from "./canvasRecorder";
import {
  type CompatibleViewer,
  downloadedSheets,
  type Edge,
  type Entry,
  numberIn,
  type Sample,
} from "./compatibleViewer";
import { evidenceDirectory } from "./environment";
import type { FakeArchiver } from "./fakeArchiver";
import { readConfig, type ViewerConfig } from "./links";
import type { ProcessVariable } from "./processVariables";
import { TIME_LABEL, xOfClock } from "./timeLabels";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const NOTHING_DRAWN = { texts: [], lines: [] };

export class Viewer implements CompatibleViewer {
  readonly plot: Locator;
  readonly search: Locator;
  readonly results: Locator;
  readonly channels: Locator;
  readonly latestAlert: Locator;
  readonly pending: Locator;
  private seenAlerts = 0;

  constructor(
    readonly page: Page,
    private readonly archiver: Pick<FakeArchiver, "idle">
  ) {
    this.plot = page.getByRole("application", { name: "Plot" });
    this.search = page.getByPlaceholder("Search ...");
    this.results = page.getByRole("dialog", { name: "Search results" });
    this.channels = page.getByRole("region", { name: "Plotted PVs" }).locator("tbody").getByRole("row");
    this.latestAlert = page.getByRole("contentinfo").getByRole("alert");
    this.pending = page.getByRole("contentinfo").getByRole("status").filter({ hasText: "pending" });
  }

  async open(link: string): Promise<void> {
    await this.page.goto(link);
    this.seenAlerts = 0;
    await this.settled();
  }

  async settled(): Promise<void> {
    await this.archiver.idle();
    await expect(this.pending).toHaveText("No requests pending");
    await expect(this.plot).toBeVisible();
  }

  button(name: string): Locator {
    return this.page.getByRole("button", { name, exact: true });
  }

  field(title: "Start timestamp" | "End timestamp" | "Diff timestamp"): Locator {
    return this.page.getByTitle(title);
  }

  get intervalValue(): Locator {
    return this.page.getByRole("spinbutton", { name: "Interval" });
  }

  get intervalUnit(): Locator {
    return this.page.getByRole("combobox", { name: "Interval unit" });
  }

  channel(name: string): Locator {
    return this.channels.filter({ has: this.page.getByRole("cell", { name, exact: true }) });
  }

  option(name: string, text: "Diff?" | "Optimize?"): Locator {
    return this.channel(name).getByRole("checkbox", { name: text });
  }

  axis(unit: string): Locator {
    return this.page.getByRole("group", { name: `Axis ${unit}`, exact: true });
  }

  async preset(text: string): Promise<void> {
    await this.button(text).click();
  }

  async interval(value: string, unit: string): Promise<void> {
    await this.intervalUnit.selectOption(unit);
    await this.settled();
    await this.intervalValue.fill(value);
    await this.intervalValue.press("Enter");
  }

  async moveEdge(edge: Edge, date: string): Promise<void> {
    await this.field(`${edge} timestamp`).fill(date);
    await this.field(`${edge} timestamp`).press("Enter");
  }

  async keepEdge(edge: Edge): Promise<void> {
    await this.page.getByRole("radio", { name: `Fixed: ${edge}` }).check();
  }

  async press(control: string): Promise<void> {
    await this.button(control).click();
  }

  async zoom(from: string, to: string): Promise<void> {
    await this.press("Zoom");
    const [start, end] = [await this.pointAtTime(from), await this.pointAtTime(to)];
    await this.dragMouse(start, end.x);
  }

  async drag(shareOfWindow: number): Promise<void> {
    const { x, y, width, height } = await this.tracesBox();
    const start = { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
    await this.dragMouse(start, start.x + width * shareOfWindow);
  }

  async remove({ name }: ProcessVariable): Promise<void> {
    await this.button(`Remove, ${name}`).click();
  }

  async toggle({ name }: ProcessVariable, option: "Diff?" | "Optimize?" | "Visible"): Promise<void> {
    await (option === "Visible" ? this.button(`Dataset visibility, ${name}`) : this.option(name, option)).click();
  }

  async searchFor(glob: string): Promise<void> {
    await this.search.fill(glob);
    await this.search.press("Enter");
    await this.settled();
  }

  async plotFromSearch(glob: string): Promise<void> {
    await this.searchFor(glob);
    await this.button("Select All").click();
    await this.button("Ok").click();
  }

  async range(): Promise<string> {
    const [start, end] = [this.field("Start timestamp"), this.field("End timestamp")];
    return [await start.inputValue(), await end.inputValue()].map((stamp) => stamp.replace(" ", ", ")).join(" to ");
  }

  entries(): Promise<Entry[]> {
    return this.channels.evaluateAll((rows) =>
      rows.map((row) => {
        const isOn = (control: Element | null) => control?.getAttribute("aria-pressed") === "true";
        const [diff, optimised] = [...row.querySelectorAll<HTMLInputElement>("[type=checkbox]")];
        const color = row.querySelector<HTMLInputElement>("[type=color]")?.value ?? "";
        const channels = [1, 3, 5].map((place) => parseInt(color.slice(place, place + 2), 16));
        return {
          name: row.querySelector("td[title]")?.textContent ?? "",
          unit: row.querySelector("td.number .quiet")?.textContent ?? "",
          color: `rgb(${channels.join(", ")})`,
          visible: isOn(row.querySelector("[title='Dataset visibility']")),
          diff: diff.checked,
          optimised: optimised.checked,
          bins: optimised.checked
            ? (row.querySelector<HTMLInputElement>("[title='Number of points when optimizing']")?.value ?? null)
            : null,
        };
      })
    );
  }

  async samples({ name }: Pick<ProcessVariable, "name">): Promise<Sample[]> {
    await this.button(`View Data, ${name}`).click();
    const table = this.page.getByRole("region", { name: `Samples of ${name}` });
    await expect(table).toBeVisible();
    const rows = new Map<number, string[]>();
    const count = Number(await table.getByRole("table").getAttribute("aria-rowcount")) - 1;
    await expect(async () => {
      const shown = await table
        .locator("tbody tr[aria-rowindex]")
        .evaluateAll((elements) =>
          elements.map((row): [number, string[]] => [
            Number(row.getAttribute("aria-rowindex")),
            [...row.querySelectorAll("td")].map((cell) => cell.textContent ?? ""),
          ])
        );
      for (const [index, texts] of shown) {
        rows.set(index, texts);
      }
      await table.evaluate((element) => element.scrollBy(0, element.clientHeight / 2));
      expect(rows.size).toBe(count);
    }).toPass({ intervals: [20] });
    await this.button("Close").click();
    return [...rows]
      .sort(([one], [other]) => one - other)
      .map(([, [time, value, severity, status]]) => ({
        time: time.replace(" ", ", ").replace(/\.000$/, ""),
        value: numberIn(value),
        severity,
        status,
      }));
  }

  exportedSheets(file: string): Promise<Record<string, unknown[]>> {
    return downloadedSheets(this.page, this.button("Export as xlsx"), file);
  }

  async newAlerts(): Promise<string[]> {
    const opener = this.page.getByRole("button", { name: /^Alerts \(\d+\)$/ });
    const count = Number(/\d+/.exec((await opener.textContent()) ?? "")?.[0]);
    if (count === this.seenAlerts) {
      return [];
    }
    await opener.click();
    const log = this.page.getByRole("dialog", { name: "Alerts" });
    const texts = await log.locator("li .severity").allTextContents();
    await log.getByRole("button", { name: "Cancel" }).click();
    const added = texts.slice(0, count - this.seenAlerts);
    this.seenAlerts = count;
    return added.sort();
  }

  async expectEntries(expected: Partial<Entry>[]): Promise<void> {
    await expect
      .poll(() => this.entries(), "PVs below the chart")
      .toEqual(expected.map((entry) => expect.objectContaining(entry) as Entry));
  }

  async expectRange(from: string, to: string): Promise<void> {
    await expect.poll(() => this.range(), "start and end").toBe(`${from} to ${to}`);
  }

  config(): ViewerConfig | null {
    return readConfig(this.page.url());
  }

  async expectConfig(expected: Partial<ViewerConfig>): Promise<void> {
    await expect
      .poll(() => this.config(), "decompressed pvConfig in the address")
      .toEqual(expect.objectContaining(expected));
  }

  async axisDrawing(): Promise<DrawnText[]> {
    return (await this.drawingOf("axes-layer")).texts;
  }

  async axisTexts(): Promise<string[]> {
    return (await this.axisDrawing()).map(({ text }) => text);
  }

  async timeLabels(): Promise<string[]> {
    return (await this.axisTexts()).filter((text) => TIME_LABEL.test(text));
  }

  async plottedColors(): Promise<string[]> {
    const { lines } = await this.drawingOf("trace-layer");
    return lines.filter(({ vertices }) => vertices > 4).map(({ color }) => color);
  }

  async expectPlottedColors(expected: string[]): Promise<void> {
    await expect.poll(async () => (await this.plottedColors()).sort(), "colours of the lines").toEqual(expected);
  }

  async readout(): Promise<string[]> {
    return this.page.getByTestId("readout").locator("> div").allTextContents();
  }

  async pointAtTime(clock: string, heightFraction = 0.5): Promise<{ x: number; y: number }> {
    await expect.poll(async () => (await this.timeLabels()).length, "time labels").toBeGreaterThan(1);
    const box = await this.boxOf(this.plot);
    const { texts } = await this.drawingOf("axes-layer");
    return { x: box.x + xOfClock(texts, clock), y: box.y + box.height * heightFraction };
  }

  tracesBox(): Promise<Box> {
    return this.boxOf(this.page.locator(".trace-clip"));
  }

  async dragMouse(from: { x: number; y: number }, to: number): Promise<void> {
    await this.page.mouse.move(from.x, from.y);
    await this.page.mouse.down();
    await this.page.mouse.move(to, from.y, { steps: 2 });
    await this.page.mouse.up();
  }

  async clickWithKeys(keys: string[], clock: string, heightFraction: number): Promise<void> {
    const point = await this.pointAtTime(clock, heightFraction);
    for (const key of keys) {
      await this.page.keyboard.down(key);
    }
    await this.page.mouse.click(point.x, point.y);
    for (const key of [...keys].reverse()) {
      await this.page.keyboard.up(key);
    }
  }

  async capture(name: string): Promise<void> {
    await this.page.screenshot({ path: join(evidenceDirectory, `${name}.png`), animations: "disabled" });
  }

  private async drawingOf(layer: string): Promise<Omit<CanvasDrawing, "layer">> {
    const drawings = await this.page.evaluate(() => window.canvasDrawings());
    return drawings.find((drawing) => drawing.layer === layer) ?? NOTHING_DRAWN;
  }

  private async boxOf(element: Locator): Promise<Box> {
    const box = await element.boundingBox();
    if (box === null) {
      throw new Error("The chart is not visible");
    }
    return box;
  }
}
