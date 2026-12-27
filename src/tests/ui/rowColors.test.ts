import { describe, expect, test } from "vitest";
import { contrast } from "../../chart/color";
import { parseColor } from "../../core/color";
import css from "../../ui/styles/tokens.css?raw";

function tokensOf(theme: string): Record<string, string> {
  const block = new RegExp(`:root\\[data-theme="${theme}"\\] \\{([^}]*)\\}`).exec(css)?.[1] ?? "";
  return Object.fromEntries([...block.matchAll(/--([\w-]+): (#[\da-f]{6});/g)].map(([, name, color]) => [name, color]));
}

function contrastOf(one: string, other: string): number {
  const [first, second] = [parseColor(one), parseColor(other)];
  return first === null || second === null ? 0 : contrast(first, second);
}

describe.each(["dark", "light"])("in the %s theme", (theme) => {
  const tokens = tokensOf(theme);

  test.each(["minor", "major", "invalid"])("text and symbol are readable on a row with severity %s", (severity) => {
    const row = tokens[`${severity}-row`];
    expect(contrastOf(tokens.ink, row)).toBeGreaterThanOrEqual(7);
    expect(contrastOf(tokens[severity], row)).toBeGreaterThanOrEqual(3);
  });
});
