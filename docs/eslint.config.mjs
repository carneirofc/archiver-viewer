import js from "@eslint/js";
import next from "@next/eslint-plugin-next";
import { defineConfig, globalIgnores } from "eslint/config";
import prettier from "eslint-config-prettier";
import jsxA11y from "eslint-plugin-jsx-a11y";
import * as mdx from "eslint-plugin-mdx";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

const code = ["**/*.{mjs,ts,tsx}"];

export default defineConfig(
  globalIgnores([".next", ".source", "out", "next-env.d.ts"]),
  { linterOptions: { reportUnusedDisableDirectives: "error" } },
  {
    files: code,
    extends: [js.configs.recommended, tseslint.configs.strictTypeChecked],
    languageOptions: {
      globals: globals.node,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: { curly: "error", eqeqeq: "error" },
  },
  {
    files: ["**/*.tsx"],
    extends: [
      jsxA11y.flatConfigs.strict,
      reactHooks.configs.flat.recommended,
      next.configs["core-web-vitals"],
    ],
  },
  {
    files: ["media/*.mjs"],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["**/*.test.mjs"],
    rules: {
      "@typescript-eslint/no-floating-promises": [
        "error",
        { allowForKnownSafeCalls: [{ from: "package", name: ["test"], package: "node:test" }] },
      ],
    },
  },
  {
    files: ["**/*.mdx"],
    ...mdx.flat,
    plugins: { ...mdx.flat.plugins, "jsx-a11y": jsxA11y },
    processor: mdx.createRemarkProcessor({ lintCodeBlocks: false }),
    rules: {
      ...mdx.flat.rules,
      "mdx/remark": "error",
      "jsx-a11y/alt-text": ["error", { img: ["Picture"] }],
      "no-restricted-syntax": [
        "error",
        { selector: "MDImage[alt='']", message: "Describe the picture in its alt text." },
        {
          selector: "MDHeading[depth=1]",
          message: "The title in the front matter is the only first-level heading.",
        },
        {
          selector: "MDLink[url=/^\\u002f/]",
          message: "Link to pages with a relative file path, such as ./search.mdx.",
        },
      ],
    },
  },
  prettier,
);
