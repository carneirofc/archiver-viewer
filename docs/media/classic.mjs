/**
 * @typedef {import("./studio.mjs").Stage} Stage
 * @typedef {import("./studio.mjs").Interface} Interface
 */

const WIDE = { width: 1280, height: 860 };
const NARROW = { width: 480, height: 800 };

const HOUR = "from=2024-03-10T14:00:00Z&to=2024-03-10T15:00:00Z&ref=2024-03-10T14:30:00Z";
const CURRENT = "pv=FAKE:Demo-Beam:Current__%2300008b";
const INJECTED = "pv=FAKE:Demo-Beam:Injected-Current__%23c2410c";
const PRESSURE = "pv=FAKE:Toy-Vacuum:Pressure__%23047857";
const TEMPERATURE = "pv=FAKE:Toy-Tunnel:Temperature__%239d174d";
const POSITION = "pv=FAKE:Demo-Beam:Position__%231d4ed8";
const FAILING = "pv=FAKE:Toy-Magnet:Always-Fails";

/** @param {...string} parts */
const query = (...parts) => [...parts, HOUR].join("&");

/** @param {Stage} stage @param {string} name */
const control = ({ page }, name) => page.getByRole("img", { name, exact: true });

/** @param {Stage} stage */
async function dismissAlerts({ page, pause }) {
  await pause(300);
  await page.getByTestId("wrapper").evaluateAll((alerts) => {
    for (const alert of alerts) {
      alert.style.setProperty("display", "none");
    }
  });
}

/** @param {Stage} stage @param {string} pattern */
async function search({ page }, pattern) {
  await page.getByPlaceholder("Search ...").pressSequentially(pattern, { delay: 60 });
  await page.getByPlaceholder("Search ...").press("Enter");
  await page.getByRole("button", { name: "Ok", exact: true }).waitFor();
}

/** @param {Stage} stage @param {number} x @param {number} y */
async function pointAt({ page }, x, y) {
  const box = await page.locator("#canvas").boundingBox();
  if (box === null) {
    throw new Error("The chart is not visible");
  }
  return { x: box.x + box.width * x, y: box.y + box.height * y };
}

/** @param {Stage} stage @param {[number, number]} from @param {[number, number]} to */
async function drag(stage, from, to) {
  const { page, pause } = stage;
  const [start, end] = [await pointAt(stage, ...from), await pointAt(stage, ...to)];
  await page.mouse.move(start.x, start.y, { steps: 20 });
  await page.mouse.down();
  await pause(250);
  await page.mouse.move(end.x, end.y, { steps: 40 });
  await pause(250);
  await page.mouse.up();
}

/** @param {Stage} stage @param {[number, number, number]} color @param {number} fraction */
async function hoverLine({ page, pause }, color, fraction) {
  const canvas = page.locator("#canvas");
  const points = await canvas.evaluate(
    (element, { color, fraction }) => {
      if (!(element instanceof HTMLCanvasElement)) {
        return [];
      }
      const { width, height } = element;
      const pixels = element.getContext("2d")?.getImageData(0, 0, width, height).data ?? [];
      const box = element.getBoundingClientRect();
      const first = Math.round(width * fraction);
      return Array.from({ length: 24 }, (_, offset) => first + offset).flatMap((x) => {
        for (let y = 0; y < height; y++) {
          const start = 4 * (y * width + x);
          if (color.every((part, index) => Math.abs(Number(pixels[start + index]) - part) < 12)) {
            return [{ x: box.x + (x * box.width) / width, y: box.y + (y * box.height) / height }];
          }
        }
        return [];
      });
    },
    { color, fraction },
  );
  const drawing = () =>
    canvas.evaluate((element) => (element instanceof HTMLCanvasElement ? element.toDataURL() : ""));
  const before = await drawing();
  for (const { x, y } of points) {
    await page.mouse.move(x, y + 0.5);
    await pause(30);
    if ((await drawing()) !== before) {
      await page.mouse.move(x, y + 1);
      await page.mouse.move(x, y + 0.5);
      await pause(600);
      return;
    }
  }
  throw new Error("No sample of the line shows a tooltip");
}

