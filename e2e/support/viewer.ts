import { join } from "path";
import { expect, Locator, Page } from "@playwright/test";
import type { CanvasDrawing, DrawnText } from "./canvasRecorder";
import { evidenceDirectory } from "./environment";
import type { FakeArchiver } from "./fakeArchiver";
import { readConfig, ViewerConfig } from "./links";

export interface Entry {
  name: string;
  unit: string;
  color: string;
  visible: boolean;
  diff: boolean;
  optimised: boolean;
  bins: string | null;
}

export interface DisplayedSample {
  time: string;
  value: string;
  severity: string;
  status: string;
}

const TIME_LABEL = /^\d\d:\d\d(:\d\d)?$/;

const secondsOfDay = (clock: string): number => {
  const [hours, minutes, seconds = "0"] = clock.split(":");
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
};

export const checkMark = (checkbox: Locator): Locator => checkbox.locator("svg");

export class Viewer {
  readonly canvas: Locator;
  readonly search: Locator;
  readonly dialogOk: Locator;
  readonly alerts: Locator;

  constructor(
    readonly page: Page,
    private readonly archiver: FakeArchiver
  ) {
    this.canvas = page.locator("#canvas");
    this.search = page.getByPlaceholder("Search ...");
    this.dialogOk = page.getByRole("button", { name: "Ok", exact: true });
    this.alerts = page.getByTestId("wrapper");
  }

  async open(link: string): Promise<void> {
    await this.page.goto(link);
    await this.settled();
  }

  async settled(): Promise<void> {
    await this.archiver.idle();
    await expect(this.canvas).toBeVisible();
  }

  control(name: string): Locator {
    return this.page.getByRole("img", { name, exact: true });
  }

  get intervalValue(): Locator {
    return this.page.getByRole("spinbutton");
  }

  get intervalUnit(): Locator {
    return this.page.getByRole("combobox").filter({ has: this.page.locator("option[value=week]") });
  }

  get dateInput(): Locator {
    return this.page.getByTitle("Start/end timestamp");
  }

  get differenceInput(): Locator {
    return this.page.getByTitle("Diff timestamp");
  }

  get pendingCount(): Locator {
    return this.page.locator("span:has(+ input[placeholder='Search ...'])");
  }

  get loadingDots(): Locator {
    return this.page.locator("div:has(> div:empty:nth-child(4):last-child)");
  }

  get zoomBox(): Locator {
    return this.page.locator("#canvas + span");
  }

  get timeReference(): Locator {
    return this.page.getByTestId("select");
  }

  preset(text: string): Locator {
    return this.page.getByRole("button", { name: text, exact: true });
  }

  entry(name: string): Locator {
    return this.page.locator("div", { has: this.page.getByTitle("PV name").getByText(name, { exact: true }) }).last();
  }

  entryCheckbox(name: string, text: "Diff?" | "Optimize?"): Locator {
    return this.checkboxIn(this.entry(name), text);
  }

  axis(name: string): Locator {
    return this.page
      .locator("div", { has: this.page.locator("p").getByText(name, { exact: true }) })
      .filter({ hasText: "Chart Series:" })
      .last();
  }

  axisCheckbox(name: string, text: "Log" | "Manual Y Limit"): Locator {
    return this.checkboxIn(this.axis(name), text);
  }

  async entries(): Promise<Entry[]> {
    return this.page.getByTitle("PV name").evaluateAll((names) =>
      names.map((name) => {
        const group = name.parentElement as HTMLElement;
        const colorBox = group.querySelector("[title='Dataset visibility']") as HTMLElement;
        const [diff, optimised] = [...group.querySelectorAll("[data-testid=checkbox]")].map(
          (box) => getComputedStyle(box.querySelector("svg") as SVGElement).visibility === "visible"
        );
        return {
          name: name.textContent ?? "",
          unit: group.querySelector("[title='y axis label']")?.textContent ?? "",
          color: getComputedStyle(colorBox).backgroundColor,
          visible: colorBox.querySelector(".bi-eye-fill") !== null,
          diff,
          optimised,
          bins: group.querySelector("[title='Number of points when optimizing']")?.textContent ?? null,
        };
      })
    );
  }

  async expectEntries(expected: Partial<Entry>[]): Promise<void> {
    await expect
      .poll(() => this.entries(), "entries below the chart")
      .toEqual(expected.map((entry) => expect.objectContaining(entry)));
  }

  async expectRange(from: string, to: string): Promise<void> {
    await expect(this.page.getByText(/^from.+to.+/)).toHaveText(`from${from}to${to}`);
  }

  config(): ViewerConfig | null {
    return readConfig(this.page.url());
  }

  async expectConfig(expected: Partial<ViewerConfig>): Promise<void> {
    await expect
      .poll(() => this.config(), "decompressed pvConfig in the address")
      .toEqual(expect.objectContaining(expected));
  }

  drawing(): Promise<CanvasDrawing> {
    return this.page.evaluate(() => window.canvasDrawing);
  }

  async chartTexts(): Promise<string[]> {
    return (await this.drawing()).texts.map(({ text }) => text);
  }

