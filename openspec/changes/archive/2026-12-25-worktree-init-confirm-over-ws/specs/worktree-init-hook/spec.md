## MODIFIED Requirements

### Requirement: First-use trust (TOFU) gates hook execution

Before running a hook for a checkout, the server SHALL require trust keyed by `configRoot + sha256(canonical(worktreeInit))` (the hash component is `hookDefHash`). Trust SHALL carry a **scope**, one of `session` or `project`:

- `project` scope SHALL be persisted to `~/.pi/dashboard/worktree-init-trust.json` (durable across restarts) — the pre-existing behavior.
- `session` scope SHALL be held only in server process memory and SHALL NOT be written to disk; it SHALL be lost when the dashboard server process restarts.

`recordTrust(configRoot, hash, scope)` SHALL record trust in the store selected by `scope`. The in-memory session store and the persisted project store SHALL derive the trust key identically to the pre-existing store (`path.resolve(configRoot)` joined with `hash`), so a session grant and a project grant for the same checkout+hook are interchangeable at read time and neither store can produce a false negative from divergent key forms. `isTrusted(configRoot, hash)` SHALL return `true` when a grant for that key exists in **either** the in-memory session store **or** the persisted project store, and `false` otherwise.

The server SHALL accept only the exact scope tokens `session` and `project`. Scope validation SHALL NOT coerce an unrecognized value upward into greater durability: when a confirm request omits `scope`, the server SHALL treat it as `project` (backward compatibility); when a confirm request carries a `scope` value that is present but is neither exactly `session` nor exactly `project`, the server SHALL reject the request with a `bad_request` error and SHALL NOT record trust or run the hook.

A run request for an untrusted hook SHALL NOT execute; it SHALL return an `init_untrusted` response carrying the hook definition and hash so the client can prompt for confirmation. On confirm, the client SHALL send the WebSocket message `worktree_init_confirm` with that hash and the chosen `scope`; when the hash matches the computed hash and the scope is valid, the server SHALL call `recordTrust(configRoot, hash, scope)`. Confirming SHALL NOT run the hook: the client SHALL issue the run request only after the server answered that the trust is recorded.

Editing any part of `worktreeInit` changes the hash and SHALL require re-confirmation regardless of scope. This trust gate SHALL apply identically whether the run is triggered manually (via `WorktreeInitButton`) or automatically (via the `autoInitWorktreeOnSpawn` preference); no caller may cause an untrusted hook to run without an explicit user trust grant. The scope choice SHALL apply identically to git checkouts and to external (non-git) config roots resolved via `resolveConfigRoot`.

#### Scenario: Untrusted hook blocks run

- **WHEN** a run is requested for a hook whose `configRoot + hash` is not trusted in either store
- **THEN** the server SHALL NOT execute the hook
- **AND** SHALL respond `init_untrusted` with the hook definition and hash

#### Scenario: Project-scope trust persists across restart

- **WHEN** the client confirms with `scope: "project"` and the server records trust
- **THEN** `recordTrust` SHALL write the grant to `worktree-init-trust.json`
- **AND** `isTrusted(configRoot, hash)` SHALL return `true` after a simulated reload of the persisted store

#### Scenario: Session-scope trust is memory-only and not persisted

- **WHEN** the client confirms with `scope: "session"` and the server records trust
- **THEN** `recordTrust` SHALL add the grant to the in-memory session store and SHALL NOT write `worktree-init-trust.json`
- **AND** `isTrusted(configRoot, hash)` SHALL return `true` while the process lives
- **AND** a fresh read of the persisted store alone SHALL NOT contain the grant

#### Scenario: Session trust satisfies isTrusted without a persisted grant

- **GIVEN** a `configRoot + hash` present only in the in-memory session store
- **WHEN** a run is requested for that hook
- **THEN** `isTrusted` SHALL return `true` (session store alone satisfies the OR-combined read)
- **AND** the run SHALL proceed without an `init_untrusted` response

#### Scenario: Recording trust permits run

- **WHEN** the client confirms and the server records trust for `configRoot + hash` in either scope
- **THEN** subsequent run requests with the same hash SHALL execute without prompting

#### Scenario: Omitted scope defaults to project

- **WHEN** a confirm request matches the hash but omits `scope`
- **THEN** the server SHALL record trust with `project` scope (persisted) — identical to pre-change behavior
- **AND** SHALL NOT treat the request as untrusted

#### Scenario: Unrecognized scope is rejected, not coerced

