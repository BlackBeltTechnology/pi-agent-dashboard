# DOX — packages/openspec-pipeline

Portable OpenSpec pipeline package (`@blackbelt-technology/pi-dashboard-openspec-pipeline`). Compiled scripts behind one CLI `openspec-pipeline <subcommand>` (`dist/cli.js`); skills added in later groups. Runtime dep: `yaml` only; no workspace import (generated copies in `src/vendored/`). One row per file.

| File | Purpose |
|------|---------|
| `NOTICE` | MIT notice; names the generated `src/vendored/*`. |
| `README.md` | One-paragraph usage + subcommand list. |
| `package.json` | `bin.openspec-pipeline` → `dist/cli.js`; `pi.skills` = plan-proposal, ship-it, ship-change, setup-openspec-pipeline (skill dirs land in a later group); `files` dist/ agents/ schema/; `build`/`prepare` via `scripts/tsc7.mjs`; dep `yaml`. No `pi.agents` key. |
| `schema/openspec-pipeline.v1.json` | Shipped JSON Schema (draft-07) of `.pi/openspec-pipeline.json`; generated from `src/schema.ts` (`toJsonSchema()`); drift + key-list tests. |
| `scripts/vitest-global-setup.mjs` | Builds `dist/` when stale before tests. → see `scripts/AGENTS.md` |
| `tsconfig.json` | NodeNext, `rewriteRelativeImportExtensions`, out `dist/`, tests excluded. Excluded from root `tsconfig.json` (own build). |
| `vitest.config.ts` | L1 fast project; excludes `pack-install.test.ts` + `*.l2.test.ts`. |
| `vitest.l2.config.ts` | L2 slow project `openspec-pipeline-l2`: `pack-install.test.ts`, `*.l2.test.ts`; 1 worker, 180 s. |
| `src/` | Sources. → see `src/AGENTS.md` |
