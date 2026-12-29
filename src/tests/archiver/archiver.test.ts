import { describe, expect, test, vi } from "vitest";
import { metadataUrls, originalArchiver, samplesUrl } from "../../archiver/addresses";
import { createArchiver, createUnknownArchiver } from "../../archiver/archiver";
import { loadSamples } from "../../archiver/loadSamples";

const HOST = "http://ais-eng-srv-ca.cnpem.br";
const METADATA = `${HOST}/retrieval/bpl/getMetadata?pv=FAKE:Demo`;
const BEAMLINES_METADATA = `${HOST}/archiver-beamlines/retrieval/bpl/getMetadata?pv=FAKE:Demo`;
const window = { start: Date.UTC(2024, 2, 10, 14), end: Date.UTC(2024, 2, 10, 15) };
const open = new AbortController().signal;

type Answer = { readonly status?: number; readonly body: string } | Error;

function fakeFetch(answers: Record<string, Answer>) {
  return vi.fn((address: RequestInfo | URL) => {
    const answer = answers[address as string] ?? new Error("unknown address");
    return answer instanceof Error
      ? Promise.reject(answer)
      : Promise.resolve(new Response(answer.body, { status: answer.status ?? 200 }));
  });
}

const archiverWith = (request: typeof fetch) =>
  createArchiver(originalArchiver("http:"), (url, signal) => loadSamples(url, signal, request), request);

test("without a second appliance only the main one is asked for details", async () => {
  const request = fakeFetch({ [METADATA]: { status: 404, body: "" } });
  const location = { address: HOST, secondAppliance: null };
  const archiver = createArchiver(location, (url, signal) => loadSamples(url, signal, request), request);
  expect(await archiver.metadata("FAKE:Demo", open)).toEqual({ kind: "missing" });
  expect(request.mock.calls.map(([address]) => address)).toEqual([METADATA]);
});

test("an unknown archiver refuses every request", async () => {
  const archiver = createUnknownArchiver();
  const sampleRequest = { name: "FAKE:Demo", window, source: { optimized: false, bins: 0 } };
  await expect(archiver.searchNames("FAKE:*", open)).rejects.toThrow("not known");
  await expect(archiver.metadata("FAKE:Demo", open)).rejects.toThrow("not known");
  await expect(archiver.samples(sampleRequest, open)).rejects.toThrow("not known");
});

