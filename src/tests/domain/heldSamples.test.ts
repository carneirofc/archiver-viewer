import { describe, expect, test } from "vitest";
import { gapBefore, makeSamples, type Samples } from "../../core/samples";
import {
  endOfRows,
  extendHeld,
  type HeldSamples,
  replaceHeld,
  withDifference,
  withoutDistantSamples,
} from "../../domain/heldSamples";
import { samplesOf, withLosses } from "../core/columns";

const HOUR = 3_600_000;
const LONG_AFTER = 1000 * HOUR;
const RAW = { optimized: false, bins: 800 };
const AVERAGES = { optimized: true, bins: 800 };

const at = (...times: number[]): Samples => samplesOf(...times.map((time) => [time, time] as const));
const timesOf = ({ samples }: HeldSamples): number[] => [...samples.times];
const hold = (samples: Samples, start: number, end: number, source = RAW): HeldSamples =>
  replaceHeld(null, { window: { start, end }, source, samples, requestedAt: LONG_AFTER });

describe("a reply for a whole window", () => {
  test("covers the window from the sample before it", () => {
    expect(hold(at(90, 150), 100, 200).coverage).toEqual({ start: 90, end: 200 });
    expect(hold(at(120), 100, 200).coverage).toEqual({ start: 100, end: 200 });
  });

  test("covers only the window when it has averages", () => {
    expect(hold(at(90, 150), 100, 200, AVERAGES).coverage).toEqual({ start: 100, end: 200 });
  });

  test("does not cover the time after the request", () => {
    const reply = { window: { start: 100, end: 200 }, source: RAW, samples: at(110), requestedAt: 160 };
    expect(replaceHeld(null, reply).coverage).toEqual({ start: 100, end: 160 });
  });

  test("keeps the samples that are known when it is empty", () => {
    const window = { start: 150, end: 300 };
    const empty = { window, source: RAW, samples: at(), requestedAt: LONG_AFTER };
    expect(timesOf(replaceHeld(hold(at(100, 140, 180), 100, 200), empty))).toEqual([140, 180]);
    expect(timesOf(replaceHeld(hold(at(100, 120), 100, 140), empty))).toEqual([]);
    expect(timesOf(replaceHeld(hold(at(100, 180), 100, 200, AVERAGES), empty))).toEqual([]);
  });

  test("forgets the difference", () => {
    const held = withDifference(hold(at(100), 100, 200), 100, at(100));
    const reply = { window: { start: 100, end: 200 }, source: RAW, samples: at(100), requestedAt: LONG_AFTER };
    expect(replaceHeld(held, reply)).toMatchObject({ reference: null, offset: 0 });
  });
});

describe("the end of the listed samples", () => {
  const MINUTE = 60_000;
  const window = { start: 0, end: 10 * MINUTE };
  const tenAverages = (...minutes: number[]) => at(...minutes.map((minute) => minute * MINUTE));
  const averages = { optimized: true, bins: 10 };

  test("is the newest average, whose middle can be after the end of the window", () => {
    const held = hold(tenAverages(8.9, 9.9, 10.4), window.start, window.end, averages);
    expect(endOfRows(held, window)).toBe(10.4 * MINUTE);
    expect(endOfRows(held, { start: 5000, end: window.end + 5000 })).toBe(10.4 * MINUTE);
    expect(endOfRows(hold(tenAverages(8.5, 9.5), window.start, window.end, averages), window)).toBe(window.end);
  });

  test("is not an average of a time that begins after the end", () => {
    const reply = { window: { start: 0, end: 60 * MINUTE }, source: averages, samples: tenAverages(3, 9, 15, 21) };
    const held = replaceHeld(null, { ...reply, requestedAt: 10 * MINUTE });
    expect(endOfRows(held, reply.window)).toBe(10 * MINUTE);
  });

  test("is the average of now when the window goes on into the future", () => {
    const reply = { window: { start: 0, end: 60 * MINUTE }, source: averages, samples: tenAverages(3, 9, 15, 21) };
    const held = replaceHeld(null, { ...reply, requestedAt: 13 * MINUTE });
    expect(endOfRows(held, reply.window)).toBe(15 * MINUTE);
  });

  test("is the end of the window or of the answers for raw samples", () => {
    const held = hold(tenAverages(9, 9.9, 10.1), 0, 12 * MINUTE);
    expect(endOfRows(held, window)).toBe(window.end);
    expect(endOfRows(held, { start: 0, end: 20 * MINUTE })).toBe(12 * MINUTE);
  });
});

