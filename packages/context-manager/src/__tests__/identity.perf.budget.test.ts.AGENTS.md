# identity.perf.budget.test.ts — index

Identity-check budget (P2): cold `findOverlap` < 50 ms (best of 5 cold caches, rejects scheduler noise from parallel forks), warm `resolveState` p95 < 2 ms over 1,000 epochs with 150 tools. Task 4.3. See change: context-manager-kernel.
