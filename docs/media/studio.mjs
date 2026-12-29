import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { chromium } from "playwright";
import { z } from "zod";
import { answer } from "./archiver.mjs";
import { SCENES } from "./scenes.mjs";

/**
 * @typedef {import("playwright").Page} Page
 * @typedef {"light" | "dark"} Theme
 * @typedef {{ width: number, height: number }} Size
 * @typedef {{ page: Page, open: (query: string) => Promise<void>, settle: () => Promise<void>, pause: (milliseconds: number) => Promise<void> }} Stage
 * @typedef {object} Scene
 * @property {string} name
 * @property {"picture" | "recording"} kind
 * @property {Size} size
 * @property {(stage: Stage) => Promise<void>} prepare
 * @property {(stage: Stage) => Promise<void>} [perform]
 */

/** @type {Theme[]} */
const THEMES = ["light", "dark"];
const THEME_KEY = "viewer-theme";
const NOW = new Date("2024-03-10T15:00:00Z");
const FOLDER_ORIGIN = "http://viewer.localhost";
const PICTURE_QUALITY = 85;
const RECORDING_QUALITY = 80;
const RECORDING_SCALE = 0.75;
const AT_ONCE = 4;
const SETTLE_STEP = 100;
const SETTLE_TIME = 700;

const CONTENT_TYPES = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".ico", "image/x-icon"],
  [".woff2", "font/woff2"],
]);

const showPointer = () => {
  addEventListener("DOMContentLoaded", () => {
    const pointer = document.createElement("div");
    pointer.style.cssText =
      "position:fixed;z-index:2147483647;left:-50px;top:-50px;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgb(255 140 0 / .45);border:2px solid rgb(200 90 0);box-sizing:border-box;pointer-events:none;transition:transform .12s";
    document.body.append(pointer);
    addEventListener(
      "mousemove",
      ({ clientX, clientY }) => {
        pointer.style.left = `${String(clientX)}px`;
        pointer.style.top = `${String(clientY)}px`;
      },
      true,
    );
    addEventListener("mousedown", () => (pointer.style.transform = "scale(.65)"), true);
    addEventListener("mouseup", () => (pointer.style.transform = ""), true);
  });
};

/** @param {Size} size @returns {Size} */
const recordingSize = ({ width, height }) => ({
  width: 2 * Math.round((width * RECORDING_SCALE) / 2),
  height: 2 * Math.round((height * RECORDING_SCALE) / 2),
});

/** @param {string} viewer */
const isAddress = (viewer) => /^https?:\/\//.test(viewer);

