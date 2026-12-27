import { type Extent, readExtent } from "../core/pyramid";
import { firstIndexAfter, heldIndexAt } from "../core/samples";
import type { TimeWindow } from "../core/timeWindow";
import type { AxisScene, SeriesScene } from "./scene";

const MARGIN = 0.08;
const SMALLEST_LOG_MARGIN = 0.02;
const FLAT_LINE_MARGIN = 0.02;
const SMALLEST_VISIBLE_SHARE = 1e-12;
const OUT_OF_SIGHT = 20;

export interface Scale {
  readonly low: number;
  readonly high: number;
  readonly logarithmic: boolean;
  readonly top: number;
  readonly bottom: number;
}

export interface Limits {
  readonly low: number;
  readonly high: number;
}

function smallestPositive({ samples, offset }: SeriesScene, from: number, to: number): number {
  let smallest = Infinity;
  for (let index = from; index < to; index++) {
    const value = samples.values[index] - offset;
    if (value > 0 && value < smallest) {
      smallest = value;
    }
  }
  return smallest;
}

function extentOf({ settings, series }: AxisScene, window: TimeWindow): Extent {
  const total: Extent = { low: Infinity, high: -Infinity };
  const extent: Extent = { low: Infinity, high: -Infinity };
  for (const one of series) {
    const from = Math.max(0, heldIndexAt(one.samples, window.start));
    const to = firstIndexAfter(one.samples, window.end);
    readExtent(one.samples.pyramid, from, to, extent);
    const low = extent.low - one.offset;
    total.low = Math.min(total.low, settings.logarithmic && low <= 0 ? smallestPositive(one, from, to) : low);
    total.high = Math.max(total.high, extent.high - one.offset);
  }
  return total;
}

function automaticLimits(axis: AxisScene, window: TimeWindow): Limits {
  const { low, high } = extentOf(axis, window);
  if (axis.settings.logarithmic) {
    if (!(low <= high)) {
      return { low: 0.1, high: 10 };
    }
    const margin = Math.max((Math.log10(high) - Math.log10(low)) * MARGIN, SMALLEST_LOG_MARGIN);
    return { low: low / 10 ** margin, high: high * 10 ** margin };
  }
  if (!(low <= high)) {
    return { low: 0, high: 1 };
  }
  const magnitude = Math.max(Math.abs(low), Math.abs(high));
  const isFlat = high - low <= magnitude * SMALLEST_VISIBLE_SHARE;
  const margin = isFlat ? magnitude * FLAT_LINE_MARGIN || 1 : (high - low) * MARGIN;
  return { low: low - margin, high: high + margin };
}

export function limitsOf(axis: AxisScene, window: TimeWindow): Limits {
  const automatic = automaticLimits(axis, window);
  const { manual, low, high, logarithmic } = axis.settings;
  if (!manual) {
    return automatic;
  }
  const chosen = { low: low ?? automatic.low, high: high ?? automatic.high };
  const isDrawable = chosen.low < chosen.high && (!logarithmic || chosen.low > 0);
  return isDrawable ? chosen : automatic;
}

const FINEST_SHARE_OF_SPAN = 100;
const EXACT_DIGITS = 12;
const LOGARITHMIC_DIGITS = 4;

export function roundedLimits({ low, high, logarithmic }: Limits & Pick<Scale, "logarithmic">): Limits {
  if (logarithmic) {
    return { low: Number(low.toPrecision(LOGARITHMIC_DIGITS)), high: Number(high.toPrecision(LOGARITHMIC_DIGITS)) };
  }
  const step = 10 ** Math.floor(Math.log10((high - low) / FINEST_SHARE_OF_SPAN));
  const rounded = (value: number): number => Number(value.toPrecision(EXACT_DIGITS));
  return { low: rounded(Math.floor(low / step) * step), high: rounded(Math.ceil(high / step) * step) };
}

export function yOf({ low, high, logarithmic, top, bottom }: Scale, value: number): number {
  if (logarithmic) {
    return value > 0
      ? bottom - ((Math.log10(value) - Math.log10(low)) * (bottom - top)) / (Math.log10(high) - Math.log10(low))
      : bottom + OUT_OF_SIGHT;
  }
  return bottom - ((value - low) * (bottom - top)) / (high - low);
}
