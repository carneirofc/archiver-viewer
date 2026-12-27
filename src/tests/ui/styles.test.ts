import { describe, expect, test } from "vitest";

const read = (files: Record<string, unknown>) => files as Record<string, string>;
const sources = read(
  import.meta.glob(["../../ui/**/*.{ts,tsx}", "../../chart/*.ts"], { query: "?raw", import: "default", eager: true })
);
const regions = read(import.meta.glob("../../ui/**/*.module.css", { query: "?raw", import: "default", eager: true }));
const shared = read(import.meta.glob("../../ui/styles/*.css", { query: "?raw", import: "default", eager: true }));

const selectorsOf = (css: string): string => css.replace(/\{[^{}]*\}/g, "{}").replace(/@import[^;]*;/g, "");
const classesIn = (text: string): string[] => [...text.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(([, name]) => name);
const GLOBAL_CLASS = /:global\(([^)]*)\)/g;

const ownClasses = (css: string) => new Set(classesIn(selectorsOf(css).replace(GLOBAL_CLASS, "")));
const globalClasses = (css: string) =>
  [...selectorsOf(css).matchAll(GLOBAL_CLASS)].flatMap(([, selector]) => classesIn(selector));

const sharedClasses = new Set(Object.values(shared).flatMap((css) => classesIn(selectorsOf(css))));

const attributesOf = (source: string): string[] =>
  [...source.matchAll(/\bclassName(?:: string)? ?= ?("[^"]*"|\{(?:`[^`]*`|[^{}`])*\})/g)].map(([, value]) => value);
const literalWords = (attribute: string): string[] =>
  [...attribute.replace(/\$\{[^{}]*\}/g, " ").matchAll(/["`]([^"`]*)["`]/g)].flatMap(([, text]) =>
    text.split(/\s+/).filter(Boolean)
  );
const layerNames = (source: string): string[] =>
  [...source.matchAll(/addCanvas\(\w+, "([\w-]+)"\)/g)].map(([, name]) => name);

const usedShared = new Set(
  Object.values(sources).flatMap((source) => [...attributesOf(source).flatMap(literalWords), ...layerNames(source)])
);

const TEST_FOLDER = "file:///src/tests/ui/";
const addressOf = (path: string, base = TEST_FOLDER): string => new URL(path, base).href;

const usesOf = (region: string): Set<string> =>
  new Set(
    Object.entries(sources)
      .filter(([path, source]) => {
        const imported = /import styles from "([^"]+)"/.exec(source)?.[1];
        return imported !== undefined && addressOf(imported, addressOf(path)) === addressOf(region);
      })
      .flatMap(([, source]) => [...source.matchAll(/\bstyles\.(\w+)/g)].map(([, name]) => name))
  );

const sorted = (names: Iterable<string>) => [...names].sort();

describe("classes", () => {
  test.each(Object.keys(regions))("the components use exactly the classes of %s", (region) => {
    expect(sorted(usesOf(region))).toEqual(sorted(ownClasses(regions[region])));
  });

  test("the components and the chart use exactly the shared classes", () => {
    expect(sorted(usedShared)).toEqual(sorted(sharedClasses));
  });

  test("regions adapt only shared classes that exist", () => {
    const adapted = Object.values(regions).flatMap(globalClasses);
    expect(adapted.length).toBeGreaterThan(0);
    expect(adapted.filter((name) => !sharedClasses.has(name))).toEqual([]);
  });
});
