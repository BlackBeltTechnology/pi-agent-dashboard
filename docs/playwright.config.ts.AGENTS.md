# playwright.config.ts — index

(repo root) Playwright config. testDir `tests/e2e`, `use.baseURL` imports `BASE_URL` from lifecycle.ts, single chromium project. globalSetup/globalTeardown = `tests/e2e/global-*.ts`. timeout 60s, expect timeout 10s, no globalTimeout, retries CI?1:0. Opt-in browser E2E; not in `npm test`. reporter: list + html (CI adds blob; merged via playwright merge-reports). `@playwright/test` pinned exact 1.66.1. chromium `channel` env-driven via `PW_CHANNEL`.
`REPORTERS` typed `ReporterDescription[]` (type import `@playwright/test`). CI-only entry written `[["blob"] as const]`. Untyped: conditional spread widens to `string[][]` → strict tsc TS2769. File outside every tsconfig `include`; CI never type-checks it.
Verify: `npx tsc --noEmit --skipLibCheck --strict --module nodenext --moduleResolution nodenext --target es2022 playwright.config.ts` exits 0.
See change: close-e2e-tooling-followups. See change: add-playwright-e2e. See change: parallelize-test-harness. See change: self-heal-host-playwright-browser. See change: stabilize-browser-e2e (#450). See change: bump-runtime-security-advisories.
