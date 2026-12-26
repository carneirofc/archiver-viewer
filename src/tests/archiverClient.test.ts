import type { DataAccess } from "../data-access/interface";
import { AlarmName, SeverityColor, SeverityName } from "../data-access/interface";
import { FIXED_NOW, rawData, rawMetadata, rawPoint } from "./support/fixtures";
import { loadApp } from "./support/loadApp";

const PV = "FAKE:Demo-Beam:Current";
const HOST = "http://ais-eng-srv-ca.cnpem.br";
const FROM = new Date("2024-03-10T14:00:00.000Z");
const TO = new Date("2024-03-10T15:00:00.000Z");
const RANGE_QUERY = "from=2024-03-10T14:00:00.000Z&to=2024-03-10T15:00:00.000Z";
const RAW_URL = `${HOST}/retrieval/data/getData.json?pv=${PV}&${RANGE_QUERY}`;
const OPTIMIZED_URL = `${HOST}/retrieval/data/getData.json?pv=optimized_800(${PV})&${RANGE_QUERY}`;
const MAIN_METADATA_URL = `${HOST}/retrieval/bpl/getMetadata?pv=${PV}`;
const BEAMLINES_METADATA_URL = `${HOST}/archiver-beamlines/retrieval/bpl/getMetadata?pv=${PV}`;

function loadClient() {
  const { archiver, control } = loadApp();
  const client = require("../data-access").default as DataAccess;
  const errors = require("../utility/errors") as typeof import("../utility/errors");
  const fetchRaw = () => client.fetchData(PV, FROM, TO, undefined);
  const fetchOptimized = () => client.fetchData(PV, FROM, TO, undefined, true, false, 800);
  const fetchDifference = () => client.fetchData(PV, FROM, TO, undefined, false, true);
  return { archiver, control, client, errors, fetchRaw, fetchOptimized, fetchDifference };
}

function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    (value) => {
      throw new Error(`Expected a rejection but got ${JSON.stringify(value)}`);
    },
    (reason) => reason
  );
}

function setPageScheme(scheme: "http" | "https") {
  const [implementation] = Object.getOwnPropertySymbols(document);
  const { _URL } = (document as unknown as Record<symbol, { _URL: { scheme: string } }>)[implementation];
  _URL.scheme = scheme;
}

function bodyWithValues(...values: string[]) {
  const points = values.map((value, index) => `{"secs":${1710079200 + index},"nanos":0,"val":${value}}`);
  return `[{"meta":{"name":"${PV}"},"data":[${points.join(",")}]}]`;
}

afterEach(() => {
  jest.useRealTimers();
});

