# btw-side-thread Specification

## Purpose
Gives each dashboard session one parallel "side thread" (`/btw`): a continuing conversation seeded from a copy of the main session's context. It runs while the main agent works, never enters the main agent's LLM context unless explicitly handed off, and survives reloads.

## Requirements

### Requirement: Side-thread commands
The system SHALL accept these side-thread operations, from `/btw` text and from the dedicated side-thread message: `ask` (`/btw <question>`), `new` (`/btw:new [question]`), `clear` (`/btw:clear`), `inject` (`/btw:inject [instructions]`), `summarize` (`/btw:summarize [instructions]`) and `abort`. `/btw` with no question SHALL make no model request: in the browser it opens the side-thread surface; through other callers it returns feedback that the surface opens in the dashboard.

#### Scenario: Ask starts or continues the thread
- **WHEN** the user sends `/btw why does the bridge hold steers?` in a session with no side thread
- **THEN** a side thread SHALL be created and its first turn SHALL answer that question

#### Scenario: Bare /btw opens the surface only
- **WHEN** the user sends `/btw` with no text
- **THEN** the side-thread surface SHALL open and no model request SHALL be made

#### Scenario: Multi-line question
- **WHEN** a REST caller sends `/btw why this?\nand that?`
- **THEN** the whole two-line text SHALL be the side-thread question and SHALL NOT reach the main agent

#### Scenario: Images are refused
- **WHEN** `/btw what is in this screenshot?` is sent with an image attached, from the composer or as a prompt
- **THEN** it SHALL be refused because the side thread is text-only, the image SHALL NOT be silently dropped, and no model request SHALL be made

#### Scenario: Retry a failed question
- **WHEN** a side-thread question ended with an error and the user chooses Retry
- **THEN** the same question SHALL be asked again as a new exchange

#### Scenario: Unknown subcommand is refused
- **WHEN** the user sends `/btw:frobnicate`
- **THEN** the system SHALL report an unknown side-thread command and make no model request

### Requirement: One session-scoped thread
Each session SHALL have at most one side thread. Every browser subscribed to the session SHALL see the same thread, the same live answer and the same state changes.

#### Scenario: Two browsers see the same stream
- **WHEN** browsers B1 and B2 are subscribed to session S and B1 asks a side-thread question
- **THEN** B2 SHALL render the question and the streaming answer as B1 does

#### Scenario: new replaces the existing thread
- **WHEN** a side thread exists and the user sends `/btw:new what about the queue?`
- **THEN** the existing thread SHALL be ended and a new thread SHALL start from a fresh context copy with that question

### Requirement: Context copy at thread start
On the first question of a thread, the system SHALL copy the main agent's current model context (as pi projects it, including compaction summaries and context edits) and record the entry it was copied at. Later questions in the same thread SHALL reuse that copy and SHALL NOT refresh it.

#### Scenario: Copy reflects compaction
- **WHEN** the main session was compacted before the first side-thread question
- **THEN** the copy SHALL contain the compaction summary and SHALL NOT contain the messages the compaction removed

#### Scenario: Later questions keep the original copy
- **WHEN** the main agent completes three more turns after the thread started and the user asks a second side-thread question
- **THEN** the second question SHALL be answered from the original copy plus the earlier side-thread exchanges, not from the newer main turns

### Requirement: Safe cut of an in-progress main turn
When the copy is taken while the main agent is streaming, the thread SHALL record that the main turn was in progress at copy time, and the copy SHALL exclude any trailing assistant message whose tool calls have no matching tool results.

#### Scenario: Copy during plain text streaming
- **WHEN** the main agent is streaming a text answer (not yet recorded) and the user asks `/btw`
- **THEN** the copy marker SHALL say the main turn was in progress at copy time

#### Scenario: Unfinished tool call is dropped from the copy
- **WHEN** the main session's last entry is an assistant message with a tool call whose result has not arrived and the user asks `/btw`
- **THEN** the copy SHALL end at the entry before that assistant message
- **AND** the side-thread turn SHALL complete without a provider error about unmatched tool calls

