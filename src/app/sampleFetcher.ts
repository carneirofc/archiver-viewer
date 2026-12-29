import { NO_SAMPLES, type Samples } from "../core/samples";
import type { TimeWindow } from "../core/timeWindow";
import { extendHeld, type HeldSamples, replaceHeld, withDifference, withoutDifference } from "../domain/heldSamples";
import { type LoadCause, type LoadPlan, planLoad, type Source } from "../domain/loadPlan";
import type { Variable } from "../domain/variable";
import type { View } from "../domain/view";
import type { Clock } from "./clock";
import type { Limits } from "./replyHistory";
import type { PatientArchiver } from "./requestQueue";

const REFERENCE_MARGIN = 100;
const RAW: Source = { optimized: false, bins: 0 };
const LOAD_LIMITS: Limits = { overdueAfter: 20_000, patience: 120_000 };
const UPDATE_LIMITS: Limits = { overdueAfter: 10_000, patience: 60_000 };
const LIMITS: Readonly<Record<LoadCause, Limits>> = { move: LOAD_LIMITS, reload: LOAD_LIMITS, follow: UPDATE_LIMITS };

export class NoSeriesError extends Error {}

interface FetchReason {
  readonly cause: LoadCause;
  readonly signal: AbortSignal;
}

export interface SampleFetcher {
  fetchWindow(
    variable: Variable,
    window: TimeWindow,
    held: HeldSamples | null,
    reason: FetchReason
  ): Promise<HeldSamples>;
  fetchDifference(
    variable: Variable,
    view: Pick<View, "window" | "reference">,
    held: HeldSamples,
    reason: FetchReason
  ): Promise<HeldSamples>;
}

async function nullWithoutSeries<Result>(request: Promise<Result>): Promise<Result | null> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof NoSeriesError) {
      return null;
    }
    throw error;
  }
}

export function createSampleFetcher(archiver: PatientArchiver, clock: Clock): SampleFetcher {
  const request = async (
    name: string,
    window: TimeWindow,
    source: Source,
    { cause, signal }: FetchReason,
    onReply?: (replyTime: number) => void
  ): Promise<Samples> => {
    const samples = await archiver.samples({ name, window, source }, signal, LIMITS[cause], onReply);
    if (samples === null || (source.optimized && samples.length === 0)) {
      throw new NoSeriesError(`The archiver has no samples of ${name}`);
    }
    return samples;
  };

  const extend = async (
    name: string,
    held: HeldSamples,
    plan: Extract<LoadPlan, { kind: "extend" }>,
    reason: FetchReason
  ): Promise<HeldSamples | null> => {
    const { earlier, later } = plan;
    const requestedAt = clock.now();
    const [before, after] = await Promise.all([
      earlier === null ? NO_SAMPLES : nullWithoutSeries(request(name, earlier, held.source, reason)),
      later === null ? NO_SAMPLES : request(name, later, held.source, reason),
    ]);
    return before === null ? null : extendHeld(held, plan, { before, after, requestedAt });
  };

  const fetchFrom = async (
    source: Source,
    name: string,
    window: TimeWindow,
    held: HeldSamples | null,
    reason: FetchReason
  ): Promise<HeldSamples> => {
    const plan = planLoad(held, window, source, reason.cause);
    if (held !== null && plan.kind === "keep") {
      return held;
    }
    const extended = held !== null && plan.kind === "extend" ? await extend(name, held, plan, reason) : null;
    if (extended !== null) {
      return extended;
    }
    const requestedAt = clock.now();
    let replyTime = 0;
    const samples = await request(name, window, source, reason, (time) => {
      replyTime = time;
    });
    return replaceHeld(held, { window, source, samples, requestedAt, replyTime });
  };

  return {
    async fetchWindow({ name, optimized, bins }, window, held, reason) {
      try {
        return await fetchFrom({ optimized, bins }, name, window, held, reason);
      } catch (error) {
        const hasNoAverages = error instanceof NoSeriesError && optimized && reason.cause !== "follow";
        if (!hasNoAverages) {
          throw error;
        }
        return fetchFrom({ optimized: false, bins }, name, window, held, reason);
      }
    },
    async fetchDifference({ name, difference }, { window, reference }, held, { cause, signal }) {
      if (!difference) {
        return withoutDifference(held);
      }
      if (reference >= window.start && reference <= window.end) {
        return withDifference(held, reference, held.samples);
      }
      const around = { start: reference - REFERENCE_MARGIN, end: reference + REFERENCE_MARGIN };
      const samples = await archiver.samples({ name, window: around, source: RAW }, signal, LIMITS[cause]);
      return withDifference(held, reference, samples ?? NO_SAMPLES);
    },
  };
}
