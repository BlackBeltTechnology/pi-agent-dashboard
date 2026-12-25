# git-operations-api Specification

## Purpose
REST API for git operations: branches, checkout, init, stash, worktrees, lifecycle (remove/merge/push/PR), and pull-request listing/checkout.

## Requirements

### Requirement: List branches endpoint
The server SHALL expose `GET /api/git/branches` (localhost-only) that returns all local and remote branches for a given directory.

#### Scenario: Successful branch listing
- **WHEN** `GET /api/git/branches?cwd=/path` is called for a git repository
- **THEN** the response SHALL include `current` (current branch name or short SHA), `detached` (boolean), and `branches` array
- **AND** each branch entry SHALL have `name` (string), `isRemote` (boolean), and `isCurrent` (boolean)
- **AND** branches SHALL be sorted by most recent committer date (descending)

#### Scenario: Not a git repository
- **WHEN** the `cwd` is not inside a git repository
- **THEN** the response SHALL return `{ success: false, error: "not a git repository" }`

#### Scenario: Remote branches included
- **WHEN** remote tracking branches exist
- **THEN** remote branches SHALL be included with `isRemote: true`
- **AND** the `refs/remotes/origin/` prefix SHALL be stripped to show just the branch name (e.g., `origin/feature-x`)
- **AND** `HEAD` pointer entries (e.g., `origin/HEAD`) SHALL be excluded

### Requirement: Checkout endpoint
The server SHALL expose `POST /api/git/checkout` (localhost-only) that switches branches with optional stash support. A missing `cwd` or `branch` (absent, `null` or empty) SHALL keep the existing HTTP 400 `code: "cwd_and_branch_required"`. A present `branch` SHALL be validated under "Caller-supplied refs are never parsed as options", including the local name derived from a remote branch, before any git command runs; a present invalid value SHALL be refused with HTTP 400 and `code: "invalid_ref"`.

#### Scenario: Clean checkout of local branch
- **WHEN** `POST /api/git/checkout` is called with `{ cwd, branch, stash: false }` and the working tree is clean
- **THEN** the server SHALL run `git checkout <branch>` and return `{ success: true }`

#### Scenario: Dirty working tree without stash
- **WHEN** the working tree has uncommitted changes and `stash` is `false`
- **THEN** the server SHALL return HTTP 409 with `{ success: false, dirty: true, files: string[] }`
- **AND** the files array SHALL contain the list of modified/untracked files from `git status --porcelain`

#### Scenario: Checkout with stash
- **WHEN** `stash` is `true` and the working tree is dirty
- **THEN** the server SHALL run `git stash push -u` before `git checkout <branch>`
- **AND** return `{ success: true, stashed: true }`

#### Scenario: Remote branch checkout
- **WHEN** the branch name starts with `origin/` and no local branch of that name exists
- **THEN** the server SHALL run `git checkout -b <local-name> <remote-name>` to create a local tracking branch

#### Scenario: Already on target branch
- **WHEN** the target branch is the current branch
- **THEN** the server SHALL return `{ success: true }` without running any git commands

#### Scenario: Option-like branch is refused before git runs
- **WHEN** `POST /api/git/checkout` is called with `{ cwd, branch: "--orphan=x" }`
- **THEN** the server SHALL return HTTP 400 with `code: "invalid_ref"`
- **AND** no git command SHALL run and the working tree SHALL be unchanged

#### Scenario: Non-string branch is refused
- **WHEN** `POST /api/git/checkout` is called with `branch` set to a number, object, or array
- **THEN** the server SHALL return HTTP 400 with `code: "invalid_ref"`

#### Scenario: Missing branch keeps the existing code
- **WHEN** `POST /api/git/checkout` is called with `{ cwd }` and no `branch`, or `branch: ""`
- **THEN** the server SHALL return HTTP 400 with `code: "cwd_and_branch_required"`

### Requirement: Git init endpoint
The server SHALL expose `POST /api/git/init` (localhost-only) that initializes a git repository.

#### Scenario: Successful init
- **WHEN** `POST /api/git/init` is called with `{ cwd }` and the directory is not inside a git repository
- **THEN** the server SHALL run `git init` in the `cwd` and return `{ success: true }`

#### Scenario: Already a git repository
- **WHEN** the `cwd` is already inside a git repository
- **THEN** the server SHALL return `{ success: false, error: "already a git repository" }`

### Requirement: Stash pop endpoint
The server SHALL expose `POST /api/git/stash-pop` (localhost-only) that pops the most recent stash.

#### Scenario: Clean stash pop
- **WHEN** `POST /api/git/stash-pop` is called and the pop applies cleanly
- **THEN** the server SHALL return `{ success: true, conflicts: false }`

#### Scenario: Stash pop with conflicts
- **WHEN** the stash pop results in merge conflicts
- **THEN** the server SHALL return `{ success: true, conflicts: true }`

#### Scenario: No stash entries
- **WHEN** there are no stash entries to pop
- **THEN** the server SHALL return `{ success: false, error: "no stash entries" }`

### Requirement: Read HEAD endpoint
The server SHALL expose `GET /api/git/head?cwd=<path>` (localhost-only) returning the current HEAD state of the given directory. The endpoint SHALL be used by the worktree dialog to compute its default base branch.

Response shape: `{ branch: string | null, detached: boolean, sha: string | null }`. On error, `{ success: false, error: <code>, message: <human> }` with stable codes (`not_a_repo`, `cwd_invalid`, `cwd_unknown`, `cwd-admission-unavailable`, `git_failed`).

#### Scenario: Attached HEAD on a branch
- **WHEN** `GET /api/git/head?cwd=/repo` is called and HEAD points to `develop`
- **THEN** the response SHALL be `{ branch: "develop", detached: false, sha: "<short>" }`

#### Scenario: Detached HEAD
- **WHEN** the repository's HEAD is detached at commit `abc1234`
- **THEN** the response SHALL be `{ branch: null, detached: true, sha: "abc1234" }`

#### Scenario: Not a git repository
- **WHEN** the cwd is not inside a git repository
- **THEN** the response SHALL be `{ success: false, error: "not_a_repo", message: "<human-readable>" }`

#### Scenario: Missing or invalid cwd
- **WHEN** the `cwd` query parameter is absent, or names an admitted path that does not exist or is not a directory
- **THEN** the response SHALL be `{ success: false, error: "cwd_invalid" }`

#### Scenario: Cwd not admitted
- **WHEN** the `cwd` query parameter names a path the cwd admission guard refuses
- **THEN** the response SHALL carry `cwd_unknown`

#### Scenario: Localhost-only
- **WHEN** the request originates from a non-loopback address and is not in the trusted bypass set
- **THEN** the response SHALL be the standard auth-block envelope

### Requirement: List worktrees endpoint
The server SHALL expose `GET /api/git/worktrees?cwd=<path>` (localhost-only) returning every worktree of the repository containing `cwd`. The endpoint SHALL parse `git worktree list --porcelain` output.

