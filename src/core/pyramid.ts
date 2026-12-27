const FAN_OUT_BITS = 4;
const FAN_OUT = 1 << FAN_OUT_BITS;
const FAN_OUT_MASK = FAN_OUT - 1;

export interface Extent {
  low: number;
  high: number;
}

interface PyramidLevel {
  readonly lows: Float64Array;
  readonly highs: Float64Array;
}

export type Pyramid = readonly PyramidLevel[];

export function buildPyramid(values: Float64Array): Pyramid {
  const levels: PyramidLevel[] = [{ lows: values, highs: values }];
  let { lows, highs } = levels[0];
  while (lows.length > FAN_OUT) {
    const length = Math.ceil(lows.length / FAN_OUT);
    const nextLows = new Float64Array(length);
    const nextHighs = new Float64Array(length);
    for (let bucket = 0; bucket < length; bucket++) {
      const end = Math.min(lows.length, (bucket + 1) * FAN_OUT);
      let low = Infinity;
      let high = -Infinity;
      for (let index = bucket * FAN_OUT; index < end; index++) {
        if (lows[index] < low) {
          low = lows[index];
        }
        if (highs[index] > high) {
          high = highs[index];
        }
      }
      nextLows[bucket] = low;
      nextHighs[bucket] = high;
    }
    levels.push({ lows: nextLows, highs: nextHighs });
    lows = nextLows;
    highs = nextHighs;
  }
  return levels;
}

export function readExtent(pyramid: Pyramid, from: number, to: number, extent: Extent): void {
  let low = Infinity;
  let high = -Infinity;
  let start = from;
  let end = to;
  for (let depth = 0; start < end; depth++) {
    const { lows, highs } = pyramid[depth];
    const isTop = depth === pyramid.length - 1;
    while (start < end && (isTop || (start & FAN_OUT_MASK) !== 0)) {
      if (lows[start] < low) {
        low = lows[start];
      }
      if (highs[start] > high) {
        high = highs[start];
      }
      start++;
    }
    while (start < end && (end & FAN_OUT_MASK) !== 0) {
      end--;
      if (lows[end] < low) {
        low = lows[end];
      }
      if (highs[end] > high) {
        high = highs[end];
      }
    }
    start >>= FAN_OUT_BITS;
    end >>= FAN_OUT_BITS;
  }
  extent.low = low;
  extent.high = high;
}
