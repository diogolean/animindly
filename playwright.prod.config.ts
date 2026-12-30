import { defineConfig, devices } from "@playwright/test";

/**
 * Production acceptance (see docs/prod-acceptance.md).
 * Hits ANIMINDLY_E2E_BASE_URL (default https://animindly.com). Does not start a local server.
 */
const baseURL = (process.env.ANIMINDLY_E2E_BASE_URL ?? "https://animindly.com").replace(/\/$/, "");

export default defineConfig({
  testDir: "e2e",
  testMatch: /prod-acceptance\.spec\.ts/,
  outputDir: "test-results/prod-acceptance",
  globalSetup: "./e2e/acceptance-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 10 * 60_000,
  expect: { timeout: 20_000 },
  forbidOnly: !!process.env.CI,
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "playwright-report/prod" }],
    ["./e2e/acceptance-reporter.ts"],
  ],
  use: {
    baseURL,
    screenshot: "only-on-failure",
    // Traces capture filled login fields. Keep them off so credentials never land in artifacts.
    trace: "off",
    video: "off",
    launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] },
  },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 720 },
      },
    },
    {
      name: "mobile",
      dependencies: ["desktop"],
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});
