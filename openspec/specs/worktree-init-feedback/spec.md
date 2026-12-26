# worktree-init-feedback Specification

## Purpose
Track worktree-init runs server-side by `cwd` and surface their progress with friendly,
opt-in-log feedback shared by the manual button, auto-on-spawn, and post-refresh paths:
running status chip, sticky retryable failure, success flash, boot rehydration via
`GET /api/git/worktree/active-inits`, and a concurrent-run stack.

## Requirements

### Requirement: Init runs are tracked server-side by cwd
The server SHALL track each worktree-init run in a registry keyed by the run's `cwd`,
holding at least `{ phase: "running" | "done" | "failed", startedAt, lastLine?, logTail?, code? }`.
A run's entry SHALL be created when the run starts and updated on progress and on exit.

#### Scenario: Run registers on start
- **WHEN** `POST /api/git/worktree/init` starts a run for `cwd`
- **THEN** the registry SHALL hold an entry for `cwd` with `phase: "running"` and `startedAt`

#### Scenario: Terminal state retained with TTL
- **WHEN** a run for `cwd` exits (success or failure)
- **THEN** the entry SHALL transition to `done` or `failed` (with `code` on failure)
- **AND** the entry SHALL be retained for a bounded TTL, then evicted

#### Scenario: One run per cwd
- **WHEN** an init is already running for `cwd`
- **THEN** the registry SHALL treat `cwd` as the single-run key (no duplicate concurrent entry for the same `cwd`)

### Requirement: Progress is deliverable by cwd
Worktree-init progress, done, and failed events SHALL be deliverable to subscribers keyed by
`cwd`, independent of the client-minted `requestId`. A late or reconnecting subscriber that
subscribes by `cwd` SHALL receive subsequent events for that run.

#### Scenario: Subscribe by cwd after reconnect
- **WHEN** a client subscribes to init events by `cwd` while a run for that `cwd` is in flight
- **THEN** it SHALL receive subsequent progress/done/failed events for that run

#### Scenario: Cross-tab delivery
- **WHEN** two clients are subscribed by the same `cwd`
- **THEN** both SHALL receive the same progress/terminal events

### Requirement: Boot rehydration of active runs
On load the client SHALL fetch the active runs and render the correct feedback state per
`cwd` without user interaction, re-subscribing to still-running runs.

#### Scenario: Refresh mid-run rehydrates running
- **WHEN** a page load occurs while an init run for `cwd` is in flight
- **THEN** the client SHALL render the running feedback for `cwd` and continue streaming progress

#### Scenario: Refresh just after failure shows the failure
- **WHEN** a page load occurs within the terminal TTL after a run for `cwd` failed
- **THEN** the client SHALL render the failed feedback (summary + Retry + opt-in log) for `cwd`

### Requirement: Feedback replaces raw terminal output
Init feedback SHALL present a one-line status (label + elapsed) with the last log line as a
de-emphasised preview (a smaller monospace line in secondary text colour, never `--text-muted`, which fails AA as readable
text); the full log SHALL be opt-in behind a collapsed disclosure, not rendered inline by default.

#### Scenario: Running shows status not a wall of output
- **WHEN** a run is in flight
- **THEN** the client SHALL show a status chip with elapsed time and the last log line
- **AND** the full log SHALL be hidden until the user opens the disclosure

#### Scenario: Success confirmation then collapse
- **WHEN** a run completes successfully
- **THEN** the client SHALL briefly show a success confirmation, then collapse the feedback

#### Scenario: Failure is sticky and retryable
- **WHEN** a run fails
- **THEN** the client SHALL show a plain-language failure summary with a Retry action
- **AND** the failure feedback SHALL NOT auto-dismiss on a timer

### Requirement: Auto-init on spawn is not silent
When a trusted hook auto-runs after a worktree spawn, the client SHALL surface its running
and terminal states (via the cwd registry), including a visible, retryable failure.

#### Scenario: Auto-init failure is visible
- **WHEN** an auto-init run triggered by spawn fails
- **THEN** the client SHALL render a visible failed state with Retry (not a silent no-op)

### Requirement: Concurrent runs surface together
The client SHALL list every init run in the "In progress" section of the notification center, with a summary count and each `cwd` shown independently with its folder name, phase and last output line. While a run is running, the notification control SHALL show a progress glyph, still under reduced motion. When a listed run changes to failed, whether the server, the request or the snapshot after a reconnect reports it, exactly one error toast SHALL name the folder. Runs of one server SHALL NOT show after a switch to another. A failed run SHALL stay listed until it is retried or dismissed. An approval of a setup script that was refused, or that got no answer, SHALL be listed as "Script not approved" or "Approval not confirmed" instead of a failure code, and SHALL NOT show an error toast, because no run failed.

#### Scenario: Multiple runs stack
- **WHEN** two or more init runs are active for different cwds
- **THEN** the section SHALL show one row per `cwd` and a summary count
- **AND** the section SHALL remain while any run is still running or failed-unacknowledged

