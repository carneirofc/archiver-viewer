import type { Variable } from "../domain/variable";
import type { NewVariable } from "../domain/view";

const LOOKS_LIKE_OPTIONS = /__|_$|_diff|optimized_/;
const ESCAPED_ALWAYS = /&|%(?=25|26|5F)/g;
const ESCAPED_IN_OPTION_LIKE_NAMES = /[&_]|%(?=25|26|5F)/g;
const ESCAPE_SEQUENCE = /%(?:25|26|5F)/g;

const OPTIMIZED = /^optimized_([^()]*)\((.*)\)$/;
const WITH_DIFFERENCE = /^(.*)_diff$/;
const WITH_COLOR = /^(.*)__(.*?)$/;
const COLOR = /^(?:#.*|(?:rgb|hsl)a?\(.*|[A-Z]?[a-z]{2,}|)$/;

function escapeName(name: string): string {
  const escaped = LOOKS_LIKE_OPTIONS.test(name) ? ESCAPED_IN_OPTION_LIKE_NAMES : ESCAPED_ALWAYS;
  return name.replace(escaped, encodeCharacter);
}

const encodeCharacter = (character: string): string =>
  `%${character.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`;

const unescapeName = (text: string): string => text.replace(ESCAPE_SEQUENCE, decodeURIComponent);

function separateColor(text: string): readonly [string, string | null] {
  const [, rest, color] = WITH_COLOR.exec(text) ?? [];
  return color !== undefined && COLOR.test(color) ? [rest, color] : [text, null];
}

export function formatLinkedVariable({ name, optimized, bins, difference, color }: Variable): string {
  const encodedName = encodeURIComponent(escapeName(name));
  const source = optimized ? `optimized_${bins}(${encodedName})` : encodedName;
  return `${source}${difference ? "_diff" : ""}__${color}`;
}

export function parseLinkedVariable(text: string): NewVariable {
  const [colorless, color] = separateColor(text);
  const undifferenced = WITH_DIFFERENCE.exec(colorless)?.[1];
  const source = undifferenced ?? colorless;
  const [, bins, optimizedName] = OPTIMIZED.exec(source) ?? [];
  return {
    name: unescapeName(optimizedName ?? source),
    optimized: optimizedName !== undefined,
    bins: optimizedName === undefined ? -1 : parseFloat(bins),
    difference: undifferenced !== undefined,
    color,
  };
}
