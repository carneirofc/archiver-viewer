import type { WorkBook } from "xlsx";
import type { RawPoint } from "./support/fixtures";
import { FIXED_NOW, rawData, rawMetadata, rawPoint } from "./support/fixtures";
import { loadApp } from "./support/loadApp";

jest.mock("file-saver", () => ({ saveAs: jest.fn() }));

interface PlottedPV {
  name: string;
  points: RawPoint[];
  metadata?: Record<string, string>;
}

const NAME_WITH_31_CHARACTERS = "A234567890123456789012345678901";
const NAME_WITH_32_CHARACTERS = `${NAME_WITH_31_CHARACTERS}2`;
const INFO_SHEET = "Sheet Info";

const spreadsheetTime = (isoTime: string) => {
  const date = new Date(isoTime);
  return `${date.toLocaleString("br-BR")}.${date.getMilliseconds()}`;
};

const readBytes = (blob: Blob) =>
  new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });

let app: ReturnType<typeof loadApp>;

const saveAs = () => (require("file-saver") as typeof import("file-saver")).saveAs as unknown as jest.Mock;
const alerts = () =>
  app.store.getState().status.entries.map(({ level, title, message }) => ({ level, title, message }));

const withBareNumberWords = (body: unknown) => JSON.stringify(body).replace(/"(NaN|-?Infinity)"/g, "$1");

const plot = async (...pvs: PlottedPV[]) => {
  app.archiver.handle(({ url }) => {
    const { name, points, metadata } = pvs.find((pv) => new URL(url).searchParams.get("pv") === pv.name);
    return url.includes("getMetadata")
      ? { body: rawMetadata(name, metadata) }
      : { body: withBareNumberWords(rawData(name, points)) };
  });
  const plotPVs = require("../use-cases/PlotPVs").default as typeof import("../use-cases/PlotPVs").default;
  for (const { name } of pvs) {
    plotPVs.plotPV({ name, optimize: false, diff: false });
    await jest.advanceTimersByTimeAsync(0);
  }
};

const readSavedWorkbook = async (): Promise<WorkBook> => {
  const [[blob]] = saveAs().mock.calls;
  jest.useRealTimers();
  const { read } = require("xlsx") as typeof import("xlsx");
  return read(await readBytes(blob), { type: "array" });
};

const exportWorkbook = async () => {
  await app.handlers.exportAsXlsx();
  return readSavedWorkbook();
};

const table = (workbook: WorkBook, sheet: string) => {
  const { utils } = require("xlsx") as typeof import("xlsx");
  return utils.sheet_to_json<unknown[]>(workbook.Sheets[sheet], { header: 1 });
};

const point = (val: RawPoint["val"] = 1, extra: Partial<RawPoint> = {}) =>
  rawPoint("2024-03-10T14:55:00.000Z", val, extra);

beforeEach(async () => {
  jest.useFakeTimers({ now: FIXED_NOW });
  app = loadApp();
  app.mountChart();
  await app.control.updateStartAndEnd(FIXED_NOW);
  await app.control.updateRef(FIXED_NOW);
});

afterEach(() => {
  jest.useRealTimers();
  document.body.innerHTML = "";
});

describe("the exported file", () => {
  it("is saved once as export.xlsx with a generic binary type", async () => {
    await plot({ name: "A", points: [point()] });
    await app.handlers.exportAsXlsx();
    expect(saveAs()).toHaveBeenCalledTimes(1);
    const [blob, fileName] = saveAs().mock.calls[0];
    expect(fileName).toBe("export.xlsx");
    expect(blob.type).toBe("application/octet-stream");
  });

  it("has one sheet per PV in plot order followed by the information sheet", async () => {
    await plot({ name: "B", points: [point()] }, { name: "A", points: [point()] });
    expect((await exportWorkbook()).SheetNames).toEqual(["B", "A", INFO_SHEET]);
  });

  it("holds only an empty information sheet when nothing is plotted", async () => {
    const workbook = await exportWorkbook();
    expect(workbook.SheetNames).toEqual([INFO_SHEET]);
    expect(table(workbook, INFO_SHEET)).toEqual([]);
  });

  it("includes a PV that is hidden on the chart", async () => {
    await plot({ name: "A", points: [point()] });
    app.control.hideDataset("A");
    expect((await exportWorkbook()).SheetNames).toEqual(["A", INFO_SHEET]);
  });

  it("does not report a failure to save", async () => {
    await plot({ name: "A", points: [point()] });
    saveAs().mockImplementation(() => {
      throw new Error("disk full");
    });
    await expect(app.handlers.exportAsXlsx()).resolves.toBeUndefined();
    expect(alerts()).toEqual([]);
  });
});

