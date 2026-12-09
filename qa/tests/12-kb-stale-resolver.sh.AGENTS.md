# 12-kb-stale-resolver.sh — index

L2 smoke (test-plan #X15): KB stale-row resolver end to end on an isolated dashboard. See change: redesign-kb-folder-page-and-stale-resolver (task 4.6).

Hermetic: temp HOME, ports `QA_PORT` (18870) / `QA_PI_PORT` (+1000), `--no-tunnel`. Fixture git repo with 3 stale rows (`a.ts` `b.ts` `c.ts`, baseline committed, code edited after the ack); repo pinned via `preferences.json`; faux provider = default model + `@fast` role (`faux-roles.json`); `pi install npm:@blackbelt-technology/pi-dashboard-subagents` into the temp HOME (SKIP when offline).

Flow: `GET /api/kb/stale-summary` (withDiff 3, subagents true, fast model) → `POST /api/kb/resolve-stale` (name `KB: resolve 3 stale rows`) → faux scenario `kb-stale-resolver` runs `kb-resolve.mjs` (env `FAUX_KB_RESOLVE`, `FAUX_KB_RUN`; judges answer a.ts REWRITE / b.ts KEEP / c.ts malformed) → settle (`/stats` drops `resolver`).

Asserts: one row rewritten, KEEP + malformed rows untouched, no new commit, `/stats` `staleCount` 1 + `jobStatus` idle + `chunks` > 0 within 15 s of the settle (reindex ran).

SKIPs without pi / pi-dashboard / git / node, the faux fixtures, or the subagents install. Needs `kb-resolve.mjs` from the checkout (`QA_KB_RESOLVE` overrides). Not part of `run-all.sh` ordering changes; NOT run in the authoring environment (no VM / network).
