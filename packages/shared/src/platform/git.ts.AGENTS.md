# git.ts

Recipe-based git API. Thin wrappers over `run()` / `runAsync()` (runner.ts). No `child_process`, no `process.platform`, no shell-escape logic here.

## Recipes (`Recipe` consts)

`GIT_IS_REPO`, `GIT_CURRENT_BRANCH`, `GIT_HEAD_SHA`, `GIT_REMOTE_URL`, `GIT_COMMON_DIR`, `GIT_TOPLEVEL`, `GIT_DIFF`, `GIT_STATUS_PORCELAIN`, `GIT_STATUS_V2`, `GIT_NUMSTAT` (`git diff --numstat --relative HEAD`), `GIT_DIFF_ALL` (batched `git diff --relative HEAD`, no path arg), `GH_PR_NUMBER`. Enumerated by `GIT_RECIPES`.

## Typed funcs

`isGitRepo` / `currentBranch` / `headSha` / `remoteUrl` / `commonDir` / `toplevel` / `diff` / `statusPorcelain` / `gitStatusV2` / `numstat` / `prNumber` → `Result<T>`. `*Or` variants swallow errors → fallback.

## Async (`runAsync`) variants — hot request paths, no `spawnSync`

`diffAll` (batched whole-worktree diff; callers split per file on `diff --git` header boundaries; `GIT_DIFF_ALL.maxBuffer` = 32 MiB → `output-too-large` past it; `diffAllOr` removed — sole caller needs the error kind. See change: fix-session-diff-heap-retention), `isGitRepoOrAsync`, `statusPorcelainOrAsync`, `numstatOrAsync`, `headShaOrAsync`. Used by `/api/session-diff` so no synchronous git blocks the event loop. See change: fix-session-diff-eventloop-block.

## Checkout-root resolution

`GitCheckoutRoots` = `{thisCheckout, isLinkedWorktree, mainCheckout, commonDir}`. Four fields, never one path. Replaces `dirname(--git-common-dir)`, wrong whenever git dir sits outside its checkout (submodule, worktree-of-submodule, `--separate-git-dir`, bare, worktree-of-bare).

`resolveCheckoutRootsFrom(probes, platform?)` — pure, injected thunks. `checkoutRoots({cwd, timeout?})` — canonical wiring over the recipes; every consumer SHOULD use it.

Required probes `GIT_DIR_ABS` + `GIT_COMMON_DIR_ABS`, both `--path-format=absolute`. Absolute form is CONTRACT: `isLinkedWorktree` is an equality test, mixed forms make every normal checkout report as a worktree. Either fails → `null` (no result). `GIT_TOPLEVEL` NOT required — fails by design in a bare repo → `thisCheckout: null` with a RESULT, so bare stays distinguishable from non-repo.

`isLinkedWorktree` = `--git-dir` ≠ `--git-common-dir` (via `samePath`). NOT common-dir-outside-toplevel (calls a submodule a worktree), NOT `basename(commonDir) === ".git"` (calls a worktree-of-submodule and worktree-of-bare non-worktrees).

