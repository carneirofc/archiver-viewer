import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from "lz-string";
import { describe, expect, test } from "vitest";
import { addVariables, linkedView, type NewVariable, openingView } from "../../domain/view";
import { formatLink } from "../../link/formatLink";
import { parseLink } from "../../link/parseLink";

const CURRENT = "FAKE:Demo-Beam:Current";
const NAVY = "rgba(0, 0, 128, 1.0)";
const GREEN = "rgba(60, 180, 75, 1.0)";
const NOW = Date.parse("2024-03-10T15:00:00.000Z");
const START = Date.parse("2024-03-10T14:00:00.000Z");
const END = Date.parse("2024-03-10T15:00:00.000Z");
const REFERENCE = Date.parse("2024-03-10T14:30:00.000Z");
const HALF_HOUR = 30 * 60 * 1000;
const WRITTEN_TIMES =
  "from=2024-03-10T14%3A00%3A00.000Z&to=2024-03-10T15%3A00%3A00.000Z&ref=2024-03-10T14%3A30%3A00.000Z";

const SAVED_LINKS = {
  plain:
    "A4NwvAYggg0gogUgMxQCIFMC2B7AtAIXQENNkoBhAVwCdr0A7AFwH1nqBzAIyIAoAGADQACQUICMAJgAcwsQDo+ASgBkAM2rZMYCXwkAWXHyS4xfACpi9ZPn2t8FNgFrLG2bboNGT5sQFY7dg58znSq7vqGxqYWVihItig2QY5AA",
  optimized:
    "A4NwvA9sAuCWC2sBeBTAJgfQBwAYcAoAxAQQGkBRAUgGZiARFeCAWgCEUBDeG4gYQFcAToJQA7aAEoMGQQHMARh3w4ANAAJVagIwAmLOq0A6HBIBkAM0ER4YHTh0AWZjmrMtOACpaHPPL5zGeABaptAQtvZOLm6eWgCs-v6BOCEi5hGOzq7uXj601DhJeClAA",
  diff: "A4NwvAYggg0gogUgMxQCIFMC2B7AtAIXQENNkoBhAVwCdr0A7AFwH0ATASwDNPnnqBzAEZEAFAAYANAAJJUgIwAmABzS5AOjEBKAGSdq2TGAViFAFlxikuOWIAqc02TFinYjc4Ba2xtiMnzltZ2cgCsrq7uYl50nH5mFlY29o4oSC4ozpEeQA",
  optimizedDiff:
    "A4NwvA9sAuCWC2sBeBTAJgfQBwAYcAoAxAQQGkBRAUgGZiARFeCAWgCEUBDeG4gYQFcAToJQA7aAEoMaWADNZGDIIDmAIw74cAGgAE2nQEYATFl0GAdDgkAyWYIjwwRnEYAszHNWYGcAFQOuPHhBOJZ4AFrW0BBOLu6e3n4GAKwhIWE4kSKysW4eXj7+gbTUOOl4mUA",
  twoPVs:
    "A4NwvAgg+lBODmAjAhgCgAwBoAEXsEYAmADh3wDp0BKAMlDAHtgAXASwFtWAvAUwBMoAFnTpUAISpQ+rAGYyYCFKgBsefMTwB2AKxlKtGbAbswhdIUEBadAGZL+dABV8ggKQ2II95-SURALRpmBlNzK1t7J3xtby8PET90QNgeGVCLazsHZzcPG3RY3xEkoA",
};

const variable = (name: string, options: Partial<NewVariable> = {}): NewVariable => ({
  name,
  optimized: false,
  bins: -1,
  difference: false,
  color: null,
  ...options,
});

const SAVED_VARIABLES: Record<keyof typeof SAVED_LINKS, NewVariable[]> = {
  plain: [variable(CURRENT, { color: NAVY })],
  optimized: [variable(CURRENT, { color: NAVY, optimized: true, bins: 800 })],
  diff: [variable(CURRENT, { color: NAVY, difference: true })],
  optimizedDiff: [variable(CURRENT, { color: NAVY, optimized: true, difference: true, bins: 800 })],
  twoPVs: [
    variable("A", { color: NAVY }),
    variable("B", { color: GREEN, optimized: true, difference: true, bins: 400 }),
  ],
};

const names = (query: string) => parseLink(query, NOW).variables.map(({ name }) => name);
const windowOf = (query: string) => parseLink(query, NOW).window;