describe("archiver request format", () => {
  it("requests raw data by PV name and UTC range, without a time limit", async () => {
    const { archiver, fetchRaw } = loadClient();
    archiver.handle(() => ({ body: rawData(PV, []) }));
    await fetchRaw();
    expect(archiver.urls()).toEqual([RAW_URL]);
    expect(archiver.requests[0].config).toMatchObject({ method: "get", timeout: 0, responseType: "text" });
  });

  it("requests optimised data by wrapping the PV name with the number of bins", async () => {
    const { archiver, fetchOptimized } = loadClient();
    archiver.handle(() => ({ body: rawData(PV, [rawPoint("2024-03-10T14:10:00Z", 1)]) }));
    await fetchOptimized();
    expect(archiver.urls()).toEqual([OPTIMIZED_URL]);
    expect(archiver.requests[0].config).toMatchObject({ method: "get", timeout: 0, responseType: "text" });
  });

  it("requests metadata as JSON from the main appliance, without a time limit", async () => {
    const { archiver, client } = loadClient();
    archiver.handle(() => ({ body: rawMetadata(PV) }));
    await client.fetchMetadata(PV);
    expect(archiver.urls()).toEqual([MAIN_METADATA_URL]);
    expect(archiver.requests[0].config).toMatchObject({ method: "get", timeout: 0, responseType: "json" });
  });

  it("requests at most 500 encoded search matches within ten seconds", async () => {
    const { archiver, client } = loadClient();
    archiver.handle(() => ({ body: [PV] }));
    await client.query("SI-*:DI & (a|b)+");
    expect(archiver.urls()).toEqual([`${HOST}/retrieval/bpl/getMatchingPVs?pv=SI-*%3ADI+%26+%28a%7Cb%29%2B&limit=500`]);
    expect(archiver.requests[0].config).toMatchObject({ method: "get", timeout: 10000, responseType: "json" });
  });

  it("requests the remote date from the generic backend within two seconds", async () => {
    const { archiver, client } = loadClient();
    archiver.handle(() => ({ body: "2024-03-10T15:00:00.000Z" }));
    await client.getRemoteDate();
    expect(archiver.urls()).toEqual([`${HOST}/archiver-generic-backend/date`]);
    expect(archiver.requests[0].config).toMatchObject({ method: "get", timeout: 2000 });
    expect(archiver.requests[0].config.responseType).toBeUndefined();
  });

  describe("on a page served over https", () => {
    beforeEach(() => setPageScheme("https"));
    afterEach(() => setPageScheme("http"));

    it("uses https for every kind of request", async () => {
      expect(window.location.protocol).toBe("https:");
      const { archiver, client, fetchRaw, fetchOptimized } = loadClient();
      archiver.handle(({ url }) => {
        if (url.includes("getMetadata")) return { status: 500 };
        if (url.includes("getData.json")) return { body: rawData(PV, [rawPoint("2024-03-10T14:10:00Z", 1)]) };
        return { body: "2024-03-10T15:00:00.000Z" };
      });
      await fetchRaw();
      await fetchOptimized();
      await client.fetchMetadata(PV);
      await client.query("x");
      await client.getRemoteDate();
      expect(archiver.urls()).toEqual(
        [
          RAW_URL,
          OPTIMIZED_URL,
          MAIN_METADATA_URL,
          BEAMLINES_METADATA_URL,
          `${HOST}/retrieval/bpl/getMatchingPVs?pv=x&limit=500`,
          `${HOST}/archiver-generic-backend/date`,
        ].map((url) => url.replace("http://", "https://"))
      );
    });
  });

  describe("known bug (issue 18): PV names are not encoded", () => {
    const awkwardName = "A&limit=1#B C+D";

    it("puts the PV name unchanged in data and metadata URLs", async () => {
      const { archiver, client } = loadClient();
      archiver.handle(({ url }) => ({ body: url.includes("getMetadata") ? rawMetadata("A") : rawData("A", []) }));
      await client.fetchData(awkwardName, FROM, TO, undefined);
      await client.fetchMetadata(awkwardName);
      expect(archiver.urls()).toEqual([
        `${HOST}/retrieval/data/getData.json?pv=${awkwardName}&${RANGE_QUERY}`,
        `${HOST}/retrieval/bpl/getMetadata?pv=${awkwardName}`,
      ]);
    });
  });
});

