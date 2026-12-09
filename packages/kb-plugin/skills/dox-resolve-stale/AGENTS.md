# DOX — packages/kb-plugin/skills/dox-resolve-stale

Files in this directory. One row per file. See change: redesign-kb-folder-page-and-stale-resolver.

| File | Purpose |
|------|---------|
| `SKILL.md` | Skill `dox-resolve-stale`. Steps: confirm (unless `--confirmed`) → `triage` → `plan` (first 50 baseline rows, batches ≤5) → spawn `Explore` judges on `@fast`, ≤ `parallel` in flight, diffs framed as data, one retry, answers written to planned result files → `collect` → `resolve --write` → summary (old → new rows, deferred, skipped, `git diff --stat -- '*AGENTS*.md'`). Never writes AGENTS.md / `dox-staleness.json` with tools; never commits. Spawned by `POST /api/kb/resolve-stale` with the constant prompt `/skill:dox-resolve-stale --confirmed`. |
| `kb-resolve.mjs` | Plain-ESM CLI beside the skill. `triage` → `RUN/triage.json`; `plan` → `batches/batch-NN.json`, `plan.json` (`parallel` = min(8, subagents `maxConcurrent`), 8 when 0), `deferred`, `noBaseline`; `collect` → `decisions.json`, `collect.json` (missing / non-JSON batch fails whole → `judge-failed`; foreign rows → `unknown-row`); `resolve` → kb `resolveDecisions` (the only writer). Registers the shared strip-only TS hooks to import `@blackbelt-technology/pi-dashboard-kb`; needs no `kb` on PATH. Tests: `src/server/__tests__/kb-resolve-plan.test.ts`. |
