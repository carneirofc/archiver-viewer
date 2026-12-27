import { type Dataset, EMPTY, LARGE, PLOTTED_DATASETS, variableColor } from "./datasets.mts";
import type { BenchServer } from "./server.mts";
import type { Cost, Session } from "./session.mts";

export type Measures = Record<string, number>;
export type Stage = [name: string, measure: (session: Session, server: BenchServer) => Promise<Measures>];

const POINTER_STEPS = 40;
const STEP_BUDGET = 3_000;
const AUTO_SCROLL_MILLISECONDS = 11_000;

const named = (name: string, { cpu, wall }: Cost): Measures => ({ [`${name}.cpu`]: cpu, [`${name}.wall`]: wall });

const chartArea = async (session: Session) => {
  const box = await session.page.locator("#canvas, .trace-layer").boundingBox();
  if (box === null) {
    throw new Error("The chart is not visible");
  }
  return {
    middle: Math.round(box.y + box.height / 2),
    at: (fraction: number) => Math.round(box.x + box.width * fraction),
  };
};

const toolbarButton = ({ page }: Session, name: string) =>
  page.getByRole("img", { name, exact: true }).or(page.getByRole("button", { name, exact: true }));

const firstVariableButton = ({ page }: Session, name: string) =>
  page
    .getByTitle(name, { exact: true })
    .or(page.getByRole("button", { name: `${name}, ` }))
    .first();

async function measureLoad(session: Session, server: BenchServer, dataset: Dataset): Promise<Measures> {
  await session.open(dataset);
  const colors = Array.from({ length: dataset.variables }, (_, index) => variableColor(index));
  const { origin, drawnAt, lastActivity, longestTask } = await session.page.evaluate((expected) => {
    const probe = window.benchProbe;
    return {
      origin: performance.timeOrigin,
      drawnAt: Math.max(...expected.map((color) => probe.drawnAt[color])),
      lastActivity: probe.lastActivity,
      longestTask: probe.longestTask,
    };
  }, colors);
  const repliedAt = server.lastDataReplyAt - origin;
  return {
    "load.settled": lastActivity,
    "load.longestFreeze": longestTask,
    ...(dataset.variables > 0 && {
      "load.replyToDrawn": Math.max(0, drawnAt - repliedAt),
      "load.replyToSettled": Math.max(0, lastActivity - repliedAt),
    }),
    "load.cpu": await session.mainThreadMilliseconds(),
    "load.heapMB": await session.heapMegabytes(),
  };
}

async function measureTooltip(session: Session): Promise<Measures> {
  const { middle, at } = await chartArea(session);
  const cost = await session.measureSteps(POINTER_STEPS, STEP_BUDGET, (step) =>
    session.page.mouse.move(at(0.2 + (0.6 * step) / POINTER_STEPS), middle + (step % 5))
  );
  await session.settled();
  return named("tooltip", cost);
}

async function measurePan(session: Session): Promise<Measures> {
  const { middle, at } = await chartArea(session);
  const { mouse } = session.page;
  await mouse.move(at(0.4), middle);
  await mouse.down();
  const move = await session.measureSteps(POINTER_STEPS, STEP_BUDGET, (step) => mouse.move(at(0.4) + 3 * step, middle));
  const release = await session.measureUntilSettled(() => mouse.up());
  return { ...named("pan.move", move), ...named("pan.release", release) };
}

async function measureZoom(session: Session): Promise<Measures> {
  const { middle, at } = await chartArea(session);
  const { mouse } = session.page;
  await toolbarButton(session, "Zoom").click();
  await mouse.move(at(0.3), middle);
  await mouse.down();
  await mouse.move(at(0.6), middle, { steps: 3 });
  return named("zoom", await session.measureUntilSettled(() => mouse.up()));
}

async function measureVisibility(session: Session): Promise<Measures> {
  const toggle = firstVariableButton(session, "Dataset visibility");
  const hideAndShow = await session.measureSteps(2, STEP_BUDGET, async () => {
    await toggle.click();
    await session.nextFrame();
    await toggle.click();
  });
  await session.settled();
  return named("hide", { cpu: hideAndShow.cpu / 2, wall: hideAndShow.wall / 2 });
}

async function measureAutoScroll(session: Session, server: BenchServer, dataset: Dataset): Promise<Measures> {
  const button = toolbarButton(session, "Auto scroll");
  await button.click();
  await session.settled();
  const requestsBefore = server.dataRequests;
  const cpuBefore = await session.mainThreadMilliseconds();
  await session.page.waitForTimeout(AUTO_SCROLL_MILLISECONDS);
  await session.settled();
  const updates = Math.max(1, (server.dataRequests - requestsBefore) / dataset.variables);
  const cpu = ((await session.mainThreadMilliseconds()) - cpuBefore) / updates;
  await button.click();
  return { "autoScroll.cpu": cpu };
}

async function measureSamplesTable(session: Session): Promise<Measures> {
  return named(
    "table",
    await session.measureUntilSettled(async () => {
      await firstVariableButton(session, "View Data").click();
      await session.page.getByText("NO_ALARM").first().waitFor();
    })
  );
}

async function measureExport(session: Session): Promise<Measures> {
  return named(
    "export",
    await session.measureUntilSettled(async () => {
      const download = session.page.waitForEvent("download");
      await toolbarButton(session, "Export as xlsx").click();
      await download;
    })
  );
}

const plotting = (dataset: Dataset): Stage => ["load", (session, server) => measureLoad(session, server, dataset)];

const opening = (dataset: Dataset): Stage => [
  "open",
  async (session) => {
    await session.open(dataset);
    return {};
  },
];

async function measureDownload(session: Session, server: BenchServer): Promise<Measures> {
  server.resetDownload();
  const measures = await measureLoad(session, server, EMPTY);
  const { files, bytes, gzipBytes } = server.download();
  return { ...measures, "download.files": files, "download.KB": bytes / 1024, "download.gzipKB": gzipBytes / 1024 };
}

async function measureSearch(session: Session): Promise<Measures> {
  const search = session.page.getByPlaceholder("Search ...");
  await search.fill("FAKE:Bench-search:*");
  const cost = await session.measureUntilSettled(async () => {
    await search.press("Enter");
    await session.page.getByText("FAKE:Bench-search:Value-000").first().waitFor();
  });
  return named("search", cost);
}

export const SCENARIOS: Record<string, Stage[]> = {
  empty: [["start", measureDownload]],
  ...Object.fromEntries(
    PLOTTED_DATASETS.map((dataset) => [
      dataset.id,
      [
        plotting(dataset),
        ["tooltip", measureTooltip],
        ["hide", measureVisibility],
        ["pan", measurePan],
        ["zoom", measureZoom],
      ],
    ])
  ),
  ...Object.fromEntries(
    PLOTTED_DATASETS.map((dataset) => [
      `${dataset.id}/auto-scroll`,
      [opening(dataset), ["auto-scroll", (session, server) => measureAutoScroll(session, server, dataset)]],
    ])
  ),
  search: [opening(EMPTY), ["search", measureSearch]],
  "large/export": [opening(LARGE), ["export", measureExport]],
  "large/table": [opening(LARGE), ["table", measureSamplesTable]],
};
