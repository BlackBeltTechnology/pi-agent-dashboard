# DOX — packages/server/src/attachments/__tests__/helpers

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `photo-like-png.ts` | Test helper. Exports `photoLikePng(w,h)` → base64 PNG (gradient + high-frequency detail; compresses like a screenshot). Shared by `display-fit-perf.test.ts` (P3) and `display-fit-perf.budget.test.ts` (P1/P2/X1). See change: migrate-budget-assertions. |
