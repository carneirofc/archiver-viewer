import type { EpochMs } from "../core/timeWindow";
import { UNIT_MILLISECONDS } from "./periods";

const STAMP = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?$/;
const CENTURY = 2000;
const DAY = UNIT_MILLISECONDS.day;

const pad = (part: number, width = 2): string => String(part).padStart(width, "0");

export function formatClock(time: EpochMs): string {
  const date = new Date(time);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

const formatPreciseClock = (time: EpochMs): string =>
  `${formatClock(time)}.${pad(new Date(time).getMilliseconds(), 3)}`;

function formatDay(time: EpochMs): string {
  const date = new Date(time);
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
}

const formatDate = (time: EpochMs): string => `${formatDay(time)}/${new Date(time).getFullYear()}`;

export const formatDayStamp = (time: EpochMs): string => `${formatDay(time)} ${formatClock(time)}`;

export const formatStamp = (time: EpochMs): string => `${formatDate(time)} ${formatClock(time)}`;

export const formatClockOrDate = (time: EpochMs, now: EpochMs): string =>
  formatDate(time) === formatDate(now) ? formatClock(time) : formatDate(time);

export function formatRecent(time: EpochMs, now: EpochMs): string {
  if (formatDate(time) === formatDate(now)) {
    return formatClock(time);
  }
  return now - time < DAY ? formatStamp(time) : formatDate(time);
}

export const formatPreciseStamp = (time: EpochMs): string => `${formatDate(time)} ${formatPreciseClock(time)}`;

export function parseStamp(text: string): EpochMs | null {
  const parts = STAMP.exec(text.trim());
  if (parts === null) {
    return null;
  }
  const [day, month, writtenYear, hours, minutes, seconds] = parts.slice(1).map((part) => Number(part ?? 0));
  const year = writtenYear < 100 ? CENTURY + writtenYear : writtenYear;
  const date = new Date(year, month - 1, day, hours, minutes, seconds);
  const isReal = date.getMonth() === month - 1 && date.getDate() === day && hours < 24 && minutes < 60 && seconds < 60;
  return isReal ? date.getTime() : null;
}
