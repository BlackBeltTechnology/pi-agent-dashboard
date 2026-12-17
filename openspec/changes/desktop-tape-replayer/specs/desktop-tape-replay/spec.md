# Spec Delta

## Purpose

A replayable, model-free recording of desktop steps for one app: a YAML tape is run step by step in headless mode, steps can be verified, and every action passes through a guarded executor that enforces a user-owned configuration, an audit log and secret masking.

## ADDED Requirements

### Requirement: Tape structure
A tape SHALL be a YAML document with a `version`, a name, exactly one target app, an optional window title, and an ordered list of steps; every step acts on the target app. Supported step kinds SHALL be `launch`, `click`, `type`, `press`, `scroll`, `wait`, `expect`, `screenshot`, `caption` and `close_app`.

#### Scenario: Window title disambiguates
- **WHEN** the target app has two windows and the tape names one by exact title
- **THEN** every window-scoped step (element actions, key presses, text waits, screenshot) resolves that exact title to one window just before acting and acts on that window only; `close_app` closes the whole owned app instance

#### Scenario: Two windows and no title
- **WHEN** the target app has two windows and the tape names no window title
- **THEN** the first window-scoped step fails without acting and asks for a window title

#### Scenario: Window title matches two windows
- **WHEN** the tape's window title matches two windows at step time
- **THEN** the step fails without acting and lists the matches

### Requirement: Step arguments
A `wait` step SHALL take exactly one of a duration in milliseconds, a window title, or a text to appear. A `type` step MAY set `secret: true`. A `press` step SHALL name exactly one key from a fixed set: a single lowercase letter or digit, or one of `return`, `escape`, `tab`, `space`, `delete`, `up`, `down`, `left`, `right`, `f1`–`f12`. A `screenshot` step SHALL carry no path.

#### Scenario: Wait with two conditions
- **WHEN** a `wait` step gives both a duration and a window title
- **THEN** the tape is rejected at load naming the step

#### Scenario: Shortcut in a tape
- **WHEN** a tape has `press: cmd+s` or `press: lcmd+s`
- **THEN** the tape is rejected at load naming the step, because headless tapes cannot run shortcuts or menu commands

#### Scenario: Screenshot path supplied
- **WHEN** a `screenshot` step carries a path
- **THEN** the tape is rejected at load

### Requirement: Key presses in multi-window apps
When the target app has more than one window, a `press` step SHALL run only if the tape's pinned window is the app's focused window at that moment, and SHALL fail without pressing otherwise.

#### Scenario: Focus on another window of the same app
- **WHEN** the tape pins window A and window B of the same app has focus
- **THEN** the `press` step fails without sending the key

### Requirement: Step order
A `launch` step, when present, SHALL be the first step that acts. A `close_app` step SHALL be the last step and SHALL be allowed only when the tape has a `launch` step.

#### Scenario: Close without launch
- **WHEN** a tape has `close_app` but no `launch`
- **THEN** the tape is rejected at load

### Requirement: Tape rejection
A tape with an unknown version, an unknown step kind or a malformed step SHALL be rejected before any step runs, naming the step. Window-management steps (focus, minimize, maximize), clipboard steps and hold-style input (key-down, key-up, mouse-down, mouse-up) SHALL NOT be step kinds.

#### Scenario: Malformed tape is rejected up front
- **WHEN** a tape contains a step with an unknown kind at position 5
- **THEN** replay refuses to start, names step 5 in the error, and performs no action on the desktop

#### Scenario: Window step
- **WHEN** a tape contains a `focus` step
- **THEN** the tape is rejected at load as an unknown step kind

### Requirement: Headless replay
Replay SHALL run in the backend's headless mode only. The executor SHALL NOT request a headed, visible or real-input mode. A backend refusal by headless policy SHALL fail the step as unsupported, without retrying in another mode.

#### Scenario: Policy refusal
- **WHEN** a backend refuses an action because it needs headed mode
- **THEN** the step fails as unsupported and no retry in headed mode happens

### Requirement: Caption step
A `caption` step SHALL perform no desktop action. Its text SHALL be written to the audit log and the run report at that point in the run.

#### Scenario: Caption in a run
- **WHEN** a tape has a `caption` step between two clicks
- **THEN** no backend action is issued for it and the run report shows the caption between the two clicks

### Requirement: Selector matching
A selector SHALL name at least one of `label` (the element's accessible name), `role`, `id` (the native identifier) or `text` (the element's value). Each named field SHALL match exactly and case-sensitively; all named fields SHALL match. An empty selector SHALL be rejected at load. A value matching `^@[^:\s]+:e[0-9]+$` SHALL be treated as ref-shaped.

