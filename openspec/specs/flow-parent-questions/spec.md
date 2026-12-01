# flow-parent-questions Specification

## Purpose
Shows the questions a running flow's steps ask their parent session (pi-flows 0.14 parent mailbox): which step is waiting, what it asked, how each question closed, and whether the whole run is waiting. Lets a person hand an open question to the session's model with **Ask session**. Live and replayed runs show the same state.

## Requirements

### Requirement: Question events reach the dashboard

The flows plugin bridge SHALL forward pi-flows `flow:question` as `flow_question` and `flow:answer` as `flow_answer` in the same per-step order as the step's other events (declaration: see `flow-event-bridge`). Several questions on one step SHALL all be forwarded.

#### Scenario: Two questions on one step both arrive
- **GIVEN** a fan-out step whose items 0 and 1 each ask a question while the session is not ready
- **WHEN** the session becomes ready
- **THEN** the dashboard SHALL receive both `flow_question` events

### Requirement: A run tracks its questions

A run's flow state SHALL hold its questions keyed by `question_id`, starting empty at run start. A `flow_question` SHALL record the payload as sent (step, item, kind, text, options, flags, `timeoutS`, `expiresAt`, `default`, context). A `flow_answer` SHALL close it with `via` and, when present, `answer`, `notes` and `decide`. Events without a `question_id`, and answers for unknown questions, SHALL be ignored.

#### Scenario: Question opens and closes with its answer
- **WHEN** `flow_question { question_id: "q1", stepId: "implement" }` and then `flow_answer { question_id: "q1", via: "reply", answer: "REST" }` are folded
- **THEN** question `q1` SHALL be closed with `via: "reply"` and `answer: "REST"` and SHALL be in the history of step `implement`

#### Scenario: Unknown or malformed answer ignored
- **WHEN** `flow_answer { question_id: "zz" }` is folded and no question `zz` exists, or a `flow_answer` without `question_id` is folded
- **THEN** the flow state SHALL be unchanged

### Requirement: Question state only moves forward

A question SHALL close once: the first close wins, and a later `flow_answer` for a closed question SHALL be ignored. A repeated `flow_question` SHALL NOT reopen a closed question. A `flow_question` whose `runId` differs from the run's `runId` SHALL be ignored. After the run is terminal, `flow_question` and `flow_answer` SHALL change nothing.

#### Scenario: Second answer ignored
- **GIVEN** question `q1` closed with `via: "timeout"`
- **WHEN** `flow_answer { question_id: "q1", via: "reply", answer: "REST" }` is folded
- **THEN** `q1` SHALL stay closed with `via: "timeout"`

#### Scenario: Duplicate question does not reopen
- **GIVEN** question `q1` is closed
- **WHEN** `flow_question { question_id: "q1" }` is folded again
- **THEN** `q1` SHALL stay closed

#### Scenario: Question of another run ignored
- **GIVEN** the run's `runId` is `r2`
- **WHEN** `flow_question { question_id: "q9", runId: "r1" }` is folded
- **THEN** no question `q9` SHALL be recorded

#### Scenario: Late question after completion ignored
- **GIVEN** the run is terminal
- **WHEN** a `flow_question` for it is folded
- **THEN** no step SHALL render in the asking style

### Requirement: Run end closes leftover questions

A non-rejected `flow_complete` SHALL close every question of the run still open with `via: "cancel"`. A rejected `flow_complete` (a refused start) SHALL NOT change any question.

#### Scenario: Run end closes leftovers
- **GIVEN** question `q1` is open
- **WHEN** the run's `flow_complete` is folded with no `flow_answer` for `q1`
- **THEN** `q1` SHALL be closed with `via: "cancel"`

#### Scenario: Refused start leaves the running run's questions alone
- **GIVEN** question `q1` of the running run is open
- **WHEN** a `flow_complete` with `status: "rejected"` for a second start is folded
- **THEN** `q1` SHALL still be open

### Requirement: Live and replayed questions fold identically

When no forwarded question event was dropped, the question state from a full session replay of the persisted `flow_question` / `flow_answer` records SHALL equal the state from the same events received live. Question state SHALL contain no receive-time timestamps; countdowns SHALL derive from the payload's `expiresAt`.

