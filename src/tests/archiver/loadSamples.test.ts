import { afterEach, expect, test, vi } from "vitest";
import { ArchiverError } from "../../archiver/errors";
import { loadSamples } from "../../archiver/loadSamples";

const REPLY = '[{"meta":{},"data":[{"secs":1,"nanos":0,"val":5,"severity":0,"status":0}]}]';
const load = (reply: Response) => loadSamples("/data", new AbortController().signal, () => Promise.resolve(reply));

function cutReply(): Response {
  const start = new TextEncoder().encode(REPLY.slice(0, 20));
  let isStarted = false;
  return new Response(
    new ReadableStream({
      pull(controller) {
        if (isStarted) {
          controller.error(new TypeError("network error"));
        } else {
          isStarted = true;
          controller.enqueue(start);
        }
      },
    })
  );
}

afterEach(() => void vi.restoreAllMocks());

test("a complete reply is read", async () => {
  expect((await load(new Response(REPLY)))?.values[0]).toBe(5);
});

test.each<readonly [browser: string, read: () => string]>([
  ["gives an empty text, as Chromium does", () => ""],
  [
    "refuses to make a text",
    () => {
      throw new RangeError("Invalid string length");
    },
  ],
])("a reply is too large when it arrives completely and the browser %s", async (_browser, read) => {
  vi.spyOn(Response.prototype, "text").mockImplementation(async function (this: Response) {
    await this.arrayBuffer();
    return read();
  });
  await expect(load(new Response(REPLY))).rejects.toMatchObject({ failure: "tooLarge" });
});

test("a reply is too large when the browser stops reading it after more than a text can hold", async () => {
  const part = new Uint8Array(64 * 1024 * 1024);
  const endless = new ReadableStream({ pull: (controller) => controller.enqueue(part) });
  vi.spyOn(Response.prototype, "text").mockImplementation(async function (this: Response) {
    const reader = this.body?.getReader();
    for (let count = 0; count < 9; count++) {
      await reader?.read();
    }
    throw new TypeError("Failed to fetch");
  });
  await expect(load(new Response(endless))).rejects.toMatchObject({ failure: "tooLarge" });
});

test.each<readonly [reply: string, answer: () => Response, failure: string]>([
  ["that is cut off", cutReply, "interrupted"],
  ["without a text", () => new Response(""), "malformed"],
  ["without a body", () => new Response(null), "malformed"],
  ["with half a text", () => new Response(REPLY.slice(0, 20)), "malformed"],
])("a reply %s is not called too large", async (_reply, answer, failure) => {
  await expect(load(answer())).rejects.toMatchObject({ failure });
});

test("an error of the server has its status", async () => {
  await expect(load(new Response("", { status: 502 }))).rejects.toMatchObject({ failure: "status", status: 502 });
});

test("the error of a reply that is too large says what to do", () => {
  expect(new ArchiverError("tooLarge", "/data").message).toBe(
    'The reply of the archiver is too large for this browser. Turn on "Optimize?" or choose a shorter period'
  );
});
