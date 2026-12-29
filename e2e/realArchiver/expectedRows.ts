import { numberIn, type Sample } from "../support/compatibleViewer";
import { displayed } from "../support/time";
import { type ArchivedSample, type Period, timeOf } from "./realArchiver";

const SEVERITIES = ["NO_ALARM", "MINOR", "MAJOR", "INVALID"];
const STATUSES = new Map([
  [0, "NO_ALARM"],
  [3, "HIHI"],
  [4, "HIGH"],
  [17, "UDF"],
]);
const DECIMALS_WITHOUT_PRECISION = 4;

export const stampOf = (time: Date): string => {
  const milliseconds = time.getMilliseconds();
  return `${displayed(time)}${milliseconds === 0 ? "" : `.${String(milliseconds).padStart(3, "0")}`}`;
};

function valueOf({ val }: ArchivedSample, decimals: number): number | string {
  const first = Array.isArray(val) ? val[0] : val;
  return typeof first === "number" ? Number(first.toFixed(decimals)) : numberIn(first);
}

/**
 * The rows of View Data for a reply of the archiver: its samples, and the last value again at the end.
 * The first row is the value in force at the start. The archiver can also send the sample before that one: it compares
 * nanoseconds, so a sample in the first millisecond of the window is after the start for it, and at the start here.
 * Without anything from before the start, the first row is a copy of the first sample. That happens before the PV was
 * archived, and with averages when a sample is in the first second of the window.
 * The archiver can take the end as a whole second and send a sample from after it. The viewer leaves it out.
 * It keeps the newest average, although the archiver stamps it in the middle of its time, which can be after the end.
 */
export function expectedRows(
  reply: ArchivedSample[],
  { start, end }: Period,
  precision = "0",
  { isOptimized = false } = {}
): Sample[] {
  const decimals = Number(precision) || DECIMALS_WITHOUT_PRECISION;
  const inForceAtStart = reply.filter((sample) => timeOf(sample) <= start).length - 1;
  const samples = reply.slice(Math.max(0, inForceAtStart)).filter((sample) => isOptimized || timeOf(sample) <= end);
  const rows = samples.map((sample) => ({
    time: stampOf(timeOf(sample)),
    value: valueOf(sample, decimals),
    severity: SEVERITIES[sample.severity],
    status: STATUSES.get(sample.status) ?? `status ${sample.status}`,
  }));
  if (samples.length === 0) {
    return [];
  }
  const leading = timeOf(samples[0]) > start ? [{ ...rows[0], time: stampOf(start) }] : [];
  const trailing = timeOf(samples[samples.length - 1]) < end ? [{ ...rows[rows.length - 1], time: stampOf(end) }] : [];
  return [...leading, ...rows, ...trailing];
}
