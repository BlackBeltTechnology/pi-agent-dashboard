# context-manager-runtime Specification

## Purpose
TBD - created by archiving change context-manager-kernel. Update Purpose after archive.

## Requirements

### Requirement: The context manager is inert unless enabled
The context manager SHALL resolve `enabled` from, in order of precedence:
1. the env var `PI_CONTEXT_MANAGER` (`1` on, `0` off; any other value ignored);
2. `<cwd>/.pi/dashboard/context_manager.json`;
3. `~/.pi/dashboard/context_manager.json`;
4. a built-in default of `false`.

A layer holding invalid JSON SHALL be treated as absent. When both `enabled` and `skills.enabled` (see `context-skill-search`) resolve off for the process cwd at load, the package SHALL register no tools, event handlers or commands. When only `skills.enabled` resolves on, it SHALL register only the skills feature and `/context`: no hook chassis, registry, kernel or consumer tools, and no forked compaction or memory code. The hook-chassis, registry and consumer requirements then do not apply.

#### Scenario: Default is off
- **WHEN** no env var and no config file set `enabled` or any `skills` key
- **THEN** the session's system prompt, active tool set, tool results and messages are identical to a session without the package installed

#### Scenario: Env overrides config
- **WHEN** the project config sets `enabled: true`, `PI_CONTEXT_MANAGER=0`, and no layer turns `skills.enabled` on
- **THEN** the package registers nothing

#### Scenario: Skills alone
- **WHEN** `enabled` resolves off and `skills.enabled` resolves on
- **THEN** `skill_search` and `/context` are registered
- **AND** `context_search`, `context_get` and `recall` are not registered, no registry is installed, and no compaction handler runs

### Requirement: Flag problems are warned once per process
Ignored `PI_CONTEXT_MANAGER` values and malformed config layers SHALL each produce one `[context-manager]` `console.warn` per process at load, naming the ignored value or the file.

#### Scenario: Unrecognised env value
- **WHEN** `PI_CONTEXT_MANAGER=yes`
- **THEN** the value is ignored and the config layers decide
- **AND** one `[context-manager]` warning naming the ignored value is written at load

#### Scenario: Malformed project config
- **WHEN** the project `context_manager.json` is invalid JSON and the global file sets `enabled: true`
- **THEN** the context manager is enabled
- **AND** exactly one `[context-manager]` warning naming the project file is written at load

### Requirement: Activation state is computed per session and only degrades
A registered context manager SHALL compute the session's state (`disabled`, `refused` or `active`) for the session cwd in its `session_start` handler, or on the session's first event if that handler did not run. No consumer SHALL be dispatched unless the state is `active`. The state SHALL NOT become `active` from any other state within a session, and SHALL change from `active` to `refused` only through overlap detection. Flag edits SHALL take effect at the next session start or reload.

#### Scenario: Flag flipped mid-session
- **WHEN** the project config changes from `enabled: false` to `enabled: true` during a session
- **THEN** the current session's state is unchanged
- **AND** the next session evaluates the new value

#### Scenario: No session_start
- **WHEN** an SDK-style session runs without `session_start` reaching the kernel
- **THEN** the state is computed on the session's first event

