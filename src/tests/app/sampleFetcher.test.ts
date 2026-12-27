import { expect, test, vi } from "vitest";
import { createSampleFetcher, NoSeriesError } from "../../app/sampleFetcher";
import type { SampleRequest } from "../../archiver/addresses";
import type { LoadCause } from "../../domain/loadPlan";
import type { Variable } from "../../domain/variable";
import { samplesOf } from "../core/columns";
import { everyMinute, FakeArchiver, FakeClock, MINUTE, NOW } from "./fakes";

const LONG_AGO = NOW - 6000 * MINUTE;
const HOUR_LONG_AGO = { start: LONG_AGO, end: LONG_AGO + 60 * MINUTE };
const RAW: Variable = {
  name: "FAKE:A",
  optimized: false,
  bins: 800,
  difference: false,
  visible: true,
  color: "#123456",
};
const AVERAGED: Variable = { ...RAW, optimized: true };

const because = (cause: LoadCause) => ({ cause, signal: new AbortController().signal });
const isAveraged = ({ source }: SampleRequest): boolean => source.optimized;

function openFetcher() {
  const archiver = new FakeArchiver();
  return { archiver, fetcher: createSampleFetcher(archiver, new FakeClock(NOW)) };
}

test("only what is not held is requested", async () => {
  const { archiver, fetcher } = openFetcher();
  const held = await fetcher.fetchWindow(RAW, HOUR_LONG_AGO, null, because("move"));
  expect(archiver.takeRequests()).toEqual(["FAKE:A -6000..-5940"]);
  expect(await fetcher.fetchWindow(RAW, HOUR_LONG_AGO, held, because("move"))).toBe(held);
  expect(archiver.takeRequests()).toEqual([]);
  const wider = { start: LONG_AGO - 10 * MINUTE, end: HOUR_LONG_AGO.end + 10 * MINUTE };
  const extended = await fetcher.fetchWindow(RAW, wider, held, because("move"));
  expect(archiver.takeRequests()).toEqual(["FAKE:A -6010..-6000", "FAKE:A -5940..-5930"]);
  expect(extended.coverage).toEqual(wider);
  expect(extended.samples.length).toBe(81);
});

test("the whole window is requested when the archiver has nothing earlier", async () => {
  const { archiver, fetcher } = openFetcher();
  const held = await fetcher.fetchWindow(RAW, HOUR_LONG_AGO, null, because("move"));
  archiver.takeRequests();
  archiver.answerSamples = (request) => (request.window.end === LONG_AGO ? null : everyMinute(request));
  const wider = { start: LONG_AGO - 10 * MINUTE, end: HOUR_LONG_AGO.end };
  await fetcher.fetchWindow(RAW, wider, held, because("move"));
  expect(archiver.takeRequests()).toEqual(["FAKE:A -6010..-6000", "FAKE:A -6010..-5940"]);
});

test.each([null, samplesOf()])("raw samples replace averages that the archiver does not have", async (noAverages) => {
  const { archiver, fetcher } = openFetcher();
  archiver.answerSamples = (request) => (isAveraged(request) ? noAverages : everyMinute(request));
  const held = await fetcher.fetchWindow(AVERAGED, HOUR_LONG_AGO, null, because("reload"));
  expect(held.source.optimized).toBe(false);
  expect(archiver.takeRequests()).toEqual(["800 bins of FAKE:A -6000..-5940", "FAKE:A -6000..-5940"]);
});

test("but not while following, nor after another failure", async () => {
  const { archiver, fetcher } = openFetcher();
  archiver.answerSamples = () => null;
  await expect(fetcher.fetchWindow(AVERAGED, HOUR_LONG_AGO, null, because("follow"))).rejects.toThrow(NoSeriesError);
  archiver.answerSamples = () => Promise.reject(new Error("offline"));
  await expect(fetcher.fetchWindow(AVERAGED, HOUR_LONG_AGO, null, because("move"))).rejects.toThrow("offline");
  expect(archiver.takeRequests()).toHaveLength(2);
});

test("the sample at Diff Time is requested only when it is outside the window", async () => {
  const { archiver, fetcher } = openFetcher();
  const different: Variable = { ...RAW, difference: true };
  const held = await fetcher.fetchWindow(different, HOUR_LONG_AGO, null, because("move"));
  archiver.takeRequests();
  const differenceAt = (reference: number, variable = different) =>
    fetcher.fetchDifference(variable, { window: HOUR_LONG_AGO, reference }, held, because("move"));
  expect(await differenceAt(LONG_AGO + 5 * MINUTE)).toMatchObject({ reference: LONG_AGO + 5 * MINUTE, offset: 5 });
  expect(await differenceAt(LONG_AGO, RAW)).toMatchObject({ reference: null, offset: 0 });
  expect(archiver.takeRequests()).toEqual([]);
  archiver.answerSamples = () => samplesOf([NOW, 7]);
  expect(await differenceAt(NOW)).toMatchObject({ reference: NOW, offset: 7 });
  archiver.answerSamples = () => null;
  expect(await differenceAt(NOW)).toMatchObject({ reference: NOW, offset: null });
  expect(archiver.requests).toHaveLength(2);
});

test("an update is given up sooner than a load", async () => {
  const { archiver, fetcher } = openFetcher();
  const asked = vi.spyOn(archiver, "samples");
  await fetcher.fetchWindow(RAW, HOUR_LONG_AGO, null, because("move"));
  await fetcher.fetchWindow(RAW, HOUR_LONG_AGO, null, because("follow"));
  const limits = asked.mock.calls.map((call: unknown[]) => call[2]);
  expect(limits).toEqual([
    { overdueAfter: 20_000, patience: 120_000 },
    { overdueAfter: 10_000, patience: 60_000 },
  ]);
});
