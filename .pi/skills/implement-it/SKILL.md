---
name: implement-it
description: 'Dispatch an OpenSpec change''s implementation from the orchestrator session to a fresh worktree (.worktrees/os-<change> on os/<change>) and a spawned pi session whose first message is your free-form prompt — the dashboard''s "start work" handshake, scripted. Triggers: "implement it", "dispatch this change", "auto-ship <change>", "run implementation in a worktree".'
metadata:
  version: "1.0"
  scope: project
---

# implement-it

Crosses the plan→implement boundary that `plan-proposal` stops at. It runs in
the **orchestrator (main) session** and does the same two calls the dashboard's
`WorktreeSpawnDialog` does:

```mermaid
flowchart LR
  R["resolve change"] --> G["ask_user gate"] --> C["POST /api/git/worktree"] --> S["bus.spawn (gitWorktreeBase, attachProposal, initialPrompt)"] --> M["monitor"]
```

The child session is steered **only** by `initialPrompt`. Skills auto-load in the
child by NL trigger, so a prompt such as `/ship-it` or `/opsx-apply` plus hints
makes the child run that skill. This skill adds no server route and no bus verb.

`D=.pi/skills/implement-it/scripts` below. All scripts run from the repo (any
worktree of it) with `npx tsx`. `dispatch.ts` prints **one JSON line**. Exit 0
means ok, exit 1 means refused or failed.

## Preconditions

- **Dashboard running.** `npx tsx $D/dispatch.ts health` → `ok: true`. It uses
  the same host/port discovery as REST and the bus (`DASHBOARD_PORT` →
  `~/.pi/dashboard/config.json` → 8000). It also requires
  `spawnStrategy: "headless"`, because tmux never echoes the spawn correlation
  id. `unsupported_spawn_strategy` → STOP before any worktree is created. Not
  running → stop and tell the user. Do not start it yourself.
- **`openspec` CLI** is available (`openspec list --json`).
- **Orchestrator session with `ask_user`.** The gate is interactive. With no
  `ask_user` tool, stop. This skill never runs headless.

## Procedure

### 1. Resolve the change

Resolve in this order: the skill argument (`implement-it <change>`), then a change
named in the conversation (or attached to this session), then
`openspec list --json`. Use the name only if it matches a directory
`openspec/changes/<change>/` (archive excluded). Ambiguous or no match →
`ask_user` **select** over the active changes. Do nothing mutating before this
step and step 2 have resolved.

### 2. Gate: one `ask_user` batch, before any mutating call

Ask with `method: "batch"` and a situation brief of at least 240 characters in
`message`. The brief gives the change and says that a worktree plus a pi
session will be created in it:

1. **Prompt for the child** (`input`): free-form text, passed **verbatim** as
   `initialPrompt`. Suggest `/ship-it` as the placeholder. The user embeds the
   trigger and any hints.
2. **Base ref** (`select`): `origin/develop` (default) or other (free text).
3. **Monitor mode** (`select`): *fire-and-forget: report the session id and
   return* / *wait until idle, then report status + diff*.

An empty prompt → ask again. Never invent a prompt.

### 3. Create the worktree (REST)

```sh
npx tsx $D/dispatch.ts create --change <change> --base <base>
```

Route on `kind`:

| `kind` | Meaning | Action |
|---|---|---|
| `created` | `{path, branch}` returned | Use the returned `path` as the spawn cwd → step 4. |
| `registered` | 409 `path_exists`; the path is not an orphan | The reply carries `reuse`, checked against `git worktree list --porcelain`. `reuse.reusable` → reuse `convention.path` and say so in the report. Otherwise STOP and report `reuse.reason`. |
| `orphan` | 409 `path_exists`; an unregistered leftover dir | `ask_user` confirm: run `dispatch.ts orphan-cleanup --change <change>`, then `create` again, or stop. A refused cleanup (`too_many_files`, `looks_like_worktree`, …) → STOP and report it. Never delete by hand. |
| `branch_exists` | 409; `os/<change>` exists with no worktree | `ask_user` confirm: re-run `create … --existing-branch` (checks the branch out, its commits kept), or stop. |
| `fatal` | `base_not_found`, `not_a_repo`, `branch_in_use`, `git_failed`, … | Show `code` and `message`, then STOP. Do not spawn. |

None of these outcomes may be reported as a success unless a usable worktree path
exists.