describe("archiver data parsing", () => {
  it("returns the archiver meta block and converts every point", async () => {
    const { archiver, fetchRaw } = loadClient();
    archiver.handle(() => ({
      body: rawData(PV, [
        rawPoint("2024-03-10T14:10:00.250Z", 99.5, { severity: 2, status: 3 }),
        rawPoint("2024-03-10T14:20:00Z", -1, { severity: 3, status: 17 }),
      ]),
    }));
    expect(await fetchRaw()).toEqual({
      meta: { name: PV, PREC: "3" },
      data: [
        { x: new Date("2024-03-10T14:10:00.250Z"), y: 99.5, severity: 2, status: 3 },
        { x: new Date("2024-03-10T14:20:00.000Z"), y: -1, severity: 3, status: 17 },
      ],
    });
  });

  it("uses only the first of several series in a reply", async () => {
    const { archiver, fetchRaw } = loadClient();
    archiver.handle(() => ({
      body: [
        ...rawData("first", [rawPoint("2024-03-10T14:10:00Z", 1)]),
        ...rawData("second", [rawPoint("2024-03-10T14:10:00Z", 2)]),
      ],
    }));
    const { meta, data } = await fetchRaw();
    expect(meta).toEqual({ name: "first", PREC: "3" });
    expect(data.map(({ y }) => y)).toEqual([1]);
  });

  it("keeps NaN and infinite values as text", async () => {
    const { archiver, fetchRaw } = loadClient();
    archiver.handle(() => ({ body: bodyWithValues("NaN", "Infinity", "-Infinity", "1.5e-10") }));
    const { data } = await fetchRaw();
    expect(data.map(({ y }) => y)).toEqual(["NaN", "Infinity", "-Infinity", 1.5e-10]);
  });

  it("keeps text values as text", async () => {
    const { archiver, fetchRaw } = loadClient();
    archiver.handle(() => ({ body: rawData(PV, [rawPoint("2024-03-10T14:10:00Z", "Opened")]) }));
    expect((await fetchRaw()).data[0].y).toBe("Opened");
  });

  it("reduces waveforms and optimised bins to their first element", async () => {
    const { archiver, fetchOptimized } = loadClient();
    archiver.handle(() => ({ body: bodyWithValues("[10.5,0.1,10,11,42]", "[NaN,1,2,3,4]", "[]") }));
    const { data } = await fetchOptimized();
    expect(data.map(({ y }) => y)).toEqual([10.5, "NaN", undefined]);
  });

  it.each([
    [0, "2024-03-10T14:00:00.000Z"],
    [999000, "2024-03-10T14:00:00.000Z"],
    [999999, "2024-03-10T14:00:00.001Z"],
    [1000000, "2024-03-10T14:00:00.001Z"],
    [123456789, "2024-03-10T14:00:00.123Z"],
    [999000000, "2024-03-10T14:00:00.999Z"],
    [999999999, "2024-03-10T14:00:01.000Z"],
  ])("converts %d nanoseconds to %s", async (nanos, expected) => {
    const { archiver, fetchRaw } = loadClient();
    archiver.handle(() => ({ body: rawData(PV, [rawPoint("2024-03-10T14:00:00Z", 1, { nanos })]) }));
    expect((await fetchRaw()).data[0].x.toISOString()).toBe(expected);
  });

  it("drops only the points whose timestamp is invalid", async () => {
    const { archiver, fetchRaw } = loadClient();
    archiver.handle(() => ({
      body: [
        {
          meta: { name: PV },
          data: [
            { secs: 1710079200, nanos: 0, val: 1 },
            { nanos: 0, val: 2 },
            { secs: 1710079201, val: 3 },
            { secs: "soon", nanos: 0, val: 4 },
            { secs: 1e15, nanos: 0, val: 5 },
            { secs: 1710079202, nanos: 0, val: 6 },
          ],
        },
      ],
    }));
    expect((await fetchRaw()).data).toEqual([
      { x: new Date("2024-03-10T14:00:00.000Z"), y: 1, severity: undefined, status: undefined },
      { x: new Date("2024-03-10T14:00:02.000Z"), y: 6, severity: undefined, status: undefined },
    ]);
  });

  describe("known bug: NaN and Infinity are quoted inside names and texts", () => {
    it.each(["SI-NaN:Current", "SI-Infinity:Current"])("fails to read a reply about %s", async (name) => {
      const { archiver, fetchRaw } = loadClient();
      archiver.handle(() => ({ body: rawData(name, [rawPoint("2024-03-10T14:10:00Z", 1)]) }));
      expect(await rejectionOf(fetchRaw())).toMatchObject({ name: "SyntaxError" });
    });
  });
});

