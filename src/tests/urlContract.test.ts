import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from "lz-string";
import Browser from "../utility/Browser";
import { ConfigParameters, Settings, SettingsPVs } from "../utility/Browser/interface";
import { FIXED_NOW } from "./support/fixtures";

const CURRENT = "FAKE:Demo-Beam:Current";
const NAVY = "rgba(0, 0, 128, 1.0)";
const GREEN = "rgba(60, 180, 75, 1.0)";
const START = new Date("2024-03-10T14:00:00.000Z");
const END = new Date("2024-03-10T15:00:00.000Z");
const REF = new Date("2024-03-10T14:30:00.000Z");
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

const PLAIN_CURRENT = { pvname: CURRENT, optimize: false, diff: false, bins: -1, color: null as string };
const SAVED_CURRENT = { ...PLAIN_CURRENT, color: NAVY };
const SAVED_TIMES = { from: START, to: END, ref: REF };

function parseLink(search: string): ConfigParameters {
  window.history.replaceState({}, "", `/${search}`);
  return Browser.getConfigFromUrl();
}

function parseCompressed(text: string): ConfigParameters {
  return parseLink(`?pvConfig=${compressToEncodedURIComponent(text)}`);
}

function writtenText(): string {
  return decompressFromEncodedURIComponent(window.location.search.replace("?pvConfig=", ""));
}

function settings(pvs: Partial<SettingsPVs>[], times: Partial<Settings> = {}): Settings {
  return {
    start: START,
    end: END,
    ref: REF,
    ...times,
    pvs: pvs.map((pv) => ({ label: CURRENT, bins: 800, optimized: false, diff: false, color: NAVY, ...pv })),
  };
}

function writeAndRead(pvs: Partial<SettingsPVs>[]): ConfigParameters {
  Browser.updateAddress(settings(pvs));
  return Browser.getConfigFromUrl();
}

beforeEach(() => {
  jest.useFakeTimers({ now: FIXED_NOW });
});

afterEach(() => {
  jest.useRealTimers();
});

describe("reading a plain link", () => {
  it("reads the PV, the interval and the reference time", () => {
    expect(
      parseLink(`?pv=${CURRENT}&from=2024-03-10T14:00:00.000Z&to=2024-03-10T15:00:00.000Z&ref=2024-03-10T14:30:00.000Z`)
    ).toEqual({ pvs: [PLAIN_CURRENT], ...SAVED_TIMES });
  });

  it("reads percent-encoded names and dates as the same link", () => {
    expect(parseLink(`?pv=${encodeURIComponent(CURRENT)}&${WRITTEN_TIMES}`)).toEqual({
      pvs: [PLAIN_CURRENT],
      ...SAVED_TIMES,
    });
  });

  it("accepts a query whose separators are themselves percent-encoded", () => {
    expect(parseLink("?pv%3DA%26pv%3DB").pvs.map(({ pvname }) => pvname)).toEqual(["A", "B"]);
  });

  it("keeps several PVs in link order, duplicates included", () => {
    expect(parseLink("?pv=B&pv=A&from=2024-03-10T14:00:00.000Z&pv=B").pvs.map(({ pvname }) => pvname)).toEqual([
      "B",
      "A",
      "B",
    ]);
  });

  it("uses the last value when a date is repeated", () => {
    expect(parseLink("?from=2024-03-10T10:00:00.000Z&from=2024-03-10T14:00:00.000Z").from).toEqual(START);
  });

  it("reads a date without a timezone as local time", () => {
    expect(parseLink("?from=2024-03-10T11:00:00").from).toEqual(START);
  });

  it("reads a date with an encoded offset and rejects one whose plus sign is replaced by a space", () => {
    expect(parseLink("?from=2024-03-10T16:00:00%2B02:00").from).toEqual(START);
    expect(parseLink("?from=2024-03-10T16:00:00+02:00").from).toEqual(START);
    expect(parseLink("?from=2024-03-10T16:00:00%2002:00").from).toBeNull();
  });

  it("keeps a plus sign in a PV name", () => {
    expect(parseLink("?pv=A+B").pvs[0].pvname).toBe("A+B");
  });
});

