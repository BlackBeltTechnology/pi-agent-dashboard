## ADDED Requirements

### Requirement: The setup-script prompt appears only when a hook is declared

The client SHALL raise the setup-script prompt only for a folder whose config root declares a `worktreeInit` hook that is not trusted for its current hash; a folder without one (such as `/tmp`) SHALL raise none, and adding, opening or pinning a folder SHALL NOT by itself raise it.

#### Scenario: Folder without a script

- **WHEN** the operator adds `/tmp`, which declares no `worktreeInit` hook
- **THEN** no setup-script prompt SHALL be raised

#### Scenario: Trusted hook raises no prompt

- **GIVEN** the hook of `pi-agent-dashboard` is trusted for its current hash
- **WHEN** a worktree is created there
- **THEN** no setup-script prompt SHALL be raised

### Requirement: The setup-script prompt says what runs, where from and when

Titled "Run this folder's setup script?", the prompt SHALL say "<project> has a script that sets up each new worktree, a separate working copy of the project." and list "What runs" (the hook's command, or for an agent hook its prompt and model), "Where it comes from" ("This project's own files, not pi." and the declaring file's full path) and "When" ("Each time you create a worktree."). It SHALL offer a collapsed "Show script" and a one-line risk warning

#### Scenario: Script found

- **GIVEN** `~/Projects/Pi-Packages/pi-agent-dashboard` declares a hook whose command is `bash .pi/worktree-init.sh`
- **WHEN** the prompt opens
- **THEN** "What runs" SHALL show `bash .pi/worktree-init.sh` and "Where it comes from" SHALL show "This project's own files, not pi." with the full path

#### Scenario: No mechanism words

- **WHEN** the prompt is shown
- **THEN** it SHALL NOT contain "gate: false", "command: true" or a raw config key

#### Scenario: Show script

- **WHEN** the operator opens "Show script"
- **THEN** the warning "It runs as you and can change anything you can. Run it only if you trust this project." SHALL be visible
- **AND** the full hook definition, and the text of the script file it runs when that file lies inside the project, SHALL be shown before any choice is made

### Requirement: The setup-script prompt states how long each choice lasts

The prompt SHALL offer "Don't run", "Always for this folder" and "Run once", each saying in words how long it lasts: "Run once" runs it this time and asks again next time (scope `once`, no stored trust); "Always for this folder" runs it every time until the operator changes it in Folder settings (scope `project`; a changed definition asks again); "Don't run" runs nothing and stores nothing. It SHALL also show the "Trust this folder" switch, off each time it opens (see `pi-trust-mirror`).

#### Scenario: After Always

- **WHEN** the operator chooses "Always for this folder"
- **THEN** trust SHALL be recorded with scope `project` and the notice "The setup script runs for new worktrees here. Change this in Folder settings." SHALL show
- **AND** the prompt SHALL have said "runs it every time, until you change it in Folder settings."

#### Scenario: Run once asks again next time

- **WHEN** the operator chooses "Run once" and later creates another worktree in the same folder
- **THEN** the prompt SHALL be raised again

#### Scenario: Don't run

- **WHEN** the operator chooses "Don't run"
- **THEN** the hook SHALL NOT run, no trust SHALL be recorded and the notice "Not run. Review it again any time." SHALL show

#### Scenario: Trust is still required after a change

- **GIVEN** the operator chose "Always for this folder" and the `worktreeInit` definition later changed
- **WHEN** a worktree is created
- **THEN** the hook SHALL NOT run until the operator approves it again

## MODIFIED Requirements

### Requirement: First-use trust (TOFU) gates hook execution

Before running a hook for a checkout, the server SHALL require trust keyed by `configRoot + sha256(canonical(worktreeInit))` (the hash component is `hookDefHash`). Trust SHALL carry a **scope**, one of `session` or `project`; a confirmation MAY instead be `once`, which records no trust:

- `project` scope SHALL be persisted to `~/.pi/dashboard/worktree-init-trust.json` (durable across restarts) — the pre-existing behavior.
- `session` scope SHALL be held only in server process memory and SHALL NOT be written to disk; it SHALL be lost when the dashboard server process restarts.
- `once` (the dialog's "Run once") SHALL run the hook for that one request only and SHALL NOT record trust in either store, so the next run prompts again.

`recordTrust(configRoot, hash, scope)` SHALL record trust in the store selected by `scope`. The in-memory session store and the persisted project store SHALL derive the trust key identically to the pre-existing store (`path.resolve(configRoot)` joined with `hash`), so a session grant and a project grant for the same checkout+hook are interchangeable at read time and neither store can produce a false negative from divergent key forms. `isTrusted(configRoot, hash)` SHALL return `true` when a grant for that key exists in **either** the in-memory session store **or** the persisted project store, and `false` otherwise.

The server SHALL accept only the exact scope tokens `session`, `project` and `once`. Scope validation SHALL NOT coerce an unrecognized value upward into greater durability: when a confirm request omits `scope`, the server SHALL treat it as `project` (backward compatibility); when a confirm request carries a `scope` value that is present but is not exactly `session`, `project` or `once`, the server SHALL reject the request with a `bad_request` error and SHALL NOT record trust or run the hook.

A run request for an untrusted hook SHALL NOT execute; it SHALL return an `init_untrusted` response carrying the hook definition and hash so the client can prompt for confirmation. On confirm, the client SHALL send `confirmHash` together with the chosen `scope`; when `confirmHash` matches the computed hash and the scope is valid, the server SHALL call `recordTrust(configRoot, hash, scope)` before running, except for `once`, which runs without recording.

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

- **WHEN** the client confirms with `session` or `project` scope and the server records trust for `configRoot + hash`
- **THEN** subsequent run requests with the same hash SHALL execute without prompting

#### Scenario: Omitted scope defaults to project

- **WHEN** a confirm request matches the hash but omits `scope`
- **THEN** the server SHALL record trust with `project` scope (persisted) — identical to pre-change behavior
- **AND** SHALL NOT treat the request as untrusted

#### Scenario: Unrecognized scope is rejected, not coerced

- **WHEN** a confirm request matches the hash but carries a `scope` value present yet not exactly `session`, `project` or `once` (e.g. `"Session"`, `"permanent"`, `""`, a non-string)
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
- **THEN** the server SHALL record the session grant keyed by that config root and run the hook
- **AND** the grant SHALL NOT be written to `worktree-init-trust.json`

#### Scenario: Auto-trigger cannot bypass trust

- **WHEN** the `autoInitWorktreeOnSpawn` preference is ON and a spawned checkout's hook is untrusted in both stores
- **THEN** the auto-trigger SHALL NOT call the init endpoint with any forged or implied trust
- **AND** initialization SHALL only proceed via the manual, user-confirmed path


#### Scenario: Run once records no trust

- **WHEN** the client confirms with a matching `confirmHash` and `scope: "once"`
- **THEN** the server SHALL run the hook for that request
- **AND** SHALL NOT write `worktree-init-trust.json` or the in-memory session store
- **AND** the next run request for the same hash SHALL respond `init_untrusted`

