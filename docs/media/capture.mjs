import { parseArgs } from "node:util";
import { photograph } from "./studio.mjs";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    viewer: { type: "string" },
    folder: { type: "string", default: "public/media" },
  },
});

if (!values.viewer) {
  console.error(
    "usage: pnpm media --viewer <address or build folder> [--folder <folder>] [scene...]",
  );
  process.exit(64);
}

await photograph({ viewer: values.viewer, only: positionals, folder: values.folder });