`mainCheckout`: not-worktree → `thisCheckout`; else `GIT_CONFIG_LOCAL_CORE_WORKTREE` resolved against commonDir (`--local`, argv — a merged read leaks `~/.gitconfig` into an authorization anchor); else `dirname(commonDir)` when named `.git` AND `GIT_CONFIG_LOCAL_CORE_BARE` CONFIRMS not-bare (a bare hub may itself be named `.git`; its parent owns no checkout); else `null`. Bareness probe is `--type=bool` (git accepts `yes`/`on`/`1`) and THREE-valued `GitBareness = "not-bare"|"bare"|"unknown"` — spawn failure/timeout is `unknown`, never `not-bare`, so an unread probe cannot re-open the fallback; unset = `not-bare` (git's boolean default).

Returned VERBATIM. `core.worktree` is user-controlled and git does not validate it — CONSUMERS validate. `hasGitPathSegment(p, platform?)` = exact path-COMPONENT equality (`/work/app.git` is not rejected).

Fixtures: `test-support/git-fixtures.ts`. Tests: `__tests__/git-checkout-roots.test.ts`. See changes: add-git-checkout-root-resolver, widen-containment-to-resolved-checkout.

`commonDir` = canonical absolute `--git-common-dir`. Repository IDENTITY. NEVER a trust anchor / containment root / admission path. Exists so consumers bind without re-probing cwd.

Async: `resolveCheckoutRootsFromAsync(probes, platform?)` + `checkoutRootsAsync({cwd, timeout?})`. Same pure core, `runAsync` probes. Phases resolve probe VALUES only; gating uses the SAME `isLinked` / `wantsBareness` predicates as the sync core, so wirings cannot drift. Un-run thunk throws → core maps to `"unknown"`. Use on event-loop-sensitive routes.

Binding: `isBoundCheckout(candidate, commonDir, {timeout?})`, `isBoundCheckoutAsync` (same), pure core `isBoundCheckoutFromRoots(candidate, commonDir, roots, platform?)`. Candidate realpath'd, then re-resolved. Bound iff no `.git` segment AND candidate NOT under `commonDir` AND re-resolved `commonDir` samePath AND re-resolved `thisCheckout` samePath candidate. Fail closed: nonexistent / not-a-repo / different repo / probe failure-timeout → false. Shared by file-read containment + kb cwd guard, so "the repository owns this path" has ONE definition. See change: widen-containment-to-resolved-checkout.

## Parser

`parseGitStatusV2(stdout)` → `GitStatus` (pure). Parses `git status --porcelain=v2 --branch`: `1`/`2`/`u`/`?` lines + `# branch.ab`. Reused by bridge broadcast AND server `getGitStatus`. See changes: add-change-summary-table, add-session-uncommitted-indicator-and-commit.

`GH_PR_NUMBER`/`prNumber`/`prNumberOr` removed. Adds `GH_PR_STATUS` (`gh pr view --json number,url,state,isDraft,statusCheckRollup`, 20 s, no tolerate), `classifyPrStatus(Result) → PrStatusProbe` (parsed / absent on `no pull requests found` / failure), `prStatusAsync({cwd})`, types `GhPrViewJson`, `PrStatus`, `PrStatusProbe`, `GH_PR_STATUS_TIMEOUT`. See change: redesign-composer-session-strip.

`GIT_STATUS_V2` argv gains `--no-optional-locks` (a polled read must not rewrite `.git/index`). New `gitStatusV2Async`, `remoteUrlOrAsync`, `currentBranchOrAsync`. `GitCheckoutRoots.gitDir?` (the per-worktree git dir the resolver already probed). See change: optimize-polling-hot-paths.

Classified resolution: `checkoutRootsClassifiedAsync` → `roots|none|failed{failedProbes}` and `bindCheckoutClassifiedAsync` → `bound|unbound|failed` (a probe that did not complete is FAILED, never "not a repo", never falls through to a weaker rule; config probes: only tolerated exit 1 = unset). Exports `realpathAsync` (errno-reporting `RealpathOutcome`), `canonicalAsync`, `GitProbeRunner`/`ClassifiedGitOptions` (signal, onProbeStart/End, injected runner). Unclassified resolvers unchanged. See change: harden-plugin-cwd-admission.
`checkoutRootsClassifiedAsync`: a `spawn-failure` whose message names `ENOTDIR` (cwd is a regular file) is `none` (not a repository), not a failed probe, so admission refuses a file cwd instead of answering `indeterminate`/503. See change: core-cwd-admission (D6).
`GIT_READONLY_*` (branch, short head, prefix, changed paths `-z -uall`, newer commits): every one `--no-optional-locks`, none fetches. See change: add-ticket-boardui.
