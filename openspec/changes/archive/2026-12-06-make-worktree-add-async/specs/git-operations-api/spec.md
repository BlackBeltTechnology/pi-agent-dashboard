# Spec Delta

## ADDED Requirements

### Requirement: Worktree-mutating endpoints serialize per repository
The worktree-mutating `/api/git/worktree` POST endpoints (create, `from-pr`, `remove`, `remove-batch`, `orphan-cleanup`, `prune`, `merge`) SHALL run their inspect-and-mutate section under one lock per repository, keyed by the common git directory. The lock SHALL be taken at the outermost entry point, never nested, with at most one repository lock held at a time. Requests for different repositories SHALL NOT wait on each other.

#### Scenario: Removal waits for an in-flight create of the same repository
- **GIVEN** a `POST /api/git/worktree` whose checkout is in progress
- **WHEN** a client sends `POST /api/git/worktree/remove` or `/api/git/worktree/orphan-cleanup` for the same repository
- **THEN** the removal SHALL start its classification only after the create has completed

#### Scenario: Different repositories do not serialize
- **GIVEN** a `POST /api/git/worktree` in progress for repository A
- **WHEN** a client sends `POST /api/git/worktree/remove` for a worktree of repository B
- **THEN** the removal SHALL complete without waiting for the create in A

### Requirement: Long-running worktree endpoints outlive the connection timeout
The worktree-mutating endpoints and `/api/git/worktree/init` SHALL disable the per-connection idle timeout for the duration of the request and restore it once the response is sent. A request that waits on git or on the worktree lock for longer than the server's connection timeout SHALL still receive its response.

#### Scenario: A long create outlives the connection timeout
- **GIVEN** a `POST /api/git/worktree` whose checkout takes longer than the server's 10-second connection timeout
- **WHEN** the checkout completes
- **THEN** the client SHALL receive the success response on the same connection

## MODIFIED Requirements

### Requirement: Create worktree endpoint

The server SHALL expose `POST /api/git/worktree` (localhost-only) creating a new git worktree. Request body: `{ cwd: string, base: string, newBranch?: string, path?: string, force?: boolean }`.

The endpoint SHALL:

1. Realpath-validate `cwd` and resolve the repository's main checkout (see "Worktree operations anchor at the resolved main checkout"). When no main checkout resolves, the endpoint SHALL refuse with `not_a_repo` and SHALL NOT proceed to any later step.
2. Derive `path` if absent:
   - When `newBranch` is provided: `<main-checkout>/.worktrees/<slug(newBranch)>`.
   - When `newBranch` is absent: `<main-checkout>/.worktrees/<slug(localNameOf(base))>` where `localNameOf("origin/foo") === "foo"` and `localNameOf("foo") === "foo"`.
   The repo root SHALL be the RESOLVED MAIN CHECKOUT. It SHALL NOT be resolved via `git rev-parse --git-common-dir` walked to its parent: that derivation names a path under `.git/` for a submodule and a path owning no checkout for a bare hub. The path SHALL still land consistently regardless of which sibling worktree opened the dialog.
