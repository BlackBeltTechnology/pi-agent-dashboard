# git-routes.ts — index

REST routes: git branches, checkout, init, stash-pop. Adds `GET /api/git/head`, `GET /api/git/worktrees`,… → see `git-routes.ts.AGENTS.md` worktree init session scope keeps `piTrust` choice in memory. See change: mirror-dashboard-trust-live-remote. Adds `POST /api/git/worktree/pr/suggest` (`prSuggest` dep: `resolveModel`+`complete`; always-200 `available:false` + reason on failure; one `[pr-suggest]` log line). Exports `PrSuggestDeps`. See change: add-ai-pr-description.
