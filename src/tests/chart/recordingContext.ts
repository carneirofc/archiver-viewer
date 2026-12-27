import type { TraceContext } from "../../chart/paint";

interface Call {
  readonly name: string;
  readonly parameters: readonly unknown[];
  readonly strokeStyle: unknown;
  readonly fillStyle: unknown;
}

const LETTER_WIDTH = 7;

const textOf = (written: unknown): string => (typeof written === "string" ? written : "");

export function recordingContext() {
  const calls: Call[] = [];
  const settings: Record<string, unknown> = {};
  const context = new Proxy(settings, {
    get(target, key: string) {
      if (key in target) {
        return target[key];
      }
      return (...parameters: unknown[]) => {
        calls.push({ name: key, parameters, strokeStyle: target.strokeStyle, fillStyle: target.fillStyle });
        return key === "measureText" ? { width: textOf(parameters[0]).length * LETTER_WIDTH } : undefined;
      };
    },
  }) as unknown as CanvasRenderingContext2D;
  return {
    context,
    traceContext: context as TraceContext<unknown>,
    calls,
    named: (name: string) => calls.filter((call) => call.name === name),
    texts: () => calls.filter(({ name }) => name === "fillText").map(({ parameters }) => textOf(parameters[0])),
  };
}
