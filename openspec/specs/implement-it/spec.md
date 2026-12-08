# implement-it Specification

## Purpose
Orchestrator-side `implement-it` skill: dispatch an OpenSpec change to a fresh worktree (`.worktrees/os-<change>` on `os/<change>`) and a spawned pi session whose first message is the user's verbatim prompt, using the dashboard's own worktree REST route and typed bus spawn; then report fire-and-forget or wait until idle and report the session's diff.

## Requirements

### Requirement: Orchestrator-side dispatch of a change to a worktree session

The `implement-it` skill SHALL run in the orchestrator (main) session and
dispatch an OpenSpec change's implementation to a git worktree running a spawned
pi session, without the human creating the worktree or typing the trigger. The
skill SHALL resolve the target change from its argument, the conversation, or
`openspec list --json`, and SHALL ask the user when the change is ambiguous.

#### Scenario: Change name resolved from argument
- **WHEN** the skill is invoked as `implement-it <change>` with a name that
  matches an existing change under `openspec/changes/`
- **THEN** the skill SHALL use `<change>` as the target without prompting for it

#### Scenario: Ambiguous change name
- **WHEN** the target change cannot be determined unambiguously from the
  argument or conversation
- **THEN** the skill SHALL call `ask_user` to select the change before
  proceeding, and SHALL NOT create a worktree or spawn a session first

#### Scenario: Invalid change name refused
- **WHEN** the change name is empty, option-like (leading `-`) or path-like
  (contains `/` or `..`)
- **THEN** the dispatcher SHALL refuse with `bad_change` before any REST or bus call

### Requirement: Dispatch preflight

Before the gate, the skill SHALL verify through the same host and port
discovery its REST and bus calls use (`DASHBOARD_PORT`, then
`~/.pi/dashboard/config.json`, then 8000) that the dashboard is healthy and its
`spawnStrategy` is `headless`. Any other strategy SHALL stop the skill before a
worktree is created: `headless` is the only strategy this skill supports and is
verified against (a support policy, not a protocol claim).

#### Scenario: Port override honoured
- **WHEN** `DASHBOARD_PORT` names a port
- **THEN** the preflight SHALL probe that port, not the configured or default one

#### Scenario: Non-headless strategy refused
- **WHEN** `GET /api/config` reports a `spawnStrategy` other than `headless`
- **THEN** the preflight SHALL fail with `unsupported_spawn_strategy` and the
  skill SHALL NOT create a worktree

### Requirement: Pre-dispatch ask_user gate

Before creating any worktree or spawning any session, the skill SHALL collect,
via a single `ask_user` batch, the free-form instructions for the child LLM, the
base ref (default `origin/develop`), and the post-spawn monitor mode. The
free-form prompt is the sole mechanism for steering the child session.

#### Scenario: Gate collects dispatch inputs
- **WHEN** the skill has resolved the target change
- **THEN** the skill SHALL `ask_user` (batch) for the free-form prompt, the base
  ref, and the monitor mode BEFORE any mutating REST or bus call

#### Scenario: Free-form prompt becomes the initial prompt verbatim
- **WHEN** the user supplies free-form instructions in the gate
- **THEN** that text SHALL reach the bus `spawn_session` request byte for byte
  (no added or removed newline, no shell interpolation), carried through a
  private per-dispatch file that the dispatcher deletes after reading

### Requirement: Worktree creation via REST

The skill SHALL create the worktree with `POST /api/git/worktree` (the creation
path open to a script; no browser-bus twin) using `path = .worktrees/os-<change>`
and `newBranch = os/<change>` from the selected base ref, and SHALL use the `path`
the endpoint returns as the spawn `cwd`.

#### Scenario: Worktree created successfully
- **WHEN** `POST /api/git/worktree` returns `success: true` with `{ path, branch }`
- **THEN** the skill SHALL use the returned `path` as the spawn `cwd`

#### Scenario: Registered worktree reused only on the expected branch
- **WHEN** the endpoint returns `409 path_exists` with `orphanLikely` not `true`
- **THEN** the skill SHALL reuse the path only when `git worktree list
  --porcelain` lists it on `os/<change>`, and otherwise SHALL stop and report why

#### Scenario: Orphan directory or existing branch needs a decision
- **WHEN** the endpoint returns `409 path_exists` with `orphanLikely: true`, or
  `409 branch_exists`
- **THEN** the skill SHALL ask the user before calling
  `POST /api/git/worktree/orphan-cleanup` or re-creating from the existing
  branch, and SHALL NOT report creation as successful without a usable path

#### Scenario: Worktree creation rejected
- **WHEN** `POST /api/git/worktree` returns a non-recoverable error (e.g. `400`
  `base_not_found` / `not_a_repo`)
- **THEN** the skill SHALL surface the error and STOP without spawning a session

