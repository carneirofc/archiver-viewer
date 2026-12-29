import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { read } from "xlsx";
import type { ExportReply, ExportRequest } from "../../export/protocol";
import { metadataOf } from "../archiver/metadata";
import { makeSamples } from "../../core/samples";
import { samplesOf } from "../core/columns";

const LONGEST_CELL = 32_767;
const window = { start: 0, end: 1000 };
let scope: EventTarget;
let replies: ExportReply[];

beforeEach(async () => {
  replies = [];
  scope = Object.assign(new EventTarget(), { postMessage: (reply: ExportReply) => replies.push(reply) });
  vi.stubGlobal("self", scope);
  vi.resetModules();
  await import("../../export/export.worker");
});

afterEach(() => vi.unstubAllGlobals());

function requestOf(name: string, value: number | string = 5): ExportRequest {
  const reply = metadataOf(name);
  const variables =
    reply.kind === "found"
      ? [{ name, metadata: reply.metadata, samples: samplesOf([1, value]), offset: 0, answeredUntil: window.end }]
      : [];
  return { variables, window };
}

const send = (data: ExportRequest): boolean => scope.dispatchEvent(new MessageEvent("message", { data }));

test("the workbook is sent back", () => {
  send(requestOf("FAKE:A"));
  const [reply] = replies;
  const names = reply.kind === "built" ? read(reply.workbook).SheetNames : [];
  expect(names).toEqual(["FAKE_A", "Sheet Info"]);
});

test("a text that is too long for a cell does not stop the export", () => {
  send(requestOf("FAKE:A", "A".repeat(LONGEST_CELL + 1)));
  expect(replies).toEqual([expect.objectContaining({ kind: "built", cut: ["FAKE:A"] })]);
});

test("a workbook that cannot be built is reported", () => {
  const { variables, ...rest } = requestOf("FAKE:A");
  const count = 1_048_576;
  const columns = { severities: new Int32Array(count), statuses: new Int32Array(count), specials: new Map() };
  const times = Float64Array.from({ length: count }, (_, index) => index / count);
  const samples = makeSamples({ times, values: times, ...columns });
  send({ ...rest, variables: variables.map((variable) => ({ ...variable, samples })) });
  expect(replies).toEqual([{ kind: "failed", message: expect.stringContaining("Choose a shorter period") as string }]);
});
