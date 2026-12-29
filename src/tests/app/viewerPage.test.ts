// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { createMissingFileNotice, explainMissingFile, isViewerPage } from "../../app/viewerPage";

const pageWith = (script: string): string =>
  `<!doctype html><meta name="generator" content="archiver-viewer-next"><script type="module" src="${script}"></script>`;
const shown = new DOMParser().parseFromString(pageWith("./assets/index-old.js"), "text/html");
const explain = (reply: () => Response) => explainMissingFile(shown, "/viewer/", () => Promise.resolve().then(reply));

test("only the page of the viewer is recognised", () => {
  expect(isViewerPage(pageWith("a.js"))).toBe(true);
  expect(isViewerPage("<!doctype html><title>Log in to archiver-viewer-next</title>")).toBe(false);
  expect(isViewerPage("")).toBe(false);
});

test.each<readonly [reason: string, reply: () => Response, explanation: RegExp]>([
  ["a new version is installed", () => new Response(pageWith("./assets/index-new.js")), /probably older .* Reload it/],
  ["the same version is installed", () => new Response(pageWith("./assets/index-old.js")), /The reason is not known/],
  ["a login is needed", () => new Response("<title>Log in</title>"), /another page, such as a login/],
  ["the server has an error", () => new Response("", { status: 502 }), /does not answer\. Check the network/],
  [
    "the network is down",
    () => {
      throw new TypeError("Failed to fetch");
    },
    /does not answer\. Check the network/,
  ],
])("a missing file is explained when %s", async (_reason, reply, explanation) => {
  expect(await explain(reply)).toMatch(explanation);
});

test("the installed page is asked for without the kept copy", async () => {
  const fetchPage = vi.fn(() => Promise.resolve(new Response("")));
  await explainMissingFile(shown, "/viewer/", fetchPage);
  expect(fetchPage).toHaveBeenCalledWith("/viewer/", expect.objectContaining({ cache: "no-store" }));
});

describe("the notice", () => {
  let now = 0;
  let explanation = "";
  const notify = vi.fn();
  const report = createMissingFileNotice(
    () => Promise.resolve(explanation),
    notify,
    () => now
  );

  beforeEach(() => {
    now += 3_600_000;
    explanation = "Reload the page";
    notify.mockClear();
  });

  test("several files that are missing at once give one alert", async () => {
    await Promise.all([report(), report(), report()]);
    await report();
    expect(notify.mock.calls).toEqual([["error", "Archiver Viewer", "Reload the page"]]);
  });

  test("another reason is told at once, and the same one after a minute", async () => {
    await report();
    explanation = "Check the network";
    await report();
    now += 60_000;
    await report();
    expect(notify.mock.calls.map(([, , message]) => message as string)).toEqual([
      "Reload the page",
      "Check the network",
      "Check the network",
    ]);
  });
});
