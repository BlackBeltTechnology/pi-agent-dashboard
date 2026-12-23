# automation-run-lifecycle Specification

## Purpose
TBD - created by archiving change add-automation-plugin. Update Purpose after archive.

## Requirements

### Requirement: Dispatch delivery by action kind

When a run session registers, the engine SHALL deliver the run's action dispatch resolved at start: for a prompt action it SHALL seed the prompt text via `sendToSession`; for an event action it SHALL emit the configured event via `emitEventToSession`. Delivery SHALL happen exactly once per run and only after the session is correlated to the run by its `runId` stamp. Finalization is NOT determined by the dispatch kind alone: a run finalizes on its declared completion event when its dispatch declared one, and on `agent_end` otherwise (see "Event-dispatched runs finalize on their declared completion event").

#### Scenario: Event action delivery

- **WHEN** a run for an event action's automation registers its session
- **THEN** the engine SHALL emit the action's configured event into that session and SHALL NOT send a text prompt.

#### Scenario: Prompt action delivery unchanged

- **WHEN** a run for a prompt action registers its session
- **THEN** the engine SHALL seed the prompt text via `sendToSession` and finalize on `agent_end` as before.

#### Scenario: Event action with a declared completion does not wait for agent_end

- **WHEN** a run for an event action whose dispatch declared a completion event is delivered
- **THEN** the run SHALL finalize on that declared completion event
- **AND** SHALL NOT require an `agent_end` that such a run never produces.

### Requirement: Event-dispatch actions declare their completion signal

An event-dispatch action contribution (one providing `buildEvent`) MAY declare,
in its `buildEvent` return, a `completion` object naming the forwarded event type
that signals a run of that action has finished, plus an optional summarizer that
derives the run result from that event's payload. The completion declaration
travels across the action publish/collect bus with the rest of the contribution;
the automation plugin SHALL NOT hardcode any action-specific completion event.

#### Scenario: Action declares completion alongside its start event

- **WHEN** an action's `buildEvent` returns `{ eventType, data, completion: { eventType, summarize } }`
- **THEN** the collected registry carries the `completion` declaration for that run's dispatch.

### Requirement: Event-dispatched runs finalize on their declared completion event

An event-dispatched run produces no agent turn in the host session and therefore
emits no `agent_end`. When such a run declared a `completion` event, the engine
SHALL finalize the run the first time it observes that declared event for the
run's session: it captures the run result (buffered assistant text if any, else
the declared summarizer applied to the event payload) and calls `onSessionEnded`,
which terminates the now-idle spawned session and frees the concurrency slot.
Finalization SHALL occur exactly once; a later `agent_end` is a no-op. A run that
did not declare a completion event (including every prompt-dispatch run) SHALL
continue to finalize on `agent_end`.

#### Scenario: Event-dispatched run finalizes on its declared completion event

- **WHEN** a tracked run that declared `completion.eventType` observes that event
- **THEN** the run finalizes once with the summarized result and its spawned
  session is terminated so the next scheduled fire can start.

#### Scenario: Prompt-dispatched run is unaffected by the completion event

- **WHEN** a prompt-dispatch run (no declared completion) observes an unrelated
  forwarded event
- **THEN** it is not finalized by it and still finalizes on `agent_end`.

#### Scenario: agent_end after completion is a no-op

- **WHEN** an event-dispatched run already finalized on its declared completion
  event later observes an `agent_end`
- **THEN** no second finalization occurs.

### Requirement: Runs spawn automation sessions with configurable board visibility

A fired trigger SHALL spawn a pi session stamped `kind="automation"` carrying `automationRun { name, runId }`, launched via a `ServerPluginContext` spawn hook with the resolved model, action, `mode`, and `sandbox`. The spawn SHALL declare the session disposable once it ends, so the host archives it shortly after it ends. The session SHALL ALWAYS appear in the Automation view; that appearance is driven by the run record and SHALL NOT depend on the session remaining in the live set. Whether it ALSO appears on the normal board SHALL be governed by an effective visibility = the automation's `visibility` field if present, else the settings-level default (default `hidden`). When effective visibility is `hidden` the run SHALL be excluded from the board; when `shown` it SHALL render as a normal board card while it is live and after it ends until the host archives it.

#### Scenario: Hidden run absent from board, present in Automation view

- **WHEN** a run spawns with effective visibility `hidden`
- **THEN** it SHALL NOT render as a top-level board card AND SHALL appear in the Automation view's run list with status `running`.

#### Scenario: Shown run appears on board

- **WHEN** a run spawns with effective visibility `shown`
- **THEN** it SHALL render as a top-level board card AND SHALL also appear in the Automation view.

#### Scenario: Per-automation visibility overrides settings default

- **WHEN** the settings default is `hidden` and an automation declares `visibility: shown`
- **THEN** that automation's runs SHALL appear on the board while other automations' runs stay hidden.

#### Scenario: Ended shown run leaves the board when archived

- **WHEN** a run with effective visibility `shown` ends and the host archives it on end
- **THEN** it SHALL no longer render as a top-level board card AND its run SHALL still appear in the Automation view with its terminal status.

### Requirement: Run sessions are named after the automation and start time

A run SHALL spawn its session with the name `<automation name> YYYY-MM-DD HH:MM`, where the timestamp is the child run's start time in the server's local time zone, zero-padded. The `automationRun.name` stamp SHALL stay the bare automation name, so run grouping and badges do not depend on the session name.

#### Scenario: Session name carries the start time

