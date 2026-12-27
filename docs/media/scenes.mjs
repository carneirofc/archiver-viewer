/**
 * @typedef {import("./studio.mjs").Stage} Stage
 * @typedef {import("./studio.mjs").Scene} Scene
 */

const WIDE = { width: 1280, height: 860 };
const NARROW = { width: 600, height: 900 };

const FIRST_ROW_WITH_ALARM = 60;
const ROW_HEIGHT = 26;

const HOUR = "from=2024-03-10T14:00:00Z&to=2024-03-10T15:00:00Z&ref=2024-03-10T14:30:00Z";
const CURRENT = "pv=FAKE:Demo-Beam:Current__%233b82f6";
const INJECTED = "pv=FAKE:Demo-Beam:Injected-Current__%23ea580c";
const PRESSURE = "pv=FAKE:Toy-Vacuum:Pressure__%23059669";
const TEMPERATURE = "pv=FAKE:Toy-Tunnel:Temperature__%23db2777";
const POSITION = "pv=FAKE:Demo-Beam:Position__%238b5cf6";
const FAILING = "pv=FAKE:Toy-Magnet:Always-Fails__%23ca8a04";

const MANY_MAGNETS = Array.from({ length: 75 }, (_, index) => String(index + 1).padStart(3, "0"));
const MANY_PVS = MANY_MAGNETS.flatMap((magnet) =>
  ["Current", "Flow", "Temperature", "Voltage"].map(
    (signal) => `pv=FAKE:Magnet${magnet}:${signal}`,
  ),
);

/** @param {...string} parts */
const query = (...parts) => [...parts, HOUR].join("&");

/** @param {Stage} stage @param {string} name */
const button = ({ page }, name) => page.getByRole("button", { name, exact: true });

/** @param {Stage} stage @param {string} pattern */
async function search({ page, settle }, pattern) {
  const field = page.getByRole("textbox", { name: "Search PVs" });
  await field.click();
  await field.pressSequentially(pattern, { delay: 60 });
  await field.press("Enter");
  await settle();
}

/** @param {Stage} stage @param {number} x @param {number} y */
async function pointAt({ page }, x, y) {
  const box = await page.locator(".trace-clip").boundingBox();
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

/** @type {Scene[]} */
export const SCENES = [
  {
    name: "overview",
    kind: "picture",
    size: WIDE,
    prepare: (stage) => stage.open(query(CURRENT, INJECTED, PRESSURE, TEMPERATURE)),
  },
  {
    name: "search",
    kind: "picture",
    size: WIDE,
    prepare: async (stage) => {
      await stage.open(HOUR);
      await search(stage, "FAKE:*-*");
      const names = ["FAKE:Demo-Beam:Current", "FAKE:Toy-Vacuum:Pressure"];
      for (const name of names) {
        await stage.page.getByRole("checkbox", { name: `Select ${name}` }).check();
      }
    },
  },
  {
    name: "tooltip",
    kind: "picture",
    size: WIDE,
    prepare: async (stage) => {
      await stage.open(query(CURRENT, PRESSURE, TEMPERATURE));
      await button(stage, "Show all in tooltip").click();
      const { x, y } = await pointAt(stage, 0.4, 0.45);
      await stage.page.mouse.move(x, y);
      await stage.page.getByTestId("readout").waitFor();
      await stage.pause(300);
    },
  },
  {
    name: "shared-axes",
    kind: "picture",
    size: WIDE,
    prepare: async (stage) => {
      await stage.open(query(CURRENT, INJECTED, PRESSURE, TEMPERATURE));
      await button(stage, "Separate axes").click();
      await stage.page.mouse.move(0, 0);
      await stage.pause(300);
    },
  },
  {
    name: "samples",
    kind: "picture",
    size: WIDE,
    prepare: async (stage) => {
      await stage.open(query(TEMPERATURE));
      await button(stage, "View Data, FAKE:Toy-Tunnel:Temperature").click();
      await stage.page
        .getByRole("region", { name: "Samples of FAKE:Toy-Tunnel:Temperature" })
        .evaluate((table, top) => {
          table.scrollTop = top;
        }, FIRST_ROW_WITH_ALARM * ROW_HEIGHT);
      await stage.page.mouse.move(0, 0);
      await stage.pause(300);
    },
  },
  {
    name: "failed-pv",
    kind: "picture",
    size: WIDE,
    prepare: async (stage) => {
      await stage.open(query(CURRENT, FAILING));
      await button(stage, "Retry FAKE:Toy-Magnet:Always-Fails").waitFor();
    },
  },
  {
    name: "many-pvs",
    kind: "picture",
    size: WIDE,
    prepare: async (stage) => {
      await stage.open(query(...MANY_PVS));
      const { x, y } = await pointAt(stage, 0.4, 0.45);
      await stage.page.mouse.move(x, y);
      await stage.page.getByTestId("readout").waitFor();
      await stage.pause(300);
    },
  },
  {
    name: "filtered-pvs",
    kind: "picture",
    size: WIDE,
    prepare: async (stage) => {
      await stage.open(query(...MANY_PVS));
      await button(stage, "Hide listed PVs").click();
      await stage.page.getByRole("textbox", { name: "Filter plotted PVs" }).fill("magnet012");
      await button(stage, "Show listed PVs").click();
      await stage.page.mouse.move(0, 0);
      await stage.pause(300);
    },
  },
  {
    name: "retry-all",
    kind: "picture",
    size: WIDE,
    prepare: async (stage) => {
      await stage.open(query(...MANY_PVS));
      await stage.page.route("**/retrieval/data/**", (route) => route.fulfill({ status: 500 }));
      await button(stage, "Now").click();
      await stage.settle();
      await button(stage, "Retry all").waitFor();
      await stage.page.mouse.move(0, 0);
      await stage.pause(300);
    },
  },
  {
    name: "first-names",
    kind: "picture",
    size: WIDE,
    prepare: async (stage) => {
      await stage.open(HOUR);
      await search(stage, "FAKE:Magnet*");
      await stage.page.mouse.move(0, 0);
      await stage.pause(300);
    },
  },
  {
    name: "narrow-window",
    kind: "picture",
    size: NARROW,
    prepare: (stage) => stage.open(query(CURRENT, PRESSURE)),
  },
  {
    name: "zoom-and-pan",
    kind: "recording",
    size: WIDE,
    prepare: (stage) => stage.open(query(CURRENT, PRESSURE)),
    perform: async (stage) => {
      await stage.pause(500);
      await button(stage, "Zoom").click();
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
    prepare: (stage) => stage.open(query(INJECTED)),
    perform: async (stage) => {
      await search(stage, "*Pressure*");
      await stage.pause(700);
      await stage.page.getByRole("checkbox", { name: "Select FAKE:Toy-Vacuum:Pressure" }).click();
      await stage.pause(700);
      await button(stage, "Ok").click();
      await stage.pause(2000);
    },
  },
  {
    name: "auto-scroll",
    kind: "recording",
    size: WIDE,
    prepare: async (stage) => {
      await stage.open(POSITION);
      await button(stage, "1m").click();
      await stage.settle();
    },
    perform: async (stage) => {
      await button(stage, "Auto scroll").click();
      await stage.pause(11000);
    },
  },
];