Response shape: `{ worktrees: Array<{ path: string, branch: string | null, sha: string, bare: boolean, detached: boolean, isMain: boolean, exists: boolean }> }`. `path` SHALL be the absolute path returned by git. `branch` SHALL be the branch name with `refs/heads/` stripped, or `null` for detached / bare. `exists` SHALL report whether the registration's directory is present on disk; it is not derivable client-side, and without it a client cannot distinguish a live worktree from a stale registration that `remove` can never clear.

`isMain` SHALL be `true` for AT MOST ONE entry — the entry whose path is the repository's resolved main checkout, compared with the platform path comparison helper. `isMain` SHALL NOT be derived from the position of the record in porcelain output: for a bare repository, a submodule, and a `--separate-git-dir` checkout the first record is the git directory, not a checkout. The porcelain PARSER SHALL NOT stamp `isMain` positionally at all; the flag SHALL be assigned only from the resolved main checkout, so a path that never reaches the resolution cannot inherit a positional `true`. The resolved main checkout used here SHALL carry the same `.git`-path-segment rejection the operational anchor carries, so a repository-configured working-tree path pointing at a git directory cannot mark that record as the main checkout. When no main checkout resolves (a bare hub), NO entry SHALL be `isMain`; the `bare` flag remains the signal for the hub record.

This narrows `isMain` from "exactly one" to "at most one" and is therefore NOT a purely additive change: clients that assume a main entry always exists SHALL be updated in the same change. Specifically, a client surface listing worktrees SHALL NOT collapse to an empty default view when no entry is `isMain`, and SHALL NOT offer a removal affordance (per-row control or batch selection) for a bare repository's hub record merely because that record is no longer flagged `isMain`.

#### Scenario: Repository with main + two worktrees
- **WHEN** `GET /api/git/worktrees?cwd=/repo/.worktrees/feat-x` is called on a repo with two worktrees
- **THEN** the response SHALL list 3 entries (main + 2 worktrees)
- **AND** exactly one entry SHALL have `isMain: true`
- **AND** the result SHALL be the same regardless of which worktree's path was passed as `cwd`

#### Scenario: Repository with no extra worktrees
- **WHEN** the repo has only the main checkout
- **THEN** the response SHALL be `{ worktrees: [ { isMain: true, ... } ] }` (one entry)

#### Scenario: Detached worktree
- **WHEN** a worktree was created with a detached HEAD
- **THEN** its entry SHALL have `branch: null` and `detached: true`

#### Scenario: Not a git repository
- **WHEN** the cwd is not inside a git repository
- **THEN** the response SHALL be `{ success: false, error: "not_a_repo" }`

#### Scenario: Localhost-only
- **WHEN** the request originates from a non-loopback address and is not in the trusted bypass set
- **THEN** the response SHALL be the standard auth-block envelope

#### Scenario: Stale registration is reported as missing
- **WHEN** a registered worktree's directory has been deleted outside git
- **THEN** that entry SHALL be reported with `exists: false`
- **AND** every entry whose directory is present SHALL be reported with `exists: true`

#### Scenario: Field is additive
- **WHEN** an existing client that does not read `exists` consumes the response
- **THEN** its behaviour SHALL be unchanged
- **AND** no protocol version bump SHALL be required

#### Scenario: Client tolerates a list with no main entry
- **GIVEN** a bare repository, for which no entry is `isMain`
- **WHEN** a client surface that selects the main entry renders the list
- **THEN** it SHALL render without error
- **AND** it SHALL NOT dereference an absent main entry

#### Scenario: Default view is not empty when no entry is main
- **GIVEN** a bare repository with one linked worktree, so no entry is `isMain`
- **WHEN** the worktree list renders in its default (unfiltered) view
- **THEN** the registered entries SHALL be visible
- **AND** the list SHALL NOT require a reveal control to show them

#### Scenario: Bare hub record offers no removal affordance
- **GIVEN** a bare repository whose hub record has `bare: true` and `isMain: false`
- **WHEN** the worktree list renders
- **THEN** that record SHALL NOT offer a per-row removal control
- **AND** it SHALL NOT be selectable for batch removal

#### Scenario: Bare hub record is never reported as main
- **GIVEN** a bare repository with one linked worktree
- **WHEN** the endpoint is called from the linked worktree
- **THEN** the bare hub entry SHALL have `isMain: false` and `bare: true`
- **AND** no entry SHALL have `isMain: true`

#### Scenario: Submodule never stamps a git-dir row main
- **GIVEN** `cwd` is inside a submodule
- **WHEN** the endpoint is called
- **THEN** no entry under `<super>/.git/` SHALL have `isMain: true`
- **AND** when the submodule's working tree appears as a record, that record SHALL be the main entry; git reports the main registration at the module git-dir path, so typically NO entry is main (the shape is "at most one", not "exactly one")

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

### Requirement: Four worktree-lifecycle endpoints registered
The server SHALL register the four new endpoints under `/api/git/worktree/*` defined in the `worktree-lifecycle` capability:

- `POST /api/git/worktree/remove`
- `POST /api/git/worktree/merge`
- `POST /api/git/worktree/push`
- `POST /api/git/worktree/pr`
- `GET /api/git/worktree/diff-stat`

Every route SHALL apply `validateCwd`, which admits the `cwd` with the shared cwd admission guard before any other check (see "Git endpoints admit the cwd before endpoint-specific validation"), and SHALL be gated on loopback / trusted-bypass like the existing `POST /api/git/worktree` (create) route.

#### Scenario: All routes accept POST/GET shape from existing dialog
- **WHEN** any of the four routes is called with a valid cwd
- **THEN** the request body shape SHALL match what `git-api.ts` client helpers send

#### Scenario: Non-loopback origin rejected
- **WHEN** the request originates from a non-loopback address and is not in the trusted bypass set
- **THEN** the response SHALL be the standard auth-block envelope

### Requirement: Orphan worktree path cleanup endpoint
The server SHALL expose `POST /api/git/worktree/orphan-cleanup` (localhost-gated) accepting `{ cwd: string, path: string }`. The endpoint SHALL delete `path` from disk if and only if ALL of the following hold:

- the repository containing `cwd` has a resolved main checkout (see "Worktree operations anchor at the resolved main checkout"),
- `path` is inside that resolved main checkout (anti-traversal), compared both logically and AFTER resolving symbolic links on both the target and the anchor,
- `path` exists and is a directory,
- `path` is NOT present in `git worktree list --porcelain` for `cwd`,
- `path` does NOT contain any `.git` entry (file or directory) at its top level,
- `path` contains no more than 20 files (default cap),
- no single file at `path` exceeds 1 MB (default cap).

The containment anchor SHALL be the resolved main checkout, not the request `cwd` and not the parent of the git common directory — an orphan directory SHALL remain cleanable from any worktree of the repository, and SHALL NOT be cleanable through a git directory's unrelated parent.

Refusals SHALL return stable error codes: `outside_repo`, `not_a_directory`, `looks_like_worktree`, `too_many_files`, `file_too_large`, `not_orphan` (path is in worktree list — refuse), `fs_failed` (a filesystem operation failed for a reason other than the target being absent — including a symlink resolution that fails with anything but a not-found error). On success the endpoint returns `{ ok: true }`.

