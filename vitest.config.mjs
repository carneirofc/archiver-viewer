import { defineConfig } from "vitest/config";

const MODULES = ["app", "archiver", "chart", "core", "domain", "export", "link"];

export default defineConfig({
  test: {
    env: { TZ: "America/Sao_Paulo" },
    include: MODULES.map((name) => `src/tests/${name}/**/*.test.ts`),
    coverage: {
      include: MODULES.map((name) => `src/${name}/**`),
      reportsDirectory: "coverage/modules",
      reporter: ["text-summary", "html"],
      thresholds: { statements: 98, branches: 93, functions: 97, lines: 98 },
    },
  },
});
