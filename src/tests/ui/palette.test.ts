import styles from "../../ui/styles/tokens.css?raw";
import { describe, expect, test } from "vitest";
import { contrast } from "../../chart/color";
import { parseColor } from "../../core/color";

const TEXT = 4.5;
const SHAPE = 3;

const PAIRS: readonly (readonly [front: string, back: string, lowest: number])[] = [
  ...["ink", "ink-2"].flatMap((ink) => ["plot", "chrome", "panel", "raised"].map((back) => [ink, back, TEXT] as const)),
  ["accent-ink", "accent-soft", TEXT],
  ["accent-ink", "accent-softer", TEXT],
  ["on-accent", "accent", TEXT],
  ["on-accent", "accent-ink", TEXT],
  ...["edge", "accent", "minor", "major", "invalid"].flatMap((shape) =>
    ["plot", "chrome", "panel"].map((back) => [shape, back, SHAPE] as const)
  ),
];

function paletteOf(theme: string): ReadonlyMap<string, string> {
  const block = styles.split(`:root[data-theme="${theme}"] {`)[1].split("}")[0];
  return new Map([...block.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(([, name, color]) => [name, color]));
}

describe.each(["dark", "light"])("the %s theme", (theme) => {
  const palette = paletteOf(theme);

  test.each(PAIRS)("%s can be read on %s", (front, back, lowest) => {
    const [one, other] = [front, back].map((name) => parseColor(palette.get(name) ?? ""));
    expect(one && other && contrast(one, other)).toBeGreaterThanOrEqual(lowest);
  });
});
