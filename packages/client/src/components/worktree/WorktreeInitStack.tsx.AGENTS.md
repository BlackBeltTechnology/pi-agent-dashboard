# WorktreeInitStack.tsx — index

Concurrent-init corner surface (variant E2). Reads `useAllInitRuns()`; renders only for ≥ 2 runs. Summary header + ≤ 4 rows (`+N more`) per cwd; failed row holds it open with Dismiss (`initStore.dismiss`). See change: friendlier-worktree-init.
Failed row with `approval` shows `approvalFailureTitle` + shield glyph instead of the code. See change: worktree-init-confirm-over-ws.