#### Scenario: Reload mid-question
- **GIVEN** a run with one open and one closed question
- **WHEN** the dashboard reloads and replays the session
- **THEN** the same question SHALL be open with the same `expiresAt`, and the same one closed with the same `via` and `answer`, on the same steps

### Requirement: An asking step is highlighted in the graph

While a step has an open question, its graph node SHALL render in the asking style: purple border, fill, label and a purple question-mark icon in place of its kind icon, keeping any kind accent stripe. The node SHALL be told apart from a loop edge by its fill and icon. Questions SHALL NOT add nodes, edges, status words or step counts. When the last open question closes, the node SHALL return to its status style. An item question SHALL highlight its fan-out group node.

#### Scenario: Agent step waits for an answer
- **GIVEN** a running step `implement` with an open question
- **WHEN** the flow graph renders
- **THEN** node `implement` SHALL render in the asking style with the question-mark icon
- **AND** the graph SHALL have the same nodes and edges as without the question

#### Scenario: Fork keeps its stripe
- **GIVEN** fork step `gate` with an open question
- **WHEN** the flow graph renders
- **THEN** node `gate` SHALL render in the asking style with a purple question-mark icon and SHALL keep the fork kind stripe

#### Scenario: Answered step returns to normal
- **GIVEN** step `implement` had one open question
- **WHEN** its `flow_answer` arrives
- **THEN** node `implement` SHALL render in its status style with its kind icon

#### Scenario: Fan-out item question highlights the group step
- **GIVEN** item 2 of fan-out step `review` has an open question
- **WHEN** the flow graph renders
- **THEN** node `review` SHALL render in the asking style

### Requirement: The Agent cards line counts open questions

While the shown run has open questions, the Agent cards section header SHALL show a purple pill after the done / running pills reading the open question count (`1 question`, `2 questions`) and, when an open question has an `expiresAt`, the nearest remaining time. The pill SHALL show while the section is collapsed. The count SHALL be announced to assistive technology; the time SHALL NOT be. The expanded panel header SHALL NOT show a question count.

#### Scenario: Collapsed cards section still shows the question
- **GIVEN** the panel is expanded, the Agent cards section is collapsed and step `implement` has an open question expiring in 58 minutes
- **WHEN** the panel renders
- **THEN** the Agent cards header SHALL show `1 question · 58m`
- **AND** the panel header SHALL NOT show a question count

#### Scenario: Count disappears when answered
- **WHEN** the last open question of the run closes
- **THEN** the Agent cards header SHALL no longer show the question pill

### Requirement: Remaining time is formatted and refreshed

Remaining time SHALL be `expiresAt` minus the browser clock, shown as `<1m`, `Nm` below an hour, `Nh Mm` below a day and `Nd Nh` above, and `due` once passed. Every remaining-time display SHALL refresh at least every 30 seconds while a question is open.

#### Scenario: Hours
- **GIVEN** an open question expiring in 65 minutes
- **WHEN** its time renders
- **THEN** it SHALL read `1h 5m`

#### Scenario: Past expiry
- **GIVEN** an open question whose `expiresAt` has passed and no `flow_answer` has arrived
- **WHEN** its time renders
- **THEN** it SHALL read `due`

#### Scenario: Time advances
- **GIVEN** an open question showing `58m`
- **WHEN** one minute passes
- **THEN** it SHALL read `57m` without any new event

### Requirement: The asking card shows the question

The card of a step with an open question SHALL show the question border accent (see `agent-card`), a `question` badge before its existing kind, loop or re-run badge, and a Question block styled like the card's program-log block. An item question SHALL show on its item card. The card's action row (code handler, source, Details) SHALL be unchanged.

#### Scenario: Card actions unchanged
- **GIVEN** a code step with a handler and a source file has an open question
- **WHEN** its card renders
- **THEN** the card's action row SHALL still show the code handler, source and Details buttons

#### Scenario: Kind and loop badges kept
- **GIVEN** a looping code step on iteration 2 of 3 with an open question
- **WHEN** its card renders
- **THEN** the card header SHALL show the `question` badge and the `↻ 2/3` badge

#### Scenario: Item question on the item card
- **GIVEN** item 2 of fan-out step `review` asked a question
- **WHEN** the group card renders
- **THEN** the item card `review[2]` SHALL show the Question block

### Requirement: The Question block fits any question length