describe("archiver data failures", () => {
  it("returns an empty series when the raw reply has no points", async () => {
    const { archiver, fetchRaw } = loadClient();
    archiver.handle(() => ({ body: rawData(PV, []) }));
    expect(await fetchRaw()).toEqual({ meta: { name: PV, PREC: "3" }, data: [] });
  });

  it("rejects an empty raw reply with a data access error", async () => {
    const { archiver, errors, fetchRaw } = loadClient();
    archiver.handle(() => ({ body: [] }));
    const error = await rejectionOf(fetchRaw());
    expect(error).toBeInstanceOf(errors.DataAccessError);
    expect(error).not.toBeInstanceOf(errors.OptimizeDataError);
    expect(error).toHaveProperty(
      "message",
      `Request returned an empty array, probably due to an invalid range for the url ${RAW_URL}`
    );
  });

  it.each([
    ["no series", []],
    ["a series without points", rawData(PV, [])],
  ])("rejects an optimised reply with %s with an optimise error", async (_description, body) => {
    const { archiver, errors, fetchOptimized } = loadClient();
    archiver.handle(() => ({ body }));
    const error = await rejectionOf(fetchOptimized());
    expect(error).toBeInstanceOf(errors.OptimizeDataError);
    expect(error).toHaveProperty(
      "message",
      `Optimize request returned and empty array, ${PV} bins 800, ${OPTIMIZED_URL}`
    );
  });

  it.each([200, 400])("rejects a Bad Request text sent with status %d with a plain text reason", async (status) => {
    const { archiver, fetchRaw } = loadClient();
    archiver.handle(() => ({ status, body: "<html>Bad Request</html>" }));
    expect(await rejectionOf(fetchRaw())).toBe(`Invalid response from ${RAW_URL}`);
  });

  it("reports the HTTP status when the error body is readable, without trying another appliance", async () => {
    const { archiver, fetchRaw } = loadClient();
    archiver.handle(() => ({ status: 503, body: [] }));
    expect(await rejectionOf(fetchRaw())).toHaveProperty("message", "Request failed with status code 503");
    expect(archiver.urls()).toEqual([RAW_URL]);
  });

  it("reports a syntax error in place of the HTTP status when the error body is a web page", async () => {
    const { archiver, fetchRaw } = loadClient();
    archiver.handle(() => ({ status: 503, body: "<html>Unavailable</html>" }));
    expect(await rejectionOf(fetchRaw())).toMatchObject({ name: "SyntaxError" });
  });

  it("rejects a successful status other than 200", async () => {
    const { archiver, errors, fetchRaw } = loadClient();
    archiver.handle(() => ({ status: 206, body: rawData(PV, [rawPoint("2024-03-10T14:10:00Z", 1)]) }));
    const error = await rejectionOf(fetchRaw());
    expect(error).toBeInstanceOf(errors.DataAccessError);
    expect(error).toHaveProperty("message", `Request ${RAW_URL} return invalid status code [object Object]`);
  });

  it("passes on a network failure", async () => {
    const { archiver, fetchRaw } = loadClient();
    const failure = new Error("Network Error");
    archiver.handle(() => {
      throw failure;
    });
    expect(await rejectionOf(fetchRaw())).toBe(failure);
  });
});

describe("undefined arguments", () => {
  it.each([
    ["start", undefined, TO],
    ["end", FROM, undefined],
  ])("returns null without a request when the %s is undefined", async (_name, from, to) => {
    const { archiver, client } = loadClient();
    expect(await client.fetchData(PV, from, to, undefined)).toBeNull();
    expect(archiver.requests).toEqual([]);
  });

  it("rejects metadata of an undefined PV without a request", async () => {
    const { archiver, client, errors } = loadClient();
    const error = await rejectionOf(client.fetchMetadata(undefined));
    expect(error).toBeInstanceOf(errors.InvalidParameterError);
    expect(error).toHaveProperty("message", "PV name is undefined");
    expect(archiver.requests).toEqual([]);
  });

  it("sends the word undefined for a missing PV, bin count or search text", async () => {
    const { archiver, client } = loadClient();
    archiver.handle(() => ({ body: rawData(PV, [rawPoint("2024-03-10T14:10:00Z", 1)]) }));
    await client.fetchData(undefined, FROM, TO, undefined);
    await client.fetchData(PV, FROM, TO, undefined, true);
    await client.query(undefined);
    expect(archiver.urls()).toEqual([
      `${HOST}/retrieval/data/getData.json?pv=undefined&${RANGE_QUERY}`,
      `${HOST}/retrieval/data/getData.json?pv=optimized_undefined(${PV})&${RANGE_QUERY}`,
      `${HOST}/retrieval/bpl/getMatchingPVs?pv=undefined&limit=500`,
    ]);
  });
});

