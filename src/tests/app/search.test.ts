import { describe, expect, test, vi } from "vitest";
import { ArchiverError } from "../../archiver/errors";
import type { MetadataReply } from "../../archiver/metadata";
import { createSearch } from "../../app/search";
import { FakeArchiver, settled } from "./fakes";
import { metadataOf } from "../archiver/metadata";

const TEN_MINUTES = 600_000;

function start(names: readonly string[]) {
  const archiver = new FakeArchiver();
  archiver.searchNames = () => Promise.resolve(names);
  const notify = vi.fn();
  const search = createSearch(archiver, notify, () => TEN_MINUTES);
  return { archiver, notify, search, results: () => search.state.get().results };
}

test("names are listed before their details arrive", async () => {
  const app = start(["A", "B"]);
  const replies = new Map<string, (reply: MetadataReply) => void>();
  app.archiver.metadata = (name) => new Promise((resolve) => replies.set(name, resolve));
  const running = app.search.run("*");
  await settled();
  expect(app.search.state.get().status).toBe("open");
  expect(app.results().map(({ name, details }) => [name, details.kind])).toEqual([
    ["A", "loading"],
    ["B", "loading"],
  ]);
  app.search.choose("A", "isSelected", true);
  replies.get("A")?.(metadataOf("A", { computedEventRate: 10 }));
  replies.get("B")?.(metadataOf("B"));
  await running;
  await settled();
  expect(app.results().map(({ details, optimized }) => [details.kind, optimized])).toEqual([
    ["plottable", true],
    ["plottable", false],
  ]);
  expect(app.search.take()).toEqual([{ name: "A", optimized: true, difference: false }]);
  expect(app.search.state.get().status).toBe("closed");
});

test("variables that cannot be plotted are listed but not selected", async () => {
  const app = start(["PAUSED", "EMPTY", "WAVEFORM", "GOOD"]);
  app.archiver.answerMetadata = (name) => {
    const answers: Record<string, MetadataReply> = {
      PAUSED: metadataOf(name, { paused: true }),
      EMPTY: { kind: "empty" },
      WAVEFORM: metadataOf(name, { scalar: false }),
    };
    return answers[name] ?? metadataOf(name);
  };
  await app.search.run("*");
  await settled();
  app.search.selectAll(true);
  app.search.choose("PAUSED", "isSelected", true);
  expect(app.results().map(({ details }) => details.kind)).toEqual([
    "unavailable",
    "unavailable",
    "unavailable",
    "plottable",
  ]);
  expect(app.search.take().map(({ name }) => name)).toEqual(["GOOD"]);
});

describe("options", () => {
  test("choosing an option selects the variable and is not changed by its details", async () => {
    const app = start(["A"]);
    let answer: (reply: MetadataReply) => void = () => undefined;
    app.archiver.metadata = () => new Promise((resolve) => (answer = resolve));
    const running = app.search.run("*");
    await settled();
    app.search.choose("A", "optimized", true);
    app.search.choose("A", "difference", true);
    answer(metadataOf("A"));
    await running;
    await settled();
    expect(app.search.take()).toEqual([{ name: "A", optimized: true, difference: true }]);
  });
});

describe("several searches", () => {
  test("only the last one is shown", async () => {
    const app = start([]);
    const answers: ((names: readonly string[]) => void)[] = [];
    app.archiver.searchNames = () => new Promise((resolve) => answers.push(resolve));
    const first = app.search.run("first");
    const second = app.search.run("second");
    answers[1](["SECOND"]);
    answers[0](["FIRST"]);
    await Promise.all([first, second]);
    expect(app.results().map(({ name }) => name)).toEqual(["SECOND"]);
    expect(app.notify).not.toHaveBeenCalled();
  });

  test("closing drops what is still to arrive", async () => {
    const app = start(["A"]);
    const running = app.search.run("*");
    app.search.close();
    await running;
    expect(app.search.state.get()).toMatchObject({ text: "", status: "closed", results: [] });
  });
});

test("a failed search is reported and opens no list", async () => {
  const app = start([]);
  app.archiver.searchNames = () => Promise.reject(new ArchiverError("status", "/search"));
  await app.search.run("FAKE");
  expect(app.search.state.get().status).toBe("closed");
  expect(app.notify).toHaveBeenCalledWith(
    "error",
    "Query PV",
    expect.stringContaining("Failed to search PVs using FAKE")
  );
});

test("a long list asks for few details at a time", async () => {
  const names = Array.from({ length: 500 }, (_, index) => `PV-${index}`);
  const app = start(names);
  let running = 0;
  let most = 0;
  app.archiver.metadata = async (name) => {
    most = Math.max(most, ++running);
    await Promise.resolve();
    running--;
    return metadataOf(name);
  };
  await app.search.run("*");
  await settled();
  expect(most).toBeLessThanOrEqual(24);
  expect(app.results().every(({ details }) => details.kind === "plottable")).toBe(true);
});

test.each([
  [499, false],
  [500, true],
])("of %i names it is known whether the archiver may have more", async (count, mayHaveMore) => {
  const app = start(Array.from({ length: count }, (_, index) => `PV${index}`));
  await app.search.run("*");
  expect(app.search.state.get().mayHaveMore).toBe(mayHaveMore);
});
