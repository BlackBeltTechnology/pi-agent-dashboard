## Context

`plan-proposal` (develop, human present) intentionally STOPS at the git-worktree
boundary and reports the mode's next step (worktree creation, then `ship-it`;
`packages/openspec-pipeline/.pi/skills/plan-proposal/SKILL.md`, step 4). Crossing
that boundary today is a manual human step: create the worktree, spawn a pi
session in it, type the trigger. Both `ship-it` and `openspec-apply-change` are
already headless-runnable, so the only missing piece is a dispatcher that
scripts the crossing.

Research established the exact primitives:
- `POST /api/git/worktree` (REST) creates a worktree (`git worktree add`) and
  returns `{ path, branch }` (`packages/server/src/routes/git-routes.ts:712-739`).
  It does **not** spawn a session. It is one of the calls the dashboard's
  `WorktreeSpawnDialog` makes; the dialog's placeholder/abort lifecycle is not
  reproduced here. This skill does not use the other creation paths
  (`/api/git/worktree/from-pr`, the trusted-plugin `spawnSession` worktree block).
  There is **no** `worktree_create` bus verb.
- `bus.spawn({ cwd, gitWorktreeBase?, attachProposal?, initialPrompt? })` (typed
  WebSocket bus client) spawns the session. `gitWorktreeBase` is **metadata only**
  (`packages/server/src/event-wiring.ts:599-605` stamps `.meta.json#gitWorktreeBase`);
  it does not create anything. `initialPrompt` is queued per cwd
  (`packages/server/src/browser-handlers/session-action-handler.ts:899`) and sent
  as the child's first prompt on registration (`event-wiring.ts:2075-2085`).
- The child's NL skill auto-load is expected to start `ship-it` / `openspec-apply`
  from that text; the dispatcher guarantees only delivery of the text, and
  activation is checked in the live acceptance run (task 6.2).

## Goals / Non-Goals

**Goals:**
- Automate the plan→implement boundary crossing from any orchestrator session.
- Use the dashboard UI's two primitives (REST create → bus spawn) and send the
  same `gitWorktreeBase` metadata hint; not the dialog's lifecycle or choices.
- Steer the child purely via a free-form `initialPrompt` gathered by `ask_user`.
- Compose existing endpoints/skills; add **zero** server or protocol surface.

**Non-Goals:**
- No new server route, bus verb, protocol message, or custom bridge tool.
- No planning logic — `implement-it` dispatches implementation; `plan-proposal`
  still owns planning on develop.
- No child-side re-implementation of `ship-it`/`openspec-apply` — those run in
  the child unchanged.
- No multi-session fan-out / flow orchestration (single child session only).

## Decisions

- **Package as a project skill**, not a slash command / custom tool / flow.
  Rationale: it is a reusable *procedure with judgment* (resolve change, gather
  hints, pick monitor mode, handle 409) that must `ask_user` and auto-load by
  NL — the skill shape fits; a bash slash command cannot `ask_user`, a custom
  tool adds a build/reload surface for no new capability, a flow is the wrong
  shape for one child session. A thin `/dispatch <change>` slash alias MAY be
  added later on top of the skill.
- **Two-call handshake, REST then bus.** `POST /api/git/worktree` for creation
  (the path open to a script), then typed `bus.spawn` for the session. Prefer the typed bus
  client over raw curl for the spawn so `gitWorktreeBase` + exact-correlated
  spawn-id resolution come for free.
- **Worktree convention:** `path = .worktrees/os-<change>`, `newBranch =
  os/<change>`, `base = origin/develop` (default). This is the convention
  `ship-it` derives its change name from (worktree dir basename), so the child
  self-orients with no extra wiring.
- **Free-form prompt is the only steering channel.** The gate collects arbitrary
  text; the user embeds their own trigger (`/ship-it`, `/opsx-apply`, or a NL
  instruction) plus hints. This keeps the dispatcher child-skill-agnostic.
- **`ask_user` batch up front** for prompt · base ref · monitor mode; the skill
  makes no mutating call before the gate resolves.
- **Monitor mode chosen at run time** (fire-and-forget vs. wait-until-idle +
  report), per the earlier decision to offer both.

## Risks / Trade-offs

- **Headless child failure visibility.** A fire-and-forget child that fails is
  invisible until inspected. Mitigation: wait-until-idle mode reports final
  status + session diff; the dashboard card also surfaces the child regardless.
- **409 worktree/branch collision.** A prior partial run can leave a branch or
  orphan path. Mitigation: detect `409`, reuse the existing worktree or call
  `orphan-cleanup`; never silently proceed.
- **Prompt-injection of the wrong trigger.** A malformed free-form prompt could
  fail to auto-load the intended skill in the child. Accepted: the child is a
  normal pi session; the user owns the prompt, and monitor mode reveals a no-op.
