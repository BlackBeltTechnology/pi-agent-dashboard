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
`WorktreeSpawnDialog` does, with the same primitives:

```mermaid
flowchart LR
  R["resolve change"] --> G["ask_user gate"] --> C["POST /api/git/worktree"] --> S["bus.spawn (gitWorktreeBase, attachProposal, initialPrompt)"] --> M["monitor"]
```

The child session is steered **only** by `initialPrompt`. Skills auto-load in the
child by NL trigger, so a prompt such as `/ship-it` or `/opsx-apply` plus hints
makes the child run that skill. This skill adds no server route and no bus verb.

The dispatcher is `packages/extension/.pi/skills/pi-dashboard/scripts/implement-it/dispatch.ts`; every command below spells the full path, so each works in a fresh shell. All scripts run from the repo (any
worktree of it) with `npx tsx`. `dispatch.ts` prints **one JSON line**. Exit 0
means ok, exit 1 means refused or failed.

## Preconditions

- **Dashboard running.** `npx tsx packages/extension/.pi/skills/pi-dashboard/scripts/implement-it/dispatch.ts health` → `ok: true`. It uses
  the same host/port discovery as REST and the bus (`DASHBOARD_PORT` →
  `~/.pi/dashboard/config.json` → 8000). It also requires
  `spawnStrategy: "headless"`: a support policy, since headless (the dashboard
  and Electron default) is the only strategy this skill is verified against.
  `unsupported_spawn_strategy` → STOP before any worktree is created. Not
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
   Say in the brief that the base must hold the intended planning revision of
   the change: a local re-plan not yet pushed is not in `origin/develop`.
3. **Monitor mode** (`select`): *fire-and-forget: report the session id and
   return* / *wait until idle, then report status + diff*.

An empty prompt → ask again. Never invent a prompt.

### 3. Create the worktree (REST)

```sh
npx tsx packages/extension/.pi/skills/pi-dashboard/scripts/implement-it/dispatch.ts create --change <change> --base <base>
```

Before the request, `create` checks the ref it will check out (the base, or
`os/<change>` with `--existing-branch`) in the main checkout. These refusals
carry `code` (no `kind`) and nothing was created:

- `base_not_found`: the ref does not resolve to a commit. STOP and ask for a
  valid ref.
- `change_not_in_base`: the ref has no `openspec/changes/<change>/proposal.md`.
  STOP and ask for a ref that holds the intended planning revision (push the
  plan or pick another base). The check only proves the file exists, not that
  it is the latest revision.

Otherwise route on `kind`:

| `kind` | Meaning | Action |
|---|---|---|
| `created` | `{path, branch}` returned | Use the returned `path` as the spawn cwd → step 4. |
| `registered` | 409 `path_exists`; the path is not an orphan | The reply carries `reuse`, checked against `git worktree list --porcelain`. `reuse.reusable` → check that the reused checkout holds the change: `git -C <convention.path> cat-file -e HEAD:openspec/changes/<change>/proposal.md`. Present → reuse `convention.path` and say so in the report. Absent (the worktree predates the plan) → `ask_user`: update it yourself (for example merge the base into it) and re-run, or stop. Not reusable → STOP and report `reuse.reason`. |
| `orphan` | 409 `path_exists`; an unregistered leftover dir | `ask_user` confirm: run `dispatch.ts orphan-cleanup --change <change>`, then `create` again, or stop. A refused cleanup (`too_many_files`, `looks_like_worktree`, …) → STOP and report it. Never delete by hand. |
| `branch_exists` | 409; `os/<change>` exists with no worktree | `ask_user` confirm: re-run `create … --existing-branch` (checks the branch out, its commits kept), or stop. |
| `fatal` | `base_not_found`, `not_a_repo`, `branch_in_use`, `git_failed`, … | Show `code` and `message`, then STOP. Do not spawn. |

None of these outcomes may be reported as a success unless a usable worktree path
exists.

### 4. Spawn the session (typed bus)

