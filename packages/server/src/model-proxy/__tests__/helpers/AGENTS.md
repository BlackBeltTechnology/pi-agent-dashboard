# DOX — packages/server/src/model-proxy/__tests__/helpers

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `auth-coordination-fixture.ts` | Test fixture for auth.json coordination suites. Exports `AUTH_DIR/AUTH_PATH/LOCK_PATH`, `lockfile`, `PI_LOCK_OPTIONS`, `HOUR`, `sleep`, `oauth`, `writeAuth` (in-place, as pi), `OPENAI`, `driver(refresh)` (pi-driven resolution + error unwrap), `minted`, `piRefreshHolder(holdMs, data?)` (in-process pi-like lock holder), `resetAuthDir()`. Shared by `internal-auth-storage-coordination.test.ts` + `.budget.test.ts`. See change: migrate-budget-assertions. |