describe("difference against a reference", () => {
  const loadedPoints = [
    rawPoint("2024-03-10T14:10:00Z", 100, { severity: 1, status: 4 }),
    rawPoint("2024-03-10T14:20:00Z", 130, { severity: 2, status: 3 }),
    rawPoint("2024-03-10T14:40:00Z", 90),
  ];

  function loadClientWithRange(reference?: string, end = TO) {
    const app = loadClient();
    app.control.setStart(FROM);
    app.control.setEnd(end);
    if (reference) {
      app.control.setRefDiff(new Date(reference));
    }
    app.archiver.handle(() => ({ body: rawData(PV, loadedPoints) }));
    return app;
  }

  it.each([
    ["exactly on a point", "2024-03-10T14:20:00Z", [-30, 0, -40]],
    ["just after a point", "2024-03-10T14:22:00Z", [-30, 0, -40]],
    ["just before a point", "2024-03-10T14:38:00Z", [10, 40, 0]],
    ["halfway between two points", "2024-03-10T14:30:00Z", [-30, 0, -40]],
    ["at the start of the range", "2024-03-10T14:00:00Z", [0, 30, -10]],
    ["at the end of the range", "2024-03-10T15:00:00Z", [10, 40, 0]],
  ])("subtracts the closest loaded value for a reference %s", async (_description, reference, expected) => {
    const { archiver, fetchDifference } = loadClientWithRange(reference);
    const { data } = await fetchDifference();
    expect(data.map(({ y }) => y)).toEqual(expected);
    expect(archiver.urls()).toEqual([RAW_URL]);
  });

  it("keeps the meta block, times, severity and status", async () => {
    const { fetchDifference } = loadClientWithRange("2024-03-10T14:10:00Z");
    expect(await fetchDifference()).toEqual({
      meta: { name: PV, PREC: "3" },
      data: [
        { x: new Date("2024-03-10T14:10:00Z"), y: 0, severity: 1, status: 4 },
        { x: new Date("2024-03-10T14:20:00Z"), y: 30, severity: 2, status: 3 },
        { x: new Date("2024-03-10T14:40:00Z"), y: -10, severity: 0, status: 0 },
      ],
    });
  });

  it("uses the reference held by the chart and ignores the one passed as an argument", async () => {
    const { client } = loadClientWithRange("2024-03-10T14:10:00Z");
    const { data } = await client.fetchData(PV, FROM, TO, new Date("2024-03-10T14:40:00Z"), false, true);
    expect(data.map(({ y }) => y)).toEqual([0, 30, -10]);
  });

  it("subtracts from optimised data", async () => {
    const { archiver, client } = loadClientWithRange("2024-03-10T14:10:00Z");
    const { data } = await client.fetchData(PV, FROM, TO, undefined, true, true, 800);
    expect(data.map(({ y }) => y)).toEqual([0, 30, -10]);
    expect(archiver.urls()).toEqual([OPTIMIZED_URL]);
  });

  it("turns text NaN and infinite values into numbers", async () => {
    const { archiver, fetchDifference } = loadClientWithRange("2024-03-10T14:00:00Z");
    archiver.handle(() => ({ body: bodyWithValues("5", "NaN", "Infinity", "-Infinity") }));
    const { data } = await fetchDifference();
    expect(data.map(({ y }) => y)).toEqual([0, NaN, Infinity, -Infinity]);
  });

  it("returns no points when nothing is loaded", async () => {
    const { archiver, fetchDifference } = loadClientWithRange("2024-03-10T14:10:00Z");
    archiver.handle(() => ({ body: rawData(PV, []) }));
    expect((await fetchDifference()).data).toEqual([]);
    expect(archiver.urls()).toEqual([RAW_URL]);
  });

  describe("outside the loaded range", () => {
    const outsideReference = "2024-03-10T12:00:00.000Z";
    const referenceUrl = `${HOST}/retrieval/data/getData.json?pv=${PV}&from=2024-03-10T11:59:59.900Z&to=2024-03-10T12:00:00.100Z`;

    it("requests raw data 100 ms around the reference and subtracts its closest value", async () => {
      const { archiver, fetchDifference } = loadClientWithRange(outsideReference);
      archiver.handle(({ url }) => ({
        body:
          url === referenceUrl
            ? rawData(PV, [
                rawPoint("2024-03-10T11:59:59.910Z", 1),
                rawPoint("2024-03-10T12:00:00.020Z", 50),
                rawPoint("2024-03-10T12:00:00.090Z", 3),
              ])
            : rawData(PV, loadedPoints),
      }));
      const { data } = await fetchDifference();
      expect(data.map(({ y }) => y)).toEqual([50, 80, 40]);
      expect(archiver.urls()).toEqual([RAW_URL, referenceUrl]);
    });

    it("requests raw reference data for an optimised series", async () => {
      const { archiver, client } = loadClientWithRange(outsideReference);
      await client.fetchData(PV, FROM, TO, undefined, true, true, 800);
      expect(archiver.urls()).toEqual([OPTIMIZED_URL, referenceUrl]);
    });

    it.each([
      ["before the start", "2024-03-10T13:59:59.999Z"],
      ["after the end", "2024-03-10T15:00:00.001Z"],
    ])("makes the second request for a reference one millisecond %s", async (_description, reference) => {
      const { archiver, fetchDifference } = loadClientWithRange(reference);
      await fetchDifference();
      expect(archiver.requests).toHaveLength(2);
    });

    it("leaves the values unchanged when the archiver has no points near the reference", async () => {
      const { archiver, fetchDifference } = loadClientWithRange(outsideReference);
      archiver.handle(({ url }) => ({ body: rawData(PV, url === referenceUrl ? [] : loadedPoints) }));
      expect((await fetchDifference()).data.map(({ y }) => y)).toEqual([100, 130, 90]);
    });

    it("rejects the whole request when the reference reply has no series", async () => {
      const { archiver, errors, fetchDifference } = loadClientWithRange(outsideReference);
      archiver.handle(({ url }) => ({ body: url === referenceUrl ? [] : rawData(PV, loadedPoints) }));
      const error = await rejectionOf(fetchDifference());
      expect(error).toBeInstanceOf(errors.DataAccessError);
      expect(error).toHaveProperty(
        "message",
        `Request returned an empty array, probably due to an invalid range for the url ${referenceUrl}`
      );
    });
  });

  describe("without a reference", () => {
    it("subtracts the value closest to the current time when the range contains it", async () => {
      jest.useFakeTimers({ now: new Date("2024-03-10T14:21:00Z") });
      const { archiver, fetchDifference } = loadClientWithRange();
      const { data } = await fetchDifference();
      expect(data.map(({ y }) => y)).toEqual([-30, 0, -40]);
      expect(archiver.urls()).toEqual([RAW_URL]);
    });

    describe("known bug: a range that ended in the past cannot be differentiated", () => {
      it("rejects with a type error after loading the data", async () => {
        jest.useFakeTimers({ now: FIXED_NOW });
        const { archiver, fetchDifference } = loadClientWithRange(undefined, new Date("2024-03-10T14:50:00Z"));
        expect(await rejectionOf(fetchDifference())).toMatchObject({
          name: "TypeError",
          message: "Cannot read properties of undefined (reading 'getTime')",
        });
        expect(archiver.urls()).toEqual([RAW_URL]);
      });
    });
  });
});