describe("addresses", () => {
  test("raw and optimised samples are asked as today", () => {
    const period = "from=2024-03-10T14:00:00.000Z&to=2024-03-10T15:00:00.000Z";
    const ask = (optimized: boolean) =>
      samplesUrl(HOST, { name: "FAKE:Demo", window, source: { optimized, bins: 800 } });
    expect(ask(false)).toBe(`${HOST}/retrieval/data/getData.json?pv=FAKE:Demo&${period}`);
    expect(ask(true)).toBe(`${HOST}/retrieval/data/getData.json?pv=optimized_800(FAKE:Demo)&${period}`);
  });

  const addressesOf = (name: string): readonly string[] => [
    ...metadataUrls(originalArchiver("http:"), name),
    samplesUrl(HOST, { name, window, source: { optimized: false, bins: 800 } }),
    samplesUrl(HOST, { name, window, source: { optimized: true, bins: 800 } }),
  ];

  test.each(["FAKE:Demo-Beam_2:Value.EGU", "FAKE/Demo;1=2,3@4"])("the name %s is sent byte for byte", (name) => {
    const [main, beamlines, raw, averaged] = addressesOf(name);
    expect(main).toBe(`${HOST}/retrieval/bpl/getMetadata?pv=${name}`);
    expect(beamlines).toBe(`${HOST}/archiver-beamlines/retrieval/bpl/getMetadata?pv=${name}`);
    expect(raw).toContain(`?pv=${name}&from=2024-03-10T14:00:00.000Z&`);
    expect(averaged).toContain(`?pv=optimized_800(${name})&from=2024-03-10T14:00:00.000Z&`);
  });

  test.each(["FAKE:Hash#1", "FAKE:Plus+1", "FAKE:A&to=B", "FAKE:100%41", "FAKE:{Dev:1}[2] <é>"])(
    "the name %s arrives whole",
    (name) => {
      const received = addressesOf(name).map((address) => {
        const { hash, searchParams } = new URL(address);
        return [searchParams.get("pv"), hash];
      });
      expect(received).toEqual([
        [name, ""],
        [name, ""],
        [name, ""],
        [`optimized_800(${name})`, ""],
      ]);
      expect(addressesOf(name).join("")).toMatch(/^[\w\-.~!$'()*,;=:@/?&%]+$/);
    }
  );
});

describe("metadata", () => {
  const found = JSON.stringify({
    pvName: "FAKE:Demo",
    DBRType: "DBR_SCALAR_DOUBLE",
    elementCount: "1",
    PREC: "3.0",
    EGU: "mA",
    scalar: "true",
    paused: "false",
    computedEventRate: "0.5",
    samplingMethod: "MONITOR",
    samplingPeriod: "1.0",
    applianceIdentity: "fake-appliance",
    hostName: "fake-host-01",
  });

  test("the fields are read into their types", async () => {
    const archiver = archiverWith(fakeFetch({ [METADATA]: { body: found } }));
    expect(await archiver.metadata("FAKE:Demo", open)).toEqual({
      kind: "found",
      metadata: {
        pvName: "FAKE:Demo",
        DBRType: "DBR_SCALAR_DOUBLE",
        NELM: 1,
        PREC: 3,
        EGU: "mA",
        scalar: true,
        paused: false,
        computedEventRate: 0.5,
        samplingMethod: "MONITOR",
        samplingPeriod: 1,
        applianceIdentity: "fake-appliance",
        hostName: "fake-host-01",
      },
    });
  });

  const detailsIn = async (fields: Record<string, string>) => {
    const body = JSON.stringify({ pvName: "FAKE:Demo", DBRType: "DBR_SCALAR_DOUBLE", scalar: "true", ...fields });
    const reply = await archiverWith(fakeFetch({ [METADATA]: { body } })).metadata("FAKE:Demo", open);
    return reply.kind === "found" ? reply.metadata : null;
  };

  test("an archiver up to version 2.1 calls the number of elements NELM", async () => {
    expect(await detailsIn({ NELM: "8" })).toMatchObject({ NELM: 8 });
  });

  test("a variable that has not connected since the archiver started keeps its unit and precision", async () => {
    // Archiver Appliance 2.5.0 leaves out EGU then, and sends PREC as zero.
    const disconnected = { units: "mA", precision: "3.0", PREC: "0.0", EAA_COUNT: "0", elementCount: "1" };
    expect(await detailsIn(disconnected)).toMatchObject({ EGU: "mA", PREC: 3, NELM: 1 });
    expect(await detailsIn({ units: "mA", precision: "3.0" })).toMatchObject({ EGU: "mA", PREC: 3 });
  });

  test("a connected variable has the unit and the precision of its record", async () => {
    const connected = { units: "A", precision: "3.0", EGU: "", PREC: "0.0" };
    expect(await detailsIn(connected)).toMatchObject({ EGU: "", PREC: 0 });
  });

  test("an enum has no host name and no unit in the reply", async () => {
    const body = JSON.stringify({ pvName: "FAKE:Demo", DBRType: "DBR_SCALAR_ENUM", scalar: "true" });
    const archiver = archiverWith(fakeFetch({ [METADATA]: { body } }));
    expect(await archiver.metadata("FAKE:Demo", open)).toMatchObject({
      kind: "found",
      metadata: { hostName: undefined, EGU: undefined },
    });
  });

  test.each([
    ["the main archiver fails", { status: 500, body: "" }],
    ["the main archiver cannot be reached", new Error("offline")],
    ["the main archiver answers null", { body: "null" }],
    ["the main archiver answers with a login page", { body: "<!doctype html><title>Log in</title>" }],
    ["the main archiver answers with something else", { body: '{"status": "Not signed in"}' }],
  ])("the beamlines are asked when %s", async (_description, answer) => {
    const archiver = archiverWith(fakeFetch({ [METADATA]: answer, [BEAMLINES_METADATA]: { body: found } }));
    expect((await archiver.metadata("FAKE:Demo", open)).kind).toBe("found");
  });

  test("the beamlines are asked for the details of a paused variable, which the main archiver leaves empty", async () => {
    const request = fakeFetch({ [METADATA]: { body: "" }, [BEAMLINES_METADATA]: { body: found } });
    expect((await archiverWith(request).metadata("FAKE:Demo", open)).kind).toBe("found");
  });

  test("a variable without details anywhere is still known", async () => {
    const request = fakeFetch({ [METADATA]: { body: "\n" }, [BEAMLINES_METADATA]: { status: 404, body: "" } });
    expect(await archiverWith(request).metadata("FAKE:Demo", open)).toEqual({ kind: "empty" });
    expect(request).toHaveBeenCalledTimes(2);
  });

  test("a variable that neither knows is missing", async () => {
    // Archiver Appliance 2.5.0 answers with status 404 then.
    const request = fakeFetch({
      [METADATA]: { status: 404, body: "" },
      [BEAMLINES_METADATA]: { status: 404, body: "" },
    });
    expect(await archiverWith(request).metadata("FAKE:Demo", open)).toEqual({ kind: "missing" });
  });

  const unknown = { status: 404, body: "" };
  test.each<[string, Answer, Answer]>([
    ["neither can be reached", new Error("offline"), new Error("offline")],
    ["the main archiver fails and the beamlines do not know it", { status: 502, body: "" }, unknown],
    ["the beamlines fail and the main archiver does not know it", unknown, { status: 503, body: "" }],
    ["both send a login page", { body: "<html>" }, { body: "<html>" }],
    ["the main archiver sends something else", { body: '{"status": "Not signed in"}' }, unknown],
  ])("the details have failed, and the variable is not missing, when %s", async (_description, main, beamlines) => {
    const request = fakeFetch({ [METADATA]: main, [BEAMLINES_METADATA]: beamlines });
    expect(await archiverWith(request).metadata("FAKE:Demo", open)).toEqual({ kind: "failed" });
  });

  test("the beamlines are asked when the main archiver does not answer", async () => {
    vi.useFakeTimers();
    try {
      const beamlines = fakeFetch({ [BEAMLINES_METADATA]: { body: found } });
      const silent = vi.fn((address: RequestInfo | URL, init?: RequestInit) =>
        address === METADATA
          ? new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener("abort", () => reject(new Error("cancelled")));
            })
          : beamlines(address)
      );
      const asked = archiverWith(silent).metadata("FAKE:Demo", open);
      await vi.advanceTimersByTimeAsync(10_000);
      expect((await asked).kind).toBe("found");
    } finally {
      vi.useRealTimers();
    }
  }, 1000);

  test("a cancelled request does not go on to the beamlines", async () => {
    const controller = new AbortController();
    const request = vi.fn(() => {
      controller.abort();
      return Promise.reject(new Error("cancelled"));
    });
    await expect(archiverWith(request).metadata("FAKE:Demo", controller.signal)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });
});

describe("samples", () => {
  const request = { name: "FAKE:Demo", window, source: { optimized: false, bins: 800 } };
  const url = samplesUrl(HOST, request);

  test("a reply is decoded", async () => {
    const body = '[{"meta": {}, "data": [{"secs": 1, "nanos": 0, "val": 5, "severity": 0, "status": 0}]}]';
    const samples = await archiverWith(fakeFetch({ [url]: { body } })).samples(request, open);
    expect([...(samples?.values ?? [])]).toEqual([5]);
  });

  test("a text that contains the words of a refusal is a sample like any other", async () => {
    const sample = '{ "secs": 1, "val": "say \\"hi\\" NaN Bad Request", "nanos": 0, "severity":0, "status":0 }';
    const body = `[ \n{ "meta": { "name": "FAKE:Demo" , "PREC": "0" },\n"data": [ \n${sample}\n] }\n ]\n`;
    const samples = await archiverWith(fakeFetch({ [url]: { body } })).samples(request, open);
    expect([...(samples?.specials ?? [])]).toEqual([[0, 'say "hi" NaN Bad Request']]);
  });

  test.each([
    ["network", new Error("offline")],
    ["status", { status: 503, body: "" }],
    ["status", { status: 400, body: "<h1>HTTP Status 400 – Bad Request</h1>" }],
    ["refused", { body: "Bad Request" }],
    ["refused", { body: "<h1>HTTP Status 400 – Bad Request</h1>" }],
    ["refused", { body: '{"status": "Bad Request"}' }],
    ["page", { body: "\n<html>Please log in</html>" }],
    ["malformed", { body: "Please log in" }],
  ])("a failure is of the kind %s", async (failure, answer) => {
    await expect(archiverWith(fakeFetch({ [url]: answer })).samples(request, open)).rejects.toMatchObject({
      failure,
      url,
    });
  });
});

describe("searching", () => {
  const url = `${HOST}/retrieval/bpl/getMatchingPVs?pv=FAKE%3A*&limit=500`;

  test("the names are returned", async () => {
    const archiver = archiverWith(fakeFetch({ [url]: { body: '["FAKE:A", "FAKE:B", 3]' } }));
    expect(await archiver.searchNames("FAKE:*", open)).toEqual(["FAKE:A", "FAKE:B"]);
  });

  test.each([
    ["status", { status: 500, body: "" }],
    ["malformed", { body: "{}" }],
    ["malformed", { body: "<!doctype html><title>Log in</title>" }],
  ])("a failure is of the kind %s", async (failure, answer) => {
    await expect(archiverWith(fakeFetch({ [url]: answer })).searchNames("FAKE:*", open)).rejects.toMatchObject({
      failure,
    });
  });

  test("a search that takes ten seconds is given up", async () => {
    vi.useFakeTimers();
    try {
      const silent: typeof fetch = (_address, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason as Error));
        });
      const search = expect(archiverWith(silent).searchNames("FAKE:*", open)).rejects.toThrow("too long");
      await vi.advanceTimersByTimeAsync(10_000);
      await search;
    } finally {
      vi.useRealTimers();
    }
  });
});
