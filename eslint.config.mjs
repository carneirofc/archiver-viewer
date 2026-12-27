import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import prettier from "eslint-config-prettier";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores(["build", "coverage", "dist", "docs", "evidence", "playwright-report", "test-results"]),
  {
    linterOptions: { reportUnusedDisableDirectives: "error" },
    extends: [js.configs.recommended],
    rules: {
      curly: "error",
      eqeqeq: ["error", "smart"],
      "no-caller": "error",
      "no-eval": "error",
      "no-extra-bind": "error",
      "no-implied-eval": "error",
      "no-useless-call": "error",
      "no-useless-return": "error",
      "no-var": "error",
      "prefer-const": "error",
      radix: "error",
    },
  },
  {
    files: ["**/*.{js,mjs}"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["**/*.{ts,tsx,mts}"],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ["playwright.config.ts"] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    extends: [react.configs.flat.recommended],
    plugins: { "react-hooks": reactHooks },
    settings: { react: { version: "detect" } },
    rules: {
      "react/prop-types": "off",
      "react-hooks/exhaustive-deps": "error",
      "react-hooks/rules-of-hooks": "error",
    },
  },
  {
    files: ["src/tests/**"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  prettier
);
