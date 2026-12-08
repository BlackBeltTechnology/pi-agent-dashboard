/**
 * Playwright config for the docs screenshot capture. Run through
 * `pnpm --filter ./packages/docs-site capture` (capture/run.mjs), which boots a
 * DEDICATED harness, seeds it and sets PW_E2E_PORT. Never attaches to a
 * harness the e2e suite may be using. See change: add-end-user-docs.
 */
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: /capture\.spec\.ts$/,
  timeout: 40 * 60_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${process.env.PW_E2E_PORT ?? "0"}`,
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
