# handover.test.ts — index

Exactly-once (E9): kernel + real kb-extension, both load orders, with and without `session_start`. Markdown write → 1 reindex; 3 `rg` → 1 guard firing at the threshold; `gh pr create` in a git repo → 1 `GitScope.hint` (clock reads); 1 doctrine marker per prompt; kernel-first unbound slot → kb binds and handles event 1, kernel dispatches from event 2. Task 6.1. See change: context-manager-kernel.