The guards SHALL be evaluated in an order that keeps each refusal truthful: the logical containment test SHALL precede the existence check, the existence check SHALL precede symlink resolution, and symlink resolution SHALL precede the remaining guards. The relative order of the existing guards among themselves SHALL be preserved, so that an input matching several guards keeps the code it returns today. Resolving symbolic links on a path that does not exist fails, and that failure SHALL NOT be reported as `outside_repo` when the correct refusal is `not_a_directory`. A symlink resolution that fails for any other reason SHALL be refused with `fs_failed`, never passed. When the target passes the existence check but is gone by the time symbolic links are resolved, the endpoint SHALL refuse with `not_a_directory`; a target that disappears mid-check SHALL NOT fall through to any later guard, and SHALL NOT be reported as success.

The endpoint is designed for one purpose: unblocking the worktree-spawn dialog when a previous failed attempt left an orphan directory. It is deliberately conservative — anything that looks like real work refuses.

#### Scenario: Cleanup succeeds on small orphan dir
- **WHEN** `path` exists, is a directory, contains only 2 stray files (e.g. `tsconfig.json`, `vitest.config.ts`), has no `.git` entry, and is NOT in the worktree list
- **THEN** the endpoint SHALL delete the directory recursively and return `{ ok: true }` with HTTP 200

#### Scenario: Refuse on registered worktree
- **WHEN** `path` IS present in `git worktree list --porcelain`
- **THEN** the endpoint SHALL refuse with code `not_orphan` and HTTP 409
- **THEN** the directory SHALL NOT be touched

#### Scenario: Refuse when .git entry present
- **WHEN** the orphan dir contains a top-level `.git` file or directory
- **THEN** the endpoint SHALL refuse with code `looks_like_worktree` and HTTP 409

#### Scenario: Refuse on too many files
- **WHEN** the orphan dir contains more than 20 files at any depth
- **THEN** the endpoint SHALL refuse with code `too_many_files` and HTTP 409

#### Scenario: Refuse on large file
- **WHEN** any file inside the orphan dir exceeds 1 MB
- **THEN** the endpoint SHALL refuse with code `file_too_large` and HTTP 409

#### Scenario: Missing path refuses as not_a_directory, not outside_repo
- **GIVEN** `path` is inside the resolved main checkout but does not exist on disk
- **WHEN** the endpoint is called
- **THEN** the endpoint SHALL refuse with code `not_a_directory`
- **AND** it SHALL NOT refuse with `outside_repo` or surface an unhandled error

#### Scenario: Refuse on path-traversal attempt
- **WHEN** `path` is not under the resolved main checkout (e.g. `/etc/passwd` or `../../somewhere`)
- **THEN** the endpoint SHALL refuse with code `outside_repo` and HTTP 400

#### Scenario: Refuse a symlink that escapes the anchor
- **GIVEN** `path` is inside the resolved main checkout but is a symbolic link whose target resolves outside it
- **WHEN** the endpoint is called
- **THEN** the endpoint SHALL refuse with code `outside_repo` and HTTP 400
- **AND** neither the link nor its target SHALL be deleted

#### Scenario: Refuse when no main checkout resolves
- **GIVEN** `cwd` is inside a bare repository or a worktree of a bare hub
- **WHEN** the endpoint is called
- **THEN** the endpoint SHALL refuse with code `outside_repo` and HTTP 400
- **AND** nothing SHALL be deleted

#### Scenario: Target removed mid-check refuses as not_a_directory
- **GIVEN** `path` passes the existence check but is deleted before symbolic links are resolved
- **WHEN** the endpoint continues
- **THEN** the endpoint SHALL refuse with code `not_a_directory`
- **AND** it SHALL NOT return success and SHALL NOT evaluate the later guards

#### Scenario: Unreadable symlink refuses rather than passing
- **GIVEN** `path` is inside the resolved main checkout and exists, but symlink resolution fails for a reason other than the path being absent
- **WHEN** the endpoint is called
- **THEN** the endpoint SHALL refuse with code `fs_failed`
- **AND** nothing SHALL be deleted

#### Scenario: Orphan under a submodule checkout is cleanable
- **GIVEN** `cwd` is inside a submodule and `path` is an orphan directory inside that submodule's working tree
- **WHEN** the endpoint is called and every other guard passes
- **THEN** the endpoint SHALL delete the directory and return `{ ok: true }`

### Requirement: path_exists envelope carries orphanLikely
The `POST /api/git/worktree` endpoint SHALL extend its `path_exists` error envelope with a boolean `orphanLikely` field. The field SHALL be `true` when the target path exists on disk but is NOT present in `git worktree list --porcelain`, and `false` otherwise (including when the path IS a registered worktree).

#### Scenario: Orphan dir collision sets orphanLikely true
- **WHEN** the target path exists on disk and is NOT a registered worktree
- **THEN** the response body SHALL be `{ ok: false, code: "path_exists", orphanLikely: true, ... }`

#### Scenario: Registered-worktree collision sets orphanLikely false
- **WHEN** the target path IS already a registered worktree
- **THEN** the response body SHALL be `{ ok: false, code: "path_exists", orphanLikely: false, ... }`

### Requirement: Worktree init-status endpoint

The server SHALL expose `GET /api/git/worktree/init-status` (localhost-only) reporting whether a checkout needs initialization per its declared hook. Query/body carries `cwd`. The server SHALL validate `cwd`, resolve the repo root, and `readInitHook(repoRoot)`.

- When no hook is declared, respond `{ success: true, data: { hasHook: false, configured: boolean } }`, where `configured` distinguishes an unconfigured directory from a configured project that simply declares no `worktreeInit` hook:
  - `configured: false` when the resolved config root is `null` (no reachable `.pi/settings.json`) — the directory is not yet a pi project.
  - `configured: true` when a config root resolves and `<configRoot>/.pi/settings.json` exists but declares no (valid) `worktreeInit` hook — the directory is already a pi project.
- When a hook is declared but NOT trusted, respond `{ success: true, data: { hasHook: true, trusted: false } }` WITHOUT evaluating the gate (the gate is repo-declared bash and SHALL NOT run before TOFU trust).
- When a hook is declared AND trusted, evaluate the gate (using the cache) and respond `{ success: true, data: { hasHook: true, needsInit: boolean, trusted: true } }`.

The `configured` field SHALL be present only on `hasHook: false` responses; it SHALL be absent when `hasHook` is `true`. The endpoint replaces the removed `GET /api/git/worktree/bootstrap-status`.

#### Scenario: Unconfigured directory reports configured false

- **WHEN** `init-status` is requested for a directory with no reachable `.pi/settings.json` (config root is `null`)
- **THEN** the response SHALL be `{ success: true, data: { hasHook: false, configured: false } }`

#### Scenario: Configured project without a hook reports configured true

- **WHEN** `init-status` is requested for a checkout whose resolved config root has a `.pi/settings.json` that declares no valid `worktreeInit` hook
- **THEN** the response SHALL be `{ success: true, data: { hasHook: false, configured: true } }`