- **WHEN** the automation `nightly` starts a run on 5 January 2026 at 07:03 server-local time
- **THEN** its session SHALL be spawned with the name `nightly 2026-01-05 07:03` AND `automationRun.name` SHALL be `nightly`.

### Requirement: Action prompt delivered to the correlated run session

The engine SHALL deliver a run's action prompt to the exact session it spawned for that run, correlated by the host-applied `automationRun.runId` stamp. Correlation SHALL NOT rely on the run session's working directory: when other sessions share the run's `cwd`, the prompt SHALL still reach only the spawned run session. A session that does not carry a matching `automationRun.runId` stamp SHALL NOT receive the prompt, and the run SHALL remain `running` until its own stamped session registers.

#### Scenario: Prompt reaches the spawned session despite same-cwd siblings

- **WHEN** a run is spawned in a `cwd` where one or more unrelated sessions are already active and emitting events
- **THEN** the action prompt SHALL be delivered only to the session stamped with that run's `runId`, AND the run SHALL progress to `done` once that session ends.

#### Scenario: Unrelated same-cwd session never captures the prompt

- **WHEN** an unrelated session at the run's `cwd` emits events before the spawned run session registers
- **THEN** that session SHALL NOT receive the run's action prompt AND SHALL NOT be bound to the run.

### Requirement: Model resolution at spawn time