The block header SHALL read `QUESTION`, the remaining time when `expiresAt` is present, and an expand chevron. Collapsed, the body SHALL clamp the question to two lines (full text on hover) and summarise the options: inline when 1 to 4 of at most 16 characters each, else `N options`, or `free answer` when none. Expanded, it SHALL show the full question and numbered options, scrolling within a bounded height. The footer SHALL hold a status note and **Ask session**.

#### Scenario: Short question
- **GIVEN** step `implement` asked "REST or tRPC for /api/flows/history?" with options `REST`, `tRPC` and `expiresAt` 58 minutes ahead
- **WHEN** its card renders
- **THEN** the Question block SHALL read `QUESTION · 58m`, the question, `REST · tRPC`, and the footer SHALL read `unread` with **Ask session**

#### Scenario: Long question and long options
- **GIVEN** a question of several sentences with 3 options longer than 16 characters
- **WHEN** its card renders collapsed
- **THEN** the question SHALL be clamped to two lines and the options SHALL read `3 options`
- **WHEN** the user activates the chevron
- **THEN** the block SHALL show the full question and the 3 options as a numbered list

#### Scenario: Empty options list
- **GIVEN** a question with `options: []`
- **WHEN** its card renders
- **THEN** the block SHALL read `free answer`

#### Scenario: No expiry known
- **GIVEN** an open question without `expiresAt`
- **WHEN** its card renders
- **THEN** the Question block SHALL NOT show a remaining time

### Requirement: The question's context block is shown as data

The expanded Question block SHALL show a Context section, collapsed by default with a `N values · N files · N upstream` summary, that lists the run-context values, each changed file with its added and removed line counts, each upstream step's summary and the asker's payload, rendered as plain text, never as markup. A question without a context block SHALL show none.

#### Scenario: Expand context
- **GIVEN** a question whose context has 2 values, 2 changed files and 1 upstream summary
- **WHEN** the user expands the Question block and its Context section
- **THEN** it SHALL list both values, both files with `+added -removed`, and the upstream summary

#### Scenario: Markup in context stays text
- **GIVEN** a context value containing `<img src=x onerror=alert(1)>`
- **WHEN** the Context section is expanded
- **THEN** the value SHALL be shown as literal text and no element SHALL be created from it

### Requirement: Ask session hands an open question to the session's model

**Ask session** SHALL send `plugin_action` `flow.ask-session` with the block's `questionId` and a fresh `requestId` of the form `a-` plus 12 lowercase letters or digits; the server relays `flow:ask-session` and pi-flows posts the question into the session as a follow-up that starts a turn when idle. Nothing SHALL be posted without a click. While a request is pending the button SHALL be disabled.

#### Scenario: Ask the session
- **GIVEN** question `q-7f2` is open on step `implement`
- **WHEN** the user clicks **Ask session** on its Question block
- **THEN** the client SHALL send `flow.ask-session` with `questionId: "q-7f2"` and a `requestId`
- **AND** the button SHALL be disabled until the matching result arrives

#### Scenario: Never automatic
- **WHEN** a question opens and nobody clicks **Ask session**
- **THEN** the dashboard SHALL NOT send `flow.ask-session`

### Requirement: Sent questions are tracked per session

The client SHALL keep, per session for the life of the page, the question ids a `flow_ask_session_result` with a matching `requestId` listed in `posted`, including results arriving up to 60 seconds after the click. Those questions SHALL show a disabled **Sent** button and the note `sent`. Without a result within 5 seconds the note SHALL read `no confirmation` and the button SHALL re-enable 30 seconds after the click. The set SHALL NOT be persisted.

#### Scenario: Result marks sent
- **GIVEN** the user clicked **Ask session** for `q-7f2` with `requestId: "a1"`
- **WHEN** `flow_ask_session_result { posted: ["q-7f2"], requestId: "a1" }` arrives
- **THEN** the button SHALL read **Sent** and the footer `sent`

#### Scenario: Another request's result changes nothing
- **GIVEN** `q-7f2` is sent and `q-81a` is open
- **WHEN** a result `{ posted: ["q-81a"], requestId: "a2" }` for a click on `q-81a` arrives
- **THEN** `q-7f2` SHALL still read **Sent**

#### Scenario: Question already closed upstream
- **GIVEN** the user clicked **Ask session** for `q-7f2` with `requestId: "a1"`
- **WHEN** `flow_ask_session_result { posted: [], requestId: "a1" }` arrives
- **THEN** `q-7f2` SHALL NOT be marked sent and SHALL stay as it is until its `flow_answer` arrives