- **Coupling to the worktree naming convention.** If `ship-it`'s basename→change
  derivation changes, the convention must move in lockstep. Low risk; single
  documented convention shared by both skills.
- **Auth-enabled dashboards.** Remote/tunnel mode needs the JWT cookie for REST;
  the bus client mints its own ticket. The skill targets localhost by default
  (the orchestrator runs beside the server), so this is out of the common path.

## Re-plan record (2026-12-08, after ship-it round 4 + round-5 timeout)

Four local review rounds (run records:
`<git-dir>/ship-it/implement-it/2026-12-08T08-12-54Z/review-r1..r4.md`)
converged on everything except prompt isolation
between concurrent dispatches. Root cause: the server queues `initialPrompt`
FIFO per canonical cwd with a 60 s TTL and no spawn-request correlation
(`packages/server/src/browser-handlers/session-action-handler.ts:899` enqueue,
`packages/server/src/pending/pending-initial-prompt-registry.ts:27` TTL,
`packages/server/src/event-wiring.ts:2075` consume). No client-side mechanism
can prove which child consumes which prompt. The shipped `ship-batch` has the
same prompt path (`.pi/skills/ship-batch/scripts/runner.ts:755`) and relies on
one runner per repository (`.pi/skills/ship-batch/SKILL.md:137-139`).

**Decision (human, 2026-12-08): scope down.** One dispatcher per worktree is an
accepted limit; the client lock machinery is removed.

Removed:
- `scripts/lock.ts` (atomic lock, per-generation reclaim guards, pending
  marker) and `scripts/__tests__/lock.test.ts`.
- `decide.ts#lockDecision` and its tests.
- The `reconcile` verb and the `pending` marker in `dispatch.ts`.
- The concurrent two-process prompt test and the pending/reconcile CLI test.

Kept, because they converged in review:
- The headless `health` preflight with shared host and port discovery.
- `reuseCheck` on a registered worktree.
- The `session_live` refusal.
- Private 0600 prompt files, read byte for byte.
- `spawn_failed` vs `spawn_unconfirmed`.
- The session-scoped `report`, bounded, rendering event-only files, with
  flushed stdout.

Rejected alternatives:
- **Best-effort client lock:** it does not close the race, and it was the
  source of every non-converging finding.
- **Server-side requestId-keyed prompts:** this is the real fix, but it is a
  separate server change (Non-Goal here). It can land later without changing
  this skill's interface.

Accepted limits:
- Concurrent dispatches into one worktree, or a retry while an unconfirmed
  child may still register, can swap prompts. The skill states the limit, and
  retry guidance requires the dashboard to show no session from the earlier
  attempt.
- `session_live` is a snapshot check. A child that registers between the
  snapshot and the spawn is not detected.
- `spawn_unconfirmed` is reported, not reconciled automatically. An empty
  dashboard is necessary but not sufficient before a retry: an in-flight child
  is not yet visible.

Base ref (decision, human, 2026-12-08, doubt cycle 1 D4): the default base stays
`origin/develop`, matching ship-batch's reason for not forking from local
`develop` (`.pi/skills/ship-batch/scripts/runner.ts:705-709`). Because
`plan-proposal` commits planning artifacts locally without pushing, `create`
first checks `git cat-file -e <base>:openspec/changes/<change>/proposal.md` and
refuses with `change_not_in_base` (push, or pick a base that has it).

Preflight (cycle 1 D3, cycle 2): `headless` is a support policy. This skill is
verified only against the headless strategy (the dashboard and Electron
default). It makes no claim about what other strategies echo.

Base check scope (cycle 2/3): the check runs on the ref that will be checked out
(`os/<change>` with `--existing-branch`), with git run in the main checkout the
create request names (`body.cwd`), not the dispatcher's own cwd. An unknown ref maps to `base_not_found`.
A ref that holds an older copy of the change passes the check; the gate text
asks the operator to choose a ref that holds the intended planning revision.
This is an accepted limit.

Code placement (decision, human, 2026-12-08, doubt cycle 2 N2): the dispatcher
scripts move into the extension package next to the `pi-dashboard` skill
scripts they import (`packages/extension/.pi/skills/pi-dashboard/scripts/implement-it/`).
Their tests move to `packages/extension/src/__tests__/implement-it-*.test.ts`,
which is the configured L1 glob and the extension vitest project. This follows
the precedent of `dashboard-bus-spawn-command.test.ts`. `SKILL.md` stays a
project skill at `.pi/skills/implement-it/`. Because the extension's `files`
lists `.pi/skills/pi-dashboard/`, the dispatcher scripts ship in the published
extension tarball. They are inert without the project skill (accepted). The skill-local
`vitest.config.ts` and its root `vitest.config.ts` registration are removed.