describe("PV metadata", () => {
  it("converts the text fields of the archiver", async () => {
    const { archiver, client } = loadClient();
    archiver.handle(() => ({
      body: rawMetadata(PV, { NELM: "5", computedEventRate: "9.85", samplingPeriod: "0.5", paused: "true" }),
    }));
    expect(await client.fetchMetadata(PV)).toEqual({
      pvName: PV,
      DBRType: "DBR_SCALAR_DOUBLE",
      NELM: 5,
      PREC: 3,
      EGU: "mA",
      scalar: true,
      applianceIdentity: "appliance0",
      computedEventRate: 9.85,
      hostName: "ioc-01",
      paused: true,
      samplingMethod: "MONITOR",
      samplingPeriod: 0.5,
    });
  });

  it.each([
    ["true", "false", true, false],
    ["false", "true", false, true],
    ["TRUE", "TRUE", false, false],
  ])("reads scalar %s and paused %s as %s and %s", async (scalarText, pausedText, scalar, paused) => {
    const { archiver, client } = loadClient();
    archiver.handle(() => ({ body: rawMetadata(PV, { scalar: scalarText, paused: pausedText }) }));
    expect(await client.fetchMetadata(PV)).toMatchObject({ scalar, paused });
  });

  it("reports missing numbers as NaN and other missing fields as undefined or false", async () => {
    const { archiver, client } = loadClient();
    archiver.handle(() => ({ body: { pvName: PV } }));
    expect(await client.fetchMetadata(PV)).toEqual({
      pvName: PV,
      NELM: NaN,
      PREC: NaN,
      scalar: false,
      computedEventRate: NaN,
      paused: false,
      samplingPeriod: NaN,
    });
  });

  it.each([
    ["an HTTP error", { status: 404 }],
    ["a successful status other than 200", { status: 206, body: rawMetadata("other") }],
    ["a null body", { body: null }],
  ])("asks the beamlines appliance after %s from the main one", async (_description, mainReply) => {
    const { archiver, client } = loadClient();
    archiver.handle(({ url }) =>
      url === MAIN_METADATA_URL ? mainReply : { body: rawMetadata(PV, { applianceIdentity: "beamlines" }) }
    );
    expect(await client.fetchMetadata(PV)).toMatchObject({ pvName: PV, applianceIdentity: "beamlines" });
    expect(archiver.urls()).toEqual([MAIN_METADATA_URL, BEAMLINES_METADATA_URL]);
  });

  it("returns null when every appliance fails", async () => {
    const { archiver, client } = loadClient();
    archiver.handle(() => {
      throw new Error("Network Error");
    });
    expect(await client.fetchMetadata(PV)).toBeNull();
    expect(archiver.urls()).toEqual([MAIN_METADATA_URL, BEAMLINES_METADATA_URL]);
  });

  describe("known bug: a reply that is not JSON is accepted as metadata", () => {
    it("returns empty metadata and does not ask the beamlines appliance", async () => {
      const { archiver, client } = loadClient();
      archiver.handle(() => ({ body: "<html>Login</html>" }));
      expect(await client.fetchMetadata(PV)).toMatchObject({ pvName: undefined, PREC: NaN, scalar: false });
      expect(archiver.urls()).toEqual([MAIN_METADATA_URL]);
    });
  });
});

