type Channels = readonly [red: number, green: number, blue: number];

const LOWEST_CONTRAST = 3;
const HEX_COLOR = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;
const RGB_COLOR = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i;
const MIXING_STEPS = 10;
const BRIGHTEST_BLACK = 40;

const linear = (channel: number): number => {
  const share = channel / 255;
  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
};

const luminance = ([red, green, blue]: Channels): number =>
  0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);

export function contrast(one: Channels, other: Channels): number {
  const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

export function parseColor(text: string): Channels | null {
  const hex = HEX_COLOR.exec(text);
  if (hex !== null) {
    return [parseInt(hex[1], 16), parseInt(hex[2], 16), parseInt(hex[3], 16)];
  }
  const rgb = RGB_COLOR.exec(text);
  return rgb === null ? null : [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
}

const hexChannel = (channel: number): string => Math.round(channel).toString(16).padStart(2, "0");

export const toHex = (channels: Channels): string => `#${channels.map(hexChannel).join("")}`;

const isBlack = (channels: Channels): boolean => Math.max(...channels) <= BRIGHTEST_BLACK;

export function readableOn(color: string, background: string, ink: string): string {
  const [line, plot, target] = [color, background, ink].map(parseColor);
  if (line === null || plot === null || target === null) {
    return color;
  }
  if (isBlack(line) && contrast(line, plot) < LOWEST_CONTRAST) {
    return ink;
  }
  for (let step = 0; step < MIXING_STEPS; step++) {
    const share = step / MIXING_STEPS;
    const mixed: Channels = [
      line[0] + (target[0] - line[0]) * share,
      line[1] + (target[1] - line[1]) * share,
      line[2] + (target[2] - line[2]) * share,
    ];
    if (contrast(mixed, plot) >= LOWEST_CONTRAST) {
      return toHex(mixed);
    }
  }
  return ink;
}

export function inkOn(color: string, dark: string, light: string): string {
  const [background, one, other] = [color, dark, light].map(parseColor);
  if (background === null || one === null || other === null) {
    return dark;
  }
  return contrast(background, one) >= contrast(background, other) ? dark : light;
}
