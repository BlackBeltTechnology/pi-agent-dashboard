# Test Plan — `speed-up-vitest-suite`

Generated via `scenario-design` from `proposal.md`, `design.md`, and `specs/parallel-test-execution/spec.md`.

| ID | Class | Level | Disposition | Input | Trigger | Expected Observable Outcome |
|---|---|---|---|---|---|---|
| S1 | edge-case | L1 | automated | `resolveParallelMaxWorkers(env)` with `{}`, `{ CI: "true" }`, `{ PI_VITEST_MAX_WORKERS: "100%" }`, `{ PI_VITEST_MAX_WORKERS: "8" }`, and invalid inputs (`""`, `"0"`, `"-1"`, `"150%"`, `"abc"`) | Unit-test `resolveParallelMaxWorkers` in `scripts/__tests__/vitest-workers.test.mjs` | Returns `"75%"` for `{}`, `"50%"` for CI, `"100%"` / `8` for valid overrides, and falls back to the local/CI default for every invalid input without throwing |
| S2 | edge-case | L1 | automated | `packages/client` jsdom test suite configured with `pool: "threads"` and `isolate: true` | Run `npx vitest run --project packages/client` 3 consecutive times | All 3 runs exit 0 with zero `process.env` race failures or thread-safety errors |
| S3 | edge-case | L1 | automated | Census guard `scripts/__tests__/vitest-workers.test.mjs` and pool settings for `packages/server`, `packages/extension`, `packages/client/vitest.node.config.ts`, and `setup-home-perfile.ts` configs | Run `npx vitest run scripts/__tests__/vitest-workers.test.mjs` | Guard passes; server, extension, client-node, and `setup-home-perfile.ts` projects all remain on `pool: "forks"` and budget pool remains `"forks"` |
| S4 | performance | L1 | automated | Full local `npm test` suite at `PARALLEL_MAX_WORKERS` (`"75%"`) + client `pool: "threads"` | Run `npm test` 3 consecutive times and compare wall-clock duration against recorded baseline | All 3 runs pass with zero contention flakes and measurably lower wall-clock time on `packages/client` and full `npm test` |
