const DEFAULT_PRECISION = 4;
const LONGEST_FIXED_PRECISION = 4;
const LONG_EXPONENT_PRECISION = 3;
const SMALLEST_FIXED = 1e-3;
const LARGEST_FIXED = 1e3;
const LARGEST_PRECISION = 100;

const WHOLE_NUMBER_TYPES: ReadonlySet<string | undefined> = new Set([
  "DBR_SCALAR_BYTE",
  "DBR_SCALAR_ENUM",
  "DBR_SCALAR_INT",
  "DBR_SCALAR_SHORT",
  "DBR_WAVEFORM_STRING",
]);

export const displayPrecision = (precision: number | undefined): number =>
  precision === undefined || !(precision > 0) ? DEFAULT_PRECISION : Math.min(Math.trunc(precision), LARGEST_PRECISION);

export function formatTick(value: number, precision: number): string {
  if (value !== 0 && Math.abs(value) < 10 ** -precision) {
    return value.toExponential(precision);
  }
  return precision > LONGEST_FIXED_PRECISION ? value.toExponential(LONG_EXPONENT_PRECISION) : value.toFixed(precision);
}

const roundsToZero = (value: number, precision: number): boolean =>
  value !== 0 && Number(value.toFixed(precision)) === 0;

export function formatValue(value: number, precision: number, type: string | undefined): string {
  const magnitude = Math.abs(value);
  if (WHOLE_NUMBER_TYPES.has(type) && !roundsToZero(value, precision)) {
    return Number.isInteger(value) ? value.toFixed(0) : value.toFixed(precision);
  }
  return magnitude <= SMALLEST_FIXED || magnitude > LARGEST_FIXED || roundsToZero(value, precision)
    ? value.toExponential(precision)
    : value.toFixed(precision);
}