describe("PV search", () => {
  it("returns the matching names in archiver order", async () => {
    const { archiver, client } = loadClient();
    archiver.handle(() => ({ body: ["b", "a"] }));
    expect(await client.query("*")).toEqual(["b", "a"]);
  });

  it("returns an empty list when nothing matches", async () => {
    const { archiver, client } = loadClient();
    archiver.handle(() => ({ body: [] }));
    expect(await client.query("*")).toEqual([]);
  });

  it("rejects an HTTP error", async () => {
    const { archiver, client } = loadClient();
    archiver.handle(() => ({ status: 500 }));
    expect(await rejectionOf(client.query("*"))).toHaveProperty("message", "Request failed with status code 500");
  });

  it("rejects a successful status other than 200 with a plain text reason", async () => {
    const { archiver, client } = loadClient();
    archiver.handle(() => ({ status: 206, body: [PV] }));
    expect(await rejectionOf(client.query("*"))).toBe(
      `Failed to complete request ${HOST}/retrieval/bpl/getMatchingPVs?pv=*&limit=500, response [object Object]`
    );
  });

  describe("known bug: a search reply that is not JSON is returned as text", () => {
    it("resolves with the text in place of a list", async () => {
      const { archiver, client } = loadClient();
      archiver.handle(() => ({ body: "<html>Login</html>" }));
      expect(await client.query("*")).toBe("<html>Login</html>");
    });
  });
});

