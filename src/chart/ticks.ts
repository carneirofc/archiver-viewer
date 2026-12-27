import type { EpochMs, TimeWindow } from "../core/timeWindow";
import { UNIT_MILLISECONDS } from "../domain/periods";
import { formatTick } from "../domain/format";
import type { Scale } from "./scale";

const ROOM_PER_VALUE_TICK = 40;
const FEWEST_VALUE_TICKS = 2;
const LOG_TICKS_FROM_RATIO = 4;
const MOST_DECIMALS = 9;
const ROOM_PER_TIME_TICK = 96;
const { second: SECOND, minute: MINUTE, day: DAY } = UNIT_MILLISECONDS;
const CLOCK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200].map(
  (seconds) => seconds * SECOND
);
const DAY_STEPS = [1, 2, 7, 14];
const MONTH_STEPS = [1, 2, 3, 6];

export interface ValueTick {
  readonly value: number;
  readonly text: string;
}

export interface TimeTick {
  readonly time: EpochMs;
  readonly text: string;
  readonly strong: boolean;
}

function roundStep(rough: number): number {
  const power = 10 ** Math.floor(Math.log10(rough));
  const share = rough / power;
  const rounded = [1, 2, 5].find((candidate) => share <= candidate) ?? 10;
  return rounded * power;
}

function linearTicks({ low, high }: Scale, room: number, precision: number): ValueTick[] {
  let step = roundStep((high - low) / room);
  if ((high - low) / step < 3) {
    step = roundStep(step / 2.5);
  }
  if (!(step > 0 && step < Infinity)) {
    return [];
  }
  const decimals = Math.max(0, Math.min(MOST_DECIMALS, -Math.floor(Math.log10(step) + 1e-9)));
  const isExponential = (value: number): boolean => formatTick(value, precision).includes("e");
  const textOf = (value: number): string => {
    if (value === 0 && isExponential(step)) {
      return "0";
    }
    return isExponential(value) || decimals <= precision ? formatTick(value, precision) : value.toFixed(decimals);
  };
  const ticks: ValueTick[] = [];
  const first = Math.ceil(low / step);
  const mostTicks = Math.floor((high - low) / step) + 1;
  for (let index = 0; index < mostTicks; index++) {
    const value = (first + index) * step;
    if (value > high || value === ticks.at(-1)?.value) {
      continue;
    }
    ticks.push({ value, text: textOf(value) });
  }
  return ticks;
}

function logarithmicTicks({ low, high }: Scale, room: number, precision: number): ValueTick[] {
  const first = Math.floor(Math.log10(low));
  const last = Math.ceil(Math.log10(high));
  const factors = (last - first) * 3 <= room * 2.5 ? [1, 2, 5] : [1];
  const every = Math.max(1, Math.ceil((last - first) / room));
  const ticks: ValueTick[] = [];
  for (let decade = first; decade <= last; decade += every) {
    for (const factor of factors) {
      const value = Number(`${factor}e${decade}`);
      if (value >= low && value <= high) {
        ticks.push({ value, text: formatTick(value, precision) });
      }
    }
  }
  return ticks;
}

export function valueTicks(scale: Scale, precision: number): ValueTick[] {
  const room = Math.max(FEWEST_VALUE_TICKS, Math.floor((scale.bottom - scale.top) / ROOM_PER_VALUE_TICK));
  return scale.logarithmic && scale.high / scale.low >= LOG_TICKS_FROM_RATIO
    ? logarithmicTicks(scale, room, precision)
    : linearTicks(scale, room, precision);
}

const pad = (part: number): string => String(part).padStart(2, "0");

const clockText = (date: Date): string => `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;

const dayText = (date: Date): string => `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;

const isMidnight = (date: Date): boolean => date.getHours() + date.getMinutes() + date.getSeconds() === 0;

function clockTicks({ start, end }: TimeWindow, step: number): TimeTick[] {
  const offset = new Date(start).getTimezoneOffset() * MINUTE;
  const ticks: TimeTick[] = [];
  for (let time = Math.ceil((start - offset) / step) * step + offset; time <= end; time += step) {
    const date = new Date(time);
    const strong = isMidnight(date);
    const clock = step < MINUTE ? clockText(date) : clockText(date).slice(0, 5);
    ticks.push({ time, strong, text: strong ? dayText(date) : clock });
  }
  return ticks;
}

function calendarTicks(
  { start, end }: TimeWindow,
  first: Date,
  advance: (date: Date) => void,
  describe: (date: Date) => Omit<TimeTick, "time">
): TimeTick[] {
  const ticks: TimeTick[] = [];
  for (const date = first; date.getTime() <= end; advance(date)) {
    if (date.getTime() >= start) {
      ticks.push({ time: date.getTime(), ...describe(date) });
    }
  }
  return ticks;
}

export function timeTicks(window: TimeWindow, width: number): TimeTick[] {
  const target = ((window.end - window.start) / width) * ROOM_PER_TIME_TICK;
  const clockStep = CLOCK_STEPS.find((step) => step >= target);
  if (clockStep !== undefined) {
    return clockTicks(window, clockStep);
  }
  const first = new Date(window.start);
  first.setHours(0, 0, 0, 0);
  const days = DAY_STEPS.find((count) => count * DAY >= target);
  if (days !== undefined) {
    return calendarTicks(
      window,
      first,
      (date) => date.setDate(date.getDate() + days),
      (date) => ({ strong: false, text: dayText(date) })
    );
  }
  const months = MONTH_STEPS.find((count) => count * UNIT_MILLISECONDS.month >= target) ?? 12;
  first.setDate(1);
  return calendarTicks(
    window,
    first,
    (date) => date.setMonth(date.getMonth() + months),
    (date) => ({ strong: date.getMonth() === 0, text: `${pad(date.getMonth() + 1)}/${date.getFullYear()}` })
  );
}