When `model` is a role ref (`@<role>[:<level>]`), it SHALL be resolved to a concrete provider/model at spawn time via the server alias service `model.aliases` (capability `model-ref-aliases`, the same service used by every other dashboard consumer), looked up on each run, honoring a ref-level thinking override. With the roles plugin enabled the outputs and error text SHALL be unchanged. A bare provider/model id SHALL be used as-is. An unresolvable `@role` (including one with no alias provider registered) SHALL fall back to a configured default model and surface a run error rather than silently selecting a model. The concrete model passed to the spawn SHALL carry the resolved thinking level as a `:<level>` suffix when one is present (ref level first, else the role assignment's level).

#### Scenario: @role resolved live

- **WHEN** an automation with `model: "@fast"` fires and `@fast` maps to a concrete model
- **THEN** the run SHALL spawn with that concrete model.

#### Scenario: Unresolvable role surfaces error

- **WHEN** an automation references `@gone` which has no assignment
- **THEN** the run SHALL use the configured default model AND record a run error noting the unresolved role.

#### Scenario: Role level suffix is preserved

- **GIVEN** role `fast` is assigned `anthropic/claude-haiku-4-5:low`
- **WHEN** an automation with `model: "@fast"` fires
- **THEN** the run SHALL spawn with `anthropic/claude-haiku-4-5:low`.

#### Scenario: No alias provider registered

- **GIVEN** the roles plugin is disabled, so no alias provider is registered
- **WHEN** an automation with `model: "@fast"` fires
- **THEN** the run SHALL use the configured default model AND record a run error carrying the generic no-provider text naming `@fast`.

### Requirement: Run monitoring reuses ChatView

The Automation view SHALL let a user open a run's live transcript by rendering the existing chat/timeline view (`ChatView`) addressed by the run's session id, showing the run's tool calls and messages.

#### Scenario: Watch a running automation

- **WHEN** a user opens a `running` automation run
- **THEN** the run's live tool calls and messages SHALL render via the standard ChatView.

### Requirement: Concurrency policy per automation

When a trigger fires while a prior run for the same automation is still active, behavior SHALL follow the automation's `concurrency` field: `skip` (drop, default), `queue` (start when prior ends), or `parallel` (start immediately).

"The same automation" SHALL mean the same automation definition — the same scope and the same discovered path (absolute and lexically normalized, not canonicalized through symlinks). Two automations that share a name but are defined in different directories SHALL NOT be treated as the same automation: a run of one SHALL NOT count as an active prior run of the other.

#### Scenario: skip drops overlapping fire

- **WHEN** `concurrency: skip` and a run is active at the next fire
- **THEN** no new run SHALL start and the skipped fire SHALL be logged.

#### Scenario: queue defers overlapping fire

- **WHEN** `concurrency: queue` and a run is active at the next fire
- **THEN** a new run SHALL start after the active run ends.

#### Scenario: Same-named automations do not block each other

- **WHEN** two different workspaces each define an automation with the same name and the default `concurrency: skip`
- **AND** a run of one of them is active
- **THEN** a fire of the other SHALL start a run rather than being dropped as an overlapping fire
- **AND** no skip SHALL be logged for it.

### Requirement: Run result captures assistant output, not the injected prompt

A run's `result.md` SHALL contain the run session's assistant message output. The action prompt the engine injects into the run session (delivered via `sendToSession`) SHALL NOT appear in `result.md`. Only events carrying assistant message text SHALL be captured; a text-bearing event without an explicit `assistant` role SHALL NOT be treated as run output.

A run whose session produces no assistant output SHALL flush an empty result and SHALL be auto-archived (consistent with the existing "no findings" rule), regardless of the injected prompt having been delivered.

#### Scenario: Assistant reply captured, prompt excluded

- **WHEN** a run session is delivered the action prompt, the model replies with assistant text, and the session emits `agent_end`
- **THEN** `result.md` SHALL contain the assistant reply text AND SHALL NOT contain the injected action prompt

#### Scenario: No assistant output auto-archives

- **WHEN** a run session is delivered the action prompt but emits no assistant message text before `agent_end`
- **THEN** `result.md` SHALL be empty AND the run record SHALL be marked archived

#### Scenario: Role-less echo is not captured

- **WHEN** the run session emits a text-bearing event with no explicit `assistant` role (e.g. the injected-prompt echo)
- **THEN** that text SHALL NOT be appended to the run result

### Requirement: A running run can be stopped by the user

A user SHALL be able to stop a `running` automation run from the board. For a run the engine is tracking, stopping SHALL **terminate the run's spawned process** via a trusted host-provided capability on `ServerPluginContext` (gated to trusted plugins like `spawnSession`), and SHALL finalize the run record only after the termination has been attempted. Termination SHALL succeed regardless of run state, including the window after the run record is `running` but before its spawned session has registered: the host capability SHALL accept a `spawnToken` (captured at spawn time) so a not-yet-registered run can be killed by process handle, and SHALL accept a `sessionId` for a registered run. Finalization SHALL be idempotent with the normal `agent_end` capture path: a stopped run SHALL be finalized exactly once, and a subsequent end event for that session SHALL NOT re-finalize or duplicate the record.

A Stop request SHALL act only on a run that belongs to the scope the request was admitted for. This applies whether the request arrives through the REST route or through a plugin action. Stopping a run from another scope SHALL be rejected, and a folder-scope Stop without an admitted folder SHALL be rejected as a bad request. A `running` record that the engine is not tracking and that is not orphaned (it was started by the current server process) SHALL be rejected with a reason saying the stale-run reaper will finalize it.

#### Scenario: Stop terminates a registered run and finalizes the record

- **WHEN** a user stops a `running` run whose session has registered
- **THEN** the run's process SHALL be terminated via the host capability keyed by its `sessionId` AND the run record SHALL transition out of `running`.

#### Scenario: Stop during the spawn→register window terminates by spawnToken

- **GIVEN** a run whose record is `running` but whose spawned session has not yet registered (no `sessionId` bound)
- **WHEN** a user stops the run
- **THEN** the run's process SHALL be terminated via the host capability keyed by its `spawnToken`
- **AND** the run record SHALL be finalized
- **AND** no orphaned/never-signaled session SHALL remain after the spawned session finishes registering.

#### Scenario: A no-op soft abort does not silently finalize a live run

- **WHEN** stopping a run and the soft turn-abort cannot be delivered (e.g. the bridge WebSocket is not open)
- **THEN** the stop SHALL still terminate the process via the host kill capability rather than finalizing the record while the process keeps running.

#### Scenario: Stop is idempotent with agent_end

- **WHEN** a stopped run's session later emits `agent_end`
- **THEN** the run SHALL NOT be finalized a second time and no duplicate run record SHALL be produced.

#### Scenario: Untrusted plugins cannot terminate sessions

- **WHEN** an untrusted plugin holds a `ServerPluginContext`
- **THEN** its run-termination capability SHALL be a no-op returning `false`, mirroring the `spawnSession` trust gate.

#### Scenario: Folder Stop without a folder is a bad request

- **WHEN** a folder-scope Stop arrives without an admitted folder
- **THEN** it SHALL be rejected as a bad request and no process SHALL be signalled.

#### Scenario: Stop from another scope is rejected

- **WHEN** a Stop request admitted for one folder names a run that belongs to a different scope
- **THEN** the request SHALL be rejected and no process SHALL be signalled.

### Requirement: Run result records a findings count

When a run finishes, its record SHALL carry a `findings` count derived from `result.md`. The count SHALL be the number of findings captured (heuristic: top-level markdown bullet lines), and SHALL be `0` for a run that produced no assistant output and was auto-archived. The `/runs` route payload SHALL include `findings` so the client can show it without fetching `result.md`.

#### Scenario: Findings counted from result.md

- **WHEN** a run finishes with a `result.md` containing N top-level finding bullets
- **THEN** its run record SHALL report `findings: N`.

#### Scenario: Empty run reports zero findings

- **WHEN** a run produces no assistant output and is auto-archived
- **THEN** its run record SHALL report `findings: 0`.

### Requirement: A completed run SHALL terminate its spawned session

Automation runs are spawned as persistent `--mode rpc` pi sessions that do not self-exit when a turn ends. When a run completes normally (its session emits `agent_end`) and the result has been captured, the run's spawned session SHALL be terminated so no idle pi process is left running. Termination on completion SHALL send a graceful clean-exit hint (session shutdown) AND SHALL always escalate to a hard process kill, unconditionally — not gated on whether the hint succeeds, because the hint is undeliverable when the bridge WebSocket is not open. This SHALL reuse the same host-provided, trust-gated termination capability used by user-initiated Stop.

That escalation SHALL terminate the run's `pi` process for ANY spawn strategy, keyed on the
process identity the server holds for the session, not only for runs tracked in the headless
PID registry, wherever that identity can be verified. On a Windows server a non-headless
run's identity cannot be verified; its termination SHALL then be reported as not confirmed
rather than signalling a guessed process, and that `pi` MAY remain resident.

A termination is "reported as not confirmed" when the termination capability returns a
not-terminated result (`false`), logs ONE warning naming the run's session (or its spawn
token when no session is known), the termination outcome and the process id when held, and
increments the embed-lifecycle failed-reclaim count. A termination whose process is
verified gone returns `true` and reports nothing further. Automation runs are spawned without requesting a strategy and therefore take
the host's default, so a registry-only kill leaves the run's `pi` resident on every default
host. The graceful (hint-first) path and the hard path SHALL use the same escalation; the
graceful path SHALL NOT stop at the registry.

When the run was spawned but its session has not yet registered — there is no session
record and therefore no recorded process identity — the escalation SHALL still attempt
reclamation by the server-minted spawn correlation token, using the token-keyed lookup the
spawn-register watchdog uses. On a host where that lookup is unavailable, no termination
SHALL be claimed.