#### Scenario: Hook present but untrusted does not run the gate

- **WHEN** `init-status` is requested for a checkout whose hook is not yet trusted
- **THEN** the server SHALL NOT spawn the gate
- **AND** the response SHALL be `{ hasHook: true, trusted: false }` with no `needsInit`
- **AND** the response SHALL NOT include a `configured` field

#### Scenario: Hook present + trusted, gate says needs init

- **WHEN** the hook is trusted AND the gate exits `0` for the checkout
- **THEN** the response SHALL include `{ hasHook: true, needsInit: true, trusted: true }`

#### Scenario: Hook present, gate says no init

- **WHEN** the gate exits non-zero for the checkout
- **THEN** the response SHALL include `{ hasHook: true, needsInit: false }`

#### Scenario: Localhost-only

- **WHEN** the request originates from a non-loopback address not in the trusted bypass set
- **THEN** the response SHALL be the standard auth-block envelope

### Requirement: Worktree init endpoint

The server SHALL expose `POST /api/git/worktree/init` (localhost-only) running the declared hook for a checkout. Request body carries `cwd` and optional `requestId` for progress streaming. The endpoint SHALL NOT record trust: trust is recorded only over WebSocket (`worktree-init-hook`).

The endpoint SHALL:
1. Validate `cwd`. When `confirmHash` is present with any value, respond 400 `{ success: false, code: "confirm_over_ws" }` before hook lookup, recording and running nothing. Then `readInitHook(repoRoot)`. When no hook → `{ success: true, data: { ran: false, skippedReason: "no_hook" } }`.
2. Compute `hash(hook)`.
3. When `repoRoot + hash` is not trusted, respond `{ success: false, code: "init_untrusted", data: { hook, hash } }` WITHOUT executing.
4. When trusted, run the hook (script or detached agent), invalidate the gate cache for the checkout, stream `worktree_init_progress` to the requesting browser (when `requestId` + registry present), and respond with the run result.

Stable codes: `confirm_over_ws`, `init_untrusted`, `init_failed`, `no_hook`.

#### Scenario: Untrusted run returns confirm payload

- **WHEN** `POST /api/git/worktree/init` is called for an untrusted hook without `confirmHash`
- **THEN** the hook SHALL NOT execute
- **AND** the response SHALL be `{ success: false, code: "init_untrusted", data: { hook, hash } }`

#### Scenario: Confirm over HTTP is refused

- **WHEN** the request for a valid `cwd` includes `confirmHash`, whether it equals the current hook hash, differs from it, or is empty or `null`
- **THEN** the response SHALL be 400 with code `confirm_over_ws`
- **AND** no trust SHALL be recorded and no hook SHALL run, even when the hook is already trusted

#### Scenario: Confirm then run

- **GIVEN** the hook was trusted through `worktree_init_confirm`
- **WHEN** the endpoint is called without `confirmHash`
- **THEN** it SHALL execute the hook and respond with the run result

#### Scenario: Script hook success

- **WHEN** a trusted `script` hook exits `0`
- **THEN** the response SHALL be `{ success: true, data: { ran: true, durationMs } }`
- **AND** the gate cache for the checkout SHALL be invalidated

#### Scenario: Script hook failure surfaces stderr

- **WHEN** a trusted `script` hook exits non-zero
- **THEN** the response SHALL be `{ success: false, code: "init_failed", stderr }`

#### Scenario: No hook declared

- **WHEN** `init` is requested for a checkout whose repo declares no `worktreeInit`
- **THEN** the response SHALL be `{ success: true, data: { ran: false, skippedReason: "no_hook" } }`

#### Scenario: Localhost-only

- **WHEN** the request originates from a non-loopback address not in the trusted bypass set
- **THEN** the response SHALL be the standard auth-block envelope

### Requirement: List pull requests endpoint

The server SHALL expose `GET /api/git/pull-requests?cwd=…` returning the open pull requests for the repository at `cwd`. The endpoint SHALL run behind the `networkGuard` preHandler and SHALL resolve the `gh` binary via the tool registry before invoking it.

The handler SHALL shell out to `gh pr list --json number,title,headRefName,headRefOid,author,isDraft,isCrossRepository,statusCheckRollup --limit 100`, parse the result into a `PullRequestInfo[]`, and collapse each PR's `statusCheckRollup` into a single `checkRollup` summary (`"passing" | "failing" | "pending" | "none"`).

`gh` failures SHALL map to stable codes consistent with the existing PR-create route: `gh_not_found` when the binary is unresolved, `gh_not_authed` when authentication fails, `no_remote` when no GitHub remote is configured.

#### Scenario: Successful list

- **WHEN** a client requests `GET /api/git/pull-requests?cwd=<repo>` for a repo with open PRs and an authenticated `gh`
- **THEN** the response SHALL be `{ success: true, data: PullRequestInfo[] }`
- **AND** each entry SHALL carry `number`, `title`, `headRefName`, `headRefOid`, `author`, `isDraft`, `isCrossRepository`, and `checkRollup`

#### Scenario: gh binary not found

- **WHEN** the `gh` binary cannot be resolved via the tool registry
- **THEN** the response SHALL be a failure envelope with code `gh_not_found` and HTTP status 400
- **AND** no `gh` subprocess SHALL be spawned

#### Scenario: gh not authenticated

- **WHEN** `gh pr list` fails because the user is not authenticated
- **THEN** the response SHALL be a failure envelope with code `gh_not_authed` and HTTP status 401

#### Scenario: No GitHub remote

- **WHEN** the repository has no GitHub remote configured
- **THEN** the response SHALL be a failure envelope with code `no_remote` and HTTP status 400

#### Scenario: Invalid cwd

- **WHEN** the `cwd` query parameter fails validation
- **THEN** the response SHALL be a failure envelope with HTTP status 400 and SHALL NOT invoke `gh`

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

### Requirement: Active worktree-inits endpoint
The server SHALL expose `GET /api/git/worktree/active-inits` returning the current
worktree-init runs known to the cwd-keyed registry: all `running` entries plus any terminal
entries still within their retention TTL.

#### Scenario: Reports a running run
- **WHEN** an init run for `cwd` is in flight and `GET /api/git/worktree/active-inits` is called
- **THEN** the response SHALL include an entry for `cwd` with `phase: "running"`, `startedAt`, and the latest `lastLine` when available

#### Scenario: Reports a recent terminal run
- **WHEN** a run for `cwd` finished within the retention TTL
- **THEN** the response SHALL include an entry for `cwd` with `phase: "done"` or `phase: "failed"` (with `code` on failure)

#### Scenario: Omits expired and absent runs
- **WHEN** no run for a `cwd` is running and none finished within the TTL
- **THEN** the response SHALL NOT include an entry for that `cwd`

### Requirement: Worktree-init progress channel is cwd-addressable
The worktree-init progress channel SHALL accept subscriptions addressed by `cwd` in addition
to the existing client-minted `requestId`, and progress/done/failed messages SHALL carry the
run's `cwd`. The existing `requestId`-addressed delivery SHALL continue to work for
back-compat.

