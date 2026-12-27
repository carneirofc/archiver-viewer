import { execFileSync } from "node:child_process";
import basicSsl from "@vitejs/plugin-basic-ssl";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { createLicenceCollector } from "./scripts/licences.mjs";

const OLDEST_BROWSERS = ["chrome109", "edge109", "firefox115", "safari16.4"];

const REPOSITORY = "https://github.com/carneirofc/archiver-viewer-next";

const commit = () => execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
const version = () => `${new Date().toISOString().slice(0, 10)}-${commit()}`;

const licences = createLicenceCollector({
  fileName: "licences.txt",
  ownTitle: "Archiver Viewer (GPL-3.0-only)",
  ownLicence: "LICENSE",
  sourceCode: `${REPOSITORY}/tree/${commit()}`,
});

export default defineConfig({
  root: "src",
  base: "./",
  publicDir: false,
  define: { __VERSION__: JSON.stringify(version()) },
  plugins: [react(), basicSsl(), licences.inPage()],
  worker: { plugins: () => [licences.inWorkers()] },
  server: { host: "127.0.0.1", port: 8080, strictPort: true },
  build: {
    outDir: "../build",
    emptyOutDir: true,
    sourcemap: true,
    target: OLDEST_BROWSERS,
  },
});