### Requirement: The context tools follow the activation state
`context_search` and `context_get` SHALL be registered in `session_start` only when the state is `active` (or, when `session_start` never reaches the context manager, on the event that computes the state lazily, only when it is `active`), and SHALL then be added to the active tool set if missing (e.g. after pi restores a resumed session's tools from its transcript). On a later transition to `refused` they SHALL be removed from the active set.

#### Scenario: Resumed session gets the tools
- **WHEN** a session started with the flag off is resumed with the context manager `active`
- **THEN** `context_search` and `context_get` are in the active tool set

#### Scenario: Session without session_start gets the tools on its first event
- **WHEN** a session never fires `session_start` (an SDK child created without `bindExtensions`) and its first event computes the state `active`
- **THEN** `context_search` and `context_get` are registered and in the active tool set for that same run
- **AND** in the `refused` or `disabled` case they are not registered

#### Scenario: Inactive session hides the tools
- **WHEN** the state is `refused` or `disabled` at `session_start`
- **THEN** neither `context_search` nor `context_get` is registered or active
- **AND** the transcript carries no tool-loadout change for them

### Requirement: The context manager refuses to run beside the old context packages by package identity
The context manager SHALL identify pi-hermes-memory, pi-blackhole and context-mode only by package identity, never by tool name and never by settings entries. A tool SHALL belong to an old package when its `sourceInfo.source` is `npm:<name>` (any version), or its `sourceInfo` path resolves upward to a package.json whose `name` is one of the three. On a match the state SHALL become `refused`.

#### Scenario: hermes installed
- **WHEN** a tool with `sourceInfo.source` `npm:pi-hermes-memory` is registered at `session_start`
- **THEN** the state is `refused` before the first turn
- **AND** kb-extension's doctrine injection, guard and reindex behave exactly as when the context manager is not installed

#### Scenario: Name collision is not a refusal
- **WHEN** a tool named `memory_search` is registered by a package whose identity is not pi-hermes-memory
- **THEN** the state stays `active`

#### Scenario: Look-alike package name
- **WHEN** a tool's `sourceInfo.source` is `npm:my-context-mode-ext`
- **THEN** it does not match

### Requirement: Overlap is checked once per turn epoch before either extension acts
A shared `resolveState(sessionId)` SHALL inspect the registered tools once per turn epoch. A turn epoch is bumped at `before_agent_start` and at `turn_start`. The check SHALL run before the context manager's or kb-extension's first handler of that epoch acts.

#### Scenario: Package loaded between prompts
- **WHEN** the state is `active` and a tool whose `sourceInfo` path lies inside the installed context-mode package is registered before the next prompt
- **THEN** that prompt's epoch sets the state to `refused` before the context manager or kb-extension acts
- **AND** that prompt's doctrine is delivered by kb-extension exactly as without the context manager

#### Scenario: Identity check budget
- **WHEN** 1,000 turn epochs run with 150 registered tools and a warm resolution cache
- **THEN** the check's p95 is below 2 ms
- **AND** the first (cold) check of the session completes in under 50 ms

### Requirement: A refused context manager steps aside
When refused, the context manager SHALL notify once per session, naming the package and the tool source; remove its kernel and consumer tools from the active set; and dispatch no consumer. From the refusing epoch on, the existing extensions SHALL behave as they do without the context manager. The skills feature SHALL be exempt: its tool, `skills` section and hint SHALL continue while refused.

#### Scenario: Refusal notice
- **WHEN** the state becomes `refused` in a session
- **THEN** exactly one notification names the detected package and the matching tool source
- **AND** `context_search` and `context_get` are not in the active tool set and no consumer is dispatched

#### Scenario: Skills survive refusal
- **WHEN** the state becomes `refused` in a session whose `skills.enabled` resolves on
- **THEN** `skill_search` stays in the active tool set and the `skills` section keeps the pinned block

### Requirement: One hook subscription dispatches to ordered consumers
The context manager SHALL subscribe once to each of `session_start`, `turn_start`, `tool_call`, `tool_result`, `before_agent_start` and `session_shutdown`. While `active`, it SHALL dispatch each event to the session's registered consumers in ascending `order`. Registering consumers for an owner SHALL replace all of that owner's previous entries in that session.

#### Scenario: Composition order
- **WHEN** two `tool_result` consumers with orders 10 and 20 each append a line to the content they receive
- **THEN** the returned content ends with the order-10 line followed by the order-20 line

#### Scenario: Reload does not stack consumers
- **WHEN** the session is reloaded twice with the context manager active
- **THEN** each hook has exactly one entry per registered consumer
- **AND** a markdown write triggers exactly one reindex

#### Scenario: Dispatch overhead budget
- **WHEN** 1,000 synthetic `tool_call` and `tool_result` events are dispatched to five no-op consumers
- **THEN** the p95 dispatch overhead per event is below 1 ms

### Requirement: Every event is handled exactly once per owner
The context manager SHALL dispatch only entries bound before the current event began. An owner that binds during an event SHALL handle that event itself, so every event is handled exactly once.

#### Scenario: Owner binds during an event
- **WHEN** an owner binds its consumers while the context manager is dispatching an event
- **THEN** the context manager does not dispatch them for that event and the owner handles it itself
- **AND** from the next event on, the context manager dispatches them

### Requirement: Consumer results compose as pi composes handler results
`tool_result` consumers SHALL follow pi's result composition (pi ≥1.7.0): each returned field (`content`, `details`, `structuredContent`, `isError`, `usage`) replaces the previous value, and the next consumer receives the updated result. A consumer that returns `content` without `structuredContent` SHALL clear `structuredContent`. `tool_call` dispatch SHALL stop at the first consumer that returns a block.

#### Scenario: Structured content follows the content
- **WHEN** a tool returns `structuredContent` S, the order-10 consumer returns new `content` without `structuredContent`, and, in a second run, returns new `content` with `structuredContent` S2
- **THEN** the first result carries no `structuredContent`
- **AND** the second result carries S2, as pi composes the same two returns

#### Scenario: First block wins
- **WHEN** two `tool_call` consumers would both block a call
- **THEN** only the first consumer in `order` runs and its block is returned

### Requirement: A faulty consumer fails open
A consumer that throws SHALL be skipped for that event (fail-open) without altering the result or the other consumers, and SHALL produce one `[context-manager]` warning per consumer per session.

#### Scenario: Faulty consumer
- **WHEN** a `tool_result` consumer throws on every event
- **THEN** the tool result equals the result the remaining consumers produce
- **AND** exactly one warning for that consumer appears in the session

### Requirement: Nested tool calls are dispatched unchanged
Events of nested tool calls (made through `ctx.executeTool()`, e.g. inside a `codemode` script) SHALL be dispatched like model-issued events, with the event, including `parentToolCallId`, passed to consumers unchanged. The context manager SHALL neither write nor remove the `nestedCalls` record pi persists on the root call's tool-result message.

#### Scenario: Nested call inside a codemode script
- **WHEN** a `codemode` script calls a tool while the context manager is active
- **THEN** the registered `tool_call` and `tool_result` consumers each receive that nested event once
- **AND** the event they receive carries the script call's id as `parentToolCallId`

#### Scenario: Nested result is metadata, not a message
- **WHEN** that `codemode` call finishes and the session is persisted
- **THEN** the transcript holds no tool-result message whose `toolCallId` is the nested id
- **AND** the `codemode` call's tool-result message carries a `nestedCalls` record with an entry for the nested id

### Requirement: The context manager subscribes to no settlement event
The context manager SHALL NOT subscribe to `turn_end`, `agent_end`, `agent_before_settle` or `agent_settled`, so it runs unchanged in `pi-dashboard-subagents` (≥0.5.0) children, whose loaders strip those handlers. Its subscribed hook set SHALL be one exported constant, checked by a test that needs no producer package.

#### Scenario: Hook set is fixed
- **WHEN** the factory loads with the flag on and every `pi.on` call is recorded, without `pi-dashboard-subagents` installed
- **THEN** the recorded hooks equal the six chassis hooks
- **AND** none of `turn_end`, `agent_end`, `agent_before_settle` or `agent_settled` is recorded

#### Scenario: Subagent child without settlement hooks
- **WHEN** an active session runs a `pi-dashboard-subagents` 0.9.0 child that loads the context manager and kb-extension
- **THEN** the child's context manager registers, sets its `context` section and serves `context_search`, and the child ends without an error
- **AND** none of the context manager's handlers is on a stripped settlement event

### Requirement: Session shutdown releases only the session's own resources, within a bound
On `session_shutdown`, the context manager SHALL cancel only its own session's requests in kb's shared query worker, stop waiting on any lessons reindex or first build (a shared build continues while another session waits on it), and close the stores it opened. It SHALL wait at most 2,000 ms for the worker to acknowledge the close of `lessons.db`, logging once on expiry, and SHALL NOT shut down that worker. Shutdown SHALL NOT promise that the lessons directory can be deleted.

#### Scenario: Shutdown releases lessons.db in the worker
- **WHEN** the only active session that searched `lessons` through the shared query worker receives `session_shutdown` while no lessons statement is running and no other connection has `lessons.db` open
- **THEN** the worker has acknowledged the close of `lessons.db` before the handler returns, within 2,000 ms, and the worker itself keeps running
- **AND** `lessons.db-wal` and `lessons.db-shm` are gone

#### Scenario: Close not acknowledged in time
- **WHEN** a lessons statement in the worker blocks for longer than 2,000 ms as the session receives `session_shutdown`
- **THEN** the handler returns within 2,500 ms and logs `[context-manager] lessons.db close not acknowledged` once
- **AND** the worker keeps running, and after the blocked statement ends a `lessons` search from another session of the process returns results

### Requirement: kb-extension's hook bodies run exactly once per event, per session
kb-extension SHALL bind its hook bodies (`tool_call`, `turn_start`, and `tool_result` with the forge-command hint matcher) as chassis consumers into its session's slot of the registry `Symbol.for("pi-dashboard.context-manager.v1")`, at `session_start` and lazily on any event whose slot lacks them. Its own subscriptions SHALL call `resolveState` per event and skip their work when it returns `active`; while `active`, the context manager SHALL dispatch those bodies.

#### Scenario: Either load order
- **WHEN** the context manager is active and kb-extension loads before it, or after it
- **THEN** in both cases a markdown write triggers exactly one reindex
- **AND** a search chain triggers the guard exactly once per threshold crossing
- **AND** the system prompt contains exactly one doctrine fragment

#### Scenario: Guard pause still works
- **WHEN** the context manager is active and the agent calls `kb_guard_pause` for 3 turns
- **THEN** the guard dispatched by the context manager stays silent for those 3 turns

#### Scenario: First event, kernel handler first
- **WHEN** the context manager's handler runs before kb-extension's on an event whose slot has no kb-extension entries yet
- **THEN** kb-extension binds and handles that event itself, and the context manager dispatches kb-extension's entries from the next event on

#### Scenario: First run without session_start delivers the doctrine in `context`
- **WHEN** a session without `session_start` runs its first `before_agent_start` and the state resolves `active`, in either load order
- **THEN** the doctrine is in the `context` section of that same run exactly once, with no `dox_doctrine` section
- **AND** the first-contact nudge is delivered once, as the per-turn message

### Requirement: kb-extension provides the docs, git and doctrine providers
kb-extension SHALL bind into the same slot its docs search, get and neighbours providers, its git search and get providers, and its doctrine pinned and message providers. The docs providers SHALL take the call's abort signal, return kb's outcome with `kb_search`'s status line instead of throwing, and retrieve only in kb's shared query worker (`failed` when it is disabled or unavailable). While `active`, the context manager SHALL use that session's providers.

#### Scenario: Docs provider without a worker
- **WHEN** `KB_QUERY_WORKER=0` is set and the context manager calls the docs search provider
- **THEN** the provider returns `failed` with `kb: retrieval unavailable (query worker disabled)` and does not throw
- **AND** no search runs on the session thread

### Requirement: Each registry slot belongs to one session
The registry slot SHALL be keyed by the session's session-manager object, weakly held, so a disposed in-process session leaves nothing reachable, and SHALL be deleted on `session_shutdown`.

#### Scenario: In-process child session
- **WHEN** an active session creates an in-process child session with `createAgentSession` (as `commit-draft-agent` does), and the child is later disposed without `session_shutdown`
- **THEN** the parent's consumers, providers and docs store are unaffected
- **AND** the parent's guard and `kb_guard_pause` keep working
- **AND** the registry holds no strong reference to the child's slot

### Requirement: kb-extension's shutdown releases only its own session's queries
kb-extension's `session_shutdown` SHALL release only its own session's requests in kb's shared query worker, whatever the context manager's state. It SHALL NOT shut down the process-wide worker, so other sessions' queued and in-flight queries keep running.

#### Scenario: Child shutdown does not cancel the parent's query
- **WHEN** a parent's `context_search` (or `kb_search`) is in flight in the shared query worker and an in-process child session of the same process receives `session_shutdown`
- **THEN** the parent's call returns its normal hits, not the cancelled line
- **AND** the worker keeps running

### Requirement: Outside the active state kb-extension runs on its own
In any state other than `active`, or when the registry version differs from the context manager's, kb-extension SHALL behave exactly as it does without the context manager.

#### Scenario: Registry version skew
- **WHEN** kb-extension binds into a different registry version than the context manager reads
- **THEN** kb-extension runs its own hooks
- **AND** `/context status` reports `docs` as `unavailable`

### Requirement: The pinned tier is one byte-stable prompt section
The context manager SHALL build the pinned block from its providers and SHALL deliver it only as the `context` entry of `systemPromptOptions.sections`, on runs of both `messageType` `user` and `custom`. It SHALL NOT return a `systemPrompt` value and SHALL NOT set `forceSystemPrompt`. For unchanged inputs (doctrine config, doctrine file bytes, legacy-seed verdict), the block SHALL be byte-identical on every turn.

#### Scenario: Stable across turns
- **WHEN** 100 consecutive turns run with unchanged inputs
- **THEN** the `context` section is byte-identical on all 100 turns

#### Scenario: Coexists with the section-based injectors in either order
- **WHEN** the real dashboard bridge injector (section `dashboard_session`) and kb-extension run before, or after, the context manager, with the context manager active
- **THEN** the system prompt sent to the provider contains the `context` section once, the `dashboard_session` section once, and no `dox_doctrine` section
- **AND** it is byte-identical across two turns in that order

#### Scenario: Extension-triggered run
- **WHEN** a run starts from `pi.sendMessage(..., { triggerTurn: true })` (`messageType: "custom"`)
- **THEN** the `context` section is set, byte-identical to the previous user run's

#### Scenario: Nothing to pin
- **WHEN** `doctrine.inject` is `off` and no other provider contributes, so every provider returns an empty string
- **THEN** there is no pinned block and the system prompt contains no `context` section

### Requirement: A forced system prompt is left alone and logged
When an earlier handler has already forced the system prompt, the context manager SHALL still set the section, SHALL NOT modify the forced text, and SHALL log `[context-manager]` once per session that the pinned section was not delivered.

#### Scenario: Prompt forced by another extension
- **WHEN** a third-party handler that runs before the context manager returns `systemPrompt`
- **THEN** the context manager returns no `systemPrompt` and the forced text is unchanged
- **AND** exactly one `[context-manager]` log line for the forced prompt appears in the session

### Requirement: Per-turn items are delivered in one message on user runs
The context manager SHALL emit at most one `before_agent_start` message per turn, with `customType` `context-manager`, only on `user` runs, whatever the kernel state. A skills hint SHALL be a separate item kind with its own 300-character budget, outside the cue budget: merged into that message when the kernel is active, alone otherwise. On a `custom` run it SHALL emit no message; undelivered items SHALL stay eligible for the next `user` run. No message SHALL be emitted without items.

#### Scenario: Nothing to say
- **WHEN** no item is contributed
- **THEN** no message is emitted

#### Scenario: Manual Retry run
- **WHEN** the bridge's Retry dispatch (`pi.sendMessage({ customType: "pi-dashboard:retry", display: false }, { triggerTurn: true })`) starts a run in an active session on the repo's pi floor
- **THEN** `before_agent_start` reports `messageType: "custom"` without `prompt`
- **AND** the run carries the `context` section and no `context-manager` message

#### Scenario: Nudge waits for a user run
- **WHEN** the first-contact nudge is pending and the first run of the session is extension-triggered (`messageType: "custom"`)
- **THEN** that run carries no `context-manager` message
- **AND** the next `user` run carries the nudge

#### Scenario: Hint beside full cues
- **WHEN** the kernel is active and two 300-character lessons cue items and a skills hint are contributed on one user turn
- **THEN** exactly one `context-manager` message carries both cue items and the hint

#### Scenario: Hint while refused
- **WHEN** the kernel is `refused`, `skills.hint` is on and a skill scores at or above the floor
- **THEN** exactly one `context-manager` message is emitted, holding only the hint

### Requirement: Per-turn items have two budgets
`onboarding` items (the doctrine first-contact and migration nudges) SHALL be delivered whole, with `display: true`, at most once per session each, where "already delivered" is determined from the session's entries so `/reload` and resume do not repeat them. `cue` items SHALL be capped at 2 items and 600 characters, chosen by priority. A skills `hint` item SHALL be capped at 300 characters, counts against neither budget, and SHALL be omitted from a message that is displayed.

#### Scenario: Long cwd keeps the nudge whole
- **WHEN** the first-contact nudge fires in a cwd 120 characters long
- **THEN** the message contains the complete nudge, including its non-interactive clause

#### Scenario: Reload does not repeat the nudge
- **WHEN** the first-contact nudge was delivered and the session is reloaded
- **THEN** no further first-contact message is emitted in that session

#### Scenario: Cue budget enforced
- **WHEN** three `cue` items of 300 characters each are contributed in one turn
- **THEN** the message carries the two highest-priority cue items

#### Scenario: Hint dropped beside a displayed nudge
- **WHEN** the first-contact nudge and a skills hint are contributed on the same user turn
- **THEN** the displayed message carries the nudge and no hint

### Requirement: The context manager's state is inspectable
The context manager SHALL log its state and the reason or evidence once per session with a `[context-manager]` prefix. It SHALL provide a `/context status` command reporting:
- the state;
- each scope as configured with a chunk count, `empty`, or `unavailable`;
- the consumers per hook with their owners;
- the active abstention floors with their normalisation and a drift indicator;
- the registry version;
- the skills feature state, catalogue size, resolved and missing pinned names and hint setting, each with its source layer.

In skills-only mode it SHALL report the kernel as `disabled` and the skills lines only.

#### Scenario: Status while refused at runtime
- **WHEN** the user runs `/context status` in a session refused through `sourceInfo`
- **THEN** the output shows `refused`, the detected package and the tool source that matched

#### Scenario: Status with only skills enabled
- **WHEN** the user runs `/context status` in a session where `enabled` is off and `skills.enabled` is on
- **THEN** the output shows the kernel state `disabled` and the skills feature `active` with its catalogue size and pinned names

### Requirement: The chassis owns the compaction and context hooks
In addition to the hooks the kernel owns, the context manager SHALL subscribe once to each of `turn_end`, `agent_before_settle`, `context`, `session_before_compact`, `agent_start`, `agent_end`, `agent_settled`, `session_compact` and `session_compact_failed`, and SHALL dispatch them to registered consumers only while the session is `active`, under the existing ordering, replace-by-owner, exactly-once and fault-isolation rules.

- `turn_end` / `agent_before_settle`: each consumer SHALL receive the event with `entries` as returned by the consumers before it; returned `entries` SHALL replace them; `continue` SHALL be the last value a consumer defined (an `undefined` is ignored), as pi merges its own handlers. A consumer that throws SHALL leave `entries` and `continue` unchanged.
- Every consumer of a boundary hook SHALL receive the `context` pi built for the chassis' handler; the chassis SHALL NOT claim to rebuild it between consumers.
- `context`: each consumer SHALL receive the messages as returned before it; returned `messages` SHALL replace them.
- `session_before_compact`: the first consumer returning a non-undefined result SHALL decide it, and later consumers SHALL NOT be called. A consumer that throws SHALL be skipped and the next one called.
- `agent_start`, `agent_end`, `agent_settled`, `session_compact`, `session_compact_failed`: every consumer SHALL be called and results SHALL be ignored.

#### Scenario: Boundary entries chain
- **WHEN** two `turn_end` consumers each append one custom entry draft
- **THEN** the returned `entries` hold the event's entries followed by both drafts in consumer order

#### Scenario: Throwing boundary consumer
- **WHEN** the first of two `agent_before_settle` consumers throws and the second appends a compaction draft
- **THEN** the returned `entries` hold the event's entries followed by the compaction draft

#### Scenario: Later continue wins
- **WHEN** one `turn_end` consumer returns `continue: true` and a later one returns `continue: false`
- **THEN** the chassis returns `continue: false`

#### Scenario: Throwing compaction consumer falls through
- **WHEN** the first `session_before_compact` consumer throws and the second returns a compaction
- **THEN** the second consumer's compaction is returned

#### Scenario: First compaction decision wins
- **WHEN** two `session_before_compact` consumers would both return a compaction
- **THEN** only the first is called and its result is returned

#### Scenario: Not active
- **WHEN** the session is `refused`
- **THEN** none of these hooks dispatches to a consumer and each returns no result

### Requirement: Consumers can contribute tools and /context subcommands
A consumer SHALL be able to register a tool with the context manager, which SHALL then apply the kernel's tool lifecycle to it: registered at `session_start` only when the session is `active`, re-added to the active tools on resume, and removed on `active`→`refused`. A consumer SHALL be able to register a `/context <name>` subcommand; the context manager SHALL dispatch `/context <name> [args]` to it in `active` sessions and, in any other state, SHALL print the state and not call it. A subcommand name SHALL be registered once; a second registration of the same name by another owner SHALL be refused with a `[context-manager]` warning.

#### Scenario: Consumer tool follows the lifecycle
- **WHEN** a consumer registers a tool and the session moves from `active` to `refused`
- **THEN** the tool is no longer among the active tools

#### Scenario: Subcommand in a refused session
- **WHEN** the user runs `/context memory` in a `refused` session
- **THEN** the output names the state and the subcommand handler is not called

#### Scenario: Duplicate subcommand
- **WHEN** two owners register the subcommand `export`
- **THEN** the second registration is refused and one `[context-manager]` warning names both owners
