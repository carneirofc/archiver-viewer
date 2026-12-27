import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

const [releasedDirectory, candidateDirectory, agreedFile] = process.argv.slice(2);

const readRecords = async (directory) => {
  const files = (await readdir(directory)).filter((file) => file.endsWith(".json"));
  const records = await Promise.all(
    files.map(async (file) => JSON.parse(await readFile(join(directory, file), "utf8")))
  );
  const fields = records.flatMap(({ title, steps }) =>
    steps.flatMap(({ step, ...seen }, index) =>
      Object.entries(seen).map(([field, value]) => [`${title} / ${index} ${step} / ${field}`, value])
    )
  );
  return new Map(fields);
};

const isSame = (one, other) =>
  one.where === other.where && isDeepStrictEqual(one.was, other.was) && isDeepStrictEqual(one.now, other.now);

const [released, candidate, agreed] = await Promise.all([
  readRecords(releasedDirectory),
  readRecords(candidateDirectory),
  readFile(agreedFile, "utf8").then(JSON.parse),
]);

const found = [...new Set([...released.keys(), ...candidate.keys()])]
  .map((where) => ({ where, was: released.get(where) ?? null, now: candidate.get(where) ?? null }))
  .filter(({ was, now }) => !isDeepStrictEqual(was, now));
const unexpected = found.filter((difference) => !agreed.some((known) => isSame(known, difference)));
const outdated = agreed.filter((known) => !found.some((difference) => isSame(known, difference)));
const withoutReason = agreed.filter(({ reason }) => !reason);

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
console.log(`${released.size} records compared, ${found.length} agreed differences`);