describe("remote date", () => {
  it("returns the date sent by the backend", async () => {
    const { archiver, client } = loadClient();
    archiver.handle(() => ({ body: "2024-03-10T12:00:00.000-03:00" }));
    expect(await client.getRemoteDate()).toEqual(FIXED_NOW);
  });

  it("reads a date without a timezone as local time", async () => {
    const { archiver, client } = loadClient();
    archiver.handle(() => ({ body: "2024-03-10T12:00:00" }));
    expect(await client.getRemoteDate()).toEqual(FIXED_NOW);
  });

  it("rejects an empty reply", async () => {
    const { archiver, client, errors } = loadClient();
    archiver.handle(() => ({ body: "" }));
    const error = await rejectionOf(client.getRemoteDate());
    expect(error).toBeInstanceOf(errors.DataAccessError);
    expect(error).toHaveProperty("message", "Unable to transform date response into Date object");
  });

  it("rejects a successful status other than 200", async () => {
    const { archiver, client, errors } = loadClient();
    archiver.handle(() => ({ status: 202, body: "later" }));
    const error = await rejectionOf(client.getRemoteDate());
    expect(error).toBeInstanceOf(errors.DataAccessError);
    expect(error).toHaveProperty("message", "Invalid response from date backend 202, later");
  });

  it("rejects an HTTP error", async () => {
    const { archiver, client } = loadClient();
    archiver.handle(() => ({ status: 502 }));
    expect(await rejectionOf(client.getRemoteDate())).toHaveProperty("message", "Request failed with status code 502");
  });

  describe("known bug: unreadable text becomes an invalid date", () => {
    it("resolves with an invalid date", async () => {
      const { archiver, client } = loadClient();
      archiver.handle(() => ({ body: "<html>Login</html>" }));
      expect((await client.getRemoteDate()).getTime()).toBeNaN();
    });
  });
});

describe("alarm tables", () => {
  it.each([
    [0, "NO_ALARM", "#EBEBEB"],
    [1, "MINOR", "#EBEB00"],
    [2, "MAJOR", "#FF0000"],
    [3, "INVALID", "#EB00EB"],
    [4, "UNKNOWN", "#EBEBEB"],
    [-1, "UNKNOWN", "#EBEBEB"],
    [undefined, "UNKNOWN", "#EBEBEB"],
  ])("names severity %s as %s with colour %s", (severity, name, color) => {
    expect(SeverityName(severity)).toBe(name);
    expect(SeverityColor(severity)).toBe(color);
  });

  it.each([
    [0, "NO_ALARM"],
    [1, "READ"],
    [2, "WRITE"],
    [3, "HIHI"],
    [4, "HIGH"],
    [5, "LOLO"],
    [6, "LOW"],
    [7, "STATE"],
    [8, "COS"],
    [9, "COMM"],
    [10, "TIMEOUT"],
    [11, "HWLIMIT"],
    [12, "CALC"],
    [13, "SCAN"],
    [14, "LINK"],
    [15, "SOFT"],
    [16, "BAD_SUB"],
    [17, "UDF"],
    [18, "DISABLE"],
    [19, "SIMM"],
    [20, "READ_ACCESS"],
    [21, "WRITE_ACCESS"],
    [22, "UNKNOWN"],
    [-1, "UNKNOWN"],
    [undefined, "UNKNOWN"],
  ])("names alarm status %s as %s", (status, name) => {
    expect(AlarmName(status)).toBe(name);
  });
});