3. Refuse with `path_exists` if the derived or supplied path already exists on disk and is not empty.
4. Run the appropriate git command:
   - When `newBranch` is provided: `git worktree add -b <newBranch> <path> <base>` (fork mode; current behaviour).
   - When `newBranch` is absent: `git worktree add <path> <base>` (checkout mode; relies on git DWIM to create a tracking branch when `base` is `origin/<x>` and no matching local branch exists).
   - `--force` SHALL be passed when `force === true` in either mode.
   - The `git worktree add` command SHALL run asynchronously, so the server's event loop keeps serving other requests while the checkout runs, and SHALL run with no visible console window on Windows. It SHALL be bounded by a worktree-add budget of 120 seconds, separate from the 15-second budget of the server's other git calls.
   - When the budget expires while git is still running, the server SHALL terminate git's process group (a forced tree kill on Windows), escalating to a forced kill after a bounded grace. It SHALL then remove only what this request created:
     - its own worktree registration and the target path (never a repository-wide prune). A pre-existing empty target that is a real directory SHALL be removed before the add and so counts as created by the request. A target that is a symbolic link SHALL NOT be cleaned;
     - in fork mode, `newBranch` when it did not exist before and still points at the commit `base` resolved to before the add;
     - in checkout mode, a local branch git created for this request when it still points at the commit `base` resolved to before the add.
     The endpoint SHALL then refuse with `git_failed` and a message beginning `git worktree add timed out after 120s`, extended with `cleanup incomplete:` and the skipped or failed steps when any cleanup step was skipped or failed.
   - A request SHALL be treated as timed out only when the server sent the kill and git did not exit with status 0. A git exit with status 0 SHALL be a success even when the budget expired and a kill was sent. A git process that ends on its own before the budget expires SHALL be classified from its exit status and stderr. Timeout classification SHALL take precedence over the stderr-pattern mapping.
5. On success, append the line `.worktrees/` to the repository's `info/exclude` inside its COMMON GIT DIRECTORY iff that exact line is not already present. The location SHALL NOT be assumed to be `<repo-root>/.git/info/exclude`: for a submodule and a `--separate-git-dir` checkout the git directory is not a `.git` child of the checkout. SHALL NOT touch `.gitignore`. SHALL NOT fail the request if the exclude-write fails (log warning, continue).
6. Return `{ path: string, branch: string }`. In checkout mode, `branch` SHALL be the locally-checked-out branch name (for `base = "origin/foo"` DWIM, `branch === "foo"`, not `"origin/foo"`).

The endpoint SHALL NOT run any initialization or dependency-install step. Initialization is delegated to the gated, manually-triggered worktree-init hook (`GET /api/git/worktree/init-status` + `POST /api/git/worktree/init`).

Error response shape: `{ success: false, error: <code>, message: <human>, stderr?: string }`. Stable codes: `not_a_repo`, `cwd_invalid`, `cwd_unknown`, `cwd-admission-unavailable`, `branch_in_use`, `branch_exists`, `path_exists`, `base_not_found`, `git_failed`.

When the server maps a git error to `branch_in_use`, the `message` field SHALL include the path of the worktree currently holding the branch when git's stderr exposes it (pattern `already used by worktree at '<path>'`). When the path cannot be parsed, the message SHALL fall back to a generic phrasing.

#### Scenario: Fork mode — successful create with auto-derived path

- **WHEN** `POST /api/git/worktree` is called with `{ cwd: "/repo", base: "develop", newBranch: "feat/dark-mode" }`
- **THEN** the server SHALL derive path `/repo/.worktrees/feat-dark-mode`
- **AND** run `git worktree add -b feat/dark-mode /repo/.worktrees/feat-dark-mode develop`
- **AND** return `{ path: "/repo/.worktrees/feat-dark-mode", branch: "feat/dark-mode" }`

#### Scenario: Checkout mode — existing local branch

- **WHEN** `POST /api/git/worktree` is called with `{ cwd: "/repo", base: "stale-feature" }` (no `newBranch`)
- **AND** local branch `stale-feature` exists and is not checked out in any worktree
- **THEN** the server SHALL derive path `/repo/.worktrees/stale-feature`
- **AND** run `git worktree add /repo/.worktrees/stale-feature stale-feature`
- **AND** return `{ path: "/repo/.worktrees/stale-feature", branch: "stale-feature" }`

#### Scenario: Checkout mode — remote-only branch DWIM

- **WHEN** `POST /api/git/worktree` is called with `{ cwd: "/repo", base: "origin/old-experiment" }` (no `newBranch`)
- **AND** no local branch `old-experiment` exists
- **THEN** the server SHALL derive path `/repo/.worktrees/old-experiment` (NOT `/repo/.worktrees/origin-old-experiment`)
- **AND** run `git worktree add /repo/.worktrees/old-experiment origin/old-experiment`
- **AND** git SHALL create local branch `old-experiment` tracking `origin/old-experiment`
- **AND** the server SHALL return `{ path: "/repo/.worktrees/old-experiment", branch: "old-experiment" }`

