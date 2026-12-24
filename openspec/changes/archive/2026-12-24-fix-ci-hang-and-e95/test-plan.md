# Test plan

| Id | Scenario | Where |
|---|---|---|
| E1 | Exit code and output pass through | `scripts/__tests__/with-deadline.test.mjs` |
| E2 | Deadline: processes listed, tree killed, exit 124 | same |
| E3 | Leftover process does not hold the step | same |
| E4 | `ci.yml` keeps the deadline below the job timeout | `ci-affected-selection-contract.test.ts` |
| E5 | No background request reaches the E95 spy | `provider-routes-masked-key.test.ts`; checked once with a 1.5 s registry delay |