- **WHEN** a confirm request matches the hash but carries a `scope` value present yet not exactly `session` or `project` (e.g. `"Session"`, `"permanent"`, `""`, a non-string)
- **THEN** the server SHALL respond `bad_request`
- **AND** SHALL NOT record trust in either store (it SHALL NOT coerce the value to `project`)
- **AND** SHALL NOT run the hook

#### Scenario: Editing the hook re-prompts regardless of scope

- **WHEN** the `worktreeInit` definition changes (gate, command, prompt, or model) after a session- or project-scope grant
- **THEN** the computed hash SHALL differ
- **AND** `isTrusted` SHALL return `false` for the new hash until trust is recorded for it

#### Scenario: Session scope applies to an external (non-git) config root

- **GIVEN** an external non-git directory whose `resolveConfigRoot` yields the directory itself and whose hook is untrusted
- **WHEN** the client confirms with `scope: "session"`
- **THEN** the server SHALL record the session grant keyed by that config root
- **AND** a following run request SHALL execute the hook
- **AND** the grant SHALL NOT be written to `worktree-init-trust.json`

#### Scenario: Auto-trigger cannot bypass trust

- **WHEN** the `autoInitWorktreeOnSpawn` preference is ON and a spawned checkout's hook is untrusted in both stores
- **THEN** the auto-trigger SHALL NOT call the init endpoint with any forged or implied trust
- **AND** initialization SHALL only proceed via the manual, user-confirmed path

### Requirement: The setup-script prompt states how long each choice lasts

The prompt SHALL offer "This session", "Always for this folder" and "Don't run", each saying in words how long it lasts: "This session" runs it until the dashboard restarts (scope `session`); "Always for this folder" runs it every time until the operator changes it in Folder settings (scope `project`; a changed definition asks again); "Don't run" runs nothing and stores nothing. It SHALL also show the "Trust this folder" switch, off each time it opens (see `pi-trust-mirror`).

#### Scenario: After Always

- **WHEN** the operator chooses "Always for this folder" and the server answers `ok: true`
- **THEN** trust SHALL have been recorded with scope `project` and the notice "The setup script runs for new worktrees here. Change this in Folder settings." SHALL show beside the run's progress while the banner is expanded
- **AND** the prompt SHALL have said "runs it every time, until you change it in Folder settings."

#### Scenario: This session

- **WHEN** the operator chooses "This session" and the server answers `ok: true`
- **THEN** trust SHALL have been recorded with scope `session` and SHALL NOT be written to disk

#### Scenario: Don't run

- **WHEN** the operator chooses "Don't run"
- **THEN** the hook SHALL NOT run, no trust SHALL be recorded and the notice "Not run. Review it again any time." SHALL show while the banner is expanded

#### Scenario: Trust is still required after a change

- **GIVEN** the operator chose "Always for this folder" and the `worktreeInit` definition later changed
- **WHEN** a worktree is created
- **THEN** the hook SHALL NOT run until the operator approves it again

#### Scenario: A choice that was not recorded

- **WHEN** the operator chooses "Always for this folder" and the confirm is refused, lost or unanswered
- **THEN** the notice that the script runs for new worktrees SHALL NOT show

## ADDED Requirements

### Requirement: Hook trust is confirmed only by an operator socket

Worktree-init trust SHALL be recorded only for a `worktree_init_confirm { cwd, hash, scope?, piTrust?, requestId }` message from a socket that holds a live prompt capability and is allowed operate-tier messages, checked on receipt and again immediately before recording. No HTTP route and no MCP tool SHALL record it.

#### Scenario: Operator confirms

- **GIVEN** a socket with a live capability and operate tier
- **WHEN** it sends `worktree_init_confirm` with the current hook hash
- **THEN** the trust is recorded in the chosen scope and the hook is not run

#### Scenario: Plain socket cannot confirm

- **GIVEN** a socket without a live capability, while another connected socket holds one
- **WHEN** it sends `worktree_init_confirm` with the current hook hash
- **THEN** nothing is recorded
- **AND** the answer is `ok: false` with code `not_operator`, whatever the `cwd` is

#### Scenario: Below operate tier

- **WHEN** a logged-in user below operate tier sends `worktree_init_confirm`
- **THEN** the message is dropped by the tier gate and nothing is recorded

#### Scenario: Capability lost during admission

- **GIVEN** an operator socket whose confirm is waiting on `cwd` admission
- **WHEN** the socket closes before the admission completes
- **THEN** nothing is recorded

### Requirement: Every accepted confirm is answered once