  async timeLabels(): Promise<string[]> {
    return (await this.chartTexts()).filter((text) => TIME_LABEL.test(text));
  }

  async valueLabels(): Promise<string[]> {
    return (await this.chartTexts()).filter((text) => /^-?\d/.test(text) && !TIME_LABEL.test(text));
  }

  async plottedColors(): Promise<string[]> {
    const { lines } = await this.drawing();
    return lines.filter(({ vertices }) => vertices > 4).map(({ color }) => color);
  }

  async tooltipLines(): Promise<string[]> {
    const texts = await this.chartTexts();
    const names = [...this.archiver.variables.keys()];
    const start = texts.findIndex((text) => /^\w{3} \w{3} \d\d \d{4} /.test(text));
    return start < 0
      ? []
      : texts.slice(start).filter((text, index) => index === 0 || names.some((name) => text.startsWith(name)));
  }

  async xOfTime(clock: string): Promise<number> {
    const { texts } = await this.drawing();
    const labels = texts.filter(({ text }: DrawnText) => TIME_LABEL.test(text));
    const [first, last] = [labels[0], labels[labels.length - 1]];
    const pixelsPerSecond = (last.x - first.x) / (secondsOfDay(last.text) - secondsOfDay(first.text));
    return first.x + (secondsOfDay(clock) - secondsOfDay(first.text)) * pixelsPerSecond;
  }

  async canvasBox(): Promise<{ x: number; y: number; width: number; height: number }> {
    const box = await this.canvas.boundingBox();
    if (box === null) {
      throw new Error("The chart is not visible");
    }
    return box;
  }

  async pointAtTime(clock: string, heightFraction = 0.5): Promise<{ x: number; y: number }> {
    const box = await this.canvasBox();
    return { x: box.x + (await this.xOfTime(clock)), y: box.y + box.height * heightFraction };
  }

  async dragBetweenTimes(from: string, to: string): Promise<void> {
    const start = await this.pointAtTime(from);
    const end = await this.pointAtTime(to);
    await this.page.mouse.move(start.x, start.y);
    await this.page.mouse.down();
    await this.page.mouse.move(end.x, end.y);
    await this.page.mouse.up();
  }

  async dragByPixels(pixels: number): Promise<void> {
    const box = await this.canvasBox();
    const start = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    await this.page.mouse.move(start.x, start.y);
    await this.page.mouse.down();
    await this.page.mouse.move(start.x + pixels, start.y);
    await this.page.mouse.up();
  }

  async searchFor(glob: string): Promise<void> {
    await this.search.fill(glob);
    await this.search.press("Enter");
  }

  async expectOpaque(locator: Locator): Promise<void> {
    const opacity = () =>
      locator.evaluate((element) => {
        let product = 1;
        for (let current: Element | null = element; current; current = current.parentElement) {
          product *= Number(getComputedStyle(current).opacity);
        }
        return product;
      });
    await expect.poll(opacity, "opacity including every ancestor").toBe(1);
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

  async samples(name: string): Promise<DisplayedSample[]> {
    await this.entry(name).getByTitle("View Data").click();
    const rows = this.page.locator("tbody tr");
    await expect(this.page.getByRole("button", { name: "Fechar" })).toBeVisible();
    const samples = await rows.evaluateAll((elements) =>
      elements.map((row) => {
        const [time, value, severity, status] = [...row.querySelectorAll("td")].map((cell) => cell.textContent ?? "");
        return { time, value, severity, status };
      })
    );
    await this.page.getByRole("button", { name: "Fechar" }).click();
    return samples;
  }

  async capture(name: string, { fullPage } = { fullPage: true }): Promise<void> {
    await this.page.screenshot({
      path: join(evidenceDirectory, `${name}.png`),
      fullPage,
      animations: "disabled",
    });
  }

  async hoverSample(clock: string, value: number): Promise<void> {
    const box = await this.canvasBox();
    const x = Math.round(box.x + Math.round(await this.xOfTime(clock)));
    const y = Math.round(box.y + Math.round(await this.yOfThreeDecimalValue(value)));
    await this.page.mouse.move(x - 20, y);
    await this.page.mouse.move(x, y, { steps: 4 });
  }

  async nudgePointerOverSample(clock: string, value: number): Promise<void> {
    const box = await this.canvasBox();
    const x = Math.round(box.x + Math.round(await this.xOfTime(clock)));
    const y = Math.round(box.y + Math.round(await this.yOfThreeDecimalValue(value)));
    await this.page.mouse.move(x, y + 1);
    await this.page.mouse.move(x, y);
  }

  private async yOfThreeDecimalValue(value: number): Promise<number> {
    const { texts } = await this.drawing();
    const ticks = texts.filter(({ text }) => /^-?\d+\.\d{3}$/.test(text));
    const [first, last] = [ticks[0], ticks[ticks.length - 1]];
    const pixelsPerUnit = (last.y - first.y) / (Number(last.text) - Number(first.text));
    return first.y + (value - Number(first.text)) * pixelsPerUnit;
  }

  private checkboxIn(container: Locator, text: string): Locator {
    return container
      .locator("div", { has: this.page.getByTestId("cb-test").getByText(text) })
      .last()
      .getByTestId("checkbox");
  }
}
