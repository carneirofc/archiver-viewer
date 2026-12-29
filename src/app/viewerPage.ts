import type { Notify } from "./activity";

const MARK = 'meta[name="generator"][content="archiver-viewer-next"]';
const SCRIPT = 'script[type="module"][src]';
const TITLE = "Archiver Viewer";
const DEADLINE = 5000;
const REPEAT_AFTER = 60_000;

const MISSING = "A part of the viewer could not be loaded.";
const OLDER = `${MISSING} This page is probably older than the installed version. Reload it to go on`;
const UNREACHABLE = `${MISSING} The server of the page does not answer. Check the network and try again`;
const OTHER_PAGE = `${MISSING} The server sent another page, such as a login. Reload the page`;
const UNKNOWN = `${MISSING} The reason is not known. Reload the page if this happens again`;

const parse = (html: string): Document => new DOMParser().parseFromString(html, "text/html");
const isViewer = (page: Document): boolean => page.querySelector(MARK) !== null;
const scriptOf = (page: Document): string | null | undefined => page.querySelector(SCRIPT)?.getAttribute("src");

export const isViewerPage = (html: string): boolean => isViewer(parse(html));

export async function explainMissingFile(shown: Document, address: string, fetchPage: typeof fetch): Promise<string> {
  try {
    const reply = await fetchPage(address, { cache: "no-store", signal: AbortSignal.timeout(DEADLINE) });
    if (!reply.ok) {
      return UNREACHABLE;
    }
    const installed = parse(await reply.text());
    if (!isViewer(installed)) {
      return OTHER_PAGE;
    }
    // The name of the script changes with every version.
    return scriptOf(installed) === scriptOf(shown) ? UNKNOWN : OLDER;
  } catch {
    return UNREACHABLE;
  }
}

export function createMissingFileNotice(
  explain: () => Promise<string>,
  notify: Notify,
  now: () => number
): () => Promise<void> {
  let told = "";
  let toldAt = -Infinity;
  let isAsking = false;
  return async () => {
    if (isAsking) {
      return;
    }
    isAsking = true;
    const explanation = await explain();
    isAsking = false;
    if (explanation !== told || now() - toldAt >= REPEAT_AFTER) {
      told = explanation;
      toldAt = now();
      notify("error", TITLE, explanation);
    }
  };
}
