import type { EpochMs } from "../core/timeWindow";
import { formatClock, formatStamp, isSameDay } from "../domain/timestamp";
import type { Series } from "./state";

export const isBehind = ({ updates }: Series): boolean => updates === "late" || updates === "failed";

const since = (time: EpochMs, now: EpochMs): string =>
  isSameDay(time, now) ? formatClock(time) : formatStamp(time).split(" ")[0];

export function describeUpdates(series: Series, now: EpochMs): string {
  const { updates, held } = series;
  if (updates === "loading") {
    return "Loading";
  }
  if (!isBehind(series)) {
    return "";
  }
  return held === null ? "Not updated" : `Not updated since ${since(held.coverage.end, now)}`;
}
