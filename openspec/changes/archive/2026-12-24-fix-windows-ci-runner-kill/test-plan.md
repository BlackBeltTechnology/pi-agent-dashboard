# Test plan

| Id | Scenario | Where |
|---|---|---|
| E1 | Reused parent id: older process is not a child | `packages/blender/src/__tests__/descendants.test.ts` |
| E2 | Real children and grandchildren are still found | same, plus the Blender lifecycle suites |
| E3 | Random id never contains the session id by chance | `question-store.test.ts` |
| M1 | `unit-windows` stops hanging | observe `develop` runs |