#### Scenario: No confirmation
- **GIVEN** the session runs a pi-flows without `flow:ask-session`, or the result is lost
- **WHEN** the user clicks **Ask session** and no result arrives within 5 seconds
- **THEN** the block SHALL show `no confirmation`, and the button SHALL be enabled again 30 seconds after the click

#### Scenario: Late confirmation still counts
- **GIVEN** the block shows `no confirmation` for `requestId: "a1"`
- **WHEN** `flow_ask_session_result { posted: ["q-7f2"], requestId: "a1" }` arrives 20 seconds after the click
- **THEN** `q-7f2` SHALL read **Sent**

#### Scenario: Survives collapsing the cards section
- **GIVEN** `q-7f2` is sent
- **WHEN** the user collapses and reopens the Agent cards section
- **THEN** `q-7f2` SHALL still read **Sent**

### Requirement: Closed questions stay in the card history

A closed question SHALL join its card's `Questions (n)` history with its text and a one-line, truncated close line: `reply` + `decide` → `sent to the fork decider`; `reply` + non-empty `answer` → `answered: <answer>`, else `answered`; `timeout` + non-empty `answer` → `timed out, took default: <answer>`, else `timed out`; `cancel` → `cancelled`. List answers are comma-joined. The full line and `notes` SHALL be the tooltip. The history SHALL remain on completed runs.

#### Scenario: History after completion
- **GIVEN** step `implement` had one question answered `REST` and one that timed out without a default
- **WHEN** the completed panel's card for `implement` renders
- **THEN** it SHALL list both questions, one with `answered: REST` and one with `timed out`

#### Scenario: Fork default and decider
- **GIVEN** fork `gate` had one question closed by `timeout` with `answer: "rework"` and one closed by `reply` with `decide: true`
- **WHEN** its card renders
- **THEN** the history SHALL read `timed out, took default: rework` and `sent to the fork decider`

#### Scenario: Answer without text
- **GIVEN** a question closed by `flow_answer { via: "reply" }` with no `answer` (pi-flows before 0.14)
- **WHEN** its card renders
- **THEN** the history SHALL read `answered`

### Requirement: A run waiting on questions reads as waiting, not running

A running card (agent or fan-out item) waits when it has an open question. A running run with an open question SHALL read as **waiting** when every running card waits, else **mixed**; without open questions it SHALL never read as waiting. Waiting SHALL swap the panel header's spinner for a static purple question mark and add `waiting for answer`; mixed SHALL keep the spinner and add `N waiting for answer` (N = waiting cards).

#### Scenario: Another step still works
- **GIVEN** a running run where `implement` has an open question and `migrate` is running without one
- **WHEN** the panel header renders
- **THEN** it SHALL keep the spinner and show `1 waiting for answer`

#### Scenario: Fan-out item still working
- **GIVEN** fan-out step `review` whose item 0 has an open question and item 1 is running without one
- **WHEN** the panel header renders
- **THEN** the run SHALL read as mixed

#### Scenario: No question, no waiting
- **GIVEN** a running run with no running card and no open question (between steps)
- **WHEN** the panel header renders
- **THEN** it SHALL NOT read `waiting for answer`

### Requirement: The collapsed panel offers the question

While its run has open questions, the collapsed panel header SHALL show the open-question pill and an **Ask session** button that sends one `flow.ask-session` per open question not yet sent, and is disabled when all are sent. The mobile collapsed bar SHALL show `waiting for answer` and the pill.

#### Scenario: Every working step waits
- **GIVEN** a running run whose only running step `implement` has an open question
- **WHEN** the collapsed panel header renders
- **THEN** it SHALL show a static purple question-mark icon instead of the spinner, `waiting for answer`, `1 question · 58m` and **Ask session**

#### Scenario: Collapsed Ask session skips sent questions
- **GIVEN** questions `q1` (sent) and `q2` (not sent) are open
- **WHEN** the user clicks **Ask session** in the collapsed panel header
- **THEN** the client SHALL send `flow.ask-session` for `q2` only

#### Scenario: Phone collapsed bar
- **GIVEN** a phone-width viewport and a waiting run
- **WHEN** the collapsed bar renders
- **THEN** it SHALL show `waiting for answer` and `1 question · 58m`