### Requirement: Base ref check before worktree creation

Before `POST /api/git/worktree`, the dispatcher SHALL check that the ref it will
check out (the base ref, or `os/<change>` when re-creating from an existing
branch) resolves to a commit containing `openspec/changes/<change>/proposal.md`.
This is an early missing-file check, not proof of the intended planning
revision; the gate SHALL tell the operator to pick a ref that holds it.

#### Scenario: Base without the change refused
- **WHEN** the selected base ref does not contain
  `openspec/changes/<change>/proposal.md` (for example an unpushed planning
  commit and base `origin/develop`)
- **THEN** the dispatcher SHALL refuse with `change_not_in_base` and SHALL NOT
  call `POST /api/git/worktree`

#### Scenario: Unknown base ref refused
- **WHEN** the ref to check out does not resolve to a commit
- **THEN** the dispatcher SHALL refuse with `base_not_found` and SHALL NOT call
  `POST /api/git/worktree`

### Requirement: Session spawn via typed bus client

The skill SHALL spawn the pi session with the typed bus client
(`BusClient.spawn`), passing `cwd` (the canonical worktree path),
`gitWorktreeBase` (the base ref), `attachProposal` (the change name) and the
free-form `initialPrompt`. The skill SHALL NOT create the worktree through the
bus (no such verb exists).

#### Scenario: Spawn carries dispatch context
- **WHEN** worktree creation has succeeded
- **THEN** the skill SHALL call `bus.spawn` with `cwd` = worktree path,
  `gitWorktreeBase` = base ref, `attachProposal` = change name, and
  `initialPrompt` = the free-form prompt

#### Scenario: Live session in the worktree refused
- **WHEN** a non-ended session already runs in the worktree (compared by
  canonical path)
- **THEN** the dispatcher SHALL refuse with `session_live`, name the session
  ids, and SHALL NOT send a spawn request

#### Scenario: Refused spawn surfaced
- **WHEN** the server's `spawn_result` reports failure
- **THEN** the dispatcher SHALL report `spawn_failed` with the server message
  and SHALL NOT report the dispatch as successful

#### Scenario: Unconfirmed spawn surfaced
- **WHEN** the spawn request was sent but neither confirmation nor refusal
  arrived (timeout or disconnect)
- **THEN** the dispatcher SHALL report `spawn_unconfirmed`, and the skill SHALL
  tell the user to check the dashboard for a session in the worktree before any
  retry

### Requirement: One dispatcher per worktree

The skill SHALL assume one dispatcher per worktree at a time, as `ship-batch`
does. The server queues initial prompts per working directory with no
spawn-request correlation, so concurrent dispatches into one worktree, or a
retry while an unconfirmed child may still register, can swap prompts. The
skill SHALL state this limit, and SHALL NOT claim prompt isolation between
concurrent dispatches or a safe retry.

#### Scenario: Limit stated to the operator
- **WHEN** the skill documents the spawn step or reports `spawn_unconfirmed`
- **THEN** it SHALL state the one-dispatcher-per-worktree assumption, that an
  earlier unconfirmed spawn may still register, and that an empty dashboard is
  necessary but not sufficient before a retry

### Requirement: Monitor mode after spawn

After a successful spawn the skill SHALL honor the monitor mode selected in the
gate. Fire-and-forget SHALL report the child session id and return. Wait-until-
idle SHALL wait for the child to reach `idle`, then report its status and the
session-scoped diff from `GET /api/session-diff?sessionId=<id>`.

#### Scenario: Fire-and-forget
- **WHEN** the monitor mode is fire-and-forget
- **THEN** the skill SHALL report the spawned session id and return without
  waiting for the child to finish

#### Scenario: Wait until idle then report
- **WHEN** the monitor mode is wait-until-idle
- **THEN** the skill SHALL wait until the child is `idle`, then report its
  status and the diff of that session only, never worktree-wide state presented
  as the child's diff

#### Scenario: Report renders every changed file, bounded
- **WHEN** the session diff lists files with a git patch, files with only
  write/edit events, or events whose payload the server truncated
- **THEN** the report SHALL show the patch, or else the rendered write/edit
  actions, with no per-file cap; the emitted `diff` fields, truncation markers
  included, SHALL total at most 60000 characters (files clipped in order); it
  SHALL flag its own clipping, and SHALL flag every file with a server-truncated
  event whether or not a patch or payload is present

#### Scenario: Large report delivered whole
- **WHEN** the report output exceeds a pipe buffer (64 KB)
- **THEN** the dispatcher SHALL write the whole JSON line before exiting

#### Scenario: Failed diff is not an empty diff
- **WHEN** `GET /api/session-diff` answers non-2xx, `success:false`, or a body
  whose `files` is not an array of objects each with a string `path`
- **THEN** the report SHALL say the diff is unavailable, not that no files changed
