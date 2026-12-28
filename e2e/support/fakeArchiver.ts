import type { BrowserContext, Route } from "@playwright/test";
import { ProcessVariable, PROCESS_VARIABLES } from "./processVariables";

export const ARCHIVER_HOST = "ais-eng-srv-ca.cnpem.br";

const MAX_RAW_SAMPLES = 2000;
const TYPES_WITHOUT_HOST_NAME = new Set(["DBR_SCALAR_ENUM", "DBR_SCALAR_STRING"]);

interface Reply {
  status: number;
  body: unknown;
}

export interface DataRequest {
  pv: string;
  from: string;
  to: string;
}

const notFound: Reply = { status: 404, body: { status: "PV not found" } };
const serverError: Reply = { status: 500, body: { status: "Internal error" } };

const globToRegExp = (glob: string): RegExp =>
  new RegExp(
    `^${glob
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\?/g, ".")}$`
  );

const sampleAt = (variable: ProcessVariable, seconds: number) => ({
  secs: seconds,
  nanos: 0,
  val: variable.valueAt(seconds),
  severity: variable.severityAt?.(seconds) ?? 0,
  status: 0,
});

const firstElement = (value: number | number[]): number => (Array.isArray(value) ? value[0] : value);

function rawSamples(variable: ProcessVariable, from: number, to: number) {
  const step = Math.max(
    variable.sampleEvery,
    Math.ceil((to - from) / MAX_RAW_SAMPLES / variable.sampleEvery) * variable.sampleEvery
  );
  const samples = [];
  for (let seconds = Math.floor(from / step) * step; seconds <= to; seconds += step) {
    samples.push(sampleAt(variable, seconds));
  }
  return samples;
}

function optimisedSamples(variable: ProcessVariable, from: number, to: number, bins: number) {
  const binWidth = Math.max(1, Math.floor((to - from) / bins));
  const samples = [];
  for (let seconds = Math.ceil(from / binWidth) * binWidth; seconds <= to; seconds += binWidth) {
    const mean = firstElement(variable.valueAt(seconds));
    samples.push({ ...sampleAt(variable, seconds), val: [mean, 0.5, mean - 1, mean + 1, binWidth] });
  }
  return samples;
}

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

  private enqueue(route: Route): Promise<void> {
    const url = new URL(route.request().url());
    this.requests.push(url);
    if (this.silent.has(url.searchParams.get("pv") ?? "")) {
      return Promise.resolve();
    }
    this.unanswered++;
    this.queue = this.queue.then(async () => {
      await this.gate;
      const { status, body } = this.reply(url);
      await this.deliver(route, {
        status,
        headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" },
        body: JSON.stringify(body),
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

  private reply(url: URL): Reply {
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

  private matchingNames(glob: string): Reply {
    const pattern = globToRegExp(glob);
    return { status: 200, body: [...this.variables.keys()].filter((name) => pattern.test(name)) };
  }

  private metadata(name: string, appliance: ProcessVariable["appliance"]): Reply {
    const variable = this.variables.get(name);
    if (!variable || variable.appliance !== appliance) {
      return notFound;
    }
    return {
      status: 200,
      body: {
        pvName: variable.name,
        DBRType: variable.type,
        elementCount: variable.scalar ? "1" : "4",
        PREC: variable.precision.toFixed(1),
        EGU: variable.unit,
        scalar: String(variable.scalar),
        paused: String(variable.paused),
        applianceIdentity: `${appliance}-appliance`,
        computedEventRate: String(variable.eventRate),
        ...(!TYPES_WITHOUT_HOST_NAME.has(variable.type) && { hostName: variable.hostName }),
        samplingMethod: "MONITOR",
        samplingPeriod: String(variable.samplingPeriod),
      },
    };
  }

  private data(parameters: URLSearchParams): Reply {
    const requested = parameters.get("pv") ?? "";
    const optimised = /^optimized_(-?\d+)\((.*)\)$/.exec(requested);
    const variable = this.variables.get(optimised ? optimised[2] : requested);
    const from = new Date(parameters.get("from") ?? "").getTime() / 1000;
    const to = new Date(parameters.get("to") ?? "").getTime() / 1000;

    if (!variable || variable.data === "empty") {
      return { status: 200, body: [] };
    }
    if (variable.data === "server-error") {
      return serverError;
    }
    const withoutSamples = optimised && variable.data === "no-optimised-data";
    const samples = optimised
      ? optimisedSamples(variable, from, to, Number(optimised[1]))
      : rawSamples(variable, from, to);
    return {
      status: 200,
      body: [
        {
          meta: { name: variable.name, PREC: variable.precision.toFixed(1) },
          data: withoutSamples ? [] : samples,
        },
      ],
    };
  }
}
