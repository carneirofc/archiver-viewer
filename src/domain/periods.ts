const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const UNIT_MILLISECONDS = {
  second: SECOND,
  minute: MINUTE,
  hour: HOUR,
  day: DAY,
  week: 7 * DAY,
  month: 30 * DAY,
  year: 365 * DAY,
} as const;

export type PeriodUnit = keyof typeof UNIT_MILLISECONDS;

export interface Preset {
  readonly text: string;
  readonly milliseconds: number;
}

export const SHORTEST_INTERVAL = UNIT_MILLISECONDS.second;

export const PRESETS: readonly Preset[] = [
  { text: "1Y", milliseconds: 365 * DAY },
  { text: "9M", milliseconds: 270 * DAY },
  { text: "6M", milliseconds: 180 * DAY },
  { text: "3M", milliseconds: 90 * DAY },
  { text: "1M", milliseconds: 30 * DAY },
  { text: "2w", milliseconds: 14 * DAY },
  { text: "1w", milliseconds: 7 * DAY },
  { text: "2.5d", milliseconds: 2.5 * DAY },
  { text: "1d", milliseconds: DAY },
  { text: "18h", milliseconds: 18 * HOUR },
  { text: "12h", milliseconds: 12 * HOUR },
  { text: "8h", milliseconds: 8 * HOUR },
  { text: "4h", milliseconds: 4 * HOUR },
  { text: "2h", milliseconds: 2 * HOUR },
  { text: "1h", milliseconds: HOUR },
  { text: "30m", milliseconds: 30 * MINUTE },
  { text: "10m", milliseconds: 10 * MINUTE },
  { text: "5m", milliseconds: 5 * MINUTE },
  { text: "1m", milliseconds: MINUTE },
  { text: "30s", milliseconds: 30 * SECOND },
];

export const DEFAULT_INTERVAL = 10 * MINUTE;

export function longestPresetWithin(milliseconds: number): number {
  const fitting = PRESETS.find((preset) => preset.milliseconds <= milliseconds);
  return (fitting ?? PRESETS[PRESETS.length - 1]).milliseconds;
}

export interface PeriodText {
  readonly amount: number;
  readonly unit: PeriodUnit;
}

const UNITS_FROM_LONGEST: readonly PeriodUnit[] = ["year", "month", "week", "day", "hour", "minute", "second"];

export function describePeriod(milliseconds: number): PeriodText {
  const unit =
    UNITS_FROM_LONGEST.find(
      (candidate) => milliseconds >= UNIT_MILLISECONDS[candidate] && milliseconds % UNIT_MILLISECONDS[candidate] === 0
    ) ??
    UNITS_FROM_LONGEST.find((candidate) => milliseconds >= UNIT_MILLISECONDS[candidate]) ??
    "second";
  return { amount: Number((milliseconds / UNIT_MILLISECONDS[unit]).toFixed(2)), unit };
}
