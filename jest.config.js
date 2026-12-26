process.env.TZ = "America/Sao_Paulo";

/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "jsdom",
  testTimeout: 30000,
  setupFiles: ["jest-canvas-mock"],
  setupFilesAfterEnv: ["<rootDir>/src/tests/support/setup.ts"],
  transform: {
    "^.+\\.(ts|tsx)?$": "ts-jest",
    "^.+\\.(js|jsx)$": ["babel-jest", { configFile: "./babel.config.test.js" }],
  },
  moduleNameMapper: {
    "\\.(jpg|jpeg|png|gif|eot|otf|webp|svg|ttf|woff|woff2|mp4|webm|wav|mp3|m4a|aac|oga)$":
      "<rootDir>/__mocks__/fileMock.js",
    "\\.(css|less)$": "identity-obj-proxy",
  },
  roots: ["<rootDir>/src/tests/"],
  collectCoverageFrom: ["src/**/*.{ts,tsx,js}", "!src/tests/**", "!src/**/*.d.ts"],
  coverageThreshold: { global: { statements: 93, branches: 87, functions: 92, lines: 93 } },
  coverageReporters: ["text-summary", "json-summary", "html"],
};
