const LONGEST_NAME = 31;
const REFUSED = /[\\/?*[\]]|^'|'$/;
const KEPT_BY_EXCEL = "history";

const comparable = (name: string): string => name.toLowerCase();

function positionName(position: number, taken: ReadonlySet<string>): string {
  let name = String(position);
  for (let attempt = 1; taken.has(name); attempt++) {
    name = `${position}_${attempt}`;
  }
  return name;
}

export function sheetNames(variableNames: readonly string[], reserved: string): readonly string[] {
  const taken = new Set([comparable(reserved), KEPT_BY_EXCEL]);
  const readable = variableNames.map((variableName) => {
    const name = variableName.replaceAll(":", "_");
    if (name.length > LONGEST_NAME || REFUSED.test(name) || taken.has(comparable(name))) {
      return null;
    }
    taken.add(comparable(name));
    return name;
  });
  return readable.map((name, index) => {
    const chosen = name ?? positionName(index + 1, taken);
    taken.add(comparable(chosen));
    return chosen;
  });
}