### Requirement: Bounded copy size
When the copy plus the thread and question exceeds the model's context window minus an answer reserve (the model's maximum output tokens, capped at 8192 and at half the context window; sizes estimated as characters / 4), the system SHALL drop the oldest part of the copy, keep every side-thread exchange, and mark the thread as truncated. If the thread alone cannot fit, the question SHALL be refused with no model request.

#### Scenario: Oversized session is truncated from the oldest end
- **WHEN** the main conversation exceeds the model's context window
- **THEN** the side-thread request SHALL fit the window, its oldest copied entries SHALL be omitted, and the surface SHALL show that the copy was truncated

#### Scenario: Small context window
- **WHEN** the model's context window is 8192 tokens and its maximum output tokens are 16384
- **THEN** the answer reserve SHALL be 4096 tokens, and a short question SHALL be sent

#### Scenario: Thread longer than the window
- **WHEN** the side-thread exchanges alone exceed the model's context window minus the answer reserve
- **THEN** the question SHALL be refused with a message to start a new thread, and no model request SHALL be made

### Requirement: No tools in the side thread
A side-thread turn SHALL run with no tools available, on the session's current model, and SHALL produce assistant text only.

#### Scenario: Question that would need a tool
- **WHEN** the user asks the side thread to read a file
- **THEN** no tool call SHALL be executed and the answer SHALL be text based on the copied context only

### Requirement: Side thread never enters main context
Side-thread questions, answers and markers SHALL NOT be added to the main agent's LLM context and SHALL NOT start, steer or queue a main-agent turn, except through an explicit hand-off.

#### Scenario: Main agent does not see the side thread
- **WHEN** the side thread has two exchanges and the main agent starts its next turn
- **THEN** the main agent's request SHALL contain none of the side-thread text

### Requirement: Runs in parallel with the main agent
A side-thread turn SHALL start and complete while the main agent is streaming, without waiting for the main turn to end and without aborting, steering or delaying it.

#### Scenario: Ask while the main agent streams
- **WHEN** the main agent is streaming a turn and the user asks a side-thread question
- **THEN** the side-thread answer SHALL begin streaming before the main turn ends
- **AND** the main turn SHALL continue unaffected

### Requirement: One side-thread turn at a time
At most one side-thread model call (a question or a summary draft) SHALL be in flight per session. A question, `new` or hand-off preparation while one runs SHALL be refused with a busy state and SHALL NOT be queued.

#### Scenario: Second ask while answering
- **WHEN** a side-thread answer is streaming and another browser sends a side-thread question
- **THEN** the second question SHALL be refused with a busy indication and no second model request SHALL be made

#### Scenario: Confirm while a turn runs
- **WHEN** a side-thread answer is streaming and the user confirms a prepared hand-off
- **THEN** the confirmation SHALL be refused with a busy indication

#### Scenario: Clear while a turn runs
- **WHEN** a side-thread answer is streaming and the user clears the thread
- **THEN** the turn SHALL be stopped and then the thread SHALL be cleared

#### Scenario: Ask while a summary is drafted
- **WHEN** a summary draft is being generated and the user asks a question
- **THEN** the question SHALL be refused with a busy indication

### Requirement: Side-thread abort is independent
Stopping the side thread SHALL abort only the in-flight side-thread turn and keep its partial answer marked as stopped. The main session's abort SHALL NOT stop a side-thread turn.

#### Scenario: Stop answer keeps the main run
- **WHEN** the main agent and a side-thread turn are both streaming and the user stops the side thread
- **THEN** the side-thread turn SHALL end with its partial text marked stopped
- **AND** the main agent SHALL keep streaming

#### Scenario: Main abort leaves the side thread running
- **WHEN** both are streaming and the user aborts the main session
- **THEN** the side-thread turn SHALL continue to completion

