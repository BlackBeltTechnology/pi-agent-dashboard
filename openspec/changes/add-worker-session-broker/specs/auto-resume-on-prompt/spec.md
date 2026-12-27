## MODIFIED Requirements

### Requirement: Auto-resume on prompt to ended session

When the server receives a `send_prompt` message for a session with status
`"ended"`, it SHALL automatically initiate a resume (continue mode) instead of
silently dropping the prompt.

When the server cannot act on a `send_prompt` — no `sessionFile`, or no bridge
connection on the live path — it SHALL emit user-visible command feedback for
that session. A server-side `console.error` is not a user-visible outcome: the
browser receives nothing, and the client's 30-second safety timeout then
attributes the failure to the session rather than to the server's refusal.

> **Deliberate behaviour change, not a bug fix.** The pre-change
> `auto-resume-on-prompt` requirement specified the drop *explicitly* ("the
> prompt SHALL be dropped (same as current behavior)"). Replacing that specified
> drop with command feedback is a deliberate behaviour change against the old
> spec, recorded here so it is not later mistaken for a regression.

For a delegated session the prompt SHALL be the first prompt of a new task that continues it. When the user must confirm something first, nothing SHALL start and the text SHALL stay in the composer.

#### Scenario: Prompt sent to ended session with session file

- **WHEN** the server receives `send_prompt` for a session with `status === "ended"` and a valid `sessionFile`
- **THEN** the server SHALL store the prompt in the `PendingResumeRegistry` keyed by the session's `cwd`
- **AND** set `resuming: true` on the old session and broadcast `session_updated`
- **AND** spawn pi with `pi --session <sessionFile>` in continue mode (reuses same session ID)

#### Scenario: Prompt sent to ended session without session file

- **WHEN** the server receives `send_prompt` for a session that is not delegated, with `status === "ended"` and no `sessionFile`
- **THEN** the server SHALL NOT attempt to resume
- **AND** the server SHALL emit command feedback identifying the session as not
  resumable because it has no session file
- **AND** the prompt SHALL NOT be silently dropped

#### Scenario: Prompt sent to active session

- **WHEN** the server receives `send_prompt` for a session with `status !== "ended"`
- **THEN** the server SHALL forward the prompt to the bridge as normal (no auto-resume logic)

#### Scenario: Prompt to an active session with no bridge connection

- **GIVEN** a session whose status is not `"ended"` but whose bridge connection is gone
- **WHEN** the server forwards the prompt and the send reports failure
- **THEN** the server SHALL emit command feedback indicating the prompt was not delivered to the session
- **AND** the client SHALL NOT have to infer the failure from the 30-second safety timeout

### Requirement: Auto-resume tags front intent so card surfaces
When the server's `handleSendPrompt` detects `status === "ended"` and triggers an auto-resume, it SHALL tag `pendingResumeIntents.record(sessionId, "front")` BEFORE calling `spawnPiSession`. The user is actively interacting with the session by typing into it; the resumed card SHALL surface at the top of the alive tier.

This requirement closes a gap in the prior spec: the prompt-auto-resume path queued the prompt and spawned the pi process but did not participate in the ordering contract, leaving the resumed session in its previous (often mid-bucket) position.

A prompt to an ended delegated session SHALL continue it as a new task (`session-resume` *Delegated sessions continue as a new task*). The new session SHALL be placed at the front, and no process SHALL be spawned on the dashboard host.

#### Scenario: Prompt to ended session surfaces card at top
- **WHEN** the user types a prompt and submits it for an ended session "s1" that is not currently at index 0 of `sessionOrder`
- **THEN** before `spawnPiSession`, the server SHALL call `pendingResumeIntents.record("s1", "front")`
- **AND** when the bridge re-registers "s1" and the ended→alive transition fires, the server SHALL move "s1" to the front of `sessionOrder`
- **AND** the server SHALL broadcast `sessions_reordered` with the new order

#### Scenario: Prompt to ended session without sessionFile does not tag intent
- **WHEN** an ended session that is not delegated has no `sessionFile` and the user submits a prompt to it
- **THEN** the server SHALL NOT call `pendingResumeIntents.record` (because no resume is attempted; the prompt is dropped per existing behavior)

#### Scenario: Multiple rapid prompts to ended session do not duplicate tags
- **WHEN** the user submits two prompts in quick succession to ended session "s1" before the first auto-resume completes
- **THEN** the second `handleSendPrompt` invocation SHALL early-return on the existing `alreadyResuming` guard
- **AND** the second call SHALL NOT re-tag the registry (the first tag is sufficient and still within TTL)
