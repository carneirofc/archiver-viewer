import { defineConfig, devices } from "@playwright/test";
import { buildName, port, reportDirectory, siteDirectory, approvedPicturesDirectory } from "./e2e/support/environment";

const visualTests = /visual\.spec\.ts$/;
const compatibilityTests = /compatibility\.spec\.ts$/;
const realArchiverTests = /e2e[\\/]realArchiver[\\/]/;
const testsOfOneBuild = { testIgnore: [visualTests, compatibilityTests, realArchiverTests] };
const screen = { viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 };
const toleranceForTextDrawnOnOtherSystems = process.env.CI ? 0 : 0.005;
const minutesOnWholePixels = { width: 1612, height: 1000 };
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
      maxDiffPixelRatio: toleranceForTextDrawnOnOtherSystems,
      animations: "disabled",
      pathTemplate: `${approvedPicturesDirectory}/{arg}{ext}`,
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
    { name: "real-archiver", testDir: "./e2e/realArchiver", workers: 1, timeout: 120_000, use: chromium },
    { name: "firefox", ...testsOfOneBuild, use: { browserName: "firefox", viewport: minutesOnWholePixels } },
  ],
  webServer: {
    command: `node scripts/serve-static.mjs "${siteDirectory}" ${port}`,
    url: `http://127.0.0.1:${port}/index.html`,
    reuseExistingServer: false,
    timeout: 15_000,
  },
});
