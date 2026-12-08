# chassis.perf.budget.test.ts — index

Dispatch budget (P1): 1,000 `tool_call` + 1,000 `tool_result` through the kernel with 5 no-op consumers per hook, per-event p95 < 1 ms (measured ~0.001 ms). Task 5.4. See change: context-manager-kernel.