### Requirement: Side thread survives reload and restart
The thread's seed, each completed, stopped or failed exchange, each hand-off and each clear SHALL be recorded in the session as versioned data that is not LLM context. The thread SHALL be session-scoped: rebuilt from all its records regardless of the main session's active branch. Surviving a pi restart requires the session file to exist (after the main session's first message).

#### Scenario: Reload restores the thread
- **WHEN** a thread has two exchanges and the browser reloads
- **THEN** the side-thread surface SHALL show both exchanges and the copy marker

#### Scenario: pi restart restores the thread
- **WHEN** the main session has at least one message, and the pi process restarts and the session is resumed
- **THEN** the first side-thread question after the restart SHALL continue the thread with its earlier exchanges

#### Scenario: Branch navigation keeps the thread
- **WHEN** the user navigates the main session to a branch that does not contain the copy point, then asks a side-thread question
- **THEN** the same thread SHALL continue, and after a reload it SHALL still show every exchange

#### Scenario: Thread started in an empty session
- **WHEN** a side thread is started in a session with no messages and pi restarts before any message exists
- **THEN** the thread MAY be lost, and browsers reconnecting while pi runs SHALL still see it

#### Scenario: Unknown payload version
- **WHEN** replay meets a side-thread record with an unknown version
- **THEN** the record SHALL be ignored and SHALL NOT render as a chat row

#### Scenario: Cleared thread stays cleared on replay
- **WHEN** the user clears the thread and later reloads
- **THEN** no side thread SHALL be shown

### Requirement: Late subscribers see in-flight answers
A browser that subscribes, or reconnects, while a side-thread answer is streaming SHALL receive the in-flight question, the partial text so far and the rest of the stream, without duplicated or missing text, including after a bridge-to-server disconnect.

#### Scenario: Reconnect mid-answer
- **WHEN** a browser reconnects while a side-thread answer is half streamed
- **THEN** it SHALL show the question and the partial text once and continue with the remaining deltas

#### Scenario: Bridge lost mid-answer
- **WHEN** the bridge disconnects while an answer streams and does not reconnect within 10 seconds
- **THEN** every subscribed browser SHALL show that turn as interrupted, with the last saved thread state

#### Scenario: Bridge reconnect mid-answer
- **WHEN** the bridge's connection to the server drops for two seconds while an answer streams
- **THEN** after reconnect every subscribed browser SHALL show the complete partial text with no gap

### Requirement: Staleness is shown, never auto-healed
The side-thread surface SHALL show the number of main-session user messages on the active branch after the copy point, or that the copy is from another branch when the copy point is no longer on it. It SHALL offer re-sync, which clears the thread so the next question takes a fresh copy, only when the user chooses it, and makes no model request.

#### Scenario: Main session moves on
- **WHEN** three user messages, each followed by a tool-using agent turn, are added to the main session after the copy
- **THEN** the surface SHALL show that the main session moved on by three turns
- **AND** the thread's copy SHALL NOT change until the user chooses re-sync

#### Scenario: Branch switch
- **WHEN** the user switches the main session to a branch that does not contain the copy point
- **THEN** the surface SHALL show that the copy is from another branch

### Requirement: Hand-off to the main agent
`inject` SHALL send the exchanges since the last hand-off, and `summarize` a model-written summary of them, to the main agent as one user message on the dashboard follow-up path: queued in order behind existing queued follow-ups or while the agent streams, sent at once otherwise. The thread SHALL NOT be cleared; the sent exchanges SHALL be marked as sent, persistently.

#### Scenario: Inject while the main agent is busy
- **WHEN** the main agent is streaming and the user confirms an inject hand-off
- **THEN** the text SHALL appear as a queued follow-up in the Queue lane and SHALL be delivered after the current turn
- **AND** the thread SHALL remain, with the sent exchanges marked "Sent to main"

#### Scenario: Summarize while the main agent is idle
- **WHEN** the main agent is idle with an empty queue and the user confirms a summarize hand-off
- **THEN** the summary SHALL start a main-agent turn and the thread SHALL remain with its exchanges marked sent

#### Scenario: Queued behind existing follow-ups
- **WHEN** the agent is idle but two follow-ups are still queued, and the user confirms a hand-off
- **THEN** the hand-off SHALL be queued after those two follow-ups

#### Scenario: Queue full refuses the hand-off
- **WHEN** the main agent is streaming, the follow-up queue is full, and the user confirms a hand-off
- **THEN** the hand-off SHALL be refused with a visible notice and no exchange SHALL be marked sent

#### Scenario: Nothing new to send
- **WHEN** every exchange is already marked sent and the user starts an inject hand-off
- **THEN** it SHALL be refused with "nothing new to send" and nothing SHALL be sent

#### Scenario: Failed summary sends nothing
- **WHEN** generating the summary fails
- **THEN** nothing SHALL be sent to the main agent and no exchange SHALL be marked sent

#### Scenario: Marker survives reload
- **WHEN** a hand-off was sent and the browser reloads
- **THEN** the sent exchanges SHALL still show the "Sent to main" marker

### Requirement: Hand-off preview in the browser
A hand-off started from the browser SHALL first show the exact text that will be sent (for a summary, the generated summary), the delivery mode (queued or starts a turn) and that the thread stays, and SHALL send exactly that text only after confirmation, and only if the thread has not changed since. A hand-off from a non-browser caller (REST, plugin) SHALL send without a preview. A browser hand-off arriving as plain prompt text SHALL be refused.

#### Scenario: Cancel the preview
- **WHEN** the user opens the hand-off preview and cancels
- **THEN** nothing SHALL be sent and the thread SHALL remain unchanged

#### Scenario: Thread changed while previewing
- **WHEN** the preview is open in browser B1 and B2 adds an exchange, then B1 confirms
- **THEN** the hand-off SHALL be refused with a request to review again, and nothing SHALL be sent

#### Scenario: Old browser sends /btw:inject as a prompt
- **WHEN** an outdated dashboard client sends `/btw:inject` as plain prompt text
- **THEN** the server SHALL refuse it and ask for the updated dashboard, and nothing SHALL be sent

### Requirement: Unsupported sessions disable the side thread
Sessions that do not report the side-thread capability (ACP-backed, bridge-less, team-confined, or running a bridge older than this change) SHALL NOT offer the surface. `/btw` text and side-thread operations for them, from any sender (browser, REST, plugin, initial prompt), SHALL be refused with an explanation before reaching the session, and SHALL NOT reach any LLM.

#### Scenario: Capability only after the thread is restored
- **WHEN** a session is resuming after a pi restart and its side thread has not yet been rebuilt
- **THEN** the session SHALL NOT report the side-thread capability, so no side-thread operation reaches it until the thread is rebuilt

#### Scenario: ACP-backed session
- **WHEN** the user types `/btw hello` in an ACP-backed session
- **THEN** the system SHALL report that the side thread is unavailable for this session and SHALL make no model request

#### Scenario: Old bridge through REST
- **WHEN** a REST caller sends `/btw hello` to a session whose bridge predates this change
- **THEN** the server SHALL refuse it and the text SHALL NOT be forwarded to the session

### Requirement: Side-thread commands require session access
Side-thread operations SHALL be accepted only from clients that are authorised to prompt the target session, under the same checks as sending a prompt, and SHALL be rejected for unknown or ended sessions.

#### Scenario: Unauthorised client
- **WHEN** a client that may not prompt session S sends a side-thread operation for S
- **THEN** the operation SHALL be rejected and no model request SHALL be made

### Requirement: Side-thread turns are logged
The bridge SHALL log the start and the outcome (completed, stopped, error, refused busy) of every side-thread turn and hand-off with the session id, a thread id, duration and outcome, and SHALL NOT log question or answer text.

#### Scenario: Error outcome is logged without content
- **WHEN** a side-thread turn fails with a provider error
- **THEN** one log line SHALL record the session id, thread id, duration and error class, and SHALL NOT contain the question text

### Requirement: Side-thread model calls are rate-bounded
Each side-thread operation that makes a model call or starts a main-agent turn (question, summary draft, hand-off confirmation) SHALL draw from the bridge's turn-starting prompt allowance and SHALL be refused with feedback when it is exhausted.

#### Scenario: Question flood
- **WHEN** the prompt allowance is exhausted and another side-thread question arrives
- **THEN** it SHALL be refused with feedback naming the limit and no model request SHALL be made

### Requirement: Side-thread latency budget
While the main agent streams, the first side-thread answer delta SHALL reach subscribed browsers within 5 seconds at p95 of the provider's first token (measured with a fixed-latency test provider), and the server's relay SHALL add at most 50 ms at p95 per delta. Input tokens per question SHALL be reported in the lane, not gated.

#### Scenario: First delta during main streaming
- **WHEN** 20 side-thread questions are asked while a main turn streams, against a test provider with fixed first-token latency
- **THEN** the p95 time from question to first browser-visible delta, minus that latency, SHALL be under 5 seconds
