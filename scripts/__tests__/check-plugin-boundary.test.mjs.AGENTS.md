# __tests__/check-plugin-boundary.test.mjs — index

`check-plugin-boundary.mjs` via CLI on tmp `packages/*` trees (test-plan #E1–#E8) + real tree green with the current ratcheted row counts (#E9). See change: decouple-plugins-from-core. `./host` symbol check + inclusive `expires` (#E11).

Real-tree row ratchet now 21 rows (prod 0 / test 20 / pkg 1). X6 block: no allowlist row targets flows/subagents, both boundary checks pass with no STALE warning. See change: externalize-flows-and-subagents (task 4.7).

Real-tree blocks (#E9 row ratchet, E46, X6) moved to `plugin-boundary-real-tree.test.mjs`; the tmp "injected edge" test stays. Fixture row disposition `fix` (gate now accepts only `integration-keep` | `fix`). Stays on the slow tier (isolated median ~11-12 s >= 10 s admission). See change: enforce-plugin-boundary-in-ci.
