import { decompressFromEncodedURIComponent } from "lz-string";
import { describe, expect, test } from "vitest";
import type { SampleRequest } from "../../archiver/addresses";
import { ArchiverError } from "../../archiver/errors";
import { seriesOf, viewOf } from "../../app/state";
import { NoAnswerError } from "../../app/requestQueue";
import { createViewer, type Viewer } from "../../app/viewer";
import type { Samples } from "../../core/samples";
import { samplesOf } from "../core/columns";
import { everyMinute, FakeAddress, FakeArchiver, FakeClock, FakePreferences, MINUTE, NOW, settled } from "./fakes";
import type { MetadataReply } from "../../archiver/metadata";
import { metadataOf } from "../archiver/metadata";

const TEN_MINUTES = "from=2024-03-10T14:50:00Z&to=2024-03-10T15:00:00Z";
const HOUR_BEFORE = "from=2024-03-10T13:00:00Z&to=2024-03-10T14:00:00Z&ref=2024-03-10T13:30:00Z";

function start(query = "", prepare: (archiver: FakeArchiver) => void = () => undefined) {
  const archiver = new FakeArchiver();
  prepare(archiver);
  const clock = new FakeClock(NOW);
  const address = new FakeAddress(query);
  const preferences = new FakePreferences();
  const viewer = createViewer({ archiver, clock, address, preferences });
  const state = () => viewer.state.get();
  return {
    archiver,
    clock,
    address,
    preferences,
    viewer,
    state,
    view: () => viewOf(state()),
    names: () => viewOf(state()).variables.map(({ name }) => name),
    minutes: () => [viewOf(state()).window.start, viewOf(state()).window.end].map((time) => (time - NOW) / MINUTE),
    alerts: () => state().alerts.map(({ title, message }) => `${title}: ${message}`),
    addressText: () => decompressFromEncodedURIComponent(address.read().replace("?pvConfig=", "")),
    held: (name: string) => seriesOf(state(), name).held,
  };
}

async function open(query: string, prepare?: (archiver: FakeArchiver) => void) {
  const app = start(query, prepare);
  await app.viewer.open();
  app.archiver.takeRequests();
  return app;
}

const plain = (...names: string[]) => names.map((name) => ({ name, optimized: false, difference: false }));

describe("opening", () => {
  test("without a link nothing is requested or written", async () => {
    const app = await open("");
    expect(app.minutes()).toEqual([-10, 0]);
    expect(app.address.entries).toEqual([""]);
  });

  test("each variable of a link asks for its metadata and then for its samples", async () => {
    const app = start(`?pv=A&pv=optimized_50(B)&${TEN_MINUTES}`);
    await app.viewer.open();
    expect(app.archiver.requests).toEqual(["metadata A", "metadata B", "A -10..0", "50 bins of B -10..0"]);
    expect(app.names()).toEqual(["A", "B"]);
    expect(app.state().pendingRequests).toBe(0);
  });

  test("a variable known by another name takes the one the archiver reports", async () => {
    const app = await open(`?pv=ALIAS&${TEN_MINUTES}`, (archiver) => {
      archiver.answerMetadata = () => metadataOf("REAL");
    });
    expect(app.names()).toEqual(["REAL"]);
    expect(app.addressText()).toContain("pv=REAL__");
  });

  test("two names of the same variable are plotted once", async () => {
    const app = await open(`?pv=REAL&pv=ALIAS&${TEN_MINUTES}`, (archiver) => {
      archiver.answerMetadata = () => metadataOf("REAL");
    });
    expect(app.names()).toEqual(["REAL"]);
  });

  test("reopening the written address gives the same view", async () => {
    const app = await open(`?pv=A&pv=optimized_50(B)_diff&${HOUR_BEFORE}`);
    const again = await open(app.address.read());
    expect(again.view()).toEqual(app.view());
    expect(again.address.entries).toHaveLength(1);
  });
});

describe("links that cannot be read", () => {
  test.each([
    ["?pvConfig=corrupt", []],
    ["?pv=100%", []],
    [`?pv=A&from=yesterday&to=2024-03-10T15:00:00Z`, ["A"]],
  ])("%s says so once and opens the rest", async (query, names) => {
    const app = await open(query);
    expect(app.names()).toEqual(names);
    expect(app.alerts()).toHaveLength(1);
    expect(app.alerts()[0]).toMatch(/^Link: /);
  });

  test("going back to one says so too", async () => {
    const app = await open(`?pv=A&${TEN_MINUTES}`);
    app.address.replace("?pvConfig=corrupt");
    await app.viewer.visitAddress();
    expect(app.alerts()[0]).toMatch(/^Link: /);
  });

  test.each(["", "?theme=dark", `?pv=A&${TEN_MINUTES}`])("nothing is said about %j", async (query) => {
    expect((await open(query)).alerts()).toEqual([]);
  });
});

