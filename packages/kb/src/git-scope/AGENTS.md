# DOX — packages/kb/src/git-scope

Files in this directory. One row per source file. The `git` scope: commits, PRs and issues of the session repository, searchable via `kb_search`/`kb_get` with `scope: "git"`. See change: add-kb-git-forge-scope.

| File | Purpose |
|------|---------|
| `commits.ts` | Local commit ingest. `fingerprint` (for-each-ref + worktree HEADs), streamed `git log --stdin` (tips positive, recorded tips `^sha`), NUL-record `CommitStreamParser`, pages ≤500 commits or ≤1 s per fenced tx, missing-object reset, `commitChunk`. |
| `deps.ts` | `GitScopeDeps` seams (git, spawnGit, resolveBin, runCli, fetch, now, requestTimeoutMs, env, baseDir, owner, log) + `defaultDeps`. `resolveBinOnPath` caches an absolute `gh`/`glab` path once per process. `git(args,cwd,opts?:{timeoutMs})` caps one probe (absent = 30 s); a timed-out probe throws `GitExecError` code `ETIMEDOUT`. See change: context-manager-kernel. |
| `forge/cli.ts` | Shared `gh api -i` / `glab api -i` transport. `parseHttpHead`, `cliRequest` classifies 200/304/rate-limit/auth/404; a 304 exits non-zero but its head is on stdout (spike 1.1). |
| `forge/gitea.ts` | Gitea/Forgejo/Codeberg adapter over `fetch`. Always `https://<host>`; 30 s timeout per request (`requestTimeoutMs`), reasons `request timed out` / `host not found` / `https required`; token only when host is global-allowlisted as gitea; `sort=leastupdate`; UTC-normalised timestamps; `RateLimit` header parsing. |
| `forge/github.ts` | GitHub adapter (`gh api -i --hostname`). One `issues` endpoint serves PRs + issues; `x-ratelimit-*`; no `rate_limit` preflight. |
| `forge/gitlab.ts` | GitLab adapter (`glab api -i`). `issues` + `merge_requests`; `updated_after`; rate floor only when both `RateLimit-*` headers exist. |
| `forge/index.ts` | `createAdapter(deps, forge, cfg)` factory. |
| `forge/types.ts` | `ForgeAdapter` (endpoint-oriented), `ForgeItem`, `ForgePage`, `RateInfo`, `ForgeUnavailable`, `ForgeRateLimited`, `PAGE_SIZE`. |
| `index.ts` | Public surface: `createGitScope`, `GitScope`, option/result types. Exports `GitSearchOptions`. See change: context-manager-kernel. |
| `lease.ts` | `GitLease`: single-row SQLite lease. Fenced acquire/extend/release, `fenced(fn)` re-checks the nonce in-transaction; `LeaseLostError`. |
| `links.ts` | `extractRefs` (`#N`, `!N` GitLab, same-repo URLs, `See change:`), `buildEdges`, `repointIssuePlaceholder` (GitHub/Gitea shared number space), `linkedItems`. |
| `repo.ts` | `resolveRepo`: `git.enabled` first, removed-cwd vs missing-git, common dir → `repoKey`, remote → forge identity (4-entry public host table + global `hosts`), segment validation, `ensureRepoDir` (0700/0600). `resolveRepo` reports an `ETIMEDOUT` `rev-parse` as `git probe timed out` (`(git scope unavailable: git probe timed out)`). See change: context-manager-kernel. |
| `scope.ts` | `GitScope` facade: `search`, `get`, `hint`, `shutdown`, `idle`. Try-lease → background work → time-boxed await (`searchWaitMs`); status footers; cached rate-aware comments; `Linked:` line. `search(args,ctx,{signal,retrieve,probeTimeoutMs})` (`GitSearchOptions`): refresh wait races `signal` (abort → `GitResult.retrieval {kind:"cancelled"}` at once, work finishes in background); `retrieve(req,signal)` runs the BM25 `search` op on `repo.dbPath` (worker) instead of `store.search`, non-ok outcome → `retrieval`; `probeTimeoutMs` caps every `deps.git` probe of the call (`Prepared.deps`, incl. the ingest fingerprint). No options = unchanged `kb_search` path. See change: context-manager-kernel. |
| `store.ts` | Per-repo db (`index.db`): kb schema + `git_meta`, `git_lease`, `git_comments`; `hasGitSupport`; meta helpers. |
| `sync.ts` | Forge sync: keyset cursor per endpoint + cohort paging, `pagesPerSync`, rate floor with expiry, back-off, `reconcileForgeIdentity`, `forgeSyncDue`, one log line per sync. |
