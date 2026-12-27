export type Channels = readonly [red: number, green: number, blue: number];

const HEX_COLOR = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;
const RGB_COLOR = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i;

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