describe("links that users saved", () => {
  const cases = Object.entries(SAVED_LINKS) as [keyof typeof SAVED_LINKS, string][];

  test.each(cases)("the %s link still opens", (kind, compressed) => {
    expect(parseLink(`?pvConfig=${compressed}`, NOW)).toEqual({
      faults: [],
      variables: SAVED_VARIABLES[kind],
      window: { start: START, end: END },
      reference: REFERENCE,
    });
  });

  test.each(cases)("the %s view is written as the same link, byte by byte", (kind, compressed) => {
    const view = addVariables(linkedView({ start: START, end: END }, REFERENCE, NOW), SAVED_VARIABLES[kind]);
    expect(formatLink(view)).toBe(`?pvConfig=${compressed}`);
  });

  test.each([
    ["left as it is", "+"],
    ["percent-encoded", "%2B"],
    ["turned into a space", "%20"],
  ])("a plus sign %s opens", (_description, plus) => {
    expect(SAVED_LINKS.plain).toContain("+");
    expect(names(`?pvConfig=${SAVED_LINKS.plain.replaceAll("+", plus)}`)).toEqual([CURRENT]);
  });
});

describe("links written by hand", () => {
  test("names and dates open encoded or not", () => {
    const expected = {
      variables: [variable(CURRENT)],
      window: { start: START, end: END },
      reference: REFERENCE,
      faults: [],
    };
    expect(parseLink(`?pv=${encodeURIComponent(CURRENT)}&${WRITTEN_TIMES}`, NOW)).toEqual(expected);
    expect(parseLink(`?pv=${CURRENT}&${decodeURIComponent(WRITTEN_TIMES)}`, NOW)).toEqual(expected);
  });

  test("separators may be encoded and the order is kept", () => {
    expect(names("?pv%3DB%26pv%3DA")).toEqual(["B", "A"]);
    expect(names("?pv=A+B")).toEqual(["A+B"]);
  });

  test.each(["Hash#1", "Plus+1"])("%s opens encoded, and returns from the link it becomes", (name) => {
    const view = linkedView({ start: START, end: END }, REFERENCE, NOW);
    for (const pv of [encodeURIComponent(name), `optimized_10(${encodeURIComponent(name)})_diff`]) {
      const opened = parseLink(`?pv=${pv}`, NOW).variables;
      expect(opened.map((one) => one.name)).toEqual([name]);
      expect(names(formatLink(addVariables(view, opened)))).toEqual([name]);
    }
  });

  test("a date without a timezone is local and the last one wins", () => {
    expect(windowOf("?from=2020-01-01T00:00:00Z&from=2024-03-10T11:00:00&to=2024-03-10T12:00:00")).toEqual({
      start: START,
      end: END,
    });
  });

  test.each([
    ["A", variable("A")],
    ["optimized_12.5(A)", variable("A", { optimized: true, bins: 12.5 })],
    ["optimized_(A)", variable("A", { optimized: true, bins: NaN })],
    ["A_diff__red", variable("A", { difference: true, color: "red" })],
    ["A__%23ff0000", variable("A", { color: "#ff0000" })],
    ["optimized_800(A)_diff__red", variable("A", { optimized: true, bins: 800, difference: true, color: "red" })],
  ])("pv=%s", (value, expected) => {
    expect(parseLink(`?pv=${value}`, NOW).variables).toEqual([expected]);
  });
});

describe("incomplete links", () => {
  test("one date opens one hour", () => {
    expect(windowOf("?to=2024-03-10T15:00:00Z")).toEqual({ start: START, end: END });
    expect(windowOf("?from=2024-03-10T14:00:00Z")).toEqual({ start: START, end: END });
  });

  test("equal dates open half an hour to each side", () => {
    expect(windowOf("?from=2024-03-10T14:00:00Z&to=2024-03-10T14:00:00Z")).toEqual({
      start: START - HALF_HOUR,
      end: START + HALF_HOUR,
    });
  });

  test("dates in the wrong order are exchanged", () => {
    expect(windowOf("?from=2024-03-10T15:00:00Z&to=2024-03-10T14:00:00Z")).toEqual({ start: START, end: END });
  });

  test.each([
    [
      "the end of a window in the past",
      "2024-03-10T13:00:00.000Z",
      "2024-03-10T14:45:00.000Z",
      "2024-03-10T14:45:00.000Z",
    ],
    [
      "now when the window contains it",
      "2024-03-10T14:00:00.000Z",
      "2024-03-11T00:00:00.000Z",
      "2024-03-10T15:00:00.000Z",
    ],
    [
      "the start of a window in the future",
      "2024-03-11T00:00:00.000Z",
      "2024-03-12T00:00:00.000Z",
      "2024-03-11T00:00:00.000Z",
    ],
  ])("the reference is %s", (_description, from, to, expected) => {
    expect(parseLink(`?from=${from}&to=${to}`, NOW).reference).toBe(Date.parse(expected));
  });

  test.each([
    ["", "no parameters"],
    ["?pv", "a name without a value"],
    ["?pv=", "an empty name"],
    ["?from=&to=", "empty dates"],
    ["?theme=dark&PV=A&flag", "unknown parameters"],
  ])("%s opens an empty viewer (%s)", (query) => {
    expect(parseLink(query, NOW)).toEqual({ variables: [], window: null, reference: NOW, faults: [] });
  });
});

