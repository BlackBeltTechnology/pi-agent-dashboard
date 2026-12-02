# fixture-plugin-slice.ts — index

Vitest `setupFiles` shim (server project): registers the FIXTURE plugin's reducer slice + finalizer and installs its ownership + store + delivery policies into the process-wide plugin policy registry. Exports `createFixturePolicyRegistry()` (+ `fixtureOf`, policy factories). Replaces the subagents setup file (moved to `packages/subagents-plugin/src/test-support/server-policy-slice.ts`). See change: externalize-flows-and-subagents (D7, task 5.1/5.2).
