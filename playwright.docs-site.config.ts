import { defineConfig } from "@playwright/test";

// DOCS-SITE E2E (openspec: add-end-user-docs). SEPARATE from playwright.config.ts
// because it needs no docker harness: it builds packages/docs-site and serves the
// static dist under /docs/. Run: npm run test:e2e:docs-site
const PORT = Number(process.env.DOCS_SITE_PORT ?? 4329);

export default defineConfig({
  testDir: "tests/e2e/docs-site",
  testMatch: ["**/*.spec.ts"],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  webServer: {
    command: `pnpm --filter ./packages/docs-site build && node packages/docs-site/scripts/serve-dist.mjs ${PORT}`,
    url: `http://127.0.0.1:${PORT}/docs/`,
    reuseExistingServer: false,
    timeout: 240_000,
  },
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: "off", ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}) },
  projects: [{ name: "docs-site", use: { browserName: "chromium" } }],
});