/** @param {import("playwright").BrowserContext} context @param {string} folder */
async function serveFolder(context, folder) {
  const root = resolve(folder);
  await context.route(`${FOLDER_ORIGIN}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    const requested = resolve(join(root, decodeURIComponent(pathname)));
    const isServed =
      requested.startsWith(root + sep) &&
      (await stat(requested).then(
        (entry) => entry.isFile(),
        () => false,
      ));
    const file = isServed ? requested : join(root, "index.html");
    await route.fulfill({
      body: await readFile(file),
      contentType: CONTENT_TYPES.get(extname(file)) ?? "application/octet-stream",
    });
  });
}

/**
 * The viewer compares its clock with the server of the page. Here both have the time of the pictures.
 * @param {import("playwright").BrowserContext} context
 */
async function answerWithTime(context) {
  await context.route("**", (route) =>
    route.request().method() === "HEAD"
      ? route.fulfill({ headers: { date: NOW.toUTCString() } })
      : route.fallback(),
  );
}

/** @param {import("playwright").BrowserContext} context */
async function answerAsArchiver(context) {
  let waiting = 0;
  let lastChange = Date.now();
  await context.route(
    (url) => url.pathname.includes("/retrieval/"),
    async (route) => {
      waiting += 1;
      const { status, body } = answer(new URL(route.request().url()));
      const headers = { "Access-Control-Allow-Origin": "*" };
      await route.fulfill(
        typeof body === "string"
          ? { status, headers, body, contentType: "text/html;charset=utf-8" }
          : { status, headers, json: body },
      );
      waiting -= 1;
      lastChange = Date.now();
    },
  );
  return {
    /** @param {Page} page */
    settle: async (page) => {
      const opened = Date.now();
      do {
        await page.waitForTimeout(SETTLE_STEP);
      } while (waiting > 0 || Date.now() - Math.max(opened, lastChange) < SETTLE_TIME);
      await page.getByText("No requests pending").waitFor();
    },
  };
}

/** @param {Page} page @param {string} path */
async function savePicture(page, path) {
  const session = await page.context().newCDPSession(page);
  const { data } = await session.send("Page.captureScreenshot", {
    format: "webp",
    quality: PICTURE_QUALITY,
  });
  await writeFile(path, Buffer.from(data, "base64"));
}

/**
 * @param {import("playwright").Browser} browser
 * @param {{ viewer: string, scene: Scene, theme: Theme, folder: string }} job
 */
async function shoot(browser, { viewer, scene, theme, folder }) {
  const isRecording = scene.kind === "recording";
  const context = await browser.newContext({
    viewport: scene.size,
    colorScheme: theme,
    reducedMotion: isRecording ? "no-preference" : "reduce",
    locale: "en-GB",
    timezoneId: "UTC",
  });
  try {
    const archiver = await answerAsArchiver(context);
    await context.addInitScript(([key, chosen]) => {
      localStorage.setItem(key, chosen);
    }, /** @type {const} */ ([THEME_KEY, theme]));
    if (!isAddress(viewer)) {
      await serveFolder(context, viewer);
    }
    await answerWithTime(context);
    if (isRecording) {
      await context.addInitScript(showPointer);
    }
    const page = await context.newPage();
    await page.clock.install({ time: NOW });
    /** @type {Stage} */
    const stage = {
      page,
      settle: () => archiver.settle(page),
      pause: (milliseconds) => page.waitForTimeout(milliseconds),
      open: async (query) => {
        await page.goto(new URL(`?${query}`, isAddress(viewer) ? viewer : FOLDER_ORIGIN).href);
        await archiver.settle(page);
      },
    };
    await scene.prepare(stage);
    const base = join(folder, `${scene.name}-${theme}`);
    await savePicture(page, `${base}.webp`);
    if (scene.perform) {
      const size = recordingSize(scene.size);
      await page.screencast.start({ path: `${base}.webm`, size, quality: RECORDING_QUALITY });
      await scene.perform(stage);
      await page.screencast.stop();
    }
    console.log(`${scene.name} (${theme})`);
  } finally {
    await context.close();
  }
}

const catalogueSchema = z.record(
  z.string(),
  z.object({
    kind: z.enum(["picture", "recording"]),
    width: z.number(),
    height: z.number(),
    themes: z.array(z.enum(["light", "dark"])),
  }),
);

/** @param {string} path */
const readCatalogue = async (path) =>
  catalogueSchema.parse(JSON.parse(await readFile(path, "utf8").catch(() => "{}")));

/** @param {string} folder @param {Scene[]} scenes */
async function updateCatalogue(folder, scenes) {
  const path = join(folder, "catalogue.json");
  const entries = catalogueSchema.parse(
    Object.fromEntries(
      scenes.map(({ name, kind, size }) => [name, { kind, ...size, themes: THEMES }]),
    ),
  );
  const catalogue = { ...(await readCatalogue(path)), ...entries };
  await writeFile(path, `${JSON.stringify(catalogue, null, 2)}\n`);
}

/**
 * @param {{ viewer: string, only: string[], folder: string }} job
 */
export async function photograph({ viewer, only, folder }) {
  await mkdir(folder, { recursive: true });
  const scenes = SCENES.filter(({ name }) => only.length === 0 || only.includes(name));
  const jobs = scenes.flatMap((scene) => THEMES.map((theme) => ({ viewer, scene, theme, folder })));
  const inOrder = ["picture", "recording"].flatMap((kind) =>
    jobs.filter(({ scene }) => scene.kind === kind),
  );
  const browser = await chromium.launch();
  try {
    for (let first = 0; first < inOrder.length; first += AT_ONCE) {
      const batch = inOrder.slice(first, first + AT_ONCE);
      await Promise.all(batch.map((job) => shoot(browser, job)));
    }
  } finally {
    await browser.close();
  }
  await updateCatalogue(folder, scenes);
}