### 4. Spawn the session (typed bus)

Get a private prompt file for this dispatch. It is unique per call and has
mode 0600, so two orchestrators never share one:

```sh
npx tsx $D/dispatch.ts prompt-file --change <change>   # → {"ok":true,"path":"…/implement-it/prompt-<change>-<rand>.txt"}
```

Write the gate's prompt into that `path` with the **Write tool** (never a shell
heredoc or `echo`, which add or strip text). Then run:

```sh
npx tsx $D/dispatch.ts spawn --change <change> --cwd <path> --base <base> --prompt-file <that file> --delete-prompt-file
```

The file is read byte for byte after the lock is taken, then deleted. A
refused lock keeps it for a retry.

This calls `bus.spawn({ cwd, gitWorktreeBase: base, attachProposal: change,
initialPrompt })`, which gives the same `.meta.json` as the UI path. The server
hands initial prompts out first-in-first-out per cwd. To keep two dispatches
from swapping prompts, `spawn` holds a lock keyed by the worktree's canonical
path (`<git-common-dir>/implement-it/<hash>.lock`) until the child is
registered. It also refuses when a live session already runs in the worktree.
`ok: false` → show `code` and `message`, then STOP:
- `dispatch_in_progress`: another dispatch into this worktree is running, or an
  earlier one is unconfirmed (pending marker).
- `session_live`: a session already works there. Report its `sessionIds`.
- `spawn_failed`: the server refused the spawn. No child exists.
- `spawn_unconfirmed`: a timeout, disconnect or crash after the request. The
  child may still start. The lock already holds a `pending <ms>` marker,
  written before the send, so a killed dispatcher also leaves it. Check the
  dashboard for a session in the worktree before retrying.

The pending marker **never expires**. The server queues initial prompts per
cwd with no request correlation, so a late child could still consume a retry's
prompt. Clear the marker only after an explicit reconcile:

1. In the dashboard, check for a session in the worktree. If one exists, it is
   the dispatched child: report it and do not retry.
2. If no session exists, ask the user (`ask_user` confirm, with a brief) to
   confirm that the unconfirmed spawn did not start. Then run
   `npx tsx $D/dispatch.ts reconcile --change <change> --cwd <path>`. It clears
   only a `pending` record, never a live dispatcher's lock.

A server-backed guarantee needs request-correlated initial prompts, which this
change does not add.

Report a failed dispatch as failed. Leave the worktree in place: re-running
reuses it (`registered`). Print any `warnings`.

### 5. Monitor

- **Fire-and-forget:** report the `sessionId`, the worktree path and the branch,
  then return.
- **Wait until idle:**
  `npx tsx packages/extension/.pi/skills/pi-dashboard/scripts/dashboard-bus.ts until <sessionId> idle --timeout <ms>`
  (default 300000; pick a larger value for a ship-it run). Then run
  `npx tsx $D/dispatch.ts report --change <change> --session <sessionId>`. It
  reads `/api/session-diff` for that session only and returns each changed file
  with its diff, bounded (8 KB per file, 60 KB total, `truncated` flagged).
  Report the status and that diff. If you add a worktree summary
  (`git -C <path> status --short`), label it as worktree state, not the child's
  diff. A timeout or a failed `report` is a status. Report it, never as done.

## Pitfalls

- **Naming convention is load-bearing.** `ship-it` derives the change from the
  worktree basename `os-<change>`. Never pass another `path` or branch.
- **No headless prompt invention.** The child prompt comes from the user only.
- **Do not call REST with raw curl.** `dispatch.ts` adds the local-proof
  headers that the strict default requires, and dials `127.0.0.1`.
- **Auth/tunnel dashboards** are out of scope: the skill targets the local
  dashboard on the same host.
- **No worktree init.** The create endpoint never runs `worktreeInit`. The
  child (or the user) triggers it through the dashboard when needed.

## Verification

- `npx vitest run --project implement-it`: the pure decisions in `scripts/decide.ts`.
- Dry run with a throwaway change: worktree `.worktrees/os-<change>` on
  `os/<change>`, the child appears with the change attached, the prompt triggered
  the intended skill. Run it again: `registered` is reused, with no silent success.
  Clean up with `POST /api/git/worktree/remove`. With plain git, use
  `git worktree remove --force` because a fresh worktree gets a locally rewritten
  `.pi/settings.json`. Then run `git branch -D os/<change>`.
