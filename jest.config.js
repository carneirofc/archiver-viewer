const { compilerOptions } = require("./tsconfig.json");

process.env.TZ = "America/Sao_Paulo";

const MODULES = ["app", "archiver", "chart", "core", "domain", "export", "link"];

/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "jsdom",
  testTimeout: 30000,
  setupFiles: ["jest-canvas-mock"],
  setupFilesAfterEnv: ["<rootDir>/src/tests/support/setup.ts"],
  transform: {
    "^.+\\.(ts|tsx)?$": [
      "ts-jest",
      { tsconfig: { ...compilerOptions, target: "es5", module: "commonjs", moduleResolution: "node" } },
    ],
  },
  moduleNameMapper: {
    "\\.(jpg|jpeg|png|gif|eot|otf|webp|svg|ttf|woff|woff2|mp4|webm|wav|mp3|m4a|aac|oga)$":
      "<rootDir>/__mocks__/fileMock.js",
    "\\.(css|less)$": "identity-obj-proxy",
  },
  roots: ["<rootDir>/src/tests/"],
  testPathIgnorePatterns: MODULES.map((name) => `/src/tests/${name}/`),
  collectCoverageFrom: [
    "src/**/*.{ts,tsx,js}",
    "!src/tests/**",
    "!src/**/*.d.ts",
    ...MODULES.map((name) => `!src/${name}/**`),
  ],
  coverageThreshold: { global: { statements: 93, branches: 87, functions: 92, lines: 93 } },
  coverageReporters: ["text-summary", "json-summary", "html"],
};