#### Scenario: Completed run's session is ended

- **WHEN** a run's session emits `agent_end` and its result is captured
- **THEN** the run's spawned session SHALL be terminated
- **AND** no idle pi process for that run SHALL remain after finalization, except on a
  Windows server for a non-headless run, where the unverifiable termination SHALL be
  reported instead.

#### Scenario: A non-headless run on a Windows server is reported, not guessed

- **WHEN** a run of a non-headless session completes or is stopped on a Windows server
- **THEN** no signal SHALL be sent to the session's recorded process identity
- **AND** the termination capability SHALL return `false`
- **AND** one warning naming the session and the refused outcome SHALL be logged
- **AND** the failed-reclaim count SHALL increment

#### Scenario: Termination is idempotent with finalization

- **WHEN** terminating a completed run's session causes a further session-end signal
- **THEN** the run SHALL NOT be finalized a second time and no duplicate run record SHALL be produced.

#### Scenario: Stop during the spawn-to-register window reclaims by token

- **WHEN** a run is stopped after its session was spawned but before it registered
- **THEN** the server SHALL attempt to terminate the run's process by its spawn
  correlation token
- **AND** a registry lookup returning no entry SHALL NOT by itself end the attempt
- **AND** when no process can be resolved by token, no termination SHALL be reported: the
  termination capability SHALL return `false`, log one warning naming the spawn token and the
  `no-identity` outcome, and increment the failed-reclaim count

#### Scenario: A run spawned by a non-headless mechanism is terminated

- **WHEN** a run completes or is stopped and its session was spawned by a mechanism the
  headless PID registry does not track, on a host where its recorded process identity can
  be verified
- **THEN** its `pi` process SHALL no longer be resident after finalization
- **AND** the hard kill SHALL have been attempted on the session's recorded process
  identity, not only on the registry entry.

### Requirement: Headless automation runs finalize on session death

A tracked `kind="automation"` run SHALL be finalized when its spawned session
ends without first delivering a terminal event (`agent_end` or its declared
completion event). Session death includes the gateway observing a connection
close and/or a heartbeat timeout for that run's session. Because a headless
automation session is one-shot and never reconnects, the engine SHALL NOT hold
such a session in the reconnect-grace path; it SHALL route the close signal to
the same finalize seam used by the terminal-event paths (`onSessionEnded` →
finalize + `completeRun`), so the run leaves `running` and its concurrency slot
is freed. Finalization SHALL capture the run's last-known buffered result if one
exists; otherwise it SHALL record the run as `error` with a reason indicating the
session ended before completion. Finalization SHALL be idempotent: a later
forwarded completion event or `agent_end` for that session SHALL be a no-op.

This trigger is additive. Prompt-dispatch runs and runs that emit `agent_end` or
their declared completion event SHALL continue to finalize on those signals
exactly as before.

#### Scenario: Code-only run whose session dies before its completion event

- **GIVEN** a `running` event-dispatched automation run whose flow is code-only
- **WHEN** the run's session closes its connection / times out its heartbeat
  before the forwarded completion event arrives, with no reconnect
- **THEN** the engine SHALL finalize the run exactly once
- **AND** SHALL record `error` with a "session ended before completion" reason
  when no result was buffered
- **AND** SHALL free the automation's concurrency slot so the next scheduled fire
  can start.

#### Scenario: Forwarded completion arriving after session-death finalize is a no-op

- **GIVEN** a run already finalized via the session-death path
- **WHEN** its declared completion event or an `agent_end` is later observed for
  that session
- **THEN** no second finalization SHALL occur and no duplicate run record SHALL be
  produced.

#### Scenario: A live human session is not finalized by this path

- **WHEN** a non-`kind="automation"` session closes its connection within the
  reconnect-grace window
- **THEN** the reconnect-grace behavior SHALL be unchanged and no automation run
  finalization SHALL be triggered.

### Requirement: A stale running automation run is reaped

A `running` automation run whose age exceeds a configurable maximum SHALL be
reaped: transitioned to a terminal `error` status and its concurrency slot freed
via `completeRun`. The reaper SHALL run independently of any forwarded event or
session signal, guaranteeing that a lost terminal event can never wedge an
automation's schedule permanently. Reaping SHALL be idempotent with every other
finalize path: a run already finalized SHALL NOT be reaped, and a terminal signal
arriving after a reap SHALL be a no-op.

#### Scenario: Overdue running run is reaped and its slot freed

- **GIVEN** an automation run in `running` past the configured maximum age
- **WHEN** the reaper sweep evaluates it
- **THEN** the run SHALL transition to `error`
- **AND** the automation's concurrency slot SHALL be freed so subsequent fires
  are no longer dropped.

#### Scenario: Reaper does not touch a healthy in-progress run

- **GIVEN** an automation run in `running` within the configured maximum age
- **WHEN** the reaper sweep evaluates it
- **THEN** the run SHALL be left untouched.

#### Scenario: Terminal signal after reap is a no-op

- **GIVEN** a run already reaped to `error`
- **WHEN** a forwarded completion event or `agent_end` later arrives for that run
- **THEN** no re-finalization SHALL occur and no duplicate record SHALL be
  produced.

### Requirement: A healthy event-dispatched run SHALL finalize from the live completion event, not the reaper

For a run whose dispatched work completes normally, the terminal transition SHALL come from the forwarded completion event observed while the session is live. The max-age reaper SHALL remain a backstop for lost signals only: it SHALL NOT be the finalizing path for a run whose work completed successfully, and a completed run SHALL NOT be recorded with a max-age error.