describe("the newest average", () => {
  const SECOND = 1000;
  const averages = { optimized: true, bins: 10 };
  const drawn = (samples: Samples, end: number, { start = end - 60 * SECOND, requestedAt = LONG_AFTER } = {}) => {
    const held = replaceHeld(null, { window: { start, end }, source: averages, samples, requestedAt });
    return held.drawn === null ? null : [...held.drawn.times];
  };
  const seconds = (...times: number[]) => at(...times.map((time) => time * SECOND));

  test("is drawn at the end when its middle is later, and the samples keep their times", () => {
    const samples = seconds(111, 117, 123);
    expect(drawn(samples, 122 * SECOND)).toEqual([111_000, 117_000, 122_000]);
    expect([...samples.times]).toEqual([111_000, 117_000, 123_000]);
  });

  test("moves on with the end until its middle, and stays there", () => {
    const ends = [120, 121.5, 122.9].map((end) => drawn(seconds(117, 123), end * SECOND)?.at(-1));
    expect(ends).toEqual([120_000, 121_500, 122_900]);
    expect(drawn(seconds(117, 123), 123 * SECOND)).toBeNull();
  });

  test("is drawn at the time of the request when the window goes on, without the ones that follow", () => {
    const window = { start: 60 * SECOND, requestedAt: 121 * SECOND };
    expect(drawn(seconds(111, 117, 123, 129), 120 * SECOND + window.start / 60, window)).toEqual([
      111_000, 117_000, 121_000,
    ]);
  });

  test("is not drawn before its time has begun", () => {
    expect(drawn(seconds(117, 123), 119.9 * SECOND)).toBeNull();
  });

  test("can have a width of an odd number of seconds, or of one", () => {
    expect(drawn(seconds(115.5, 118.5), 118 * SECOND, { start: 88 * SECOND })).toEqual([115_500, 118_000]);
    expect(drawn(seconds(117.5, 118.5), 118.2 * SECOND, { start: 114 * SECOND })).toEqual([117_500, 118_200]);
  });

  test.each([
    ["not in the middle of a bin", seconds(117, 122.4)],
    ["not one bin after the one before it", seconds(118.2, 123)],
  ])("is not mistaken for a raw sample %s", (_description, samples) => {
    expect(drawn(samples, 122 * SECOND)).toBeNull();
  });

  test("goes on without the averages that the archiver repeated in a gap, which stay in the list", () => {
    const loss = { from: 105 * SECOND, isRecorded: false };
    const samples = withLosses(seconds(93, 99, 105, 111, 117), [4, loss]);
    const held = replaceHeld(null, {
      window: { start: 60 * SECOND, end: 120 * SECOND },
      source: averages,
      samples,
      requestedAt: LONG_AFTER,
    });
    expect([...(held.drawn?.times ?? [])]).toEqual([93_000, 99_000, 117_000]);
    expect(held.drawn && gapBefore(held.drawn, 2)).toEqual({ start: 105_000, end: 117_000, isRecorded: false });
    expect(held.endsWithAverage).toBe(false);
    expect(timesOf(held)).toHaveLength(5);
  });

  test("does not exist among raw samples", () => {
    expect(hold(seconds(117, 123), 62 * SECOND, 122 * SECOND).drawn).toBeNull();
  });

  test("stays drawn at the end when distant samples are forgotten", () => {
    const window = { start: 62 * SECOND, end: 122 * SECOND };
    const samples = seconds(...Array.from({ length: 12 }, (_, index) => 57 + index * 6));
    const held = replaceHeld(null, { window, source: averages, samples, requestedAt: LONG_AFTER });
    const kept = withoutDistantSamples(held, { start: 110 * SECOND, end: 122 * SECOND }, "follow", 1);
    expect(kept.samples.length).toBeLessThan(held.samples.length);
    expect([...(kept.drawn?.times ?? [])].slice(-2)).toEqual([117_000, 122_000]);
  });
});

