import { defineConfig } from "vitest/config";

const MODULES = ["archiver", "core", "domain", "export", "link"];

export default defineConfig({
  test: {
    env: { TZ: "America/Sao_Paulo" },
    include: MODULES.map((name) => `src/tests/${name}/**/*.test.ts`),
    coverage: {
      include: MODULES.map((name) => `src/${name}/**`),
      reportsDirectory: "coverage/modules",
      reporter: ["text-summary", "html"],
      thresholds: { statements: 98, branches: 95, functions: 98, lines: 98 },
    },
  },
});
