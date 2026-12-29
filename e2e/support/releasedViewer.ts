import type { Locator, Page } from "@playwright/test";
import {
  type CompatibleViewer,
  downloadedSheets,
  type Edge,
  type Entry,
  numberIn,
  type Sample,
} from "./compatibleViewer";
import type { FakeArchiver } from "./fakeArchiver";
import type { ProcessVariable } from "./processVariables";
import { expect } from "@playwright/test";
import { xOfClock } from "./timeLabels";

const ALERT = "[data-testid=wrapper]";
const ALERT_TIME = /\w{3} \w{3} \d\d \d{4} [\d:]+ GMT[-+]\d{4} \(.*?\)/;

/** The offset of the time zone of these tests. */
const OFFSET = "-03:00";

/** v1.5.2 wrote milliseconds without leading zeros, and no offset from UTC. */
const withCurrentTimeFormat = (row: unknown): unknown =>
  typeof row === "object" && row !== null && "x" in row
    ? { ...row, x: String(row.x).replace(/\d+$/, (milliseconds) => `${milliseconds.padStart(3, "0")} ${OFFSET}`) }
    : row;

export class ReleasedViewer implements CompatibleViewer {
  private readonly alerts = new Set<string>();
  private readonly canvas: Locator;

  private constructor(
    private readonly page: Page,
    private readonly archiver: FakeArchiver
  ) {
    this.canvas = page.locator("#canvas");
  }

  static async start(page: Page, archiver: FakeArchiver): Promise<ReleasedViewer> {
    const viewer = new ReleasedViewer(page, archiver);
    await page.exposeFunction("recordAlerts", (shown: string[]) => {
      for (const text of shown) {
        viewer.alerts.add(text);
      }
    });
    await page.addInitScript((selector) => {
      const { recordAlerts } = window as unknown as { recordAlerts: (shown: string[]) => Promise<void> };
      new MutationObserver(() => {
        const shown = [...document.querySelectorAll(selector)].map(({ textContent }) => textContent ?? "");
        if (shown.length > 0) {
          void recordAlerts(shown);
        }
      }).observe(document, { childList: true, subtree: true, characterData: true });
    }, ALERT);
    return viewer;
  }

  async open(link: string): Promise<void> {
    await this.page.goto(link);
    await this.settled();
  }

  async settled(): Promise<void> {
    await this.archiver.idle();
    await expect(this.canvas).toBeVisible();
  }

  async preset(text: string): Promise<void> {
    await this.button(text).click();
  }

  async interval(value: string, unit: string): Promise<void> {
    await this.page
      .getByRole("combobox")
      .filter({ has: this.page.locator("option[value=week]") })
      .selectOption(unit);
    await this.settled();
    await this.page.getByRole("spinbutton").fill(value);
    await this.page.getByRole("spinbutton").press("Enter");
  }

  async moveEdge(edge: Edge, date: string): Promise<void> {
    await this.keepEdge(edge);
    await this.page.getByTitle("Start/end timestamp").fill(date);
    await this.page.getByTitle("Start/end timestamp").press("Enter");
  }

  async keepEdge(edge: Edge): Promise<void> {
    await this.page.getByTestId("select").selectOption(edge);
  }

  async press(control: string): Promise<void> {
    await this.control(control).click();
  }

  async zoom(from: string, to: string): Promise<void> {
    await this.press("Zoom");
    const { x, y, height } = await this.canvasBox();
    const texts = (await this.page.evaluate(() => window.canvasDrawings())).flatMap((drawing) => drawing.texts);
    await this.dragMouse(x + xOfClock(texts, from), x + xOfClock(texts, to), y + height / 2);
  }

  async drag(shareOfWindow: number): Promise<void> {
    const { x, y, width, height } = await this.canvasBox();
    const start = Math.round(x + width / 2);
    await this.dragMouse(start, start + width * shareOfWindow, Math.round(y + height / 2));
  }

  async remove({ name }: ProcessVariable): Promise<void> {
    await this.entry(name).getByRole("button", { name: "Remove" }).click();
  }

  async toggle({ name }: ProcessVariable, option: "Diff?" | "Optimize?" | "Visible"): Promise<void> {
    const entry = this.entry(name);
    await (option === "Visible"
      ? entry.getByTitle("Dataset visibility").click()
      : entry
          .locator("div", { has: this.page.getByTestId("cb-test").getByText(option) })
          .last()
          .getByTestId("checkbox")
          .click());
  }

  async plotFromSearch(glob: string): Promise<void> {
    await this.page.getByPlaceholder("Search ...").fill(glob);
    await this.page.getByPlaceholder("Search ...").press("Enter");
    await this.button("Select All").click();
    await this.button("Ok").click();
  }

  async range(): Promise<string> {
    const text = (await this.page.getByText(/^from.+to.+/).textContent()) ?? "";
    return text.replace(/^from/, "").replace("to", " to ");
  }

  entries(): Promise<Entry[]> {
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

  async samples({ name }: ProcessVariable): Promise<Sample[]> {
    await this.entry(name).getByTitle("View Data").click();
    await expect(this.button("Fechar")).toBeVisible();
    const rows = await this.page
      .locator("tbody tr")
      .evaluateAll((elements) =>
        elements.map((row) => [...row.querySelectorAll("td")].map((cell) => cell.textContent ?? ""))
      );
    await this.button("Fechar").click();
    return rows.map(([time, value, severity, status]) => ({ time, value: numberIn(value), severity, status }));
  }

  async exportedSheets(file: string): Promise<Record<string, unknown[]>> {
    const sheets = await downloadedSheets(this.page, this.control("Export as xlsx"), file);
    return Object.fromEntries(Object.entries(sheets).map(([name, rows]) => [name, rows.map(withCurrentTimeFormat)]));
  }

  newAlerts(): Promise<string[]> {
    const texts = [...this.alerts].map((text) => text.replace(ALERT_TIME, ": ")).sort();
    this.alerts.clear();
    return Promise.resolve(texts);
  }

  private control(name: string): Locator {
    return this.page.getByRole("img", { name, exact: true });
  }

  private button(name: string): Locator {
    return this.page.getByRole("button", { name, exact: true });
  }

  private entry(name: string): Locator {
    return this.page.locator("div", { has: this.page.getByTitle("PV name").getByText(name, { exact: true }) }).last();
  }

  private async canvasBox(): Promise<{ x: number; y: number; width: number; height: number }> {
    const box = await this.canvas.boundingBox();
    if (box === null) {
      throw new Error("The chart is not visible");
    }
    return box;
  }

  private async dragMouse(from: number, to: number, y: number): Promise<void> {
    await this.page.mouse.move(from, y);
    await this.page.mouse.down();
    await this.page.mouse.move(to, y);
    await this.page.mouse.up();
  }
}