describe("reading PV options", () => {
  it.each([
    ["A", { pvname: "A", optimize: false, diff: false, bins: -1, color: null }],
    ["optimized_800(A)", { pvname: "A", optimize: true, diff: false, bins: 800, color: null }],
    ["optimized_12.5(A)", { pvname: "A", optimize: true, diff: false, bins: 12.5, color: null }],
    ["optimized_(A)", { pvname: "A", optimize: true, diff: false, bins: NaN, color: null }],
    ["A_diff", { pvname: "A", optimize: false, diff: true, bins: -1, color: null }],
    ["optimized_800(A)_diff", { pvname: "A", optimize: true, diff: true, bins: 800, color: null }],
    ["A__red", { pvname: "A", optimize: false, diff: false, bins: -1, color: "red" }],
    ["A__", { pvname: "A", optimize: false, diff: false, bins: -1, color: "" }],
    ["A__undefined", { pvname: "A", optimize: false, diff: false, bins: -1, color: "undefined" }],
    ["A__%23ff0000", { pvname: "A", optimize: false, diff: false, bins: -1, color: "#ff0000" }],
    ["A_diff__red", { pvname: "A", optimize: false, diff: true, bins: -1, color: "red" }],
    ["optimized_800(A)__red", { pvname: "A", optimize: true, diff: false, bins: 800, color: "red" }],
    ["optimized_800(A)_diff__red", { pvname: "A", optimize: true, diff: true, bins: 800, color: "red" }],
    [
      "optimized_800(A)_diff__rgba(0, 0, 128, 1.0)",
      { pvname: "A", optimize: true, diff: true, bins: 800, color: NAVY },
    ],
  ])("reads pv=%s", (value, expected) => {
    expect(parseLink(`?pv=${value}`).pvs).toEqual([expected]);
  });
});

describe("reading a compressed link saved by a user", () => {
  it.each([
    ["one PV", SAVED_LINKS.plain, [SAVED_CURRENT]],
    ["an optimised PV", SAVED_LINKS.optimized, [{ ...SAVED_CURRENT, optimize: true, bins: 800 }]],
    ["a differentiated PV", SAVED_LINKS.diff, [{ ...SAVED_CURRENT, diff: true }]],
    [
      "an optimised and differentiated PV",
      SAVED_LINKS.optimizedDiff,
      [{ ...SAVED_CURRENT, optimize: true, diff: true, bins: 800 }],
    ],
    [
      "two PVs",
      SAVED_LINKS.twoPVs,
      [
        { pvname: "A", optimize: false, diff: false, bins: -1, color: NAVY },
        { pvname: "B", optimize: true, diff: true, bins: 400, color: GREEN },
      ],
    ],
  ])("still opens %s", (_description, compressed, pvs) => {
    expect(parseLink(`?pvConfig=${compressed}`)).toEqual({ pvs, ...SAVED_TIMES });
  });

  it.each([
    ["left as it is", "+"],
    ["percent-encoded", "%2B"],
    ["turned into a space", "%20"],
  ])("opens a link whose compressed text has its plus sign %s", (_description, plus) => {
    expect(SAVED_LINKS.plain).toContain("+");
    expect(parseLink(`?pvConfig=${SAVED_LINKS.plain.replace(/\+/g, plus)}`).pvs).toEqual([SAVED_CURRENT]);
  });

  it("ignores plain parameters placed beside pvConfig", () => {
    expect(parseLink(`?pv=IGNORED&pvConfig=${SAVED_LINKS.plain}&from=2020-01-01T00:00:00Z`)).toEqual({
      pvs: [SAVED_CURRENT],
      ...SAVED_TIMES,
    });
  });
});

describe("reading links with missing or broken content", () => {
  const EMPTY = { pvs: [] as string[], from: null as Date, to: null as Date, ref: null as Date };

  it("finds nothing in an address without parameters", () => {
    expect(parseLink("")).toEqual(EMPTY);
  });

  it("ignores unknown parameters and keeps the known ones", () => {
    expect(parseLink("?theme=dark&pv=A&PV=B&flag").pvs.map(({ pvname }) => pvname)).toEqual(["A"]);
  });

  it.each([
    ["is empty", ""],
    ["is random text", "corrupt"],
    ["is made of repeated characters", "xxxxxxxx"],
    ["has characters outside the alphabet", "!!!!"],
    ["was cut short", SAVED_LINKS.plain.slice(0, 60)],
  ])("finds nothing when pvConfig %s", (_description, compressed) => {
    expect(parseLink(`?pvConfig=${compressed}`)).toEqual(EMPTY);
  });

  it("treats an invalid date as missing", () => {
    const { from, to } = parseLink("?from=yesterday&to=2024-13-45T00:00:00Z");
    expect({ from, to }).toEqual({ from: null, to: null });
  });

  it("treats a date without a value as missing", () => {
    expect(parseLink("?from=&to").from).toBeNull();
    expect(parseLink("?from=&to").to).toBeNull();
  });

  it("reads pv= as a PV with an empty name", () => {
    expect(parseLink("?pv=").pvs).toEqual([{ ...PLAIN_CURRENT, pvname: "" }]);
  });

  it("throws when pv has no equals sign", () => {
    expect(() => parseLink("?pv")).toThrow(TypeError);
  });

  it("throws when the link has a malformed percent sequence", () => {
    expect(() => parseLink("?pv=100%")).toThrow("URI malformed");
    expect(() => parseCompressed("pv=100%")).toThrow("URI malformed");
  });
});

