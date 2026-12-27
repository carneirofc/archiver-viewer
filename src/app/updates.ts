import type { EpochMs } from "../core/timeWindow";
import { formatRecent } from "../domain/timestamp";
import type { Series } from "./state";

export const isBehind = ({ updates }: Series): boolean => updates === "late" || updates === "failed";

export const needsRetry = (series: Series): boolean => series.status === "failed" || isBehind(series);

export function describeUpdates(series: Series, now: EpochMs): string {
  const { updates, held } = series;
  if (updates === "loading") {
    return "Loading";
  }
  if (!isBehind(series)) {
    return "";
  }
  return held === null ? "Not updated" : `Not updated since ${formatRecent(held.coverage.end, now)}`;
}