#### Scenario: Checkout mode — branch already checked out elsewhere

- **WHEN** `POST /api/git/worktree` is called with `{ cwd: "/repo", base: "foo" }` (no `newBranch`)
- **AND** branch `foo` is already checked out in worktree at `/repo/.worktrees/bar`
- **THEN** the server SHALL return `{ success: false, error: "branch_in_use", message: <text including "/repo/.worktrees/bar">, stderr: <git output> }`

#### Scenario: Submodule derives its path under the submodule checkout

- **GIVEN** `cwd` is inside a submodule whose git dir is `<super>/.git/modules/<name>`
- **WHEN** `POST /api/git/worktree` is called without an explicit `path`
- **THEN** the derived path SHALL be under the submodule's working tree
- **AND** it SHALL NOT be under `<super>/.git/`

#### Scenario: Bare hub refuses instead of deriving a path

- **GIVEN** `cwd` is inside a bare repository or a worktree of a bare hub
- **WHEN** `POST /api/git/worktree` is called
- **THEN** the server SHALL return `not_a_repo`
- **AND** no directory SHALL be created on disk

#### Scenario: No auto-init on create

- **WHEN** a worktree is created (in either mode) for a repo that declares a `worktreeInit` hook
- **THEN** the create endpoint SHALL NOT execute the hook

#### Scenario: Idempotent exclude append

- **WHEN** the worktree is created and the repository's `info/exclude` already contains the line `.worktrees/`
- **THEN** the server SHALL NOT append a duplicate line

#### Scenario: Localhost-only

- **WHEN** the request originates from a non-loopback address not in the trusted bypass set
- **THEN** the response SHALL be the standard auth-block envelope

#### Scenario: Slow checkout completes within the worktree-add budget
- **GIVEN** a repository whose `git worktree add` takes longer than 15 seconds but less than 120 seconds
- **WHEN** a client sends `POST /api/git/worktree`
- **THEN** the endpoint SHALL return `{ success: true, data: { path, branch } }`

#### Scenario: Worktree-add timeout is reported and leaves no residue
- **GIVEN** a fork-mode `git worktree add` to a non-existent target that is still checking out when the 120-second budget expires
- **WHEN** a client sends `POST /api/git/worktree`
- **THEN** no process of git's process group SHALL still be running after the response
- **AND** the target path SHALL NOT exist, `git worktree list` SHALL NOT list it, and `newBranch` SHALL NOT exist
- **AND** the response SHALL carry the code `git_failed` and a message beginning `git worktree add timed out after 120s`

#### Scenario: Timeout cleanup leaves other state untouched
- **GIVEN** a repository with another registered worktree whose directory is missing
- **WHEN** a `git worktree add` to a new target times out
- **THEN** the other worktree's registration SHALL remain

#### Scenario: A pre-existing empty target is cleaned like a new one
- **GIVEN** a pre-existing empty real directory as the target and a `git worktree add` into it that times out
- **WHEN** the request completes
- **THEN** the target path SHALL NOT exist and `git worktree list` SHALL NOT list it

#### Scenario: A symlinked target is never cleaned
- **GIVEN** an explicit `path` that is a symbolic link to an empty directory, and a `git worktree add` into it that times out
- **WHEN** the request completes
- **THEN** the server SHALL NOT remove the link or any file reachable through it
- **AND** the message SHALL contain `cleanup incomplete`

#### Scenario: Checkout-mode timeout removes a branch created by DWIM
- **GIVEN** `base = "origin/foo"` with no local `foo`, and a checkout that times out
- **WHEN** the request completes
- **THEN** no local branch `foo` SHALL exist

#### Scenario: Git exiting with status 0 at the budget boundary is not a timeout
- **GIVEN** a `git worktree add` that exits with status 0 as the budget expires, whether or not the kill was already sent
- **WHEN** the request completes
- **THEN** the endpoint SHALL return success and the worktree SHALL remain