Observability: the finalize path taken SHALL be distinguishable after the fact, so a systematic failure of the live path cannot masquerade as many independent timeouts.

#### Scenario: Successful flow run reaches done in seconds

- **GIVEN** an automation whose action dispatches an event and declares a completion event
- **WHEN** the dispatched work completes successfully
- **THEN** the run record SHALL reach a terminal `done` status within seconds of that completion
- **AND** the run SHALL NOT be left `running` until the max-age reaper sweeps it
- **AND** the record SHALL NOT carry a max-age error.

#### Scenario: Reaper firing on a completed run is a defect signal

- **GIVEN** a run whose dispatched work completed successfully
- **WHEN** that run is nonetheless finalized by the max-age reaper
- **THEN** that outcome SHALL be treated as a delivery defect in the event-forwarding path, not as a normal terminal state.

#### Scenario: Backstop still covers a genuinely lost signal

- **GIVEN** a run whose declared completion event never reaches the server while its session stays alive and its death is never observed (so neither the completion-event nor the session-death seam fires)
- **WHEN** the configured maximum age elapses
- **THEN** the reaper SHALL still finalize the run `error` and free the concurrency slot
- **AND** a run whose session DIES without a terminal event SHALL be finalized immediately by the session-death seam (see "Headless automation runs finalize on session death"), NOT left for the reaper.

### Requirement: A fire produces a parent run with child runs

A trigger fire SHALL create one parent run record for the occurrence and one child run record per resolved child. Each child SHALL carry its own status, spawned session id, timestamps, and the action specification it was dispatched with. The parent SHALL reference its children.

#### Scenario: Parent and children recorded

- **WHEN** a fire resolves 3 children
- **THEN** one parent run record SHALL exist referencing 3 child records
- **AND** each child record SHALL carry its own `status`, `sessionId`, and action label

#### Scenario: Single-action fire still yields one child

- **WHEN** a legacy single-`action:` automation without `count` fires
- **THEN** the parent run SHALL reference exactly one child

### Requirement: Each child dispatches, captures, and finalizes independently

Dispatch (prompt seed or configured event), result capture, session-death finalization, and stale reaping SHALL apply per child, keyed by that child's own run id and session. A child failing to spawn, erroring, or dying SHALL NOT change the status of any sibling.

#### Scenario: One child errors, siblings continue

- **WHEN** child 2 of 3 fails to spawn
- **THEN** child 2 SHALL be finalized `error` with the spawn failure reason
- **AND** children 1 and 3 SHALL continue running and finalize on their own signals

#### Scenario: Per-child result file

- **WHEN** a child completes and produced assistant output
- **THEN** its output SHALL be captured to that child's own `result.md` under the parent run directory
- **AND** no child's output SHALL overwrite another's

#### Scenario: A child record is addressable by its own run id

- **WHEN** a child's run record or result is requested by that child's run id
- **THEN** it SHALL be resolved and returned, without the caller supplying the parent run id

#### Scenario: Child session dies before a terminal event

- **WHEN** a child's session ends without a terminal event
- **THEN** only that child SHALL be finalized (buffered output → `done`, otherwise `error`)

### Requirement: A parent run finalizes when all its children are terminal

A parent run SHALL remain `running` while any child is `running`. When every child reaches a terminal state, the parent SHALL finalize exactly once, aggregating child outcomes: `error` when any child errored; otherwise `stopped` when every child was stopped; otherwise `done`. The parent SHALL carry a total findings count summed across children. Parent finalization SHALL be idempotent.

#### Scenario: All children succeed

- **WHEN** all 3 children finalize `done` with findings 2, 0, and 5
- **THEN** the parent SHALL finalize `done` with a total findings count of 7

#### Scenario: One child errors

- **WHEN** children finalize `done`, `error`, `done`
- **THEN** the parent SHALL finalize `error`

#### Scenario: Every child stopped

- **WHEN** every child of a fire is stopped by the user and none errored
- **THEN** the parent SHALL finalize `stopped`

#### Scenario: Some stopped, some done

- **WHEN** children finalize `stopped`, `done` and none errored
- **THEN** the parent SHALL finalize `done`

#### Scenario: Parent stays running until the last child

- **WHEN** 2 of 3 children have finalized
- **THEN** the parent SHALL still report `running`

#### Scenario: Parent finalization is idempotent

- **WHEN** a further child termination signal arrives after the parent finalized
- **THEN** the parent record SHALL be unchanged and no duplicate finalization SHALL occur

#### Scenario: The fire slot is released only when the parent finalizes

- **WHEN** an automation with `concurrency: queue` has a fire whose first child finalizes while siblings are still running
- **THEN** the queued next fire SHALL NOT start
- **AND** it SHALL start only after every child of the current occurrence is terminal

### Requirement: A live occurrence SHALL survive retention and stale reaping

Retention pruning SHALL NOT delete an occurrence that is still running. Stale-run reaping SHALL apply to child records and SHALL NOT force-finalize a parent that still has running children.

#### Scenario: Retention does not prune a running occurrence

- **WHEN** retention pruning runs while an occurrence is still `running`
- **THEN** that occurrence and its child records SHALL be retained

#### Scenario: A stale child is reaped without finalizing live siblings

- **WHEN** one child exceeds the stale-run age while a sibling is still running
- **THEN** only the stale child SHALL be finalized
- **AND** the parent SHALL remain `running` until the sibling terminates

### Requirement: Stopping a parent run stops every live child

A user stop targeting a parent run SHALL terminate every child session that is still live — including children spawned but not yet bound to a session id — then finalize each stopped child and the parent once. A stop targeting a single child SHALL terminate only that child.

