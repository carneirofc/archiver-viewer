import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    env: { TZ: "America/Sao_Paulo" },
    css: { include: [/instrument\.css/] },
    projects: [
      { extends: true, test: { name: "modules", include: ["src/tests/**/*.test.ts"] } },
      {
        extends: true,
        test: {
          name: "interface",
          environment: "jsdom",
          include: ["src/tests/**/*.test.tsx"],
          setupFiles: ["src/tests/ui/setup.ts"],
        },
      },
    ],
    coverage: {
      include: ["src/**"],
      exclude: ["src/tests/**", "src/main.tsx", "src/**/*.d.ts", "src/**/*.{html,css,png}"],
      reporter: ["text-summary", "json-summary", "html"],
      thresholds: { statements: 95, branches: 90, functions: 95, lines: 95 },
    },
  },
});
