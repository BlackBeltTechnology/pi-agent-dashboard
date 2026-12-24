# git-routes.ts — index

REST routes: git branches, checkout, init, stash-pop. Adds `GET /api/git/head`, `GET /api/git/worktrees`,… → see `git-routes.ts.AGENTS.md` Adds `POST /api/git/worktree/pr/suggest` (`prSuggest` dep: `resolveModel`+`complete`; always-200 `available:false` + reason on failure; one `[pr-suggest]` log line). Exports `PrSuggestDeps`. See change: add-ai-pr-description.

## add-welcome-tutorial

- `GET /api/git/worktree/init-status` for the welcome dir returns `{hasHook:false, configured:true, checklist: all artifacts present}` before any probe → no Initialize banner/offer.


Async git (change: async-git-operations-on-http-routes): every handler awaits the async `git-operations` API (`isGitRepoAsync`, `readHeadAsync`, `resolveConfigRootAsync`, `listWorktreesAsync`, `pruneWorktreesAsync`, `checkoutRootsAsync` in `classifyRemoval`, `repoLockKeyAsync`, `buildPrPromptAsync`); zero sync git/gh subprocess on any `/api/git/*` path. HTTP statuses, codes and `redact` handling unchanged.
Review follow-ups (PR #1321): `/api/git/checkout` and `/api/git/stash-pop` run under `withRepoLock(repoLockKeyAsync)` (cannot interleave with merge/create/remove); `assertCheckoutRefs(branch)` runs BEFORE the lock key (resolving it spawns git); checkout / stash-pop / push / pr / pull-requests call `disableSocketTimeoutForRequest`. `buildPrPromptAsync` takes one branch/sha snapshot and uses the immutable sha for every range.

init-status checklist = core fixed four (`settings`/`agents`/`prompts`/`openspec`) + plugin-contributed config files read live from `deps.pluginServiceEntries` (`project.configFile.<id>`, validated by `plugin-core-hooks.ts`; never `required`). See change: decouple-kb-plugin-core-hooks.

`POST /api/git/worktree/init` never records trust: `confirmHash` present (any value) → 400 `confirm_over_ws`, after `cwd` admission, before hook lookup. Confirm = `git-worktree/worktree-init-confirm.ts`. See change: worktree-init-confirm-over-ws.