#### Scenario: Stop cascades to all children

- **WHEN** the user stops a parent run with 3 running children
- **THEN** all 3 child sessions SHALL be terminated
- **AND** each child SHALL be finalized as stopped
- **AND** the parent SHALL finalize once

#### Scenario: Stopping one child leaves siblings running

- **WHEN** the user stops child 2 only
- **THEN** child 2 SHALL be terminated and finalized
- **AND** children 1 and 3 SHALL keep running
- **AND** the parent SHALL remain `running`

#### Scenario: Stop is idempotent against concurrent termination

- **WHEN** a stop races a child's own session-end
- **THEN** each child SHALL be finalized exactly once and the parent exactly once

### Requirement: Parent and child runs are visible in the UI

The Automation view SHALL render a parent run as one entry that discloses its children. For each child it SHALL show the action label, status, a findings chip when the child's findings count is greater than 0, an Open session link when the child has a session id, and a Monitor link for a running or orphaned child. Board visibility SHALL be decided once per occurrence and applied to every child of that fire.

#### Scenario: Children listed under the parent

- **WHEN** a parent run with 3 children is viewed
- **THEN** the parent entry SHALL show aggregate status and be expandable to 3 child rows, each with its own action label, status, and session link

#### Scenario: Visibility applies to the whole occurrence

- **WHEN** the effective visibility for a fire is `hidden`
- **THEN** neither the parent nor any child SHALL appear on the board

### Requirement: Run monitor survives its session being archived

The run monitor SHALL keep working for a run whose session the host has
archived: when the run session is not in the live set, the monitor SHALL
resolve the run from the run record by session id, SHALL show its terminal
status and captured result, and SHALL offer the run's transcript through the
read-only archived session view.

#### Scenario: Monitor opened on an archived run

- **WHEN** the monitor is opened for a run whose session was archived on end
- **THEN** it SHALL show the run's terminal status and captured result, SHALL
  NOT show the run as running, and SHALL link the transcript to the read-only
  archived session view

#### Scenario: Monitor opened on a live run is unchanged

- **WHEN** the monitor is opened for a run whose session is in the live set
- **THEN** it SHALL behave as before this requirement

### Requirement: Automation run sessions wait indefinitely for answers

Automation run sessions SHALL be spawned with the per-session ask_user timeout
override set to infinite wait (`extensionConfig: { "pi-dashboard": {
askUserPromptTimeoutSeconds: "0" } }`), in addition to every spawn field the run
already carries. A question raised by a run SHALL stay answerable until it is
answered, the run is stopped, or the run is finalized by the stale-run reaper;
because a finalized run terminates its spawned session, the session's questions
SHALL then leave the question stack.

#### Scenario: Run question outlives the global timeout

- **GIVEN** the global ask_user timeout is 300 seconds
- **WHEN** an automation run session asks a question and nobody answers for 10 minutes
- **THEN** the question SHALL still be pending

#### Scenario: Reaped run clears its question

- **WHEN** a run waiting on an unanswered question is finalized by the stale-run reaper
- **THEN** its session SHALL be terminated and the question SHALL leave the question stack

### Requirement: An orphaned run is defined by engine context and server start

A run is **orphaned** when its persisted record is `running`, the engine holds no live context for it, and the run started before the current server process started (for example, the server restarted while it ran). A run started by the current server process SHALL NOT be orphaned, so the spawn-to-register window never takes the orphan path.

#### Scenario: Run in the spawn window is not orphaned

- **WHEN** a run started by the current server process has a `running` record but its context is not yet bound
- **THEN** it SHALL NOT be treated as orphaned.

### Requirement: Orphan Stop targets only the run's own stamped session

Orphan Stop SHALL terminate a process only when the record names a `sessionId` whose bridge connection is open, the session carries the dashboard's automation-run stamp for this run id and scope, and its real working directory is the admitted scope. The target SHALL NOT come from the request or from a workspace file alone, and termination SHALL use the trusted capability a live Stop uses.

#### Scenario: Stop on an orphaned run after a server restart

- **GIVEN** an orphaned run whose record has a `sessionId` and whose stamped session has reconnected
- **WHEN** a user stops the run
- **THEN** that session's process SHALL be terminated via the host capability.

#### Scenario: Forged record cannot target another session

- **GIVEN** an orphaned run record whose `sessionId` names a connected session that lacks this run's automation-run stamp
- **WHEN** a user stops the run
- **THEN** no process SHALL be signalled.

#### Scenario: Session from another scope is not signalled

- **GIVEN** an orphaned run record, admitted for one folder, whose `sessionId` names a connected session with the matching stamp but working in a different folder
- **WHEN** a user stops the run
- **THEN** no process SHALL be signalled.

#### Scenario: Orphan whose session is not connected

- **WHEN** an orphaned run's recorded session is not connected
- **THEN** no process SHALL be signalled.

### Requirement: Orphan Stop finalizes exactly once and stays visible

A stopped orphan SHALL be finalized `stopped` with a non-empty result noting it was stopped after losing track. It SHALL NOT be auto-archived as an empty run, and that finalization SHALL NOT prune it away under retention.

#### Scenario: Stopped orphan remains visible

- **WHEN** an orphaned run is stopped
- **THEN** its record SHALL be `stopped` with a non-empty result and SHALL NOT be auto-archived.

#### Scenario: Stop on a finished run is rejected

- **WHEN** a user stops a run whose record is `done`, `error` or `stopped`
- **THEN** the request SHALL be rejected and no process SHALL be signalled.

