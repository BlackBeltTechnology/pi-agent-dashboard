import { defineConfig } from "@playwright/test";

// DOCS-SITE E2E (openspec: add-end-user-docs, add-public-docs-animated-tutorials).
// SEPARATE from playwright.config.ts because it needs no docker harness. Two static
// sites are built and served under /docs/:
//  - the REAL docs (packages/docs-site/dist)        -> project `docs-site`         (docs-site.spec.ts)
//  - a FIXTURE site: a scratch copy of the package with fixture frames and pages
//    from tests/e2e/docs-site/fixtures/ (never in src/content)
//                                                   -> project `docs-site-fixture` (frames.spec.ts, walk-player.spec.ts)
//  - recorder.spec.ts serves its own pages                -> project `docs-site-recorder`
// New specs that need fixture frames/pages belong to the fixture project's testMatch.
// Run: npm run test:e2e:docs-site
const PORT = Number(process.env.DOCS_SITE_PORT ?? 4329);
const FIXTURE_PORT = Number(process.env.DOCS_FIXTURE_PORT ?? 4330);
const chromium = { browserName: "chromium" as const, ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}) };

export default defineConfig({
  testDir: "tests/e2e/docs-site",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  webServer: [
    {
      command: `pnpm --filter ./packages/docs-site build && node packages/docs-site/scripts/serve-dist.mjs ${PORT}`,
      url: `http://127.0.0.1:${PORT}/docs/`,
      reuseExistingServer: false,
      timeout: 240_000,
    },
    {
      command: `node packages/docs-site/scripts/build-fixture-site.mjs && DOCS_DIST=packages/docs-site/.fixture-site/dist node packages/docs-site/scripts/serve-dist.mjs ${FIXTURE_PORT}`,
      url: `http://127.0.0.1:${FIXTURE_PORT}/docs/`,
      reuseExistingServer: false,
      timeout: 240_000,
    },
  ],
  use: { trace: "off" },
  projects: [
    { name: "docs-site", testMatch: ["**/docs-site.spec.ts"], use: { ...chromium, baseURL: `http://127.0.0.1:${PORT}` } },
    {
      name: "docs-site-fixture",
      testMatch: ["**/frames.spec.ts", "**/walk-player.spec.ts"],
      use: { ...chromium, baseURL: `http://127.0.0.1:${FIXTURE_PORT}` },
    },
    // Recorder cases serve their own fixture pages from a node http server: no baseURL needed.
    { name: "docs-site-recorder", testMatch: ["**/recorder.spec.ts"], use: { ...chromium } },
  ],
});