describe("a PV sheet", () => {
  it("lists time, value, status and severity, including the points added at the window edges", async () => {
    await plot({
      name: "A",
      points: [
        rawPoint("2024-03-10T14:51:00.250Z", 1.5, { status: 3, severity: 2 }),
        rawPoint("2024-03-10T14:52:30.000Z", -2e-9, { status: 4, severity: 1 }),
      ],
    });
    expect(table(await exportWorkbook(), "A")).toEqual([
      ["x", "y", "status", "severity"],
      [spreadsheetTime("2024-03-10T14:50:00.000Z"), 1.5, 3, 2],
      [spreadsheetTime("2024-03-10T14:51:00.250Z"), 1.5, 3, 2],
      [spreadsheetTime("2024-03-10T14:52:30.000Z"), -2e-9, 4, 1],
      [spreadsheetTime("2024-03-10T15:00:00.000Z"), -2e-9, 4, 1],
    ]);
  });

  it("writes values that are not finite as text", async () => {
    await plot({
      name: "A",
      points: [rawPoint("2024-03-10T14:50:00.000Z", "NaN"), rawPoint("2024-03-10T15:00:00.000Z", "-Infinity")],
    });
    expect(table(await exportWorkbook(), "A").map(([, value]) => value)).toEqual(["y", "NaN", "-Infinity"]);
  });

  describe("known bug: milliseconds are not padded with zeros", () => {
    it("writes 5 ms as .5, which reads as half a second", async () => {
      await plot({ name: "A", points: [rawPoint("2024-03-10T14:50:00.005Z", 1)] });
      const times = table(await exportWorkbook(), "A").map(([time]) => String(time));
      expect(times[2]).toBe(spreadsheetTime("2024-03-10T14:50:00.005Z"));
      expect(times[2]).toMatch(/00\.5$/);
    });
  });
});

describe("the information sheet", () => {
  it("links each sheet to its PV name and metadata", async () => {
    await plot(
      { name: "SI:Current", points: [point()], metadata: { EGU: "°C" } },
      { name: "SI:Gap", points: [point()], metadata: { DBRType: "DBR_SCALAR_ENUM", samplingMethod: "SCAN" } }
    );
    const shared = ["appliance0", 0.1, "ioc-01", false];
    expect(table(await exportWorkbook(), INFO_SHEET)).toEqual([
      [
        "Sheet Name",
        "PV Name",
        "pvName",
        "DBRType",
        "NELM",
        "PREC",
        "EGU",
        "scalar",
        "applianceIdentity",
        "computedEventRate",
        "hostName",
        "paused",
        "samplingMethod",
        "samplingPeriod",
      ],
      ["SI_Current", "SI:Current", "SI:Current", "DBR_SCALAR_DOUBLE", 1, 3, "°C", true, ...shared, "MONITOR", 1],
      ["SI_Gap", "SI:Gap", "SI:Gap", "DBR_SCALAR_ENUM", 1, 3, "mA", true, ...shared, "SCAN", 1],
    ]);
  });
});

describe("sheet names", () => {
  it("replace every colon with an underscore", async () => {
    await plot({ name: "FAKE:Demo:Current", points: [point()] });
    expect((await exportWorkbook()).SheetNames[0]).toBe("FAKE_Demo_Current");
  });

  it("keep a name of 31 characters and use the position for a longer one", async () => {
    await plot(
      { name: NAME_WITH_31_CHARACTERS, points: [point(1)] },
      { name: NAME_WITH_32_CHARACTERS, points: [point(2)] }
    );
    const workbook = await exportWorkbook();
    expect(workbook.SheetNames).toEqual([NAME_WITH_31_CHARACTERS, "2", INFO_SHEET]);
    expect(table(workbook, "2")[1][1]).toBe(2);
    expect(table(workbook, INFO_SHEET)[2].slice(0, 2)).toEqual(["2", NAME_WITH_32_CHARACTERS]);
  });

  describe("known bug: the export fails without telling the user", () => {
    it.each<[string, string[], string]>([
      ["two PVs differ only by colon and underscore", ["A:B", "A_B"], "Worksheet with name |A_B| already exists!"],
      [
        "a long name gets a position that is also the name of a PV",
        ["2", NAME_WITH_32_CHARACTERS],
        "Worksheet with name |2| already exists!",
      ],
      ["a name holds a character Excel forbids", ["A/B"], "Sheet name cannot contain : \\ / ? * [ ]"],
    ])("when %s", async (_reason, names, message) => {
      await plot(...names.map((name) => ({ name, points: [point()] })));
      await expect(app.handlers.exportAsXlsx()).rejects.toThrow(message);
      expect(saveAs()).not.toHaveBeenCalled();
      expect(alerts()).toEqual([]);
    });
  });
});

describe("export during auto update", () => {
  it("is refused with a warning until auto update stops", async () => {
    await plot({ name: "A", points: [point()] });
    app.control.toggleAutoUpdate();
    await jest.advanceTimersByTimeAsync(0);
    await app.handlers.exportAsXlsx();
    expect(saveAs()).not.toHaveBeenCalled();
    expect(alerts()).toEqual([
      { level: "warn", title: "Data export", message: "Cannot export data while auto is enabled" },
    ]);

    app.control.toggleAutoUpdate();
    await app.handlers.exportAsXlsx();
    expect(saveAs()).toHaveBeenCalledTimes(1);
  });
});

describe("CSV export", () => {
  it("is not available", async () => {
    const dataExport = require("../controllers/DataExport")
      .default as typeof import("../controllers/DataExport").default;
    await expect(dataExport.asCsv([])).rejects.toBe("CSV export not available");
  });
});
