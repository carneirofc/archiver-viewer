import { expect, type Page, type Request } from "@playwright/test";

const VALUES = /"val": (\[[^\]"]*\]|[^",[]+)/g;
const BARE_WORDS = /-?Infinity|NaN/g;

type Element = number | string;

export interface ArchivedSample {
  secs: number;
  nanos: number;
  val: Element | Element[];
  severity: number;
  status: number;
  /** What the archiver adds to a sample, such as the loss of the connection before it. */
  fields?: Record<string, string>;
}

export interface Period {
  start: Date;
  end: Date;
}

export type Metadata = Record<string, string | undefined>;

export const timeOf = ({ secs, nanos }: ArchivedSample): Date => new Date(secs * 1000 + Math.trunc(nanos / 1e6));

/** The archiver does not escape the unit in the head of a reply. */
const withoutHead = (text: string): string => text.replace(/"meta": \{.*\},$/m, '"meta": {},');

const withQuotedWords = (text: string): string =>
  text.replace(VALUES, (value) => value.replace(BARE_WORDS, (word) => `"${word}"`));

/** Asks the archiver without the viewer, and knows when the requests of the viewer are answered. */
export class RealArchiver {
  readonly address = `http://127.0.0.1:${process.env.E2E_ARCHIVER_PORT || 23171}`;
  private readonly unanswered = new Set<Request>();
  private requestCount = 0;

  watch(page: Page): void {
    page.on("request", (request) => {
      if (request.url().startsWith(this.address)) {
        this.requestCount++;
        this.unanswered.add(request);
      }
    });
    page.on("requestfinished", (request) => this.unanswered.delete(request));
    page.on("requestfailed", (request) => this.unanswered.delete(request));
  }

  async idle(quietMilliseconds = 250): Promise<void> {
    let seen = -1;
    while (this.unanswered.size > 0 || seen !== this.requestCount) {
      seen = this.requestCount;
      await new Promise((resolve) => setTimeout(resolve, quietMilliseconds));
    }
  }

  async matchingNames(glob: string): Promise<string[]> {
    return JSON.parse(await this.textOf("bpl/getMatchingPVs", { pv: glob, limit: "500" })) as string[];
  }

  async metadata(pv: string): Promise<Metadata> {
    return JSON.parse(await this.textOf("bpl/getMetadata", { pv })) as Metadata;
  }

  async samples(pv: string, { start, end }: Period): Promise<ArchivedSample[]> {
    const text = await this.textOf("data/getData.json", { pv, from: start.toJSON(), to: end.toJSON() });
    const [series] = JSON.parse(withQuotedWords(withoutHead(text))) as { data: ArchivedSample[] }[];
    return series === undefined ? [] : series.data;
  }

  /** Pauses a PV until the task ends. The archiver has no details of it meanwhile. */
  async whilePaused(pv: string, task: () => Promise<void>): Promise<void> {
    const hasDetails = async () => (await this.textOf("bpl/getMetadata", { pv })).trim() !== "";
    await this.manage("pauseArchivingPV", pv);
    try {
      await expect.poll(hasDetails, `details of ${pv} while it is paused`).toBe(false);
      await task();
    } finally {
      await this.manage("resumeArchivingPV", pv);
      await expect.poll(hasDetails, { message: `details of ${pv} once it goes on`, timeout: 30_000 }).toBe(true);
    }
  }

  async statusOf(path: string, parameters: Record<string, string>): Promise<number> {
    return (await this.ask(path, parameters)).status;
  }

  private async manage(action: string, pv: string): Promise<void> {
    const query = new URLSearchParams({ pv }).toString();
    const response = await fetch(`${this.address}/mgmt/bpl/${action}?${query}`, {
      signal: AbortSignal.timeout(30_000),
    });
    const { status } = (await response.json()) as { status?: string };
    expect(status, `${action} of ${pv}`).toBe("ok");
  }

  private ask(path: string, parameters: Record<string, string>): Promise<Response> {
    const query = new URLSearchParams(parameters).toString();
    return fetch(`${this.address}/retrieval/${path}?${query}`, { signal: AbortSignal.timeout(10_000) });
  }

  private async textOf(path: string, parameters: Record<string, string>): Promise<string> {
    const response = await this.ask(path, parameters);
    if (!response.ok) {
      throw new Error(`The archiver answered ${path} of ${parameters.pv} with status ${response.status}`);
    }
    return response.text();
  }
}