### Requirement: Stop reports an honest outcome

Every accepted Stop response SHALL carry one outcome (a rejected request signals nothing and carries an error instead):
- `killed` when the process is verified gone;
- `not-found` when no process is addressable (an orphaned record names no `sessionId`, or a parent has no non-terminal child left);
- `unconfirmed` in every other case.

This applies to live and orphaned runs alike. On `unconfirmed` the record reason SHALL say the process may still be running.

#### Scenario: Orphan session not connected or stamp mismatch

- **WHEN** an orphan Stop signals nothing because the session is not connected or lacks the run's stamp
- **THEN** the outcome SHALL be `unconfirmed`.

#### Scenario: Verified kill

- **WHEN** a stopped run's process is verified gone
- **THEN** the outcome SHALL be `killed`.

#### Scenario: Unverifiable termination is not reported as success

- **WHEN** termination cannot be verified, or the capability gives no detailed result
- **THEN** the outcome SHALL be `unconfirmed` and the record reason SHALL say the process may still be running.

#### Scenario: Orphan without a session id

- **WHEN** an orphaned run's record has no `sessionId`
- **THEN** the record SHALL be finalized `stopped` and the outcome SHALL be `not-found`.

### Requirement: Orphan Stop is exactly-once under concurrency

Concurrent Stop requests for the same orphaned run SHALL result in at most one termination attempt. The run SHALL be finalized exactly once, even if Stop races another Stop or the stale-run reaper. A Stop that loses the race SHALL report that the run was already finalized.

#### Scenario: Concurrent Stops signal once

- **WHEN** two Stop requests for the same orphaned run arrive together
- **THEN** at most one termination SHALL be attempted and both responses SHALL report the same finalization.

#### Scenario: Stop races the reaper

- **WHEN** an orphaned run is stopped while the stale-run reaper finalizes it
- **THEN** the run record SHALL be finalized exactly once.

### Requirement: Orphan Stop covers the whole occurrence

Stopping an orphaned parent SHALL stop every child: tracked children via the live Stop, orphaned children via the orphan path. The parent SHALL be finalized once all children are terminal. Stopping an orphaned child SHALL also finalize its parent when that child was the last non-terminal one. A parent's outcome SHALL be `killed` only when every stopped child was killed, and `not-found` only when every child was `not-found`; otherwise it SHALL be `unconfirmed`.

#### Scenario: Last orphaned child finalizes its parent

- **WHEN** the last non-terminal child of an orphaned parent is stopped
- **THEN** the parent SHALL be finalized with its combined status and summed findings.

#### Scenario: Mixed child outcomes make the parent unconfirmed

- **WHEN** an orphaned parent is stopped and one child is killed while another is unconfirmed
- **THEN** the parent's outcome SHALL be `unconfirmed`.

### Requirement: The runs listing marks orphaned runs and session connectivity

The runs listing SHALL mark each run (and each child of a parent) `orphaned` when it meets the orphaned definition above, and SHALL report whether the engine is tracking it. For each run with a `sessionId`, it SHALL report whether that session is currently connected. It SHALL tag each run with the scope it was listed from. These fields SHALL be computed when the listing is produced and SHALL NOT be written to the run record.

#### Scenario: Run started before a restart is orphaned

- **GIVEN** a run record `running` that was started by a previous server process
- **WHEN** the runs listing is requested after the restart
- **THEN** that run SHALL be marked `orphaned`.

#### Scenario: Live tracked run is not orphaned

- **WHEN** the runs listing includes a run the engine is currently tracking, or a run started by the current server process
- **THEN** that run SHALL NOT be marked `orphaned`.

#### Scenario: Connectivity reported

- **WHEN** an orphaned run's session has reconnected
- **THEN** the listing SHALL report that session as connected.

### Requirement: Run-record storage SHALL NOT block the dashboard server

Reading or writing automation run records SHALL NOT stop the dashboard server from serving other requests, however slow the underlying file system is. This covers the stale-run reaper, run finalization, user Stop, the runs listing and the run-by-session lookup. A slow run store (for example an iCloud Drive folder whose files must be downloaded first) SHALL delay only the operation that is waiting on it.

#### Scenario: Slow run store does not stall the server during a sweep

- **GIVEN** an automation scope whose run records take minutes to read (a cloud file system downloading evicted files)
- **WHEN** the stale-run reaper sweeps that scope
- **THEN** the dashboard health endpoint SHALL keep responding within its normal latency while the sweep is pending
- **AND** the sweep SHALL still reap every run that is past the maximum age once the reads complete.

#### Scenario: Finalizing or stopping a run on a slow scope does not stall the server

- **GIVEN** an automation scope whose run records are slow to read and write
- **WHEN** a run in that scope finishes, is reaped, or is stopped by the user
- **THEN** other HTTP requests and session WebSocket traffic SHALL continue to be served while its record is being persisted.

#### Scenario: Runs listing on a slow scope does not stall other requests

- **GIVEN** an automation scope whose run records are slow to read
- **WHEN** clients request the runs listing for that scope
- **THEN** other HTTP requests and session WebSocket traffic SHALL continue to be served while the listing is pending
- **AND** each listing response SHALL contain the same runs and the same computed fields as with fast storage.

#### Scenario: Unreadable record is skipped, not fatal

- **GIVEN** a run directory whose record cannot be read or parsed
- **WHEN** the reaper or the runs listing reads that scope
- **THEN** that directory SHALL be skipped
- **AND** the other run records in the scope SHALL still be read.

### Requirement: Run finalization SHALL stay exactly-once under asynchronous persistence

