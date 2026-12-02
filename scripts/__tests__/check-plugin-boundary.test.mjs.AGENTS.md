# __tests__/check-plugin-boundary.test.mjs — index

`check-plugin-boundary.mjs` via CLI on tmp `packages/*` trees (test-plan #E1–#E8) + real tree green with the current ratcheted row counts (#E9). See change: decouple-plugins-from-core. `./host` symbol check + inclusive `expires` (#E11).

Real-tree row ratchet now 21 rows (prod 0 / test 20 / pkg 1). X6 block: no allowlist row targets flows/subagents, both boundary checks pass with no STALE warning. See change: externalize-flows-and-subagents (task 4.7).
