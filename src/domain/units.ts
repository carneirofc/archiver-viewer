const EQUIVALENT_UNITS: ReadonlyMap<string, string> = new Map([
  ["MBAR", "mBar"],
  ["volt", "V"],
  ["Volt", "V"],
  ["v", "V"],
]);

export function axisUnit(unit: string | undefined, variableName: string): string {
  const text = (unit === undefined || unit === "" ? variableName : unit).replace("?", "o");
  return EQUIVALENT_UNITS.get(text) ?? text;
}