#### Scenario: cwd subscription receives events
- **WHEN** a client sends `worktree_init_subscribe` addressed by `cwd`
- **THEN** the server SHALL deliver subsequent progress/done/failed events for that run to the subscriber
- **AND** each message SHALL include the run's `cwd`

#### Scenario: requestId subscription still works
- **WHEN** a client subscribes by the legacy `requestId`
- **THEN** the server SHALL still deliver that run's events to the requestId subscriber

### Requirement: Two additional worktree-lifecycle endpoints registered

The git routes SHALL register, alongside the existing worktree-lifecycle routes
(`remove`, `merge`, `push`, `pr`, `diff-stat`):

- `POST /api/git/worktree/remove-batch`
- `POST /api/git/worktree/prune`

Both SHALL carry the same `networkGuard` preHandler and the same `validateCwd`
containment the existing `POST /api/git/worktree/remove` carries — applied **per
item** for `remove-batch`, since its body is a caller-supplied array of paths.

#### Scenario: Both endpoints are registered
- **WHEN** the server boots with git routes registered
- **THEN** `POST /api/git/worktree/remove-batch` and `POST /api/git/worktree/prune` SHALL respond (not 404)

#### Scenario: Endpoints are network-guarded
- **WHEN** either endpoint is called from a request the `networkGuard` denies
- **THEN** the call SHALL be rejected by the guard before any git command runs

#### Scenario: Batch body must be an array
- **WHEN** `remove-batch` is called with a body whose item list is absent or not an array
- **THEN** the response SHALL be `400` with a stable validation code
- **AND** no git command SHALL run

#### Scenario: Batch size is capped
- **WHEN** `remove-batch` is called with more items than the documented cap
- **THEN** the response SHALL be `400` with a stable code naming the cap
- **AND** no git command SHALL run

The cap is required because `removeWorktree` uses `execSync`: an uncapped array
blocks the event loop for N sequential git invocations (2N with `deleteBranch`)
on a server that also hosts two WebSocket servers.

### Requirement: Worktree operations anchor at the resolved main checkout

Every server-side worktree operation SHALL derive the repository's main
checkout from the shared checkout-root resolver (the `mainCheckout` fact of
`packages/shared/src/platform/git.ts`), and SHALL NOT derive it from the parent
directory of `git rev-parse --git-common-dir`.

The resolved main checkout SHALL additionally be rejected by the server when it
carries a `.git` path SEGMENT (exact component equality; a checkout located at
`/work/app.git` SHALL NOT be rejected).

When no main checkout resolves — a bare repository, a worktree of a bare hub,
an inconclusive probe, or a rejected `.git`-segment path — the operation SHALL
REFUSE with its established error code and SHALL NOT substitute the request
`cwd`, the containing checkout, or any path derived from the git directory:

- `POST /api/git/worktree` and `POST /api/git/worktree/from-pr` SHALL return
  `not_a_repo` and SHALL NOT derive or create a worktree path — including when
  an explicit `path` was supplied, because the anchor also bounds where a
  worktree may be created;
- `POST /api/git/worktree/{merge,prune}` and
  `GET /api/git/worktree/diff-stat` SHALL return `not_a_worktree`;
- `POST /api/git/worktree/{remove,remove-batch}` SHALL refuse via the
  removal-guard classification below, which owns their refusal codes; the
  generic `not_a_worktree` SHALL NOT be returned by those endpoints for an
  unresolved main checkout;
- `POST /api/git/worktree/orphan-cleanup` SHALL return `outside_repo`.

`POST /api/git/worktree/push` and `POST /api/git/worktree/pr` SHALL NOT be
made to depend on the resolved main checkout. Both operate entirely within the
request `cwd` (`git push`, `gh pr create`) and succeed today in states where no
main checkout resolves; requiring an anchor they never consumed would remove
working behaviour. Any residual unread main-checkout resolution in those paths
SHALL be deleted rather than converted into a refusal.

The resolution SHALL be performed at most ONCE PER DISTINCT `cwd` per request
and threaded to the operation, and SHALL be issued with an explicit per-probe
timeout suited to a request path rather than the default batch-job budget. A
batch endpoint that classifies per item resolves once per item `cwd`; it SHALL
NOT resolve the same `cwd` twice within one request. The cwd admission guard's own
main-checkout derivation (see `core-cwd-admission`) is a guard probe that runs
before the operation and is not counted as this resolution.

#### Scenario: Submodule checkout resolves to the submodule working tree
- **GIVEN** `cwd` is inside a submodule whose git dir is `<super>/.git/modules/<name>`
- **WHEN** any worktree operation resolves the main checkout for that `cwd`
- **THEN** the resolved path SHALL be the submodule's working tree
- **AND** it SHALL NOT be a path under `<super>/.git/`

#### Scenario: Worktree of a submodule resolves to the submodule working tree
- **GIVEN** `cwd` is a linked worktree created from inside a submodule
- **WHEN** any worktree operation resolves the main checkout for that `cwd`
- **THEN** the resolved path SHALL be the submodule's working tree

#### Scenario: Separate-git-dir checkout resolves to its working tree
- **GIVEN** a checkout created with `--separate-git-dir`, whose git dir lives outside the checkout
- **WHEN** any worktree operation resolves the main checkout for that `cwd`
- **THEN** the resolved path SHALL be the checkout itself
- **AND** it SHALL NOT be the parent directory of the separate git dir

#### Scenario: Worktree of a bare hub refuses rather than guessing a root
- **GIVEN** `cwd` is a linked worktree of a bare repository
- **WHEN** `POST /api/git/worktree/merge` is called for that `cwd`
- **THEN** the response SHALL be a refusal with code `not_a_worktree`
- **AND** no git command SHALL be run against the bare hub's parent directory

#### Scenario: Removal endpoints use the guard code, not the generic one
- **GIVEN** `cwd` is a linked worktree of a bare repository
- **WHEN** `POST /api/git/worktree/remove` is called for that `cwd`
- **THEN** the refusal code SHALL be `main_checkout_unresolved`
- **AND** it SHALL NOT be `not_a_worktree`

#### Scenario: Create refuses instead of deriving a path under a git dir
- **GIVEN** a `cwd` for which no main checkout resolves
- **WHEN** `POST /api/git/worktree` is called without an explicit `path`
- **THEN** the response SHALL be `not_a_repo`
- **AND** no directory SHALL be created on disk

#### Scenario: Create with an explicit path also refuses when unresolved
- **GIVEN** `cwd` is inside a bare repository, so no main checkout resolves
- **WHEN** `POST /api/git/worktree` is called WITH an explicit `path`
- **THEN** the response SHALL be `not_a_repo`
- **AND** no directory SHALL be created on disk

#### Scenario: Push and PR still work where no main checkout resolves
- **GIVEN** `cwd` is a linked worktree of a bare hub, so no main checkout resolves
- **WHEN** `POST /api/git/worktree/push` or `POST /api/git/worktree/pr` is called
- **THEN** the operation SHALL proceed against `cwd` as it does today
- **AND** it SHALL NOT be refused with `not_a_worktree`

