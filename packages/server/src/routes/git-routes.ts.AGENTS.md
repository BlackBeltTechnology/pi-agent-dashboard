# git-routes.ts — index

REST routes: git branches, checkout, init, stash-pop. Adds `GET /api/git/head`, `GET /api/git/worktrees`,… → see `git-routes.ts.AGENTS.md` worktree init session scope keeps `piTrust` choice in memory. See change: mirror-dashboard-trust-live-remote. Adds `POST /api/git/worktree/pr/suggest` (`prSuggest` dep: `resolveModel`+`complete`; always-200 `available:false` + reason on failure; one `[pr-suggest]` log line). Exports `PrSuggestDeps`. See change: add-ai-pr-description.

## add-welcome-tutorial

- `GET /api/git/worktree/init-status` for the welcome dir returns `{hasHook:false, configured:true, checklist: all artifacts present}` before any probe → no Initialize banner/offer.


Async git (change: async-git-operations-on-http-routes): every handler awaits the async `git-operations` API (`isGitRepoAsync`, `readHeadAsync`, `resolveConfigRootAsync`, `listWorktreesAsync`, `pruneWorktreesAsync`, `checkoutRootsAsync` in `classifyRemoval`, `repoLockKeyAsync`, `buildPrPromptAsync`); zero sync git/gh subprocess on any `/api/git/*` path. HTTP statuses, codes and `redact` handling unchanged.
