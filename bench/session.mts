import { chromium, type Browser, type CDPSession, type Page } from "@playwright/test";
import { type Dataset, variableColor, variableName, WINDOW_MILLISECONDS } from "./datasets.mts";
import { installProbe } from "./probe.mts";
import type { BenchServer } from "./server.mts";

const ARCHIVER_HOST = "ais-eng-srv-ca.cnpem.br";
const QUIET_MILLISECONDS = 400;

export interface Cost {
  cpu: number;
  wall: number;
}

export const launchBrowser = (server: BenchServer): Promise<Browser> =>
  chromium.launch({
    args: [`--host-resolver-rules=MAP ${ARCHIVER_HOST} 127.0.0.1:${server.port}, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`],
  });

const pause = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export class Session {
  readonly page: Page;
  private readonly server: BenchServer;
  private readonly devtools: CDPSession;

  private constructor(page: Page, devtools: CDPSession, server: BenchServer) {
    this.page = page;
    this.devtools = devtools;
    this.server = server;
  }

  static async start(browser: Browser, server: BenchServer): Promise<Session> {
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(0);
    await page.addInitScript(installProbe);
    const devtools = await context.newCDPSession(page);
    await devtools.send("Performance.enable", { timeDomain: "threadTicks" });
    return new Session(page, devtools, server);
  }

  async open(dataset: Dataset): Promise<void> {
    const to = new Date();
    const from = new Date(to.getTime() - WINDOW_MILLISECONDS);
    const names = Array.from({ length: dataset.variables }, (_, index) => variableName(dataset, index));
    this.server.prepare(
      names.map((name) => `/retrieval/data/getData.json?pv=${name}&from=${from.toJSON()}&to=${to.toJSON()}`)
    );
    const parameters = names.map((name, index) => `pv=${name}__${encodeURIComponent(variableColor(index))}`);
    parameters.push(`from=${from.toJSON()}`, `to=${to.toJSON()}`, `ref=${to.toJSON()}`);
    const query = dataset.variables > 0 ? `?${parameters.join("&")}` : "";
    await this.page.goto(`http://127.0.0.1:${this.server.port}/${query}`);
    await this.page.waitForFunction(
      (colors) => colors.every((color) => color in window.benchProbe.drawnAt),
      Array.from({ length: dataset.variables }, (_, index) => variableColor(index))
    );
    await this.settled();
  }

  async settled(): Promise<number> {
    const calledAt = await this.page.evaluate(() => performance.now());
    for (;;) {
      const { quiet, busy, lastActivity } = await this.page.evaluate(
        (called) => ({
          quiet: performance.now() - Math.max(called, window.benchProbe.lastActivity),
          busy: document.querySelector("[aria-busy=true]") !== null,
          lastActivity: window.benchProbe.lastActivity,
        }),
        calledAt
      );
      if (this.server.waiting === 0 && !busy && quiet > QUIET_MILLISECONDS) {
        return lastActivity;
      }
      await pause(50);
    }
  }

  async mainThreadMilliseconds(): Promise<number> {
    const { metrics } = await this.devtools.send("Performance.getMetrics");
    return (metrics.find(({ name }) => name === "TaskDuration")?.value ?? 0) * 1000;
  }

  async heapMegabytes(): Promise<number> {
    await this.devtools.send("HeapProfiler.collectGarbage");
    const usage = await this.devtools.send("Runtime.getHeapUsage");
    return (usage.usedSize + usage.backingStorageSize) / 2 ** 20;
  }

  async nextFrame(): Promise<void> {
    await this.page.evaluate(() => new Promise((painted) => requestAnimationFrame(() => setTimeout(painted))));
  }

  async measureUntilSettled(action: () => Promise<void>): Promise<Cost> {
    const cpuBefore = await this.mainThreadMilliseconds();
    const start = await this.page.evaluate(() => performance.now());
    await action();
    const answeredAt = await this.page.evaluate(() => performance.now());
    const end = Math.max(answeredAt, await this.settled());
    return { cpu: (await this.mainThreadMilliseconds()) - cpuBefore, wall: Math.max(0, end - start) };
  }

  async measureSteps(count: number, budgetMilliseconds: number, step: (index: number) => Promise<void>): Promise<Cost> {
    const cpuBefore = await this.mainThreadMilliseconds();
    const start = performance.now();
    let done = 0;
    while (done < count && (done < 2 || performance.now() - start < budgetMilliseconds)) {
      await step(done);
      await this.nextFrame();
      done++;
    }
    const wall = (performance.now() - start) / done;
    return { cpu: ((await this.mainThreadMilliseconds()) - cpuBefore) / done, wall };
  }
}