A run SHALL be finalized at most once, and its spawned session SHALL receive at most one termination attempt from finalization, even when its record is still being persisted while another finalize path (session end, user Stop, the reaper) fires. Writes to one run record SHALL take effect in the order they were issued.

#### Scenario: Stop during a pending reaper sweep

- **GIVEN** a stale running run whose scope listing is still pending in a reaper sweep
- **WHEN** the user stops that run before the sweep reaches it
- **THEN** the run SHALL end with the Stop outcome only
- **AND** the reaper SHALL NOT finalize it again or make a second termination attempt on its session.

#### Scenario: Record writes apply in order

- **GIVEN** a run whose start, session id and terminal status are written in that order
- **WHEN** the writes are persisted asynchronously
- **THEN** the stored record SHALL reflect the terminal status together with the session id.

### Requirement: Reaping live runs SHALL NOT depend on the run store

A live run that the server is tracking and that is past the maximum age SHALL be reaped, and its concurrency slot freed, on every reaper sweep without waiting for any run-store read. A slow or unresponsive file system can then never wedge a live automation's schedule. A run's age SHALL be evaluated against the time the sweep started.

#### Scenario: Live overdue run is reaped while storage hangs

- **GIVEN** a live tracked run past the maximum age, in a scope whose run store does not respond
- **WHEN** the reaper sweep fires
- **THEN** the run SHALL be finalized as `error` and its concurrency slot freed in that sweep.

### Requirement: A user Stop SHALL get a grace period before the reaper intervenes

The reaper SHALL NOT reap a live run whose user Stop started less than a fixed grace period ago. A Stop that has not completed within the grace period SHALL NOT keep the run from being reaped.

#### Scenario: A run being stopped is left to the Stop

- **GIVEN** a live run past the maximum age whose user Stop started within the grace period
- **WHEN** the reaper sweep fires
- **THEN** the reaper SHALL NOT finalize it or attempt to terminate its session.

#### Scenario: A hung Stop does not hold the slot forever

- **GIVEN** a live run past the maximum age whose user Stop started longer ago than the grace period and has not completed
- **WHEN** the reaper sweep fires
- **THEN** the run SHALL be finalized as `error` and its concurrency slot freed.

### Requirement: Reaping stored orphan runs SHALL be single-flight per scope and observable

Reaping stale runs that only exist on disk (left by a previous server process) SHALL have at most one pass per scope in flight. When a scope's pass is still pending at the next scheduled sweep, that scope SHALL be skipped, and the server log SHALL record that its pass is still pending, with its elapsed time and the scope base path. Other scopes SHALL be swept normally. An orphan parent whose last running child is reaped SHALL be finalized in the same pass.

#### Scenario: Pending scope is skipped and reported

- **GIVEN** a scope whose previous orphan pass is still pending when the next sweep interval elapses
- **WHEN** the next scheduled sweep fires
- **THEN** no second pass of that scope SHALL start
- **AND** the server log SHALL contain a still-pending warning naming the elapsed time and the scope base path.

#### Scenario: A slow scope does not delay other scopes

- **GIVEN** two automation scopes, one whose orphan pass is pending on slow storage
- **WHEN** a scheduled sweep fires
- **THEN** the other scope SHALL be swept and its overdue orphan runs reaped.

#### Scenario: Orphan parent finalizes in the same pass as its last child

- **GIVEN** an orphan parent whose only running child is stale
- **WHEN** the orphan pass reaps that child
- **THEN** the parent SHALL be finalized in the same pass.

### Requirement: Slow run-record storage operations SHALL be logged

A run-store operation (a read, write, listing or prune) that is still pending when a fixed threshold has elapsed since it started its storage work SHALL produce exactly one server log warning for that scope and operation, at the moment the threshold is crossed, naming the threshold and the scope base path. A stall is then visible from the server log while it is happening.

#### Scenario: Slow read is logged

- **GIVEN** a run-store operation on a scope is still pending when the slow-operation threshold elapses
- **WHEN** the threshold is crossed, and later the read completes
- **THEN** the server log SHALL contain exactly one slow-operation warning for that operation, naming the scope base path, emitted while it was pending.

#### Scenario: Fast read is not logged

- **GIVEN** a run-store operation completes before the slow-operation threshold elapses
- **WHEN** the operation completes
- **THEN** no slow-operation warning SHALL be logged.

### Requirement: Periodic orphan sweeps SHALL NOT re-read settled run records

A run occurrence is settled when its record, and every child record it lists, has been read and none is `running`. After a server process has seen an occurrence settled, its later orphan sweeps SHALL NOT read that occurrence's records again while the run directory exists. Every other occurrence SHALL be read on each sweep.

#### Scenario: Steady state reads no settled records

- **GIVEN** every occurrence in a scope was seen settled by an earlier sweep
- **WHEN** the next sweep runs
- **THEN** no run record of those occurrences SHALL be read

#### Scenario: Unsettled occurrences stay under watch

- **GIVEN** an occurrence with a `running`, unreadable, or missing record
- **WHEN** later sweeps run
- **THEN** it SHALL be read again, and reaped once it is an overdue orphan

#### Scenario: Failed finalize is retried

- **GIVEN** finalizing an overdue orphan failed to persist
- **WHEN** the next sweep runs
- **THEN** the sweep SHALL try to finalize it again

#### Scenario: New run is picked up

- **WHEN** a run directory appears after a sweep
- **THEN** the next sweep SHALL read it

#### Scenario: Restart reads everything

- **WHEN** a new server process performs its first sweep of a scope
- **THEN** it SHALL read every occurrence in the scope
