# DOX — packages/client/src/lib/git

Files in this directory. One row per source file. See change: fold-oversized-agents-directories.

| File | Purpose |
|------|---------|
| `auto-init-worktree.ts` | Fire-and-forget post-spawn worktree auto-init. Exports `maybeAutoInitWorktreeOnSpawn(cwd)`; no-op unless… → see `auto-init-worktree.ts.AGENTS.md` |
| `diff-tree.ts` | Builds directory tree from flat `FileDiffEntry[]`. Exports `TreeNode`, `buildFileTree` (sorts dirs-first alpha, collapses single-child dir chains), `OUTSIDE_WORKSPACE_PATH`. Out-of-cwd entries (`previewable === false`, absolute key) are NOT split into the relative tree (would yield a blank-root node); they collect under a synthetic "outside workspace" group node (basename leaves). See change: opt-in-out-of-cwd-session-diffs. |
| `folder-worktree-availability.ts` | Single folder-level "can a worktree be spawned here?" rule. Exports `resolveWorktreeAvailability({cwd,sessions,folderGitMap,gitWorktreeEnabled,platform?})` → `{available, reason?: "not-a-git-repo"\|"worktrees-disabled"}`, plus `WorktreeAvailability`. Preference gate first; `folderGitMap` is POSITIVE evidence only (`null` = unknown); then session `isGitRepo === false`; else fail-open. Never reads `gitBranch` (liveness-coupled). Folder/session matching via shared `pathKey`. See change: fix-openspec-board-worktree-button-gating. |
| `git-api.ts` | Client git/worktree API helpers for BranchPicker + WorktreeSpawnDialog. → see `git-api.ts.AGENTS.md` |
| `git-status-cache.ts` | Per-cwd git-status cache for the on-demand delivery half. → see `git-status-cache.ts.AGENTS.md` |
| `merge-primary.ts` | Exports `isMergePrimary(MergePrimaryInput)`, `MergePrimaryInput`, `isPrStatusStale(checkedAt, now?)`. True iff worktree ∧ open ∧ ¬draft ∧ checks ∈ {passing,none} ∧ checkedAt ≤ 15 min ∧ ¬working ∧ (no change ∨ COMPLETE). See change: redesign-composer-session-strip. |
| `worktree-init-approval.ts` | App-level run-and-approve flow: `initApproval.{start,choose,close,reset}`, `useApprovalPrompt`, `useApprovalNotice`, `useStatusRefetch` (rows on screen re-read status when the flow settles), `approvalFailureTitle`. `POST /init` → `init_untrusted` → prompt → confirm → `ok` → `POST /init`. `reset` on server switch bumps an epoch; late answers do nothing. See change: worktree-init-confirm-over-ws. |
| `worktree-init-approval-messages.ts` | `approvalFailureSentence(code)`: one plain sentence per refusal / no answer. Imported by the lazy prompt host only (entry-chunk cap). See change: worktree-init-confirm-over-ws. |
| `worktree-init-bus.ts` | Module-singleton bus for `worktree_init_*` events. `subscribeInitByCwd(cwd,listener)` only subscribe API +… → see `worktree-init-bus.ts.AGENTS.md` |
| `worktree-init-confirm.ts` | `worktreeInitConfirm.{connect,confirm}` + `useWorktreeInitConfirmConnection` (App wiring; deps `ws` + `wsUrl`). Sends `worktree_init_confirm`, matches `requestId`; settles once: result, `connection_lost`, or `confirm_timeout` at 15 s. See change: worktree-init-confirm-over-ws. |
| `worktree-init-store.ts` | cwd-keyed client run store (`useSyncExternalStore`). Single source for the friendly feedback surfaces… → see `worktree-init-store.ts.AGENTS.md` `ClientInitRun.approval` + `markApprovalFailed`: approval refused / unconfirmed, no `code`. See change: worktree-init-confirm-over-ws. |