#### Scenario: An external signal is not reported as a timeout
- **GIVEN** a `git worktree add` killed by a signal the server did not send, before the budget expires
- **WHEN** the request completes
- **THEN** the message SHALL NOT claim a timeout

#### Scenario: Server stays responsive during a worktree checkout
- **GIVEN** a `POST /api/git/worktree` whose checkout is in progress
- **WHEN** another client sends `GET /api/health`
- **THEN** the health request SHALL be answered before the checkout finishes


### Requirement: Create worktree from pull request endpoint

The server SHALL expose `POST /api/git/worktree/from-pr` accepting `{ cwd: string; prNumber: number; path?: string }`. The endpoint SHALL run behind `networkGuard`, validate `cwd`, and resolve `gh` before proceeding.

The handler SHALL materialise the pull request's head commit into a new git worktree without modifying the repository's current working tree. The worktree SHALL be checked out at the PR head, on a local branch derived from the PR number (`pr-<number>` unless the spike decides otherwise). The mechanic SHALL handle pull requests originating from forks (`isCrossRepository: true`), not only same-repository PRs.

The handler SHALL reuse the worktree-creation success/failure contract of the existing create-worktree endpoint: 409 for `branch_exists` / `branch_in_use` / `path_exists`, 400 for `not_a_repo` / `base_not_found`, plus `pr_not_found` (404) and `gh_not_authed` (401) for PR-specific failures.

Its git `fetch` of the PR head SHALL run asynchronously under the 15-second git budget. Its `git worktree add` step SHALL follow the create-worktree endpoint's execution rules: asynchronous, the 120-second worktree-add budget, and timeout termination with removal of only this request's residue. On a timeout it SHALL also delete the `refs/pr/<number>` ref when the request created it (pre-existence is recorded before the fetch), and the local PR branch under the fork-mode rule.

#### Scenario: Same-repository PR checkout

- **WHEN** a client posts `{ cwd, prNumber }` for an open same-repo PR
- **THEN** a new worktree SHALL be created at the PR head commit
- **AND** the response SHALL be `{ success: true, data: { path, branch, prNumber } }`
- **AND** the repository's pre-existing working tree HEAD SHALL be unchanged

#### Scenario: Fork PR checkout

- **WHEN** a client posts `{ cwd, prNumber }` for an open PR whose head is on a fork (`isCrossRepository: true`)
- **THEN** the worktree SHALL still be created at the PR head commit
- **AND** the operation SHALL NOT require pre-existing fork-remote configuration

#### Scenario: PR not found

- **WHEN** the posted `prNumber` does not correspond to an open PR
- **THEN** the response SHALL be a failure envelope with code `pr_not_found` and HTTP status 404

#### Scenario: Re-checkout collision

- **WHEN** a worktree or local branch for the same PR already exists
- **THEN** the response SHALL reuse the existing `branch_exists` / `branch_in_use` / `path_exists` codes with HTTP status 409
- **AND** the existing worktree SHALL NOT be silently overwritten

#### Scenario: gh unavailable

- **WHEN** `gh` cannot be resolved or the user is not authenticated
- **THEN** the response SHALL be `gh_not_found` (400) or `gh_not_authed` (401) respectively
- **AND** no worktree SHALL be created

#### Scenario: PR checkout uses the worktree-add budget
- **GIVEN** a PR checkout whose `git worktree add` takes longer than 15 seconds but less than 120 seconds
- **WHEN** a client sends `POST /api/git/worktree/from-pr`
- **THEN** the endpoint SHALL succeed and the server SHALL keep answering other requests meanwhile

#### Scenario: PR checkout timeout removes the fetched ref it created
- **GIVEN** no `refs/pr/<number>` before the request and a `git worktree add` that times out
- **WHEN** the request completes
- **THEN** `refs/pr/<number>` SHALL NOT exist and the response SHALL be the timeout `git_failed`