#### Scenario: Merge and diff-stat refuse with 400, not 500
- **GIVEN** a `cwd` for which no main checkout resolves
- **WHEN** `POST /api/git/worktree/merge` or `GET /api/git/worktree/diff-stat` is called
- **THEN** the response code SHALL be `not_a_worktree` with HTTP 400
- **AND** it SHALL NOT be the previous `git_failed` with HTTP 500

#### Scenario: Resolved root carrying a .git segment is rejected
- **GIVEN** a repository whose repo-local `core.worktree` points at a path containing a `.git` path component
- **WHEN** a worktree operation resolves the main checkout for that `cwd`
- **THEN** the resolution SHALL be treated as unresolved
- **AND** the operation SHALL refuse with its established error code

#### Scenario: Admission derivation is not the anchor resolution
- **WHEN** a remove request names a sessionless linked worktree of a pinned repository, so admission derives its main checkout
- **THEN** the remove operation SHALL still resolve its anchor at most once for that `cwd`

### Requirement: Main-worktree removal guard fails closed

The removal endpoints (`POST /api/git/worktree/remove` and
`POST /api/git/worktree/remove-batch`) SHALL classify each requested `cwd` as
exactly one of `main`, `removable`, or `unresolved`, derived from the shared
resolver rather than from a path equality against a derived root:

- resolver returns no result (non-repo, failed probe) → `unresolved`;
- the cwd is NOT a linked worktree (main checkout, a subdirectory of it, a
  submodule, a `--separate-git-dir` checkout, a bare repository) → `main`;
- the cwd IS a linked worktree but its OWN checkout root did not resolve (an
  inconclusive working-tree probe) → `unresolved`, even when a main checkout
  resolved from configuration — a partially-answered probe SHALL NOT authorise
  a delete;
- the cwd IS a linked worktree but no main checkout resolves, or the resolved
  main checkout carries a `.git` path segment → `unresolved`;
- the cwd IS a linked worktree with a plausible resolved main checkout →
  `removable`.

Only `removable` SHALL proceed to `git worktree remove`. `main` SHALL be
refused with code `is_main_worktree` and HTTP 400. `unresolved` SHALL be
refused with code `main_checkout_unresolved` and HTTP 400. A refusal SHALL NOT
delete, sweep, or modify anything on disk. The two refusals SHALL NOT be
collapsed into one code: "this is the main worktree" is not a truthful reason
for a repository whose main checkout could not be resolved.

In `remove-batch`, the classification SHALL be per item, SHALL NOT abort the
batch, and SHALL be reported in the item's `code` field in input order.

#### Scenario: Worktree of a bare hub is refused, not removed
- **GIVEN** `cwd` is a linked worktree of a bare repository, so no main checkout resolves
- **WHEN** `POST /api/git/worktree/remove` is called for that `cwd`
- **THEN** the response SHALL be `{ success: false, code: "main_checkout_unresolved" }` with HTTP 400
- **AND** the worktree directory SHALL still exist on disk

#### Scenario: Subdirectory of the main checkout is classified main
- **GIVEN** `cwd` is `<main>/src`, a subdirectory of the main checkout
- **WHEN** `POST /api/git/worktree/remove` is called for that `cwd`
- **THEN** the response SHALL be code `is_main_worktree` with HTTP 400
- **AND** no `git worktree remove` SHALL be invoked

#### Scenario: Submodule checkout is classified main
- **GIVEN** `cwd` is a submodule working tree (not a linked worktree)
- **WHEN** `POST /api/git/worktree/remove` is called for that `cwd`
- **THEN** the response SHALL be code `is_main_worktree` with HTTP 400

#### Scenario: Inconclusive working-tree probe is refused
- **GIVEN** `cwd` is a linked worktree whose main checkout resolves from repository configuration
- **AND** the working-tree probe for `cwd` itself yields no result
- **WHEN** `POST /api/git/worktree/remove` is called for that `cwd`
- **THEN** the response SHALL be code `main_checkout_unresolved` with HTTP 400
- **AND** nothing SHALL be deleted

#### Scenario: Ordinary linked worktree is still removable
- **GIVEN** `cwd` is a linked worktree of an ordinary checkout
- **WHEN** `POST /api/git/worktree/remove` is called for that `cwd`
- **THEN** the removal SHALL proceed as before

#### Scenario: Batch reports per-item classification without aborting
- **GIVEN** a batch of three items: an ordinary linked worktree, a main checkout, and a worktree of a bare hub
- **WHEN** `POST /api/git/worktree/remove-batch` is called
- **THEN** the response SHALL contain three results in input order
- **AND** their codes SHALL be success, `is_main_worktree`, and `main_checkout_unresolved` respectively

### Requirement: Batch removal cap is configurable

The maximum number of items `POST /api/git/worktree/remove-batch` accepts SHALL
be read from dashboard configuration rather than being a compile-time constant.
The default SHALL remain 50, so an existing deployment that sets nothing keeps
today's behaviour exactly.

The configured value SHALL be clamped into a bounded range and SHALL fall back
to the default when absent or not a positive integer. Both ends of the range
are failure modes rather than preferences: a cap of zero disables an endpoint
the UI depends on, and an unbounded cap turns one request into an unbounded
sequence of blocking removals on the event loop.

A request whose item count exceeds the EFFECTIVE cap SHALL be rejected with the
existing stable code `batch_too_large`, and the error message SHALL name the
effective cap rather than a hardcoded number. No git command SHALL run for a
rejected batch.

This requirement changes only WHERE the cap comes from. Per-item
classification, input ordering, and the no-abort rule are unchanged.

#### Scenario: Unset configuration keeps the default cap
- **GIVEN** no batch cap is configured
- **WHEN** a batch of 50 items is posted
- **THEN** the batch SHALL be accepted
- **AND** a batch of 51 items SHALL be rejected with `batch_too_large`

#### Scenario: Configured cap is honoured at its boundary
- **GIVEN** the batch cap is configured to 10
- **WHEN** a batch of 10 items is posted
- **THEN** the batch SHALL be accepted
- **AND** a batch of 11 items SHALL be rejected with `batch_too_large`
- **AND** no git command SHALL run for the rejected batch

#### Scenario: Invalid configured cap falls back to the default
- **GIVEN** the batch cap is configured to a non-positive, non-integer, or non-numeric value
- **WHEN** a batch is posted
- **THEN** the effective cap SHALL be the default
- **AND** the endpoint SHALL NOT reject every batch, and SHALL NOT accept an unbounded one

#### Scenario: Rejection message names the effective cap
- **GIVEN** the batch cap is configured to a value other than the default
- **WHEN** an oversized batch is rejected
- **THEN** the error message SHALL state the effective cap
- **AND** it SHALL NOT state a stale hardcoded number

### Requirement: Caller-supplied git arguments never reach a shell
Every git and `gh` invocation performed on behalf of a worktree or branch
request that carries a caller-supplied value — branch name, base ref, remote
ref, worktree path, pull-request number, commit message — SHALL pass that value
as a discrete argv element to the child process with no shell interpreter on
any platform. The server SHALL NOT construct a command string from
caller-supplied values, and SHALL NOT rely on POSIX quoting to neutralise
shell metacharacters (`cmd.exe` treats single quotes as literal characters).
Exit-code handling, stable error codes, and timeouts SHALL be unchanged by the
invocation form.