#### Scenario: Run fails while the panel is closed
- **GIVEN** a running init for `/repo/wt-a` and a closed panel
- **WHEN** the run fails
- **THEN** an error toast SHALL name `wt-a`, and the section SHALL list the run as failed with a Dismiss control

#### Scenario: Run fails while the connection is down
- **GIVEN** a listed running init and a lost connection
- **WHEN** the run fails and the connection returns
- **THEN** one error toast SHALL name its folder

#### Scenario: Approval that did not go through
- **GIVEN** the user approved a setup script for `/repo/wt-a`
- **WHEN** the approval is refused, or no answer arrives
- **THEN** the section SHALL list `wt-a` as "Script not approved" or "Approval not confirmed" respectively, with a Dismiss control and without a failure code
- **AND** no error toast SHALL show

#### Scenario: Old failure after a reload
- **GIVEN** the server still reports a failed run
- **WHEN** the page loads
- **THEN** the section SHALL list it and no toast SHALL show

### Requirement: Init progress and failure render in the tier-0 banner

Init run progress and failure feedback for a directory card SHALL render inside the tier-0 banner, not inline on the git row and not as a wrapping exception beneath it. While Focus mode is on, the card renders only its slim header (the banner is hidden by the built-in profile and the compact chip is suppressed, see `session-card-section-visibility`), so no init feedback renders on the card; the full banner returns when Focus is off or the profile shows `folder-banner`.

The existing feedback contract is preserved verbatim within the banner: elapsed time plus the last log line as a de-emphasised preview while running (smaller monospace, painted `--text-secondary` per `folder-action-banner`); the full log behind an opt-in collapsed disclosure and never as an inline raw output block; a failure summary in plain language (exit code + short command) with a Retry action and the stderr tail behind the same disclosure; and no auto-dismiss on a timer.

This supersedes the implementation note in `SessionList.tsx` that a wide init state "SHALL wrap to its own line rather than overflow the git row" — that was a banner without a name.

#### Scenario: Running state renders in the banner

- **GIVEN** an init run is in flight for a directory
- **WHEN** the card renders
- **THEN** the progress state SHALL render inside `folder-banner-<kind>-<cwd>`
- **AND** SHALL NOT render inline on the git row

#### Scenario: Failure keeps its retry and opt-in log

- **GIVEN** an init run failed
- **WHEN** the banner renders
- **THEN** it SHALL show a plain-language summary with a Retry action
- **AND** the stderr tail SHALL remain behind an opt-in disclosure
- **AND** the banner SHALL NOT auto-dismiss on a timer

#### Scenario: Success clears the banner

- **GIVEN** an init run succeeds
- **WHEN** init-status is re-fetched and the gate reports no further need
- **THEN** the banner SHALL disappear

#### Scenario: Focus mode suppresses card-level init feedback
- **GIVEN** Focus mode is on with `folder-banner` hidden and an init run in flight or failed for a directory
- **WHEN** the card renders
- **THEN** neither the banner nor the compact chip SHALL render for it

#### Scenario: Banner shown in Focus when the profile reveals it
- **GIVEN** Focus mode is on and the focus profile shows `folder-banner`
- **WHEN** an init run is in flight or failed
- **THEN** the progress or failure state SHALL render inside `folder-banner-<kind>-<cwd>`

### Requirement: Init feedback fits its banner
Worktree-init feedback rendered in a folder action banner (running, done, failed) SHALL stay within the banner's horizontal bounds. Long content SHALL truncate or wrap instead of overflowing.

#### Scenario: Running chip fits a narrow card
- **WHEN** an init run is in flight for a folder whose banner is narrower than the chip's natural width
- **AND** the last log line is longer than the banner
- **THEN** no part of the feedback (status, progress bar, last-line preview, opened log) SHALL extend past the banner's right edge
- **AND** the last-line preview SHALL be truncated with an ellipsis

#### Scenario: Unbroken path in the log wraps
- **WHEN** the opened log contains a single token longer than the banner width (e.g. an absolute file path)
- **THEN** the log SHALL wrap that token within the banner, with no horizontal overflow

#### Scenario: Failure with a long unbroken summary fits
- **WHEN** a run fails with a failure message containing a token longer than the banner width
- **THEN** the failure line SHALL wrap within the banner
- **AND** the Retry action SHALL remain visible inside the banner

### Requirement: Init feedback meets the type floor
Worktree-init feedback text in a folder action banner SHALL be at least 11 px, and at least 12 px inside an interactive element (the log disclosure toggle, the Retry action).

#### Scenario: Interactive text meets the 12 px floor
- **WHEN** the log disclosure toggle or the Retry action renders
- **THEN** its text SHALL be at least 12 px

#### Scenario: Body text meets the 11 px floor
- **WHEN** the elapsed time, last-line preview, failure message line or opened log renders
- **THEN** its text SHALL be at least 11 px
