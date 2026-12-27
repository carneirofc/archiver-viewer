import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

const [releasedDirectory, candidateDirectory, agreedFile] = process.argv.slice(2);

const isObject = (value) => typeof value === "object" && value !== null;

function flatten(where, value) {
  if (Array.isArray(value)) {
    if (!value.some(isObject)) {
      return [[where, value]];
    }
    const labels = value.map((item, index) => item.name ?? index);
    return [
      [`${where} / order`, labels],
      ...value.flatMap((item, index) => flatten(`${where} / ${labels[index]}`, item)),
    ];
  }
  return isObject(value)
    ? Object.entries(value).flatMap(([key, item]) => flatten(`${where} / ${key}`, item))
    : [[where, value]];
}

const readRecords = async (directory) => {
  const files = (await readdir(directory)).filter((file) => file.endsWith(".json"));
  const records = await Promise.all(
    files.map(async (file) => JSON.parse(await readFile(join(directory, file), "utf8")))
  );
  return new Map(
    records.flatMap(({ title, steps }) =>
      steps.flatMap(({ step, ...seen }, index) => flatten(`${title} / ${index} ${step}`, seen))
    )
  );
};

const isSame = (one, other) =>
  one.where === other.where && isDeepStrictEqual(one.was, other.was) && isDeepStrictEqual(one.now, other.now);

const [released, candidate, groups] = await Promise.all([
  readRecords(releasedDirectory),
  readRecords(candidateDirectory),
  readFile(agreedFile, "utf8").then(JSON.parse),
]);

const agreed = groups.flatMap(({ differences }) => differences);
const found = [...new Set([...released.keys(), ...candidate.keys()])]
  .map((where) => ({ where, was: released.get(where) ?? null, now: candidate.get(where) ?? null }))
  .filter(({ was, now }) => !isDeepStrictEqual(was, now));
const unexpected = found.filter((difference) => !agreed.some((known) => isSame(known, difference)));
const outdated = agreed.filter((known) => !found.some((difference) => isSame(known, difference)));
const withoutReason = groups.filter(({ reason }) => !reason);

const report = (title, differences) => {
  if (differences.length > 0) {
    console.error(`${title}:\n${JSON.stringify(differences, null, 2)}`);
  }
};
report("Differences that nobody agreed to", unexpected);
report("Agreed differences that no longer occur", outdated);
report("Agreed differences without a reason", withoutReason);

if (released.size === 0 || unexpected.length + outdated.length + withoutReason.length > 0) {
  process.exit(1);
}
console.log(`${released.size} values compared, ${found.length} agreed differences`);
