# __tests__/test-selection-data.test.mjs — index

Data contract for `test-selection/*.json` (E29): slow-tier entries are existing test files; every trigger glob matches a tracked file and every trigger test glob a test; covered-elsewhere entries are existing TOP-LEVEL locations (never `packages`/`scripts`); `timings.json` is a flat number map. See change: speed-up-ci-affected-tests.
E31 (purge-low-signal-tests): `packages/client/vitest.node-tests.ts`, `timings.json` and `commit-windows-parity.sh` name none of the test files the purge deleted (embedded `DELETED` list); every `vitest.node-tests.ts` entry exists on disk.

`trigger-only.json` contract (E25, enforce-plugin-boundary-in-ci): entries are existing test files and never also on `slow-tier.json`.

`env-gated.json` contract (E11, pool-satellite-ci-jobs): literal tracked test paths, never budget files. `os-pool.json`: packages exist, `alsoWhenChanged` files tracked.