Because a shell is no longer present to report a missing binary as exit status
`127` with a diagnostic on stderr, a spawn failure that carries no exit status
(`ENOENT` / `ENOTDIR` from the resolved binary path) SHALL be mapped to a
dedicated stable error code naming the missing tool rather than degrading to a
generic failure whose stderr is empty.

#### Scenario: Missing git binary reports a dedicated code
- **WHEN** a worktree request runs and the resolved `git` binary does not exist, so the spawn throws `ENOENT` with no exit status and no stderr
- **THEN** the response SHALL carry a stable error code identifying git as not found
- **AND** the server SHALL NOT crash and SHALL NOT report an empty-stderr generic failure

#### Scenario: Missing gh binary reports a dedicated code
- **WHEN** a create-pull-request request runs and the resolved `gh` binary does not exist
- **THEN** the response SHALL carry a stable error code identifying gh as not found

#### Scenario: No shell is interposed on Windows
- **WHEN** any migrated git or `gh` invocation is built with the platform reported as `win32`
- **THEN** the spawned argv[0] SHALL be the resolved binary path
- **AND** argv[0] SHALL NOT be `cmd.exe` and no `/d /s /c` argument sequence SHALL be present

#### Scenario: Branch name with a command separator is passed verbatim
- **WHEN** a create-worktree request names the branch `feat&calc`
- **THEN** git SHALL be invoked with `feat&calc` as a single argument
- **AND** no process other than git SHALL be started

#### Scenario: Merge with a metacharacter branch on Windows semantics
- **WHEN** a merge request targets a worktree whose branch is `x; echo pwned`
- **THEN** `git merge --no-ff` SHALL receive `x; echo pwned` as one argument
- **AND** the merge outcome SHALL be reported by git's exit status alone

#### Scenario: Diff-stat with a base containing spaces
- **WHEN** a diff-stat request resolves a base of `release 2026`
- **THEN** the range argument SHALL be a single argv element `release 2026..<branch>`

#### Scenario: Pull-request creation passes the title untouched
- **WHEN** a create-pull-request request carries a title containing `"` and `$(`
- **THEN** `gh pr create` SHALL receive the title as one argument with those characters intact

### Requirement: Git endpoints admit the cwd before endpoint-specific validation
Every `/api/git/*` endpoint that accepts a `cwd` SHALL admit it (see
`core-cwd-admission`) before any other check on it, other than presence and type. A cwd
that is not admitted SHALL be refused with `400 { success: false, code:
"cwd_unknown" }` and a message stating it is not a known folder and the
repository can be pinned. Admission SHALL take precedence over every
endpoint-specific outcome (e.g. `not_a_repo`).

#### Scenario: Unknown directory on worktree create
- **WHEN** a worktree create request names an existing directory that is not admitted
- **THEN** the response SHALL be 400 `cwd_unknown` with the not-a-known-folder message, and no `git worktree` command SHALL run

#### Scenario: Unknown directory on a mutating lifecycle endpoint
- **WHEN** a remove, prune, merge, push or PR-create request names an existing directory that is not admitted
- **THEN** the response SHALL be 400 `cwd_unknown`, and no git command SHALL run

#### Scenario: Unknown directory on git init
- **WHEN** a `POST /api/git/init` request names an existing directory that is not admitted
- **THEN** the response SHALL be 400 `cwd_unknown`, and no repository SHALL be created

#### Scenario: Unknown directory on branch checkout
- **WHEN** a `POST /api/git/checkout` request names an existing directory that is not admitted
- **THEN** the response SHALL be 400 `cwd_unknown`, and no git command SHALL run

#### Scenario: Unknown non-repository directory
- **WHEN** a HEAD request names an existing non-repository directory that is not admitted
- **THEN** the response SHALL be 400 `cwd_unknown`, not `not_a_repo`

#### Scenario: Known non-repository directory
- **WHEN** a HEAD request names a pinned directory that is not a git repository
- **THEN** the response SHALL be `not_a_repo` as before this change

### Requirement: Git cwd validation codes extend the stable code sets
An omitted cwd SHALL keep `cwd_invalid` "cwd required". An admitted cwd that does
not exist or is not a directory SHALL keep `cwd_invalid` with its existing
message. `cwd_unknown` and `cwd-admission-unavailable` SHALL extend every git
endpoint's set of stable error codes.

#### Scenario: Unknown missing path reveals no existence
- **WHEN** a git request names a path that does not exist and is not a known folder
- **THEN** the response SHALL be 400 `cwd_unknown`

#### Scenario: Known missing path keeps its message
- **WHEN** a git request names a session cwd whose directory was deleted
- **THEN** the response SHALL be 400 `cwd_invalid` with message `cwd does not exist`

#### Scenario: Omitted cwd unchanged
- **WHEN** a git request omits `cwd`
- **THEN** the response SHALL be 400 `cwd_invalid` with message `cwd required`

### Requirement: Git error bodies are redacted
Every git endpoint SHALL redact git-derived text (HTTP `error`, `message`, `stderr`, and the `worktree_init_failed` WebSocket message) before it reaches a client. Paths, home directory, URL userinfo and token-like secrets SHALL be relativized, masked or removed as the scenarios state, using specific token patterns only. A masked secret keeps its prefix plus `***`; a token is the prefix plus 20+ characters of `[A-Za-z0-9_-]`, not preceded by a word character. `code` values SHALL be unchanged.

#### Scenario: Repository path is made relative
- **WHEN** a git failure's stderr contains `/home/u/proj/src/a.ts` and the operation's repository root is `/home/u/proj`
- **THEN** the response SHALL carry `src/a.ts` in place of the absolute path
- **AND** the `code` field SHALL be the same value as before redaction

#### Scenario: Repository root itself becomes a dot
- **WHEN** a git failure's stderr names exactly the operation's repository root `/home/u/proj`
- **THEN** the response SHALL carry `.` in its place

#### Scenario: Home and foreign paths are masked
- **WHEN** an error text contains `/home/u/.ssh/config` and `/var/secret/x`, and the home directory is `/home/u`
- **THEN** the response SHALL show `~/.ssh/config` and a placeholder for `/var/secret/x`

#### Scenario: Remote URL credentials are removed
- **WHEN** a push or fetch error contains `https://user:tok@github.com/o/r.git`
- **THEN** the response SHALL NOT contain `user` or `tok`, and SHALL still name `github.com/o/r.git`

#### Scenario: SSH URL password is removed, user kept; scp form unchanged
- **WHEN** an error text contains `ssh://git:secret@github.com/o/r.git` and `git@github.com:o/r.git`
- **THEN** the response SHALL NOT contain `secret`, SHALL still contain `ssh://git@github.com/o/r.git`, and SHALL carry the scp-style remote unchanged