describe("a reply for the missing parts", () => {
  const held = hold(at(100, 150, 200), 100, 200);

  test("is joined on both sides", () => {
    const parts = { earlier: { start: 50, end: 100 }, later: { start: 150, end: 300 } };
    const extended = extendHeld(
      held,
      { kind: "extend", ...parts },
      { before: at(60, 100), after: at(150, 210, 250), requestedAt: LONG_AFTER }
    );
    expect(extended.coverage).toEqual({ start: 50, end: 300 });
    expect(timesOf(extended)).toEqual([60, 100, 150, 210, 250]);
  });

  test("leaves the end as it is when only earlier samples were missing", () => {
    const plan = { kind: "extend", earlier: { start: 50, end: 100 }, later: null } as const;
    const extended = extendHeld(held, plan, { before: at(60), after: at(), requestedAt: LONG_AFTER });
    expect(extended).toMatchObject({ coverage: { start: 50, end: 200 }, mayGrowFrom: held.mayGrowFrom });
  });

  test("does not cover the time after the request", () => {
    const plan = { kind: "extend", earlier: null, later: { start: 150, end: 300 } } as const;
    const extended = extendHeld(held, plan, { before: at(), after: at(210), requestedAt: 260 });
    expect(extended.coverage).toEqual({ start: 100, end: 260 });
  });

  test("leaves older samples open to a reload until they are asked for again", () => {
    const requestedAt = 100 * HOUR;
    const recent = { ...held, wasRecentFrom: 99 * HOUR, coverage: { start: 100, end: 99.8 * HOUR } };
    const extendFrom = (start: number): number => {
      const plan = { kind: "extend", earlier: null, later: { start, end: 102 * HOUR } } as const;
      const after = at(101 * HOUR);
      return extendHeld(recent, plan, { before: at(), after, requestedAt: requestedAt + 2 * HOUR }).wasRecentFrom;
    };
    expect(extendFrom(99.5 * HOUR)).toBe(99 * HOUR);
    expect(extendFrom(99 * HOUR)).toBe(101 * HOUR);
  });
});

test("the difference is taken from the closest sample, and unknown without one", () => {
  const held = hold(at(100), 100, 200);
  expect(withDifference(held, 160, at(100, 150))).toMatchObject({ reference: 160, offset: 150 });
  expect(withDifference(held, 160, at())).toMatchObject({ reference: 160, offset: null });
});

test("the description of the newest reply is kept", () => {
  const described = (unit: string, ...times: number[]) => ({ ...at(...times), description: { unit, precision: 1 } });
  const held = hold(described("mA", 100, 150), 100, 200);
  expect(held.description?.unit).toBe("mA");
  const plan = { kind: "extend", earlier: { start: 50, end: 100 }, later: { start: 150, end: 300 } } as const;
  const extendWith = (before: Samples, after: Samples) =>
    extendHeld(held, plan, { before, after, requestedAt: LONG_AFTER }).description?.unit;
  expect(extendWith(described("A", 60), described("kA", 250))).toBe("kA");
  expect(extendWith(at(60), at(250))).toBe("mA");
  const again = { window: { start: 0, end: 50 }, source: RAW, samples: at(40), requestedAt: LONG_AFTER };
  expect(replaceHeld(held, again).description?.unit).toBe("mA");
});

describe("samples far from the window", () => {
  const window = { start: 500, end: 600 };
  const held = hold(at(100, 350, 450, 550, 650, 900), 100, 1000);

  test("are forgotten while the window follows the present", () => {
    const kept = withoutDistantSamples(held, window, "follow", 1);
    expect(kept.coverage).toEqual({ start: 400, end: 700 });
    expect(timesOf(kept)).toEqual([350, 450, 550, 650]);
    expect(kept.mayGrowFrom).toBeLessThanOrEqual(700);
    expect(kept.wasRecentFrom).toBeLessThanOrEqual(700);
  });

  test("are kept otherwise, and while they cover at most three windows", () => {
    expect(withoutDistantSamples(held, window, "move", 1)).toBe(held);
    expect(withoutDistantSamples(held, { start: 500, end: 800 }, "follow", 1)).toBe(held);
  });

  test.each([
    [500_000, { start: 0, end: 1_000_000 }],
    [500_001, { start: 400, end: 700 }],
  ])("of %i held samples in all, the window and as much around it keep %o", (count, coverage) => {
    const columns = { severities: new Int32Array(count), statuses: new Int32Array(count), specials: new Map() };
    const times = Float64Array.from({ length: count }, (_, index) => index);
    const many = hold(makeSamples({ times, values: times, ...columns }), 0, 1_000_000);
    expect(withoutDistantSamples(many, window, "move", 1).coverage).toEqual(coverage);
  });

  test("many variables share the room for held samples", () => {
    const count = 100_000;
    const columns = { severities: new Int32Array(count), statuses: new Int32Array(count), specials: new Map() };
    const times = Float64Array.from({ length: count }, (_, index) => index);
    const large = hold(makeSamples({ times, values: times, ...columns }), 0, 1_000_000);
    expect(withoutDistantSamples(large, window, "move", 100)).toBe(large);
    expect(withoutDistantSamples(large, window, "move", 101).coverage).toEqual({ start: 400, end: 700 });
  });
});
