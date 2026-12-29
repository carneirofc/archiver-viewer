import type { BrowserContext, Route } from "@playwright/test";
import { optimisedSamples, rawSamples } from "./archivedSamples";
import { ProcessVariable, PROCESS_VARIABLES } from "./processVariables";

export const ARCHIVER_HOST = "ais-eng-srv-ca.cnpem.br";

const TYPES_WITHOUT_LIMITS = new Set(["DBR_SCALAR_ENUM", "DBR_SCALAR_STRING"]);

interface Reply {
  status: number;
  contentType: string;
  body: string;
}

export interface DataRequest {
  pv: string;
  from: string;
  to: string;
}

const json = (body: unknown): Reply => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

const errorPage = (status: number, reason: string): Reply => ({
  status,
  contentType: "text/html;charset=utf-8",
  body: `<!doctype html><html lang="en"><body><h1>HTTP Status ${status} – ${reason}</h1></body></html>`,
});

const notFound = errorPage(404, "Not Found");
const serverError = errorPage(500, "Internal Server Error");

const globToRegExp = (glob: string): RegExp =>
  new RegExp(
    `^${glob
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\?/g, ".")}$`
  );

export class FakeArchiver {
  readonly requests: URL[] = [];
  readonly variables = new Map(PROCESS_VARIABLES.map((variable) => [variable.name, variable]));
  readonly silent = new Set<string>();
  searchIsBroken = false;
  private queue: Promise<void> = Promise.resolve();
  private unanswered = 0;
  private gate: Promise<void> = Promise.resolve();
  private openGate: () => void = () => undefined;

  async install(context: BrowserContext): Promise<void> {
    await context.route(
      (url) => url.hostname === ARCHIVER_HOST,
      (route) => this.enqueue(route)
    );
  }

  holdReplies(): void {
    this.gate = new Promise((resolve) => {
      this.openGate = resolve;
    });
  }

  releaseReplies(): void {
    this.openGate();
  }

  forgetRequests(): void {
    this.requests.length = 0;
  }

  async idle(quietMilliseconds = 250): Promise<void> {
    let seen = -1;
    while (this.unanswered > 0 || seen !== this.requests.length) {
      seen = this.requests.length;
      await new Promise((resolve) => setTimeout(resolve, quietMilliseconds));
    }
  }

  dataRequests(): DataRequest[] {
    return this.requests
      .filter(({ pathname }) => pathname === "/retrieval/data/getData.json")
      .map(({ searchParams }) => ({
        pv: searchParams.get("pv") ?? "",
        from: searchParams.get("from") ?? "",
        to: searchParams.get("to") ?? "",
      }));
  }

  metadataRequests(): string[] {
    return this.requests
      .filter(({ pathname }) => pathname.endsWith("/retrieval/bpl/getMetadata"))
      .map(({ pathname, searchParams }) => {
        const appliance = pathname.startsWith("/archiver-beamlines/") ? "beamlines" : "main";
        return `${appliance} ${searchParams.get("pv")}`;
      });
  }

  searchRequests(): string[] {
    return this.requests
      .filter(({ pathname }) => pathname === "/retrieval/bpl/getMatchingPVs")
      .map(({ search }) => search);
  }

  answer(url: URL): Reply {
    switch (url.pathname) {
      case "/retrieval/bpl/getMatchingPVs":
        return this.searchIsBroken ? serverError : this.matchingNames(url.searchParams.get("pv") ?? "");
      case "/retrieval/bpl/getMetadata":
        return this.metadata(url.searchParams.get("pv") ?? "", "main");
      case "/archiver-beamlines/retrieval/bpl/getMetadata":
        return this.metadata(url.searchParams.get("pv") ?? "", "beamlines");
      case "/retrieval/data/getData.json":
        return this.data(url.searchParams);
      default:
        throw new Error(`The fake archiver does not implement ${url}`);
    }
  }

  private enqueue(route: Route): Promise<void> {
    const url = new URL(route.request().url());
    this.requests.push(url);
    if (this.silent.has(url.searchParams.get("pv") ?? "")) {
      return Promise.resolve();
    }
    this.unanswered++;
    this.queue = this.queue.then(async () => {
      await this.gate;
      const { status, contentType, body } = this.answer(url);
      await this.deliver(route, {
        status,
        headers: { "Access-Control-Allow-Origin": "*", "Content-Type": contentType },
        body,
      }).catch((error: Error) => {
        if (!/closed|disposed|test ended/i.test(error.message)) {
          throw error;
        }
      });
      this.unanswered--;
    });
    return this.queue;
  }

  private async deliver(route: Route, reply: Parameters<Route["fulfill"]>[0]): Promise<void> {
    await route.fulfill(reply);
    const response = await route.request().response();
    await response?.finished();
  }

  private matchingNames(glob: string): Reply {
    const pattern = globToRegExp(glob);
    return json([...this.variables.keys()].filter((name) => pattern.test(name)));
  }

  private metadata(name: string, appliance: ProcessVariable["appliance"]): Reply {
    const variable = this.variables.get(name);
    if (!variable || variable.appliance !== appliance) {
      return notFound;
    }
    if (variable.paused) {
      return { ...json(null), body: "" };
    }
    const { type, unit, hostName } = variable;
    const precision = variable.precision.toFixed(1);
    return json({
      pvName: variable.name,
      DBRType: type,
      scalar: String(variable.scalar),
      elementCount: variable.scalar ? "1" : "4",
      precision,
      PREC: precision,
      ...(!TYPES_WITHOUT_LIMITS.has(type) && { units: unit, EGU: unit, hostName }),
      paused: "false",
      applianceIdentity: `${appliance}-appliance`,
      computedEventRate: String(variable.eventRate),
      samplingMethod: "MONITOR",
      samplingPeriod: String(variable.samplingPeriod),
    });
  }

  private data(parameters: URLSearchParams): Reply {
    const requested = parameters.get("pv") ?? "";
    const optimised = /^optimized_(-?\d+)\((.*)\)$/.exec(requested);
    const variable = this.variables.get(optimised ? optimised[2] : requested);
    const from = new Date(parameters.get("from") ?? "").getTime() / 1000;
    const to = new Date(parameters.get("to") ?? "").getTime() / 1000;

    if (!variable) {
      return notFound;
    }
    if (variable.data === "server-error") {
      return serverError;
    }
    if (variable.data === "empty" || (optimised && variable.data === "no-optimised-data")) {
      return json([]);
    }
    const { name, unit, precision } = variable;
    return json([
      {
        meta: { name, ...(unit !== "" && { EGU: unit }), PREC: String(precision) },
        data: optimised ? optimisedSamples(variable, from, to, Number(optimised[1])) : rawSamples(variable, from, to),
      },
    ]);
  }
}
