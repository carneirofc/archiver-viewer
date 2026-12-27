import { parseArgs } from "node:util";
import { classic } from "./classic.mjs";
import { photograph } from "./studio.mjs";

const interfaces = new Map([[classic.name, classic]]);

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    viewer: { type: "string" },
    interface: { type: "string", default: classic.name },
    folder: { type: "string", default: "public/media" },
  },
});
const subject = interfaces.get(values.interface);

if (!values.viewer || !subject) {
  console.error(
    `usage: pnpm media --viewer <address or build folder> [--interface ${[...interfaces.keys()].join("|")}] [--folder <folder>] [scene...]`,
  );
  process.exit(64);
}

await photograph({ viewer: values.viewer, subject, only: positionals, folder: values.folder });