A `worktree_init_confirm` that passes the gateway's own gates and carries a usable `requestId` SHALL get exactly one `worktree_init_confirm_result { requestId, ok, code? }`, on the asking socket only. `ok: true` SHALL mean the trust is recorded. A refusal SHALL record nothing and carry one of `not_operator`, `bad_request`, `cwd_not_admitted`, `cwd_admission_unavailable`, `no_hook`, `hash_mismatch`, `trust_not_recorded`, `internal_error`.

#### Scenario: Hook changed since it was shown

- **WHEN** the confirmed hash differs from the current hook hash
- **THEN** the answer is `hash_mismatch` and nothing is recorded

#### Scenario: Folder named through a symlink

- **GIVEN** a known folder named through a symlinked path
- **WHEN** the confirm for that path is answered `ok: true`
- **THEN** a run request for the same path executes the hook without prompting

#### Scenario: Unknown folder

- **WHEN** `cwd` is not a known folder
- **THEN** the answer is `cwd_not_admitted` and no file under `cwd` is read

#### Scenario: Admission undecided

- **WHEN** `cwd` admission cannot be decided
- **THEN** the answer is `cwd_admission_unavailable` and nothing is recorded

#### Scenario: Trust write fails

- **GIVEN** a `project` confirm
- **WHEN** the pi trust choice or the trust store cannot be written
- **THEN** the answer is `trust_not_recorded` and the confirm adds no trust

#### Scenario: Only the pi snapshot fails

- **GIVEN** a `project` confirm whose trust was stored
- **WHEN** rewriting the pi trust snapshot fails
- **THEN** the answer is `ok: true`

#### Scenario: Unexpected failure

- **WHEN** handling throws outside the step that stores the trust
- **THEN** the answer is `internal_error` and nothing is recorded

#### Scenario: Slow connection

- **WHEN** the asking socket is under backpressure
- **THEN** the result is delivered late rather than dropped

#### Scenario: Malformed message

- **WHEN** `cwd` is missing, not a string, empty, longer than 4096 characters or contains NUL, or `hash` is missing, not a string, empty or longer than 128 characters
- **THEN** the answer is `bad_request`
- **AND** a message whose `requestId` is not a string of 1 to 128 characters gets no answer and records nothing

### Requirement: The setup prompt runs the hook only after trust is recorded

After a choice in the setup prompt, the client SHALL request the run only when the matching confirm result is `ok`. It SHALL NOT queue a confirm for a later connection. Any other outcome except a changed hook, including no answer within 15 seconds or a closed socket, SHALL be shown as a retryable failure and SHALL NOT claim the script is set to run.

#### Scenario: Confirmed then run

- **WHEN** the user picks "This session" and the server answers `ok: true`
- **THEN** one run request without a hash is sent

#### Scenario: Refused confirm

- **WHEN** the server answers `not_operator`
- **THEN** no run request is sent
- **AND** the row says "Script not approved" and that this page can't approve scripts, with Retry and without the raw code
- **AND** the compact folder chip, the screen-reader announcement and the multi-run list do not say "Init failed" or show the raw code

#### Scenario: Hook changed under the prompt

- **WHEN** the server answers `hash_mismatch`
- **THEN** the client requests the run again without a hash, and the prompt reopens with the current hook

#### Scenario: Approve from the compact folder chip

- **GIVEN** the folder banner is collapsed to its compact chip and the hook is untrusted
- **WHEN** the user opens the chip and activates "Review & trust"
- **THEN** the setup prompt opens and stays open, whether or not the banner collapses
- **AND** the same holds for Retry on a refused approval, and when the hook changed under the prompt

#### Scenario: Double click

- **WHEN** the user activates the control twice before the first request is answered
- **THEN** one run request is sent

#### Scenario: Offline while confirming

- **GIVEN** the socket is reconnecting
- **WHEN** the user picks a choice
- **THEN** the row fails at once and nothing is sent after the reconnect

#### Scenario: Server switched while confirming

- **GIVEN** a confirm is waiting for its result
- **WHEN** the dashboard connects to another server
- **THEN** the prompt closes, and nothing is run or approved on the new server

#### Scenario: Waiting for the result

- **WHEN** the confirm was sent and no result arrived yet
- **THEN** the prompt stays open with its choices disabled, and nothing says the script is running

#### Scenario: No answer

- **WHEN** no result arrives within 15 seconds
- **THEN** the row fails, and Retry requests a plain run that reopens the prompt if the trust was not recorded
