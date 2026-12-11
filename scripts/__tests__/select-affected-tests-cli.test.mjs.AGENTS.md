# __tests__/select-affected-tests-cli.test.mjs — index

Temp-git-repo + child-process CLI tests: rename both sides, deletion → package fallback, PR merge-base (E20/E21); all-zero / non-ancestor / missing base → full (X3–X5); forced throw → full, exit 0, `enumerated:false` (X2); summary audit (E32); `verify-executed` (X6/X7); `check-result` decision table (X8); `assigned.mjs`. See change: speed-up-ci-affected-tests.

Budget lane (E17, E18, E20–E22, X9, X10): strict `verify-executed … budget` (zero assertions / skipped / pending / todo / uncollected file fail, `unit-1` unaffected), empty lane green, `assigned.mjs budget` on a fallback selection, and a real selector run in a fixture workspace (`node_modules/.cache/budget-selector-fixtures`): repeat runs equal apart from `graphMs`, budget files in no PR list. See change: stabilize-blocking-test-lanes.

Trigger-only (enforce-plugin-boundary-in-ci): `loadData` fixture includes `trigger-only.json`; X3 missing/non-array file throws naming it, CLI → full. E23 (`decide()`: trigger-only test skipped on a docs diff → `triggerOnlySkipped`; selected by trigger-map / self-edit / full), E24 (other no-dep tests stay `always`), E27 (summary row "trigger-only skips" + JSON list). E32 layer list includes "trigger-only skips".

OS pool + env-gated (pool-satellite-ci-jobs): E5 unenumerated (`SELECT_AFFECTED_TEST_THROW`) fills `osPool` by scan, `os_pool=true`, `assigned.mjs os-pool` lists it; X3 malformed `os-pool.json` → full + scanned pool; `osPoolFlag` table; E8 `checkResult` `unit-macos` skipped/failed vs empty pool; E10 `os-pool` key + unenumerated still checked; E9/X4 + ported #E43–#E45 strict env-gated files (`real-binary`/`real-lifecycle`) in `unit-2` / `os-pool`. Fixture data dirs carry `os-pool.json`.