describe("links that cannot be read", () => {
  test.each([
    ["?pv=100%", "a malformed percent sequence"],
    ["?pvConfig=corrupt", "a corrupt configuration"],
    ["?pvConfig=!!!!", "characters outside the alphabet"],
    [`?pvConfig=${SAVED_LINKS.plain.slice(0, 60)}`, "a configuration cut short"],
    [`?pvConfig=${compressToEncodedURIComponent("pv=100%")}`, "a compressed malformed percent sequence"],
    [`?pvConfig=${compressToEncodedURIComponent("nonsense")}`, "a compressed text without PVs and dates"],
  ])("%s opens an empty viewer and is reported (%s)", (query) => {
    expect(parseLink(query, NOW)).toEqual({
      variables: [],
      window: null,
      reference: NOW,
      faults: [{ kind: "unreadable" }],
    });
  });

  test("a cut at any length is reported, also when a part can still be read", () => {
    const names = ["A", "FAKE:Demo-Beam:Current", "FAKE:Toy-Vacuum:Pressure"];
    const written = formatLink(
      addVariables(
        linkedView({ start: START, end: END }, END, NOW),
        names.map((name) => variable(name))
      )
    );
    const start = "?pvConfig=".length + 1;
    const cuts = Array.from({ length: written.length - start }, (_, index) => written.slice(0, start + index));
    const kinds = cuts.map((cut) => parseLink(cut, NOW).faults[0]?.kind);
    expect(new Set(kinds)).toEqual(new Set(["unreadable", "incomplete"]));
    expect(parseLink(written, NOW).faults).toEqual([]);
  });

  test("each date that cannot be read is reported, and the rest opens", () => {
    expect(parseLink("?pv=A&from=yesterday&to=2024-03-10T15:00:00Z&ref=2024-13-45T00:00:00Z", NOW)).toEqual({
      variables: [variable("A")],
      window: { start: START, end: END },
      reference: END,
      faults: [
        { kind: "date", parameter: "from", text: "yesterday" },
        { kind: "date", parameter: "ref", text: "2024-13-45T00:00:00Z" },
      ],
    });
  });
});

test("special characters of a name are written encoded", () => {
  const view = addVariables(linkedView({ start: START, end: END }, REFERENCE, NOW), [
    variable("A?B=C D", { color: NAVY }),
    variable("ÇÃ", { color: GREEN }),
  ]);
  const text = decompressFromEncodedURIComponent(formatLink(view).replace("?pvConfig=", ""));
  expect(text).toBe(`pv=A%3FB%3DC%20D__${NAVY}&pv=%C3%87%C3%83__${GREEN}&${WRITTEN_TIMES}`);
});

describe("names that look like options", () => {
  const NAMES = [
    "A__B",
    "SR__BPM:X",
    "A_",
    "Temp_diff",
    "X_diff:Y",
    "BL_diffractometer:X",
    "optimized_5(A)",
    "SI-01:optimized_x",
    "A__red",
    "A&B",
    "A&pv=B",
    "A=B",
    "A(1)",
    "A)",
    "A%5FB",
    "A%26_diff",
    "%%25_",
    "100%",
    "Hash#1",
    "A__#1",
    "Plus+1",
  ];
  const OPTIONS: Partial<NewVariable>[] = [
    {},
    { difference: true },
    { optimized: true, bins: 400 },
    { optimized: true, bins: 400, difference: true },
  ];
  const cases = NAMES.flatMap((name) => OPTIONS.map((options) => [name, options] as const));

  test.each(cases)("%s with %o returns from its own link", (name, options) => {
    const written = variable(name, { color: NAVY, ...options });
    const link = formatLink(addVariables(openingView(NOW), [written, variable("B", { color: GREEN })]));
    expect(parseLink(link, NOW).variables).toEqual([written, variable("B", { color: GREEN })]);
  });

  test.each([
    [`SR__BPM:X__${NAVY}`, variable("SR__BPM:X", { color: NAVY })],
    [`BL_diffractometer:X__${NAVY}`, variable("BL_diffractometer:X", { color: NAVY })],
    [`SI-01:optimized_x__${NAVY}`, variable("SI-01:optimized_x", { color: NAVY })],
    ["A__undefined", variable("A", { color: "undefined" })],
  ])("a link of an earlier version with %s opens", (value, expected) => {
    const link = `?pvConfig=${compressToEncodedURIComponent(`pv=${value}&${WRITTEN_TIMES}`)}`;
    expect(parseLink(link, NOW).variables).toEqual([expected]);
  });

  test.each([
    ["SR__BPM", variable("SR__BPM")],
    ["SR__BPM:X_diff", variable("SR__BPM:X", { difference: true })],
    ["A__Red", variable("A", { color: "Red" })],
    ["A__rgba(0, 0", variable("A", { color: "rgba(0, 0" })],
  ])("pv=%s, written by hand, opens", (value, expected) => {
    expect(parseLink(`?pv=${value}`, NOW).variables).toEqual([expected]);
  });
});