describe("failures", () => {
  test.each<[string, () => Promise<Samples | null>]>([
    ["the request fails", () => Promise.reject(new ArchiverError("status", "/data"))],
    ["the archiver has no series", () => Promise.resolve(null)],
  ])("when %s the variable stays listed as failed and in the address", async (_description, answerSamples) => {
    const app = await open(`?pv=A&pv=B&${TEN_MINUTES}`, (archiver) => {
      archiver.answerSamples = (request) => (request.name === "A" ? answerSamples() : everyMinute(request));
    });
    expect(seriesOf(app.state(), "A").status).toBe("failed");
    expect(app.names()).toEqual(["A", "B"]);
    expect(app.address.entries).toHaveLength(1);
    expect(app.alerts()).toHaveLength(1);
    expect(app.alerts()[0]).toMatch(/^Append PV: Fetch data: Failed to retrieve data for A \[/);
    app.archiver.answerSamples = everyMinute;
    await app.viewer.retry("A");
    expect(seriesOf(app.state(), "A").status).toBe("plotted");
  });

  test.each<[string, Error | null, string]>([
    ["an error of the server", new ArchiverError("status", "/data", 502), "The server answered with HTTP status 502"],
    [
      "a name that the archiver may not know",
      new ArchiverError("status", "/data", 404),
      "The server answered with HTTP status 404. The archiver may not know this PV",
    ],
    [
      "no connection",
      new ArchiverError("network", "/data"),
      "The archiver could not be reached. Check the network, and whether a login has expired",
    ],
    ["a reply cut off", new ArchiverError("interrupted", "/data"), "The reply of the archiver was cut off"],
    [
      "a login page",
      new ArchiverError("page", "/data"),
      "The server sent a web page, such as a login, instead of samples. If it needs a login, reload the page",
    ],
    [
      "a reply that makes no sense",
      new ArchiverError("malformed", "/data"),
      "The reply of the archiver is incomplete or cannot be read",
    ],
    ["a refusal", new ArchiverError("refused", "/data"), "The archiver refused the request"],
    [
      "a reply that is too large",
      new ArchiverError("tooLarge", "/data"),
      'The reply of the archiver is too large for this browser. Turn on "Optimize?" or choose a shorter period',
    ],
    ["a missing file", new ArchiverError("missingFile", "/data"), "A part of the viewer could not be loaded"],
    ["a crash", new ArchiverError("worker", "/data"), "A part of the viewer stopped. Press Retry"],
    ["no answer in time", new NoAnswerError(120_000), "The archiver did not answer in 120 seconds"],
    ["no samples", null, "The archiver has no samples of A"],
  ])("the alert of a first load says why: %s", async (_description, error, reason) => {
    const app = await open(`?pv=A&${TEN_MINUTES}`, (archiver) => {
      archiver.answerSamples = () => (error === null ? null : Promise.reject(error));
    });
    expect(app.alerts()).toHaveLength(1);
    const [, window, said] =
      /^Append PV: Fetch data: Failed to retrieve data for A (\[.*?\])\. (.*)$/.exec(app.alerts()[0]) ?? [];
    expect(window).toContain("2024");
    expect(said).toBe(reason);
  });

  test("missing metadata still asks for samples and then fails", async () => {
    const app = start(`?pv=A&${TEN_MINUTES}`, (archiver) => {
      archiver.answerMetadata = () => ({ kind: "missing" });
    });
    await app.viewer.open();
    expect(app.archiver.requests).toEqual(["metadata A", "A -10..0"]);
    expect(seriesOf(app.state(), "A").status).toBe("failed");
  });

  test("a paused variable, which has no details, is plotted with its samples", async () => {
    const app = await open(`?pv=A&${TEN_MINUTES}`, (archiver) => {
      archiver.answerMetadata = () => ({ kind: "empty" });
    });
    expect(seriesOf(app.state(), "A").status).toBe("plotted");
    expect(app.held("A")?.samples.length).toBe(11);
    expect([app.names(), app.alerts()]).toEqual([["A"], []]);
  });

  describe("a paused variable", () => {
    const described = (request: SampleRequest): Samples => ({
      ...everyMinute(request),
      description: { unit: "mA", precision: 2 },
    });
    const openPaused = () =>
      open(`?pv=A&${TEN_MINUTES}`, (archiver) => {
        archiver.answerMetadata = () => ({ kind: "empty" });
        archiver.answerSamples = described;
      });
    const metadata = (app: Awaited<ReturnType<typeof open>>) => seriesOf(app.state(), "A").metadata;

    test("has the unit and the precision that come with its samples", async () => {
      const app = await openPaused();
      expect(metadata(app)).toMatchObject({ EGU: "mA", PREC: 2, DBRType: undefined });
    });

    test("gets its details once it goes on, with the next change of the period", async () => {
      const app = await openPaused();
      await app.viewer.step(-1);
      expect(app.archiver.takeRequests()).toEqual(["metadata A", "A -20..-10"]);
      expect(metadata(app)).toMatchObject({ EGU: "mA", PREC: 2, DBRType: undefined });
      app.archiver.answerMetadata = (name) => metadataOf(name, { EGU: undefined, PREC: 4 });
      await app.viewer.step(1);
      expect(metadata(app)).toMatchObject({ EGU: "mA", PREC: 4, DBRType: "DBR_SCALAR_DOUBLE" });
      app.archiver.takeRequests();
      await app.viewer.step(-1);
      expect(app.archiver.requests.filter((request) => request.startsWith("metadata"))).toEqual([]);
    });

    test("stays plotted when the archiver cannot answer about its details", async () => {
      const app = await openPaused();
      app.archiver.answerMetadata = () => ({ kind: "missing" });
      await app.viewer.step(-1);
      expect(seriesOf(app.state(), "A")).toMatchObject({ status: "plotted", updates: "current" });
      expect([metadata(app)?.EGU, app.alerts()]).toEqual(["mA", []]);
    });

    test("is not asked about with every update of auto scroll", async () => {
      const app = await openPaused();
      app.viewer.toggleAutoScroll();
      await app.viewer.settled();
      app.archiver.takeRequests();
      await app.clock.pass(5000);
      await app.clock.pass(5000);
      const requests = app.archiver.takeRequests();
      expect(requests.length).toBeGreaterThan(0);
      expect(requests.filter((request) => request.startsWith("metadata"))).toEqual([]);
    });
  });

  describe("a variable whose details do not arrive", () => {
    const SECOND = 1000;
    const described = (request: SampleRequest): Samples => ({
      ...everyMinute(request),
      description: { unit: "mA", precision: 2 },
    });
    const openWithout = async (answer: FakeArchiver["answerMetadata"], names = ["A"]) => {
      const app = start(`?${names.map((name) => `pv=${name}&`).join("")}${TEN_MINUTES}`, (archiver) => {
        archiver.answerMetadata = answer;
        archiver.answerSamples = described;
      });
      const opening = app.viewer.open();
      await settled();
      const metadata = (name = "A") => seriesOf(app.state(), name).metadata;
      const detailsAsked = () => app.archiver.takeRequests().filter((request) => request.startsWith("metadata"));
      return { ...app, opening, metadata, detailsAsked };
    };
    const never = () => new Promise<never>(() => undefined);

    test("is plotted when they fail, with what comes with the samples", async () => {
      const app = await openWithout(() => ({ kind: "failed" }));
      await app.opening;
      expect(app.archiver.takeRequests()).toEqual(["metadata A", "A -10..0"]);
      expect(seriesOf(app.state(), "A").status).toBe("plotted");
      expect(app.metadata()).toMatchObject({ EGU: "mA", PREC: 2, DBRType: undefined });
      expect(app.alerts()).toEqual([]);
    });

    test("is plotted after two seconds when they are slow, and gets them once they arrive", async () => {
      let answer: (reply: MetadataReply) => void = () => undefined;
      const app = await openWithout(() => new Promise((resolve) => (answer = resolve)));
      await app.clock.pass(1900);
      expect(app.archiver.takeRequests()).toEqual(["metadata A"]);
      await app.clock.pass(100);
      await app.opening;
      expect(app.archiver.takeRequests()).toEqual(["A -10..0"]);
      expect(seriesOf(app.state(), "A").status).toBe("plotted");
      answer(metadataOf("A", { EGU: undefined, PREC: 4 }));
      await settled();
      expect(app.metadata()).toMatchObject({ EGU: "mA", PREC: 4, DBRType: "DBR_SCALAR_DOUBLE" });
      expect(app.detailsAsked()).toEqual([]);
    });

    test("takes the name that the archiver reports, although it comes late", async () => {
      let answer: (reply: MetadataReply) => void = () => undefined;
      const app = await openWithout(() => new Promise((resolve) => (answer = resolve)));
      await app.clock.pass(2000);
      await app.opening;
      app.archiver.takeRequests();
      answer(metadataOf("REAL"));
      await settled();
      expect(app.names()).toEqual(["REAL"]);
      expect(app.addressText()).toContain("pv=REAL__");
      expect(app.held("REAL")?.samples.length).toBe(11);
      expect(app.archiver.takeRequests()).toEqual([]);
    });

    test("keeps the step that was loading when its other name arrives", async () => {
      let answer: (reply: MetadataReply) => void = () => undefined;
      const app = await openWithout(() => new Promise((resolve) => (answer = resolve)));
      await app.clock.pass(2000);
      await app.opening;
      app.archiver.answerSamples = never;
      const step = app.viewer.step(-1);
      await settled();
      app.archiver.answerSamples = described;
      answer(metadataOf("REAL"));
      await step;
      await app.viewer.settled();
      expect([...app.state().series.keys()]).toEqual(["REAL"]);
      expect(seriesOf(app.state(), "REAL")).toMatchObject({ status: "plotted", updates: "current" });
      expect(app.held("REAL")?.coverage.start).toBe(NOW - 20 * MINUTE);
    });

    test("is updated by Auto scroll while they are missing", async () => {
      const app = await openWithout(never);
      await app.clock.pass(2000);
      await app.opening;
      app.viewer.toggleAutoScroll();
      await settled();
      app.archiver.takeRequests();
      await app.clock.pass(5000);
      await app.clock.pass(5000);
      expect(app.archiver.takeRequests()).toHaveLength(2);
      expect(seriesOf(app.state(), "A").updates).toBe("current");
    });

    test("is asked about again after half a minute, until they arrive", async () => {
      const app = await openWithout(() => ({ kind: "failed" }));
      await app.opening;
      app.archiver.takeRequests();
      await app.clock.pass(29 * SECOND);
      expect(app.detailsAsked()).toEqual([]);
      app.archiver.answerMetadata = metadataOf;
      await app.clock.pass(SECOND);
      expect(app.detailsAsked()).toEqual(["metadata A"]);
      expect(app.metadata()).toMatchObject({ DBRType: "DBR_SCALAR_DOUBLE" });
      await app.clock.pass(20 * MINUTE);
      expect(app.detailsAsked()).toEqual([]);
    });

    test("is asked about less and less, and neither by Auto scroll nor by a step", async () => {
      const app = await openWithout(() => ({ kind: "failed" }));
      await app.opening;
      await app.viewer.step(-1);
      app.viewer.toggleAutoScroll();
      await settled();
      expect(app.detailsAsked()).toEqual(["metadata A"]);
      for (let tick = 0; tick < 720; tick++) {
        await app.clock.pass(5000);
      }
      expect(app.detailsAsked()).toHaveLength(9);
    });

    test("many are asked about one at a time, and one that always fails does not hold back the others", async () => {
      const names = ["A", "B", "C", "D"];
      const app = await openWithout(() => ({ kind: "failed" }), names);
      await app.opening;
      app.archiver.takeRequests();
      await app.clock.pass(30 * SECOND);
      expect(app.detailsAsked()).toEqual(["metadata A"]);
      app.archiver.answerMetadata = (name) => (name === "B" ? { kind: "failed" } : metadataOf(name));
      await app.clock.pass(60 * SECOND);
      expect(app.detailsAsked()).toEqual(["metadata B"]);
      await app.clock.pass(120 * SECOND);
      expect(app.detailsAsked()).toEqual(["metadata C", "metadata D", "metadata A", "metadata B"]);
      expect(names.map((name) => app.metadata(name)?.DBRType !== undefined)).toEqual([true, false, true, true]);
    });

    test("is no longer asked about once it is removed", async () => {
      const app = await openWithout(() => ({ kind: "failed" }));
      await app.opening;
      await app.viewer.remove("A");
      app.archiver.takeRequests();
      await app.clock.pass(20 * MINUTE);
      expect(app.archiver.takeRequests()).toEqual([]);
    });

    test("waits for them when they decide about averages", async () => {
      let answer: (reply: MetadataReply) => void = () => undefined;
      const app = await open("");
      app.archiver.answerMetadata = () => new Promise((resolve) => (answer = resolve));
      const plotting = app.viewer.plot([{ name: "FAST", optimized: "undecided", difference: false }]);
      await settled();
      await app.clock.pass(5000);
      expect(app.archiver.takeRequests()).toEqual(["metadata FAST"]);
      answer(metadataOf("FAST", { computedEventRate: 10 }));
      await plotting;
      expect(app.archiver.takeRequests()).toEqual(["800 bins of FAST -10..0"]);
    });
  });

  test("the details of the archiver win over the description of its samples", async () => {
    const app = await open(`?pv=A&${TEN_MINUTES}`, (archiver) => {
      archiver.answerSamples = (request) => ({
        ...everyMinute(request),
        description: { unit: "wrong", precision: 9 },
      });
    });
    expect(seriesOf(app.state(), "A").metadata).toMatchObject({ EGU: "mA", PREC: 3 });
  });

  test("a structure is loaded, with one warning that the chart cannot draw it", async () => {
    const app = await open(`?pv=A&${TEN_MINUTES}`, (archiver) => {
      archiver.answerMetadata = (name) => metadataOf(name, { DBRType: "DBR_V4_GENERIC_BYTES" });
      archiver.answerSamples = ({ window }) => samplesOf([window.start, '{"x":1,"y":2.5}']);
    });
    expect(seriesOf(app.state(), "A").status).toBe("plotted");
    await app.viewer.step(-1);
    expect(app.alerts()).toEqual([
      "Chart: A holds a structure, which cannot be drawn. View Data and the Excel file have its values.",
    ]);
  });

  describe("a variable that holds several values at a time", () => {
    const NOTICE =
      "Chart: A holds several values at a time, such as a waveform. The chart, View Data and the Excel file have only the first of them.";
    const several = (request: SampleRequest): Samples => ({
      ...everyMinute(request),
      description: { unit: "mA", precision: 2, elements: 8 },
    });
    const waveform = metadataOf("A", { scalar: false, NELM: 8, DBRType: "DBR_WAVEFORM_DOUBLE" });

    test.each<[string, string, MetadataReply]>([
      ["its details", `?pv=A&${TEN_MINUTES}`, waveform],
      ["its details, with averages", `?pv=optimized_50(A)&${TEN_MINUTES}`, waveform],
      ["its samples while it is paused", `?pv=A&${TEN_MINUTES}`, { kind: "empty" }],
      ["its samples when its details fail", `?pv=A&${TEN_MINUTES}`, { kind: "failed" }],
    ])("says once that only the first is shown, known from %s", async (_description, query, details) => {
      const app = await open(query, (archiver) => {
        archiver.answerMetadata = () => details;
        archiver.answerSamples = several;
      });
      const notices = () => app.alerts().filter((alert) => alert.startsWith("Chart: "));
      expect(notices()).toEqual([NOTICE]);
      await app.viewer.step(-1);
      app.archiver.answerMetadata = () => waveform;
      await app.clock.pass(30_000);
      expect(notices()).toEqual([NOTICE]);
    });

    test.each<[string, string, MetadataReply]>([
      ["an average of a variable without details", `?pv=optimized_50(A)&${TEN_MINUTES}`, { kind: "failed" }],
      ["a waveform with one element", `?pv=A&${TEN_MINUTES}`, metadataOf("A", { scalar: false, NELM: 1 })],
    ])("nothing is said about %s", async (_description, query, details) => {
      const app = await open(query, (archiver) => {
        archiver.answerMetadata = () => details;
        archiver.answerSamples = (request) => (request.source.optimized ? several(request) : everyMinute(request));
      });
      expect(app.alerts().filter((alert) => alert.startsWith("Chart: "))).toEqual([]);
    });
  });

  test("a variable without averages is plotted raw, with a warning", async () => {
    const app = await open(`?pv=optimized_50(A)_diff&${TEN_MINUTES}`, (archiver) => {
      archiver.answerSamples = (request) => (request.source.optimized ? samplesOf() : everyMinute(request));
    });
    expect(app.view().variables[0]).toMatchObject({ optimized: false, difference: true });
    expect(app.addressText()).toContain("pv=A_diff__");
    expect(app.held("A")?.offset).not.toBeNull();
    expect(app.alerts().join()).toContain("Failed to retrieve optimized data for A using optimize_50");
  });

  test("a failed refresh keeps what is held and marks the variable", async () => {
    const app = await open(`?pv=A&${TEN_MINUTES}`);
    app.archiver.answerSamples = () => Promise.reject(new ArchiverError("network", "/data"));
    await app.viewer.moveEdge("end", NOW - 60 * MINUTE);
    expect(seriesOf(app.state(), "A")).toMatchObject({ status: "plotted", updates: "failed" });
    expect(app.held("A")?.samples.length).toBe(11);
    expect(app.alerts()[0]).toMatch(/^Archiver data acquisition: Failed to fetch A data/);
  });
});

describe("requests while moving", () => {
  test("raw variables ask only for what is missing", async () => {
    const app = await open(`?pv=A&${HOUR_BEFORE}`);
    await app.viewer.panBy(-5 * MINUTE);
    await app.viewer.panBy(10 * MINUTE);
    await app.viewer.panBy(-3 * MINUTE);
    expect(app.archiver.takeRequests()).toEqual(["A -125..-120", "A -60..-55"]);
    expect(app.held("A")?.samples.length).toBe(71);
  });

  test("averaged variables ask for the whole window", async () => {
    const app = await open(`?pv=optimized_50(A)&${HOUR_BEFORE}`);
    await app.viewer.panBy(-5 * MINUTE);
    expect(app.archiver.takeRequests()).toEqual(["50 bins of A -125..-65"]);
  });

  test("a zoom inside held samples requests nothing and keeps the chosen period", async () => {
    const app = await open(`?pv=A&${HOUR_BEFORE}`);
    await app.viewer.zoomTo({ start: NOW - 100 * MINUTE, end: NOW - 90 * MINUTE });
    expect(app.archiver.takeRequests()).toEqual([]);
    expect(app.minutes()).toEqual([-100, -90]);
  });

  test("a preset averages only the variables that expect many samples", async () => {
    const app = await open(`?pv=SLOW&pv=FAST&${TEN_MINUTES}`, (archiver) => {
      archiver.answerMetadata = (name) => metadataOf(name, { computedEventRate: name === "FAST" ? 10 : 0.01 });
    });
    await app.viewer.choosePreset(60 * MINUTE);
    expect(app.archiver.takeRequests()).toEqual(["SLOW -60..0", "800 bins of FAST -60..0"]);
  });

  test("only the last reply of a variable counts, whichever comes first", async () => {
    const replies: ((samples: Samples) => void)[] = [];
    const app = await open(`?pv=optimized_50(A)&${HOUR_BEFORE}`);
    app.archiver.answerSamples = () => new Promise((resolve) => replies.push(resolve));
    const first = app.viewer.step(-1);
    await settled();
    const second = app.viewer.step(-1);
    await settled();
    replies[1](samplesOf([NOW - 200 * MINUTE, 2]));
    replies[0](samplesOf([NOW - 150 * MINUTE, 1]));
    await Promise.all([first, second]);
    expect([...(app.held("A")?.samples.values ?? [])]).toEqual([2]);
    expect(app.state().pendingRequests).toBe(0);
  });
});

describe("requests that overlap", () => {
  const blocked = (app: { archiver: FakeArchiver }) => {
    const replies: (() => void)[] = [];
    app.archiver.answerSamples = (request) =>
      new Promise((resolve) => replies.push(() => resolve(everyMinute(request))));
    return () => {
      for (const reply of replies.splice(0)) {
        reply();
      }
    };
  };

  test("a load that already runs is not started again", async () => {
    const app = start(`?pv=A&pv=B&${HOUR_BEFORE}`);
    const release = blocked(app);
    const opening = app.viewer.open();
    await settled();
    const removing = app.viewer.remove("B");
    await settled();
    release();
    await Promise.all([opening, removing]);
    expect(app.archiver.requests).toEqual(["metadata A", "metadata B", "A -120..-60", "B -120..-60"]);
    expect(seriesOf(app.state(), "A").status).toBe("plotted");
  });

  test("a variable that is chosen again while it loads is requested once, without an alert", async () => {
    const app = start();
    const release = blocked(app);
    const first = app.viewer.plot(plain("A"));
    await settled();
    const second = app.viewer.plot(plain("A"));
    await settled();
    release();
    await Promise.all([first, second]);
    expect(app.archiver.requests).toEqual(["metadata A", "A -10..0"]);
    expect([app.names(), app.alerts()]).toEqual([["A"], []]);
  });

  test("a variable removed while it loads does not come back", async () => {
    const app = start(`?pv=A&pv=B&${HOUR_BEFORE}`);
    const release = blocked(app);
    const opening = app.viewer.open();
    await settled();
    await Promise.all([app.viewer.remove("B"), Promise.resolve().then(release), opening]);
    expect([app.names(), app.state().series.has("B"), app.alerts()]).toEqual([["A"], false, []]);
  });

  test("an export waits until nothing loads", async () => {
    const app = await open(`?pv=A&${HOUR_BEFORE}`);
    const release = blocked(app);
    const moving = app.viewer.step(-1);
    await settled();
    let isSettled = false;
    const waiting = app.viewer.settled().then(() => (isSettled = true));
    await settled();
    expect(isSettled).toBe(false);
    release();
    await Promise.all([moving, waiting]);
    expect(isSettled).toBe(true);
  });

  test("an export also waits for the loads that replace the ones it waited for", async () => {
    const app = await open(`?pv=A&${HOUR_BEFORE}`);
    const releaseFirst = blocked(app);
    const first = app.viewer.step(-1);
    await settled();
    const waiting = app.viewer.settled().then(() => app.held("A")?.coverage.start);
    const releaseSecond = blocked(app);
    const second = app.viewer.step(-1);
    await settled();
    releaseFirst();
    await settled();
    releaseSecond();
    await Promise.all([first, second]);
    expect(await waiting).toBe(app.view().window.start);
  });

  test("a variable that failed is not asked again when another one is removed", async () => {
    const app = await open(`?pv=A&pv=B&${HOUR_BEFORE}`, (archiver) => {
      archiver.answerSamples = (request) => (request.name === "A" ? null : everyMinute(request));
    });
    await app.viewer.remove("B");
    expect([app.archiver.takeRequests(), app.alerts().length]).toEqual([[], 1]);
  });
});

describe("samples that are held", () => {
  test("a window that ends in the future is asked for again once time has passed", async () => {
    const app = await open("?pv=A&from=2024-03-10T14:50:00Z&to=2024-03-10T15:30:00Z");
    await app.clock.pass(10 * MINUTE);
    await app.viewer.zoomTo({ start: NOW - 5 * MINUTE, end: NOW + 10 * MINUTE });
    expect(app.archiver.takeRequests()).toEqual(["A -1..10"]);
  });

  test("a failed extension keeps the samples that are already there", async () => {
    const app = await open(`?pv=A&${HOUR_BEFORE}`);
    app.archiver.answerSamples = () => Promise.reject(new ArchiverError("network", "/data"));
    await app.viewer.panBy(5 * MINUTE);
    expect(app.held("A")?.samples.length).toBe(61);
    app.archiver.answerSamples = everyMinute;
    app.archiver.takeRequests();
    await app.viewer.panBy(MINUTE);
    expect(app.archiver.takeRequests()).toEqual(["A -60..-54"]);
  });

  test("auto scroll does not collect samples without end", async () => {
    const app = await open(`?pv=A&${TEN_MINUTES}`);
    app.viewer.toggleAutoScroll();
    await settled();
    for (let minute = 0; minute < 120; minute++) {
      await app.clock.pass(MINUTE);
    }
    expect(app.held("A")?.samples.length).toBeLessThan(35);
  });
});

test.each([
  [10, true],
  [0.01, false],
])(
  "a variable chosen before its details arrive and with %d samples a second: averaged is %s",
  async (rate, optimized) => {
    const app = await open("", (archiver) => {
      archiver.answerMetadata = (name) => metadataOf(name, { computedEventRate: rate });
    });
    await app.viewer.plot([{ name: "A", optimized: "undecided", difference: false }]);
    expect(app.view().variables[0].optimized).toBe(optimized);
    expect(app.archiver.requests.filter((request) => !request.startsWith("metadata"))).toHaveLength(1);
    expect(app.addressText().includes("optimized_800")).toBe(optimized);
  }
);

test("a period too short to be seen becomes one second", async () => {
  const app = await open(`?pv=A&${HOUR_BEFORE}`);
  await app.viewer.zoomTo({ start: NOW - 70 * MINUTE, end: NOW - 70 * MINUTE });
  const { start: from, end } = app.view().window;
  expect([end - from, from <= NOW - 70 * MINUTE, end >= NOW - 70 * MINUTE]).toEqual([1000, true, true]);
});

describe("differences", () => {
  test("a reference without samples does not switch averages off", async () => {
    const app = await open(`?pv=optimized_50(A)&${HOUR_BEFORE}`);
    app.archiver.answerSamples = (request) => (request.source.optimized ? everyMinute(request) : null);
    await app.viewer.setReference(NOW);
    await app.viewer.change("A", { difference: true });
    expect(app.view().variables[0]).toMatchObject({ optimized: true, difference: true });
  });

  test("the value at a reference inside the window is subtracted without a request", async () => {
    const app = await open(`?pv=A_diff&${HOUR_BEFORE}`);
    expect(app.held("A")?.offset).toBe(30);
  });

  test("a link to the past without a reference takes the end of its window", async () => {
    const app = await open("?pv=A_diff&from=2024-03-10T13:00:00Z&to=2024-03-10T14:00:00Z");
    expect(app.view().reference).toBe(NOW - 60 * MINUTE);
    expect([app.held("A")?.offset, app.alerts().filter((text) => !text.startsWith("Data is being"))]).toEqual([60, []]);
  });

  test("a reference outside the window is asked for", async () => {
    const app = await open(`?pv=A_diff&${HOUR_BEFORE}`);
    await app.viewer.setReference(NOW);
    expect(app.archiver.takeRequests()).toEqual([`A ${-100 / MINUTE}..${100 / MINUTE}`]);
    expect(app.held("A")?.offset).toBe(0);
  });

  test("a variable is loading until the value at the reference is known", async () => {
    const app = await open(`?pv=A&${HOUR_BEFORE}`);
    await app.viewer.setReference(NOW);
    let answer: () => void = () => undefined;
    app.archiver.answerSamples = (request) =>
      new Promise((resolve) => {
        answer = () => resolve(everyMinute(request));
      });
    const change = app.viewer.change("A", { difference: true });
    await settled();
    expect(seriesOf(app.state(), "A").updates).toBe("loading");
    answer();
    await change;
    expect(seriesOf(app.state(), "A").updates).toBe("current");
  });
});

describe("undo and redo", () => {
  test("a removed variable comes back in its place with its options", async () => {
    const app = await open(`?pv=A&pv=optimized_50(B)&pv=C&${TEN_MINUTES}`);
    await app.viewer.change("B", { visible: false });
    const before = app.view();
    await app.viewer.remove("B");
    expect(app.names()).toEqual(["A", "C"]);
    await app.viewer.undo();
    expect(app.view()).toEqual(before);
    expect(seriesOf(app.state(), "B").status).toBe("plotted");
    await app.viewer.redo();
    expect(app.names()).toEqual(["A", "C"]);
  });

  test("moves in time are undone one by one", async () => {
    const app = await open(`?pv=A&${HOUR_BEFORE}`);
    await app.viewer.step(-1);
    await app.viewer.panBy(-MINUTE);
    await app.viewer.undo();
    await app.viewer.undo();
    await app.viewer.undo();
    expect(app.minutes()).toEqual([-120, -60]);
  });
});

describe("the address", () => {
  test("one action adds one entry", async () => {
    const app = await open(`?pv=A&pv=B&pv=C&${HOUR_BEFORE}`);
    const count = app.address.entries.length;
    await app.viewer.step(-1);
    expect(app.address.entries).toHaveLength(count + 1);
    expect(app.addressText()).toContain("from=2024-03-10T12%3A00%3A00.000Z");
  });

  test("hiding a variable does not change it", async () => {
    const app = await open(`?pv=A&${HOUR_BEFORE}`);
    const count = app.address.entries.length;
    await app.viewer.change("A", { visible: false });
    expect(app.address.entries).toHaveLength(count);
  });
});

describe("auto scroll", () => {
  test("every five seconds it asks from a minute before the newest sample", async () => {
    const app = await open(`?pv=A&${TEN_MINUTES}`);
    const count = app.address.entries.length;
    app.viewer.toggleAutoScroll();
    await settled();
    expect(app.archiver.takeRequests()).toEqual(["A -10..0"]);
    await app.clock.pass(5000);
    expect(app.archiver.takeRequests()).toEqual([`A -1..${5000 / MINUTE}`]);
    await app.clock.pass(4999);
    expect(app.archiver.takeRequests()).toEqual([]);
    expect(app.address.entries).toHaveLength(count);
    app.viewer.toggleAutoScroll();
    await app.clock.pass(60_000);
    expect(app.archiver.takeRequests()).toEqual([]);
  });

  test("switching it off and on again does not double the requests", async () => {
    const app = await open(`?pv=A&${TEN_MINUTES}`);
    app.viewer.toggleAutoScroll();
    app.viewer.toggleAutoScroll();
    app.viewer.toggleAutoScroll();
    await settled();
    app.archiver.takeRequests();
    await app.clock.pass(5000);
    expect(app.archiver.takeRequests()).toHaveLength(1);
  });

  test("a variable that failed is left alone and not reported again", async () => {
    const app = await open(`?pv=A&${TEN_MINUTES}`, (archiver) => {
      archiver.answerSamples = () => null;
    });
    app.viewer.toggleAutoScroll();
    await settled();
    app.archiver.takeRequests();
    const count = app.alerts().length;
    await app.clock.pass(5000);
    await app.clock.pass(5000);
    expect([app.archiver.takeRequests(), app.alerts().length]).toEqual([[], count]);
  });

  test("it adds nothing to undo", async () => {
    const app = await open(`?pv=A&${TEN_MINUTES}`);
    app.viewer.toggleAutoScroll();
    await settled();
    await app.clock.pass(5000);
    expect(app.state().history.past).toEqual([]);
  });

  test.each<[string, (viewer: Viewer) => Promise<void>, number[]]>([
    ["a step", (viewer) => viewer.step(-1), [-20, -10]],
    ["a pan", (viewer) => viewer.panBy(-MINUTE), [-11, -1]],
    ["a zoom", (viewer) => viewer.zoomTo({ start: NOW - 5 * MINUTE, end: NOW - MINUTE }), [-5, -1]],
    ["a date", (viewer) => viewer.moveEdge("start", NOW - 30 * MINUTE), [-30, -20]],
  ])("%s stops it", async (_description, move, expected) => {
    const app = await open(`?pv=A&${TEN_MINUTES}`);
    app.viewer.toggleAutoScroll();
    await settled();
    await move(app.viewer);
    await app.clock.pass(60_000);
    expect(app.state().isAutoScrolling).toBe(false);
    expect(app.minutes()).toEqual(expected);
  });

  test("a preset of an hour or more stops it and a shorter one does not", async () => {
    const app = await open(`?pv=A&${TEN_MINUTES}`);
    app.viewer.toggleAutoScroll();
    await settled();
    await app.viewer.choosePreset(30 * MINUTE);
    expect(app.state().isAutoScrolling).toBe(true);
    await app.viewer.choosePreset(60 * MINUTE);
    expect(app.state().isAutoScrolling).toBe(false);
  });
});

test("variables chosen in a search are plotted in order and once", async () => {
  const app = await open("");
  await app.viewer.plot(plain("A", "B"));
  await app.viewer.plot(plain("B", "C"));
  expect(app.names()).toEqual(["A", "B", "C"]);
  expect(app.archiver.requests.filter((request) => request.startsWith("metadata"))).toHaveLength(3);
});

test("choices about the drawing request nothing", async () => {
  const app = await open(`?pv=A&${TEN_MINUTES}`);
  app.viewer.setAnchor("start");
  app.viewer.changeAxis("mA", { logarithmic: true });
  app.viewer.toggleSeparateAxes();
  app.viewer.toggleZooming();
  expect(app.view()).toMatchObject({ anchor: "start", axes: { mA: { logarithmic: true, manual: false } } });
  expect(app.state()).toMatchObject({ hasSeparateAxes: false, isZooming: true });
  expect(app.archiver.takeRequests()).toEqual([]);
});

test("Now brings the window to the present and keeps the end in place afterwards", async () => {
  const app = await open(`?pv=A&${HOUR_BEFORE}`);
  app.viewer.setAnchor("start");
  await app.viewer.goToPresent();
  expect([app.minutes(), app.view().anchor]).toEqual([[-60, 0], "end"]);
  app.viewer.toggleAutoScroll();
  app.viewer.leavePresent();
  app.viewer.leavePresent();
  expect(app.state().isAutoScrolling).toBe(false);
});

test("the tooltip choice is remembered", () => {
  const app = start();
  app.viewer.toggleSingleTooltip();
  expect([app.state().isSingleTooltip, app.preferences.isSingle]).toEqual([false, false]);
});

describe("the Back button of the browser", () => {
  const goBack = (app: Awaited<ReturnType<typeof open>>) => {
    app.address.entries.pop();
    return app.viewer.visitAddress();
  };

  test("it shows the earlier address without writing a new one", async () => {
    const app = await open(`?pv=A&${HOUR_BEFORE}`);
    const before = app.address.read();
    await app.viewer.step(-1);
    await app.viewer.plot([{ name: "B", optimized: false, difference: false }]);
    app.archiver.takeRequests();
    app.address.entries.pop();
    await goBack(app);
    expect(app.minutes()).toEqual([-120, -60]);
    expect(app.names()).toEqual(["A"]);
    expect(app.address.entries).toEqual([before]);
  });

  test("it is one step of undo", async () => {
    const app = await open(`?pv=A&${HOUR_BEFORE}`);
    await app.viewer.step(-1);
    await goBack(app);
    await app.viewer.undo();
    expect(app.minutes()).toEqual([-180, -120]);
  });

  test("it keeps what an address does not tell", async () => {
    const app = await open(`?pv=A&pv=B&${HOUR_BEFORE}`);
    app.viewer.setAnchor("start");
    app.viewer.changeAxis("mA", { logarithmic: true });
    await app.viewer.change("A", { visible: false });
    await app.viewer.change("B", { bins: 50 });
    await app.viewer.step(-1);
    await goBack(app);
    expect(app.view()).toMatchObject({
      anchor: "start",
      interval: 60 * MINUTE,
      axes: { mA: { logarithmic: true } },
      variables: [
        { name: "A", visible: false },
        { name: "B", visible: true, bins: 50 },
      ],
    });
  });

  test("it switches auto scroll off", async () => {
    const app = await open(`?pv=A&${HOUR_BEFORE}`);
    await app.viewer.chooseInterval(30 * MINUTE);
    app.viewer.toggleAutoScroll();
    await settled();
    await goBack(app);
    await app.clock.pass(5000);
    expect(app.state().isAutoScrolling).toBe(false);
    expect(app.minutes()).toEqual([-120, -60]);
    expect(app.alerts()[0]).toBe("Auto scroll: It was switched off. The plot no longer follows the present.");
  });

  test("a round that is still running writes nothing into the view it restores", async () => {
    const app = await open(`?pv=A&${HOUR_BEFORE}`);
    await app.viewer.chooseInterval(30 * MINUTE);
    const replies: (() => void)[] = [];
    app.archiver.answerSamples = (request) =>
      new Promise((resolve) => replies.push(() => resolve(everyMinute(request))));
    app.viewer.toggleAutoScroll();
    await settled();
    expect(replies).toHaveLength(1);
    await goBack(app);
    const { history, series } = app.state();
    const address = app.address.read();
    for (const reply of replies) {
      reply();
    }
    await settled();
    expect(app.state().history).toBe(history);
    expect(app.state().series).toBe(series);
    expect(app.address.read()).toBe(address);
    expect(app.held("A")?.coverage.end).toBe(app.view().window.end);
    expect(app.state().pendingRequests).toBe(0);
  });

  test("the first address without a link empties the viewer", async () => {
    const app = await open("");
    await app.viewer.plot([{ name: "A", optimized: false, difference: false }]);
    await goBack(app);
    expect([app.names(), app.minutes(), app.address.entries]).toEqual([[], [-10, 0], [""]]);
  });

  test("an address that is already shown changes nothing", async () => {
    const app = await open(`?pv=A&${HOUR_BEFORE}`);
    app.viewer.toggleAutoScroll();
    await settled();
    await app.viewer.visitAddress();
    expect(app.state().isAutoScrolling).toBe(true);
    expect(app.state().history.past).toEqual([]);
    app.viewer.toggleAutoScroll();
  });
});

test("an address that the browser refuses to change does not stop a load", async () => {
  const app = await open(`?pv=A&${HOUR_BEFORE}`);
  const refuse = (): never => {
    throw new DOMException("Too many calls", "SecurityError");
  };
  app.address.push = refuse;
  app.address.replace = refuse;
  await app.viewer.step(-1);
  expect(app.archiver.takeRequests()).toEqual(["A -180..-120"]);
  expect(app.alerts()[0]).toContain("The link in the address bar is out of date");
});