#### Scenario: Password-less userinfo is removed
- **WHEN** an error text contains `https://deploytoken@github.com/o/r.git`
- **THEN** the response SHALL NOT contain `deploytoken`, and SHALL still name `github.com/o/r.git`

#### Scenario: Token-like secrets are masked
- **WHEN** an error text contains a token-like secret such as a `ghp_`-, `github_pat_`-, `glpat-`- or `sk-`-prefixed token, or `Bearer <token>`
- **THEN** the response SHALL show the secret masked as its prefix followed by `***`, for example `ghp_***`

#### Scenario: Short or embedded lookalikes are not masked
- **WHEN** an error text contains `ghp_abc` (fewer than 20 token characters after the prefix) or `xghp_` followed by 20 or more token characters (a word character before the prefix)
- **THEN** the response SHALL carry that text unchanged

#### Scenario: Commit SHAs are preserved
- **WHEN** an error text contains a full 40-character commit hash such as `0123456789abcdef0123456789abcdef01234567`
- **THEN** the response SHALL carry the hash unchanged

#### Scenario: Worktree init failure message is redacted
- **WHEN** a worktree init hook fails and the server broadcasts `worktree_init_failed`
- **THEN** the message text SHALL be redacted by the same rules

#### Scenario: Hook output stays readable
- **WHEN** a commit hook prints a diagnostic that contains no paths or secrets
- **THEN** the `stderr` field SHALL carry that output unchanged

### Requirement: Redaction follows mapping and the operation's repository root
Redaction SHALL be applied to every outbound string AFTER server-side mapping (including the worktree-init hint derived from init stderr). Paths SHALL be made relative to the repository or worktree root the git operation ran in, not the request cwd or a value read at broadcast time. Users see the redacted text; this loss of detail is accepted.

#### Scenario: Worktree operation is relative to its own root
- **WHEN** a worktree operation runs in `/home/u/proj-wt` for a request whose cwd is `/home/u/proj`, and stderr names `/home/u/proj-wt/x.ts`
- **THEN** the response SHALL carry `x.ts`, not an absolute path

#### Scenario: Mapped init hint is redacted after mapping
- **WHEN** init stderr is mapped to a user-facing hint and either the raw stderr or the hint contains an absolute path or credential
- **THEN** both the `stderr` field and the hint SHALL be redacted

### Requirement: Caller-supplied refs are never parsed as options
Every git endpoint that passes a caller-supplied ref, commit-ish, new branch name, base hint or worktree path to git SHALL reject a PRESENT value that is not a string, begins with `-`, or contains a control character (C0 `0x00`–`0x1F` or DEL `0x7F`), with HTTP 400 and `code: "invalid_ref"`, before any git process starts. A missing required field (absent, `null` or empty string) SHALL keep the endpoint's existing missing-parameter response, not `invalid_ref`.

#### Scenario: Leading dash is refused
- **WHEN** a worktree-create request carries base `--upload-pack=x`
- **THEN** the server SHALL return 400 `invalid_ref` and SHALL NOT run git

#### Scenario: Control characters are refused
- **WHEN** a ref contains a newline, tab, NUL or DEL (`0x7F`) character
- **THEN** the server SHALL return 400 `invalid_ref`

#### Scenario: Non-string ref is refused
- **WHEN** a present ref field is a number, object or array
- **THEN** the server SHALL return 400 `invalid_ref`

#### Scenario: All caller ref inputs are covered
- **WHEN** an option-like value is supplied as the checkout commit-ish or the worktree path
- **THEN** each SHALL be refused with 400 `invalid_ref`

#### Scenario: Orphan-cleanup, PR-worktree and worktree-remove inputs are covered
- **WHEN** an option-like or control-character value is supplied as a ref or path to an orphan-cleanup, PR-worktree or worktree-remove request
- **THEN** the server SHALL return 400 `invalid_ref` and SHALL NOT run git

#### Scenario: Ordinary refs still work
- **WHEN** a request carries `feature/x`, `origin/main`, or a full commit hash
- **THEN** it SHALL be accepted and processed as before

### Requirement: Derived and optional git arguments are validated
A name derived from caller input (the local name after stripping a remote prefix) and a new branch name (`-b` value) SHALL satisfy the same rules as direct refs; an empty derived name SHALL be `invalid_ref`. A base hint SHALL be validated when set and re-validated where used. A worktree path is optional: absent uses the default; present is validated.

#### Scenario: Derived local name is validated
- **WHEN** a checkout request carries `origin/-x`, so the local name after the remote prefix is stripped is `-x`
- **THEN** the server SHALL return 400 `invalid_ref` and SHALL NOT run git

#### Scenario: Derived empty name is refused
- **WHEN** a checkout request carries `origin/`, so nothing remains after the remote prefix is stripped
- **THEN** the server SHALL return 400 `invalid_ref` and SHALL NOT run git

#### Scenario: New branch name is validated
- **WHEN** a worktree-create request carries `newBranch: "--detach"`
- **THEN** the server SHALL return 400 `invalid_ref` and SHALL NOT run git

#### Scenario: Optional worktree path
- **WHEN** a worktree-create request omits the path
- **THEN** the default worktree path SHALL be used
- **AND** WHEN the request carries a path beginning with `-`, the server SHALL return 400 `invalid_ref`

#### Scenario: Invalid base hint over WebSocket is not stored
- **WHEN** a client message sets a base hint beginning with `-`
- **THEN** the hint SHALL NOT be stored, SHALL be logged, and the client SHALL receive no error for it

#### Scenario: Stored base hint is re-validated at use
- **WHEN** a stored base hint beginning with `-` reaches a git command builder
- **THEN** it SHALL be ignored, default base resolution SHALL apply, and the value SHALL NOT reach git as an argument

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

### Requirement: Git HTTP routes execute subprocesses without blocking the event loop
All Fastify route handlers under `/api/git/*` (including status, head, branches, worktrees, diffs, PR listing/suggestion/creation, commit, push, merge, remove, prune, and stash pop) SHALL invoke `git` and `gh` subprocesses asynchronously via sanctioned argv-form `platform/exec` / `platform/git` helpers (`shell: false`, `windowsHide: true`) so concurrent WebSocket streams, PTYs, and HTTP requests continue making progress.

#### Scenario: Concurrent timers and HTTP requests remain responsive during a slow git operation
- **WHEN** a `/api/git/*` HTTP route handler runs a `git` or `gh` subprocess that takes ≥300 ms
- **THEN** the Node.js event loop SHALL continue servicing timers (measured max timer delay <50 ms) and concurrent `/api/health` requests without waiting for the subprocess to exit

#### Scenario: Error classification and redaction parity are preserved across async paths
- **WHEN** `git` or `gh` is missing (`ENOENT` or `ENOTDIR` distinguished from a missing `cwd` via async `binaryMissingAtAsync`), times out, or exits non-zero during an async route call
- **THEN** the route SHALL return the same HTTP status code, machine error code (`git_not_found`, `gh_not_found`, etc.), and `redactGitText`-sanitized error message as before
- **AND** `guardMissingAsync` SHALL catch `GitMissingError` rejections and return `{ ok: false, code: "git_not_found" }` rather than leaking unhandled rejections
