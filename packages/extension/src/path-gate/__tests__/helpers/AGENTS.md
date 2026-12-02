# DOX — packages/extension/src/path-gate/__tests__/helpers

Test helpers for the path-gate handler suites (excluded from coverage). One row per file.

| File | Purpose |
|------|---------|
| `handler-harness.ts` | `make`/`AGENT` carve-out harness; `harness`/`tick` general handler harness; `dyn`/`denied` harness with scripted YOLO verdict. Shared by `handler(-carveout).test.ts` + budget siblings. See change: migrate-budget-assertions. |