describe("choosing the reference time when the link has none", () => {
  const PAST = "2024-03-10T14:00:00.000Z";
  const LATER_PAST = "2024-03-10T14:45:00.000Z";
  const FUTURE = "2024-03-11T00:00:00.000Z";
  const LATER_FUTURE = "2024-03-12T00:00:00.000Z";

  it.each([
    ["the end of an interval in the past", PAST, LATER_PAST, LATER_PAST],
    ["now when the interval contains now", PAST, FUTURE, FIXED_NOW.toJSON()],
    ["now when the interval ends now", PAST, FIXED_NOW.toJSON(), FIXED_NOW.toJSON()],
    ["the start of an interval in the future", FUTURE, LATER_FUTURE, FUTURE],
    ["the earlier date of an inverted interval in the past", LATER_PAST, PAST, PAST],
    ["the earlier date of an inverted interval in the future", LATER_FUTURE, FUTURE, FUTURE],
  ])("uses %s", (_description, from, to, expected) => {
    expect(parseLink(`?from=${from}&to=${to}`).ref).toEqual(new Date(expected));
  });

  it("uses a lone end date in the past and now for one in the future", () => {
    expect(parseLink(`?to=${PAST}`).ref).toEqual(new Date(PAST));
    expect(parseLink(`?to=${FUTURE}`).ref).toEqual(FIXED_NOW);
  });

  it("leaves the reference empty when there is no end date", () => {
    expect(parseLink("?pv=A").ref).toBeNull();
    expect(parseLink(`?from=${PAST}`).ref).toBeNull();
    expect(parseLink(`?from=${FUTURE}`).ref).toBeNull();
  });

  it("applies the same rule when the reference is invalid", () => {
    expect(parseLink(`?from=${PAST}&to=${LATER_PAST}&ref=never`).ref).toEqual(new Date(LATER_PAST));
  });

  it("keeps a reference that is outside the interval", () => {
    expect(parseLink(`?from=${PAST}&to=${LATER_PAST}&ref=2020-01-01T00:00:00.000Z`).ref).toEqual(
      new Date("2020-01-01T00:00:00.000Z")
    );
  });
});

describe("writing the address", () => {
  it.each([
    ["no PV", [], ""],
    ["a plain PV without its bins", [{}], `pv=FAKE%3ADemo-Beam%3ACurrent__${NAVY}&`],
    ["an optimised PV", [{ optimized: true }], `pv=optimized_800(FAKE%3ADemo-Beam%3ACurrent)__${NAVY}&`],
    ["a differentiated PV", [{ diff: true }], `pv=FAKE%3ADemo-Beam%3ACurrent_diff__${NAVY}&`],
    [
      "an optimised and differentiated PV",
      [{ optimized: true, diff: true, bins: 400 }],
      `pv=optimized_400(FAKE%3ADemo-Beam%3ACurrent)_diff__${NAVY}&`,
    ],
    ["a PV without a colour", [{ label: "A", color: undefined }], "pv=A__undefined&"],
    [
      "several PVs in order",
      [
        { label: "B", color: GREEN },
        { label: "A", diff: true },
      ],
      `pv=B__${GREEN}&pv=A_diff__${NAVY}&`,
    ],
  ])("writes %s", (_description, pvs: Partial<SettingsPVs>[], expected) => {
    Browser.updateAddress(settings(pvs));
    expect(writtenText()).toBe(`${expected}${WRITTEN_TIMES}`);
  });

  it("leaves a trailing separator when there is no reference time", () => {
    Browser.updateAddress(settings([], { ref: null }));
    expect(writtenText()).toBe("from=2024-03-10T14%3A00%3A00.000Z&to=2024-03-10T15%3A00%3A00.000Z&");
  });

  it.each([
    ["plain", [{}], SAVED_LINKS.plain],
    ["optimised", [{ optimized: true }], SAVED_LINKS.optimized],
    ["differentiated", [{ diff: true }], SAVED_LINKS.diff],
    ["optimised and differentiated", [{ optimized: true, diff: true }], SAVED_LINKS.optimizedDiff],
  ])("compresses a %s PV to the same text as released links", (_description, pvs, expected) => {
    Browser.updateAddress(settings(pvs));
    expect(window.location.search).toBe(`?pvConfig=${expected}`);
  });

  it("keeps the path, drops the fragment and other parameters, and adds one history entry", () => {
    window.history.replaceState({}, "", "/archiver-viewer/?pv=A&other=1#section");
    const entries = window.history.length;
    Browser.updateAddress(settings([{}]));
    const address = `/archiver-viewer/?pvConfig=${SAVED_LINKS.plain}`;
    expect(window.location.href).toBe(`${window.location.origin}${address}`);
    expect(window.history.state).toEqual({ path: address });
    expect(window.history.length).toBe(entries + 1);
  });
});

