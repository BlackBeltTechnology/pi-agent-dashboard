# slow-tier-lane.test.mjs — index

Real tree: E8/E9 `vitest list --filesOnly` with/without the args equals plain minus exactly the manifest; E11 no tracked vitest config mentions `slow-tier`/`slowTier`; E12 `RUN_SLOW_TESTS=1` assigned only in ci.yml, nightly-tests.yml, publish.yml, `package.json` (`test:slow` only), `scripts/check-slow-tier-lane.mjs`. Fixtures (`node_modules/.cache/slow-tier-lane-fixtures`, git-initialised): E22 same-relative-path collision, E23 uncollected/unowned entry, E24 clean + real repo exit 0, E26 budget/real-process/gated/untracked reasons, X4 throwing project config. Switch name assembled, never literal.
See change: purge-low-signal-tests.
