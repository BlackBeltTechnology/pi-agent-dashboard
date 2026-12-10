# Spec Delta

## MODIFIED Requirements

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

### Requirement: A refused context manager steps aside
When refused, the context manager SHALL notify once per session, naming the package and the tool source; remove its kernel and consumer tools from the active set; and dispatch no consumer. From the refusing epoch on, the existing extensions SHALL behave as they do without the context manager. The skills feature SHALL be exempt: its tool, `skills` section and hint SHALL continue while refused.

#### Scenario: Refusal notice
- **WHEN** the state becomes `refused` in a session
- **THEN** exactly one notification names the detected package and the matching tool source
- **AND** `context_search` and `context_get` are not in the active tool set and no consumer is dispatched

#### Scenario: Skills survive refusal
- **WHEN** the state becomes `refused` in a session whose `skills.enabled` resolves on
- **THEN** `skill_search` stays in the active tool set and the `skills` section keeps the pinned block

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