/** @type {Interface} */
export const classic = {
  name: "classic",
  themes: ["light"],
  scenes: [
    {
      name: "overview",
      kind: "picture",
      size: WIDE,
      prepare: async (stage) => {
        await stage.open(query(CURRENT, PRESSURE, TEMPERATURE));
        await dismissAlerts(stage);
      },
    },
    {
      name: "search",
      kind: "picture",
      size: WIDE,
      prepare: async (stage) => {
        await stage.open(HOUR);
        await search(stage, "FAKE:Demo-*");
        await stage.pause(600);
      },
    },
    {
      name: "tooltip",
      kind: "picture",
      size: WIDE,
      prepare: async (stage) => {
        await stage.open(query(CURRENT, PRESSURE));
        await dismissAlerts(stage);
        await hoverLine(stage, [0, 0, 139], 0.4);
      },
    },
    {
      name: "shared-axis",
      kind: "picture",
      size: WIDE,
      prepare: async (stage) => {
        await stage.open(query(CURRENT, INJECTED));
        await dismissAlerts(stage);
      },
    },
    {
      name: "separate-axes",
      kind: "picture",
      size: WIDE,
      prepare: async (stage) => {
        await stage.open(query(POSITION, TEMPERATURE));
        await dismissAlerts(stage);
      },
    },
    {
      name: "samples",
      kind: "picture",
      size: WIDE,
      prepare: async (stage) => {
        await stage.open(query(CURRENT));
        await dismissAlerts(stage);
        await stage.page.getByTitle("View Data").click();
        await stage.pause(600);
      },
    },
    {
      name: "failed-pv",
      kind: "picture",
      size: WIDE,
      prepare: async (stage) => {
        await stage.open(query(CURRENT, FAILING));
        await stage.page.getByTestId("wrapper").first().waitFor();
        await stage.pause(600);
      },
    },
    {
      name: "narrow",
      kind: "picture",
      size: NARROW,
      prepare: async (stage) => {
        await stage.open(query(CURRENT, PRESSURE));
        await dismissAlerts(stage);
      },
    },
    {
      name: "zoom-and-pan",
      kind: "recording",
      size: WIDE,
      prepare: async (stage) => {
        await stage.open(query(CURRENT, PRESSURE));
        await dismissAlerts(stage);
      },
      perform: async (stage) => {
        await stage.pause(500);
        await control(stage, "Zoom").click();
        await drag(stage, [0.35, 0.4], [0.75, 0.6]);
        await stage.pause(1500);
        await drag(stage, [0.4, 0.5], [0.7, 0.5]);
        await stage.pause(1500);
      },
    },
    {
      name: "search-and-add",
      kind: "recording",
      size: WIDE,
      prepare: async (stage) => {
        await stage.open(query(INJECTED));
        await dismissAlerts(stage);
      },
      perform: async (stage) => {
        await search(stage, "*Pressure*");
        await stage.pause(1000);
        await stage.page.locator("tbody [data-testid=checkbox]").first().click();
        await stage.pause(700);
        await stage.page.getByRole("button", { name: "Ok", exact: true }).click();
        await stage.pause(2000);
      },
    },
    {
      name: "auto-scroll",
      kind: "recording",
      size: WIDE,
      prepare: async (stage) => {
        await stage.open("pv=FAKE:Demo-Beam:Position__%231d4ed8");
        await stage.page.getByRole("button", { name: "1m", exact: true }).click();
        await stage.pause(600);
        await dismissAlerts(stage);
      },
      perform: async (stage) => {
        await control(stage, "Auto scroll").click();
        await stage.pause(11000);
      },
    },
  ],
};
