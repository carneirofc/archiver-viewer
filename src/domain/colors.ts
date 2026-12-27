import { parseColor, toHex } from "../core/color";

const PALETTE: readonly string[] = [
  "rgba(0, 0, 128, 1.0)",
  "rgba(60, 180, 75, 1.0)",
  "rgba(230, 25, 75, 1.0)",
  "rgba(0, 0, 0, 1.0)",
  "rgba(128, 128, 128, 1.0)",
  "rgba(0, 130, 200, 1.0)",
  "rgba(255, 225, 25, 1.0)",
  "rgba(170, 255, 195, 1.0)",
  "rgba(128, 0, 0, 1.0)",
  "rgba(170, 110, 40, 1.0)",
  "rgba(230, 190, 255, 1.0)",
  "rgba(0, 128, 128, 1.0)",
  "rgba(250, 190, 190, 1.0)",
  "rgba(210, 245, 60, 1.0)",
  "rgba(240, 50, 230 ,1.0)",
  "rgba(70, 240, 240, 1.0)",
  "rgba(145, 30, 180, 1.0)",
  "rgba(245, 130, 48, 1.0)",
  "rgba(10, 10, 255, 1.0)",
  "rgba(10, 255, 0, 1.0)",
  "rgba(255, 10, 0, 1.0)",
  "rgba(0, 0, 255, 1.0)",
  "rgba(0, 255, 0, 1.0)",
  "rgba(255, 0, 0, 1.0)",
];

const GOLDEN_ANGLE = 137.508;

const hexChannel = (share: number): string =>
  Math.round(share * 255)
    .toString(16)
    .padStart(2, "0");

function generatedColor(index: number): string {
  const hue = (index * GOLDEN_ANGLE) % 360;
  const channel = (offset: number): number => {
    const position = (offset + hue / 30) % 12;
    return 0.45 - 0.35 * Math.max(-1, Math.min(position - 3, 9 - position, 1));
  };
  return `#${hexChannel(channel(0))}${hexChannel(channel(8))}${hexChannel(channel(4))}`;
}

function plainColor(color: string): string {
  const channels = parseColor(color);
  return channels === null ? color : toHex(channels);
}

export function nextColor(used: readonly string[]): string {
  const taken = new Set(used.map(plainColor));
  const free = PALETTE.find((color) => !taken.has(plainColor(color)));
  if (free !== undefined) {
    return free;
  }
  let index = 0;
  while (taken.has(generatedColor(index))) {
    index++;
  }
  return generatedColor(index);
}

export const isGivenColor = (color: string | null): color is string =>
  color !== null && color !== "" && color !== "undefined";