Get a private prompt file for this dispatch. It is unique per call and has
mode 0600, so two orchestrators never share one:

```sh
npx tsx packages/extension/.pi/skills/pi-dashboard/scripts/implement-it/dispatch.ts prompt-file --change <change>   # → {"ok":true,"path":"…/implement-it/prompt-<change>-<rand>.txt"}
```

Write the gate's prompt into that `path` with the **Write tool** (never a shell
heredoc or `echo`, which add or strip text). Then run:

```sh
npx tsx packages/extension/.pi/skills/pi-dashboard/scripts/implement-it/dispatch.ts spawn --change <change> --cwd <path> --base <base> --prompt-file <that file> --delete-prompt-file
```

The file is read byte for byte, then deleted (`--delete-prompt-file`).

This calls `bus.spawn({ cwd, gitWorktreeBase: base, attachProposal: change,
initialPrompt })`, the same primitive the UI uses. It refuses when a live
session already runs in the worktree. `ok: false` → show `code` and `message`,
then STOP:
- `session_live`: a session already works there. Report its `sessionIds`.
- `spawn_failed`: the server refused the spawn. No child exists.
- `spawn_unconfirmed`: a timeout, disconnect or crash after the request.
  Run **one dispatcher per worktree**: the server hands initial prompts out
  first-in-first-out per cwd with no request correlation, and nothing here
  serializes two dispatchers. The earlier unconfirmed spawn
  **may still register** and consume a retry's prompt. Before any retry, check
  the dashboard for a session in the worktree. If one exists, it is the
  dispatched child: do not retry. Report it as dispatched only if its history
  shows the prompt as its first message; otherwise it started without the
  prompt (it registered after the prompt expired), so report that and
  `ask_user` whether to send the prompt to it or stop. An empty dashboard is
  **necessary but not sufficient**: ask the user (`ask_user` confirm, with a
  brief) before retrying. Start the retry no sooner than
  `spawnRegisterTimeoutMs` (from `GET /api/config`, default 30000) + 65 s, and
  never sooner than 60 s, after the `spawn_unconfirmed` result. Until then the
  earlier prompt can still be queued for the worktree, or the earlier child can
  still register (the server's 60 s recovery grace plus a 5 s margin follow
  the registration timeout), and either one would take the retry's prompt.
  The server keeps a spawn's initial prompt for 60 s; `--spawn-timeout` is
  capped at 55000 ms below it, so a child that registers later (and so starts
  without the prompt) is reported as `spawn_unconfirmed`, never as `ok`.

Report a failed dispatch as failed. Leave the worktree in place: re-running
reuses it (`registered`). Print any `warnings`.

### 5. Monitor

- **Fire-and-forget:** report the `sessionId`, the worktree path and the branch,
  then return.
- **Wait until idle:**
  `npx tsx packages/extension/.pi/skills/pi-dashboard/scripts/dashboard-bus.ts until <sessionId> idle --timeout <ms>`
  (default 300000; pick a larger value for a ship-it run). Then run
  `npx tsx packages/extension/.pi/skills/pi-dashboard/scripts/implement-it/dispatch.ts report --change <change> --session <sessionId>`. It
  reads `/api/session-diff` for that session only and returns each changed file
  with its diff, bounded to 60000 characters in total, truncation markers
  included (`truncated` flagged; a file past the budget gets an empty diff).
  A file whose events the server clipped carries `serverTruncated: true`.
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

- `npm run test:parallel -- packages/extension/src/__tests__/implement-it-`:
  the decisions plus the real CLI against stub dashboards.
- Dry run with a throwaway change: worktree `.worktrees/os-<change>` on
  `os/<change>`, the child appears with the change attached, the prompt triggered
  the intended skill. Run it again: `registered` is reused, with no silent success.
  Clean up with `POST /api/git/worktree/remove`. With plain git, use
  `git worktree remove --force` because a fresh worktree gets a locally rewritten
  `.pi/settings.json`. Then run `git branch -D os/<change>`.