describe("reading back a written address", () => {
  it.each([
    ["plain", {}, SAVED_CURRENT],
    ["optimised", { optimized: true, bins: 400 }, { ...SAVED_CURRENT, optimize: true, bins: 400 }],
    ["differentiated", { diff: true }, { ...SAVED_CURRENT, diff: true }],
    [
      "optimised and differentiated",
      { optimized: true, diff: true },
      { ...SAVED_CURRENT, optimize: true, diff: true, bins: 800 },
    ],
    ["hexadecimal colour", { color: "#a1b2c3" }, { ...SAVED_CURRENT, color: "#a1b2c3" }],
    ["accented", { label: "Pressão[1]<2>;x" }, { ...SAVED_CURRENT, pvname: "Pressão[1]<2>;x" }],
  ])("restores a %s PV", (_description, written, expected) => {
    expect(writeAndRead([written])).toEqual({ pvs: [expected], ...SAVED_TIMES });
  });

  it("keeps a percent sign in a name", () => {
    expect(writeAndRead([{ label: "A%41" }]).pvs[0].pvname).toBe("A%41");
  });

  it("keeps milliseconds", () => {
    const start = new Date("2024-03-10T14:00:00.123Z");
    Browser.updateAddress(settings([], { start }));
    expect(Browser.getConfigFromUrl().from).toEqual(start);
  });
});

describe("known bug (issue 17): PV names that look like link syntax are not restored", () => {
  it.each([
    ["LAB_diffuser:Temp", { pvname: "LAB", diff: true, color: NAVY }],
    ["LAB__Temp", { pvname: "LAB", color: "Temp" }],
    ["LAB:optimized_Temp", { pvname: "LAB:optimized_Tem", optimize: true, bins: NaN }],
    ["A=B", { pvname: "A", color: null }],
    ["A&B", { pvname: "A", color: null }],
  ])("changes %s", (label, expected) => {
    expect(writeAndRead([{ label }]).pvs).toEqual([{ ...SAVED_CURRENT, ...expected }]);
  });

  it("cuts an optimised name at its first closing parenthesis", () => {
    expect(writeAndRead([{ label: "A(1):B", optimized: true }]).pvs).toEqual([
      { pvname: "A(1", optimize: true, diff: false, bins: 800, color: NAVY },
    ]);
  });

  it("turns on differentiation for an optimised name that contains _diff", () => {
    expect(writeAndRead([{ label: "LAB_diffuser", optimized: true }]).pvs).toEqual([
      { pvname: "LAB_diffuser", optimize: true, diff: true, bins: 800, color: NAVY },
    ]);
  });
});

describe("cookies", () => {
  it("writes the value with its expiry date and a strict same-site policy", () => {
    const write = jest.spyOn(document, "cookie", "set");
    Browser.setCookie("singleTip", "false", 1);
    expect(write.mock.calls).toEqual([["singleTip=false; expires=Mon, 11 Mar 2024 15:00:00 GMT; SameSite=Strict"]]);
  });

  it("finds a cookie by its exact name among others", () => {
    jest.spyOn(document, "cookie", "get").mockReturnValue("notsingleTip=1; singleTipOld=2;  singleTip=a=b; z=3");
    expect(Browser.getCookie("singleTip")).toBe("a=b");
    expect(Browser.getCookie("z")).toBe("3");
  });

  it("returns an empty text for a missing cookie", () => {
    expect(Browser.getCookie("singleTip")).toBe("");
  });
});
