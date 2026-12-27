import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const PACKAGE_FOLDER = /^.*\/node_modules\/(?:@[^/]+\/)?[^/]+/;
const LICENCE_FILE = /^(licen[cs]e|copying)/i;

function licenceOf(folder) {
  const { name, version, license } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  const file = readdirSync(folder).find((entry) => LICENCE_FILE.test(entry));
  if (file === undefined) {
    throw new Error(`${name} is part of the site but has no licence file`);
  }
  return { title: `${name} ${version} (${license})`, text: readFileSync(join(folder, file), "utf8").trim() };
}

export function createLicenceCollector({ fileName, ownTitle, ownLicence, sourceCode }) {
  const folders = new Set();
  const collect = (bundle) => {
    for (const { moduleIds = [] } of Object.values(bundle)) {
      moduleIds.forEach((id) => {
        const folder = PACKAGE_FOLDER.exec(id)?.[0];
        if (folder !== undefined) {
          folders.add(folder);
        }
      });
    }
  };

  return {
    inWorkers: () => ({
      name: "collect-licences-in-workers",
      generateBundle(_, bundle) {
        collect(bundle);
      },
    }),
    inPage: () => ({
      name: "write-licences",
      apply: "build",
      generateBundle(_, bundle) {
        collect(bundle);
        const packages = [...folders].map(licenceOf).sort((one, other) => one.title.localeCompare(other.title));
        const own = {
          title: ownTitle,
          text: `Source code: ${sourceCode}\n\n${readFileSync(ownLicence, "utf8").trim()}`,
        };
        const source = [own, ...packages].map(
          ({ title, text }) => `${title}\n${"=".repeat(title.length)}\n\n${text}\n`
        );
        this.emitFile({ type: "asset", fileName, source: source.join("\n\n") });
      },
    }),
  };
}
