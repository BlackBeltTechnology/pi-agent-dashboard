# Spec Delta

## ADDED Requirements

### Requirement: Git HTTP routes execute subprocesses without blocking the event loop
All Fastify route handlers under `/api/git/*` (including status, head, branches, worktrees, diffs, PR listing/suggestion/creation, commit, push, merge, remove, prune, and stash pop) SHALL invoke `git` and `gh` subprocesses asynchronously via sanctioned argv-form `platform/exec` / `platform/git` helpers (`shell: false`, `windowsHide: true`) so concurrent WebSocket streams, PTYs, and HTTP requests continue making progress.

#### Scenario: Concurrent timers and HTTP requests remain responsive during a slow git operation
- **WHEN** a `/api/git/*` HTTP route handler runs a `git` or `gh` subprocess that takes ≥300 ms
- **THEN** the Node.js event loop SHALL continue servicing timers (measured max timer delay <50 ms) and concurrent `/api/health` requests without waiting for the subprocess to exit

#### Scenario: Error classification and redaction parity are preserved across async paths
- **WHEN** `git` or `gh` is missing (`ENOENT` or `ENOTDIR` distinguished from a missing `cwd` via async `binaryMissingAtAsync`), times out, or exits non-zero during an async route call
- **THEN** the route SHALL return the same HTTP status code, machine error code (`git_not_found`, `gh_not_found`, etc.), and `redactGitText`-sanitized error message as before
- **AND** `guardMissingAsync` SHALL catch `GitMissingError` rejections and return `{ ok: false, code: "git_not_found" }` rather than leaking unhandled rejections
