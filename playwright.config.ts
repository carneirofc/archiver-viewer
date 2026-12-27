import { defineConfig, devices } from "@playwright/test";
import { buildName, port, reportDirectory, siteDirectory, visualBaselineDirectory } from "./e2e/support/environment";

const visualTests = /visual\.spec\.ts$/;
const compatibilityTests = /compatibility\.spec\.ts$/;
const testsOfOneBuild = { testIgnore: [visualTests, compatibilityTests] };
const screen = { viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 };
const chromium = {
  ...devices["Desktop Chrome"],
  ...screen,
  launchOptions: { args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--disable-partial-raster"] },
};

export default defineConfig({
  testDir: "./e2e",
  outputDir: `./test-results/${buildName}`,
  fullyParallel: true,
  workers: 2,
  retries: 0,
  timeout: 60_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: [["list"], ["html", { outputFolder: reportDirectory, open: "never" }]],
  expect: {
    timeout: 5_000,
    toHaveScreenshot: {
      threshold: 0,
      maxDiffPixels: 0,
      animations: "disabled",
      pathTemplate: `${visualBaselineDirectory}/{arg}{ext}`,
    },
  },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    ...screen,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    colorScheme: "light",
    contextOptions: { reducedMotion: "reduce" },
    serviceWorkers: "block",
    acceptDownloads: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "functional", ...testsOfOneBuild, use: chromium },
    { name: "compatibility", testMatch: compatibilityTests, use: chromium },
    { name: "visual", testMatch: visualTests, use: chromium },
    { name: "firefox", ...testsOfOneBuild, retries: 1, use: { browserName: "firefox" } },
  ],
  webServer: {
    command: `node scripts/serve-static.mjs "${siteDirectory}" ${port}`,
    url: `http://127.0.0.1:${port}/index.html`,
    reuseExistingServer: false,
    timeout: 15_000,
  },
});