#### Scenario: Case differs
- **WHEN** a selector has `label: Save` and the element's name is `save`
- **THEN** the selector does not match

### Requirement: Selectors resolve at replay time
A step that targets a UI element SHALL identify it by `label`, `role`, `id`, `text` and optional `nth` (0-based, in the backend's snapshot order), never by a stored element ref. A selector value shaped like an element ref SHALL be rejected when the tape is loaded. The executor SHALL resolve the selector against a fresh snapshot of the target window immediately before acting.

#### Scenario: Stale refs are not stored
- **WHEN** a tape is recorded in one session and replayed in another
- **THEN** each element is found by its selector in the new snapshot and no ref from the earlier session is used

#### Scenario: Ambiguous selector
- **WHEN** a selector matches more than one element and no `nth` is given
- **THEN** the step fails without acting and the error lists the matches

#### Scenario: Ref-shaped selector value
- **WHEN** a tape carries a selector value such as `@s2:e11`
- **THEN** the tape is rejected at load with the step named

### Requirement: Incomplete snapshots
When the backend reports a snapshot as incomplete, every selector resolution, implicit-target resolution and `expect` against it SHALL fail the step, because uniqueness, order and absence cannot be proven on a truncated tree. Windows that always report incomplete snapshots (such as long lists) are out of scope for tapes in this change.

#### Scenario: Selector on an incomplete snapshot
- **WHEN** a selector has exactly one match in a snapshot reported incomplete
- **THEN** the step fails and says the snapshot was incomplete

### Requirement: Launch and ownership
A `launch` step SHALL start a fresh instance of the target app and SHALL fail if the app is already running; it SHALL NOT attach to a running instance. A tape without `launch` SHALL require exactly one running instance of the target app at preflight and acts on it. A tape with `launch` SHALL require the backend's close capability. After a `launch` the executor SHALL wait, up to the launch timeout, until the app has a window, and SHALL fail the step otherwise.

#### Scenario: App already running
- **WHEN** a tape starts with `launch` and the target app is already running
- **THEN** the launch step fails and nothing is sent to the running instance

### Requirement: Cleanup after launch
If a run fails or is interrupted after its own `launch` started the app, the executor SHALL try to close the instance it launched, even when the audit log can no longer be written. If the close fails, the run report SHALL say the launched app was left open.

#### Scenario: Failure after launch
- **WHEN** a later step fails in a run that launched the app
- **THEN** the executor closes the app it launched before the run ends

#### Scenario: Unsaved work blocks the close
- **WHEN** the cleanup close is refused because the app shows a save prompt
- **THEN** the run report says the launched app was left open

#### Scenario: App starts slowly
- **WHEN** the launched app has no window yet
- **THEN** the next step does not run until a window exists, or the launch step fails at the timeout

### Requirement: Step verification
A step MAY carry an `expect` outcome (element present, absent, value contains, enabled), and `expect` MAY also appear as its own step. The executor SHALL poll it after acting, reading a fresh snapshot each time, at the interval and timeout from the user configuration (defaults 500 ms and 5 s), and SHALL stop the run on the first failed step. A step without `expect` SHALL be reported as unverified.

#### Scenario: Expectation fails
- **WHEN** a `click` is followed by an `expect` that never becomes true within the timeout
- **THEN** replay stops at that step, marks the run failed, and does not run later steps

#### Scenario: Step without expect
- **WHEN** a `type` step has no `expect`
- **THEN** the run report marks that step "unverified"

### Requirement: Uncertain delivery stops the run
A backend result that reports failure, or reports delivery as uncertain or unknown, SHALL fail the step and stop the run without retrying.

#### Scenario: Partly delivered text
- **WHEN** a `type` call reports that delivery is uncertain
- **THEN** the step fails, the run stops, and the report says delivery is uncertain

### Requirement: Zero model calls during replay
Replay SHALL make no model calls. A model MAY be used only to author or repair a tape. Two replays against the same app state SHALL issue the same sequence of mutating actions (click, type, press, scroll, launch, close); reads such as snapshots, screenshots, listings, polls and preflight are excluded from that comparison.

#### Scenario: Replay is deterministic and offline
- **WHEN** a valid tape is replayed twice against the same app state
- **THEN** both runs issue the same mutating actions in the same order without contacting any model

### Requirement: Run-level preflight
The executor SHALL run preflight in this order, and no action SHALL run if any check fails: (1) load the configuration; (2) open the audit log; (3) static tape checks without reading secrets or calling the backend; (4) read the tape's permitted secrets and check input limits in UTF-8 bytes; (5) take the app lock; (6) read-only backend checks of state location, permissions and the app's running state; (7) start the backend session.

#### Scenario: Later step needs a missing permission
- **WHEN** step 1 is `launch` and step 2 is `screenshot` and Screen Recording is not granted
- **THEN** nothing runs, including the launch, and the error names Screen Recording

#### Scenario: Text over the backend limit
- **WHEN** a `type` step's resolved text exceeds the backend's input limit
- **THEN** the run is refused before any action

### Requirement: User configuration
The allowlist, permitted secret names, timeouts, and the audit, screenshot and state directories SHALL come from one configuration file at a fixed path under the user's home directory. The executor SHALL refuse to run unless the file is a regular file (not a symlink) owned by the current user and not writable by group or others. No configuration value SHALL be taken from a tape, a call argument or a dedicated environment variable.

#### Scenario: Config writable by others
- **WHEN** the configuration file or its directory is group- or world-writable
- **THEN** every run is refused naming the path

#### Scenario: Config is a symlink
- **WHEN** the configuration path is a symlink
- **THEN** every run is refused

### Requirement: Private directories
Every configured directory SHALL be a real directory owned by the current user with no group or other permissions (mode 0700); a missing directory SHALL be created with mode 0700, and any other directory SHALL cause every run to be refused.

#### Scenario: State directory readable by others
- **WHEN** the configured state directory has mode 0755
- **THEN** every run is refused naming the directory

### Requirement: App allowlist
The tape's target app SHALL be in the user configuration's allowlist. With no allowlist configured every run SHALL be refused.

#### Scenario: App not allowlisted
- **WHEN** a tape targets an app that is not in the allowlist
- **THEN** the run is refused at preflight and the refusal is logged

#### Scenario: No allowlist
- **WHEN** no allowlist is configured
- **THEN** the run is refused and the error says how to configure one

### Requirement: App identity matching
Allowlist entries and the target app SHALL be plain app names compared case-insensitively: they SHALL start with a letter or digit, contain only letters, digits, spaces, `.`, `_` and `-`, and not be shaped like a reverse-DNS bundle identifier (three or more dot-separated parts); any other name SHALL be refused. File and directory names derived from an app name SHALL be a hash of its lowercase form.

#### Scenario: Launch by path
- **WHEN** a tape's target app is `/Applications/Notes.app`
- **THEN** the run is refused at preflight

### Requirement: Post-launch identity check
After a `launch`, before the next action, the executor SHALL confirm that a running app with the target name exists in the backend's app listing, and SHALL stop the run otherwise.

#### Scenario: Launched app reports a different name
- **WHEN** `launch` starts an app that the app listing does not report under the target name
- **THEN** the run stops before the next action

### Requirement: Target pinning
The executor SHALL pin the target app into every backend call, and for element actions the window resolved from the tape's window title, so a focus change to another app cannot redirect the action. Key presses go to the app's focused element.

#### Scenario: Focus changes between steps
- **WHEN** another app takes focus between two steps
- **THEN** the next step still acts on the tape's app

### Requirement: One run per app
Only one run SHALL drive a given target app at a time, across processes. A run SHALL hold a lock for its app (name compared case-insensitively) in the configured state directory for its whole duration. The lock SHALL appear atomically together with its holder's process id and start time, by an operation that fails if the lock exists. A run SHALL release its lock when it ends, including failed and interrupted runs.

#### Scenario: Overlapping runs on one app
- **WHEN** a run starts for an app another live run holds
- **THEN** the second run is refused before any action

### Requirement: Stale locks
A run SHALL never take over an existing lock. When a run is refused by a lock, it SHALL report the holder and whether the holder is confirmed not running. The package SHALL provide an explicit unlock command that removes an app's lock only when its holder is confirmed not running (process confirmed absent, or present with a different start time), and refuses when that cannot be confirmed.

#### Scenario: Holder crashed
- **WHEN** a run is refused by a lock whose holder is confirmed gone
- **THEN** the error says the holder is not running and names the unlock command

#### Scenario: Unlock with unknown liveness
- **WHEN** the unlock command cannot confirm whether the holder is running
- **THEN** it refuses and leaves the lock in place

### Requirement: Audit log
Every backend call SHALL be recorded in a JSONL audit log, one file per run named by a run id, (timestamp, run id, step index or none for preflight, command, target app, outcome) in the configured directory, created with owner-only permissions and opened before the first backend call. The executor SHALL write an intent entry before each mutating action and an outcome entry after it. If the intent entry cannot be written the action SHALL NOT run. Screenshot images SHALL NOT be written to the log.

#### Scenario: Log write fails
- **WHEN** the audit log cannot be written before the first action
- **THEN** no action runs and the run reports the log failure

#### Scenario: Preflight call recorded
- **WHEN** preflight queries the backend's permission status
- **THEN** the audit log has an entry for it with no step index

### Requirement: Secret references
Secrets SHALL be supplied at run time by reference (`${secret:NAME}` resolved from the environment), never as literals. `NAME` SHALL match `^[A-Za-z_][A-Za-z0-9_]*$` and be listed in the user configuration's permitted secret names. A reference SHALL be allowed only as the whole text of a `type` step that sets `secret: true`, and SHALL resolve to at least 4 characters.

#### Scenario: Secret name not permitted
- **WHEN** a tape references `${secret:AWS_SECRET_ACCESS_KEY}` and that name is not permitted
- **THEN** the tape is refused at preflight and the value is never read

#### Scenario: Reference outside a secret step
- **WHEN** a `caption` or `expect` contains `${secret:PASSWORD}`
- **THEN** the tape is rejected at load

#### Scenario: Unset secret
- **WHEN** a tape references `${secret:TOKEN}` and `TOKEN` is not set
- **THEN** the run does not start and names the missing secret

#### Scenario: Literal secret
- **WHEN** a step sets `secret: true` but its text is a literal
- **THEN** the tape is rejected at load

### Requirement: Secret masking
A secret SHALL be masked everywhere the executor records or reports text: the audit log, error output, backend output and stderr, `expect` failure diffs and logged snapshot values. Masking SHALL cover the secret's raw and JSON-escaped forms, SHALL be applied to parsed backend output field by field, and SHALL replace longer secrets before shorter ones.

#### Scenario: Secret text is masked
- **WHEN** a `type` step uses `${secret:PASSWORD}`
- **THEN** the audit log and any error message show a mask instead of the value

#### Scenario: Secret with a quote
- **WHEN** a secret contains `"` and appears JSON-escaped in backend output
- **THEN** the recorded output shows a mask, not the escaped secret

### Requirement: Child process isolation
Backend processes SHALL receive only `PATH`, `HOME`, `TMPDIR`, `USER`, `LANG` and the run's own tool settings from the environment. Typed text SHALL be passed to the backend on standard input, not as a process argument.

#### Scenario: Unrelated secret in the host environment
- **WHEN** the host environment holds `AWS_SECRET_ACCESS_KEY`
- **THEN** the backend process environment does not contain it

#### Scenario: Secret not in argv
- **WHEN** a secret is typed
- **THEN** the value does not appear in the spawned process argument list

### Requirement: Screenshots
A `screenshot` step SHALL produce a file the executor itself names and creates, with owner-only permissions, inside the configured screenshot directory; the backend SHALL NOT be given a file path. The audit log SHALL record only the file name.

#### Scenario: Screenshot recorded
- **WHEN** a tape takes a screenshot
- **THEN** the image is in the screenshot directory and the audit log holds only its file name

### Requirement: No tool-side traces
The backend tool's own state for a run SHALL be kept in a private per-run directory (mode 0700) inside the configured state directory, with tool-side tracing disabled, and removed at the end of the run, including failed runs. The executor SHALL never delete a path outside the configured state directory. Other runs' state SHALL NOT be touched. State left behind when the executor process itself is killed is not removed automatically.

#### Scenario: Run ends after typing a secret
- **WHEN** a run that typed a secret ends, successfully or not
- **THEN** no session, snapshot or trace data from that run is left on disk

#### Scenario: Concurrent run untouched
- **WHEN** two runs for different apps overlap and one ends
- **THEN** the other run's tool state is unaffected

### Requirement: Command-line runner
The package SHALL provide a `desktop-tape` command with `run <tape-file>`, which runs one tape through the executor, prints the run report and exits non-zero when the run fails or is refused, and `unlock <app>`, described under stale locks. On an interrupt or termination signal, `run` SHALL stop before the next action, run cleanup, release the lock and exit non-zero.

#### Scenario: Failed run
- **WHEN** a tape's `expect` fails
- **THEN** the command prints the report naming the step and exits non-zero

#### Scenario: Interrupted run
- **WHEN** the user presses Ctrl-C during a run that launched the app
- **THEN** no further action runs, the launched app is closed, the lock is released and the per-run home is removed

### Requirement: Test isolation
Under the test runner, every path the executor writes (configuration, audit, screenshot, lock and tool-state directories) SHALL resolve inside a temporary home, and each test worker SHALL get its own.

#### Scenario: Parallel test workers
- **WHEN** two test workers run executor tests at once
- **THEN** their locks and tool state do not collide and the real home directory is untouched
