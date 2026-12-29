import { type Loss, makeSamples, type Samples, type SpecialValue } from "../../core/samples";

export type Row = readonly [time: number, value: number | SpecialValue, severity?: number, status?: number];

/** The same samples, with a loss before some of them. */
export const withLosses = (
  samples: Samples,
  ...losses: readonly (readonly [index: number, loss: Loss])[]
): Samples => ({
  ...samples,
  losses: new Map(losses),
});

export const lostAt = (from: number): Loss => ({ from, isRecorded: true });
export const LOST_UNKNOWN: Loss = { from: null, isRecorded: false };

export function samplesOf(...rows: readonly Row[]): Samples {
  const specials = new Map<number, SpecialValue>();
  rows.forEach(([, value], index) => {
    if (typeof value !== "number") {
      specials.set(index, value);
    }
  });
  return makeSamples({
    times: Float64Array.from(rows, ([time]) => time),
    values: Float64Array.from(rows, ([, value]) => (typeof value === "number" ? value : NaN)),
    severities: Int32Array.from(rows, ([, , severity = 0]) => severity),
    statuses: Int32Array.from(rows, ([, , , status = 0]) => status),
    specials,
  });
}
