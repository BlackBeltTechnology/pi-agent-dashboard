# pending-question-stack Specification

## Purpose
Surface every open agent question in one global stack so questions from sessions the user is not viewing — including hidden and headless sessions — can be understood and answered without opening the chat log.

## Requirements

### Requirement: The question stack lists every open question the user may see

The client SHALL render a global question stack, anchored in the dashboard header
as the notification control that opens a dropdown panel, listing
every pending
prompt (PromptBus prompt request) of every session the current principal is
allowed to see, regardless of whether the session's card or chat is on screen and
regardless of whether the session is hidden, headless, an automation run or a goal
driver. Covered session kinds: board sessions, hidden sessions, headless
sessions, automation run sessions, goal driver sessions. Ended sessions have no
pending prompts and SHALL NOT appear.

Entries SHALL be ordered newest-first. Each entry SHALL show the session label
(and attached change name when present), a question preview of at most 140
characters, the time since it was asked, and an origin marker when the prompt is a
file-access prompt (agent path-gate prompt or its confirmation), a prompt of a
chat-gateway session, or a widget-bar prompt. Question entries SHALL be listed in
a "Needs you" section of the panel. The control SHALL count open
questions as "The pill shows one count and announces arrivals" defines. The
panel SHALL show the newest 5 entries followed by a "+N more" row when more exist;
activating that row SHALL expand the panel into a scrollable list no taller than
60% of the viewport height.
Notify-shaped prompt requests (which never enter the pending-prompt registry)
SHALL NOT create entries. Widget-bar prompts SHALL be listed; the existing card
pulse suppression for widget-bar prompts SHALL remain unchanged.

#### Scenario: Questions from a visible and a hidden session

- **GIVEN** a visible session `A` and a hidden automation session `B` each with one pending question
- **WHEN** the stack renders
- **THEN** the control SHALL show 2 and the panel's "Needs you" section SHALL list two entries, newest first

#### Scenario: More than five open questions

- **GIVEN** 8 open questions
- **WHEN** the panel opens
- **THEN** it SHALL show the newest 5 entries and a "+3 more" row
- **AND** activating "+3 more" SHALL show all 8 in a list scrollable within 60% of the viewport height

#### Scenario: No open questions

- **WHEN** no visible-to-the-user session has a pending question
- **AND** there are no review entries
- **THEN** the control SHALL show no number and the panel SHALL have neither a "Needs you" nor a "To review" section

#### Scenario: Notify is not a question

- **WHEN** a session emits a notify, including a legacy notify-shaped prompt request
- **THEN** no stack entry SHALL be created, no context snapshot SHALL be taken and no model call SHALL be made

#### Scenario: Removal is immediate on every path

- **GIVEN** a question listed in the stack
- **WHEN** an answer for it is transmitted (chat, dialog, another device, REST), or it is cancelled, timed out, dismissed, dropped on reconnect reconciliation, or its session ends
- **THEN** its entry SHALL disappear from the stack on every connected browser without a debounce delay, within 1 second at the 95th percentile

### Requirement: Questions follow session visibility

Every road that exposes questions — the stack broadcast (filtered per receiving
socket), the list route, the detail route and the answer route — SHALL expose a
question if and only if the caller may see its session on the session list road.
When no ownership resolver is active, every session's questions SHALL be exposed.
When a resolver is active, owner equality SHALL apply per item, so ownerless
sessions (including automation runs not stamped with an owner) SHALL NOT expose
their questions to human principals. The detail and answer routes SHALL respond
`404` for a question the caller may not see.

#### Scenario: Single-user dashboard

- **GIVEN** no ownership resolver is active
- **WHEN** a hidden automation run asks a question
- **THEN** every connected browser SHALL list it

#### Scenario: Other owner's question hidden

- **GIVEN** principal `P1` owns session `S1` with a pending question
- **WHEN** principal `P2` lists questions, reads `S1`'s question, or posts an answer to it
- **THEN** the list SHALL NOT contain it and the detail and answer routes SHALL return `404`
- **AND** `P2`'s browser SHALL NOT receive the entry in the stack broadcast

### Requirement: Activating an entry routes by session visibility

A session is **visible** when it is a board session that is not hidden. Activating
a stack entry for a visible session SHALL select that session (revealing it if
filtered out or inside a collapsed folder), open it, and bring the question into
view (while no session list is on screen there is nothing to reveal, and expanding the list later SHALL NOT change the open session): the chat's pending prompt for chat-placed prompts, or the owning slot for a
widget-bar prompt. Activating an entry for a non-visible session SHALL open the
question dialog. The dialog SHALL offer an "Open session" action.

#### Scenario: Visible session navigates

- **GIVEN** an entry for a visible session with a chat-placed prompt
- **WHEN** the user activates the entry
- **THEN** the dashboard SHALL select the session, open its chat and scroll the pending prompt into view
- **AND** no dialog SHALL open

#### Scenario: Visible session with a widget-bar prompt

- **GIVEN** an entry for a visible session whose prompt belongs to a flow's widget-bar slot
- **WHEN** the user activates the entry
- **THEN** the dashboard SHALL select the session and bring the owning slot into view, with no chat focus attempt

#### Scenario: Hidden session opens the dialog

- **GIVEN** an entry for a hidden automation session
- **WHEN** the user activates the entry
- **THEN** a question dialog SHALL open for that question

### Requirement: The question dialog answers in place with context

The question dialog SHALL render the question with the same input affordances as
the inline renderer for its type (confirm, select, multiselect, input, editor,
batch). Above the inputs it SHALL show the brief (labelled "generated" when
generated) and, collapsible, the context snapshot: the last assistant message
before the question, the most recent tool calls (at most 5, one line each), and
the workflow-run summary when the prompt carries workflow-run metadata. A
"Summarize" action SHALL be available whenever the brief is not a generated one;
it requests a generated brief, which replaces the shown brief once ready and is
stored like an automatic one. When an on-demand generation fails or times out,
the dialog SHALL keep the current brief and show an inline error with a Retry
action. Submitting SHALL answer the question; "Later" SHALL
close without answering.

File-access prompts SHALL render read-only in the dialog with an explanation and
a link to the existing access-prompt approval surface; they SHALL NOT be
answerable from the dialog. Prompts of chat-gateway sessions SHALL be answerable
under the same rules as answering them in the dashboard chat.

#### Scenario: Answer from the dialog

- **WHEN** the user selects an option and submits
- **THEN** the answer SHALL be transmitted to the asking session and the question SHALL leave the stack

#### Scenario: Brief still being generated

- **GIVEN** a question whose brief generation is pending
- **WHEN** the dialog opens
- **THEN** the context SHALL be shown expanded with a "summarizing" indicator and the inputs SHALL be usable immediately

#### Scenario: On-demand Summarize fails

- **WHEN** the user activates Summarize and generation times out
- **THEN** the current brief SHALL stay shown with an inline error and a Retry action

#### Scenario: Question answered while the dialog is open

- **WHEN** the question is answered elsewhere while its dialog is open
- **THEN** the dialog SHALL show "already answered" and disable its inputs

#### Scenario: File-access prompt is read-only

- **WHEN** the dialog opens for an agent file-access prompt
- **THEN** no answer inputs SHALL render and a link to the access-prompt approval surface SHALL be shown

### Requirement: Every question carries a stored context snapshot and brief

When a question is first observed, the server SHALL take a best-effort context
snapshot: the last assistant message text of the session before the question (at
most 8 KB), at most 5 most recent tool calls (name and a one-line summary), and
the workflow-run metadata if the prompt carries it. Missing parts SHALL be
recorded as absent with a reason (`none` — never produced, or `evicted` — no
longer retained); the snapshot SHALL NOT be completed retroactively. Values
matching known secret patterns SHALL be redacted before storage or generation.

The brief SHALL be the ask's context message when that message is at least the
configured minimum length (default 240 characters). Otherwise, unless auto-brief
is disabled, the server SHALL generate a brief with the brief model ref from
the question, options, context message and snapshot, and store it. A generated
brief SHALL be understandable without the chat log and SHALL state what the agent
was working on, what led to the question, and — for prompt types with options —
what each option leads to. When the snapshot has no assistant text, a generated
brief SHALL be labelled as based on limited context.

`briefStatus` SHALL be one of `provided` (context message used), `pending`,
`ready`, `failed`, `unavailable` (the brief model ref is absent or does not
resolve, or generation is disabled). The brief model ref SHALL be the optional
`briefModelRef` config override when set, else the alias provider's default ref
for purpose `brief` (`@fast` with the roles plugin enabled); core code SHALL name
no role, and with neither an override nor a provider there SHALL be no ref. Generation SHALL be asynchronous, SHALL NOT delay listing or answering,
SHALL run at most once per question automatically (a failure is recorded and not
retried, also across a server restart), and concurrent generations SHALL be
capped. The snapshot, brief and status SHALL be stored durably with the question
and survive a dashboard server restart for as long as the session is present in the
persisted session store and not recorded as ended; they SHALL be deleted when the question leaves the registry or its
session ends, and SHALL NOT be deleted merely because the bridge has not yet
reconnected.

#### Scenario: Short context triggers generation

- **GIVEN** a question "Resume or hand back?" with no context message
- **WHEN** the server observes it
- **THEN** it SHALL generate a brief with `@fast`, store it, and set `briefStatus: ready`
- **AND** later reads SHALL return the stored brief without regenerating

#### Scenario: Sufficient skill-provided context

- **GIVEN** a question whose context message has at least the minimum length
- **THEN** that message SHALL be the brief, `briefStatus` SHALL be `provided` and no model call SHALL be made

#### Scenario: Generation fails and stays failed across restart

- **WHEN** generation fails or times out and the server later restarts while the question is pending
- **THEN** `briefStatus` SHALL be `failed`, the question SHALL stay answerable with its snapshot, and no automatic model call SHALL be made again

#### Scenario: Role does not resolve

- **WHEN** the `@fast` role has no binding
- **THEN** `briefStatus` SHALL be `unavailable` and no model call SHALL be made

#### Scenario: No preceding assistant text

- **WHEN** a question arrives before any assistant text in the session
- **THEN** it SHALL be listed immediately and the snapshot SHALL record the assistant message as absent with reason `none`

#### Scenario: Restart keeps snapshot and brief

- **GIVEN** a pending question with a stored snapshot and generated brief in a headless session that survives a server restart
- **WHEN** the bridge re-sends the prompt after reconnect
- **THEN** the stored snapshot and brief SHALL be reused and no model call SHALL be made

#### Scenario: Override ref wins over the provider default

- **GIVEN** config sets `briefModelRef: "@planning"`
- **WHEN** the server generates a brief
- **THEN** it SHALL use `@planning`, not the provider's `brief` default

#### Scenario: No alias provider and no override

- **GIVEN** the roles plugin is disabled and `briefModelRef` is absent
- **WHEN** a question with no context message is observed
- **THEN** `briefStatus` SHALL be `unavailable` and no model call SHALL be made

### Requirement: Questions are accessible through a REST API

The server SHALL expose, owner-scoped as above:

- `GET /api/questions` (`observe`) — rows: id, session id, session label, change
  name, preview, prompt type, origin, age, `briefStatus`; no context bodies.
- `GET /api/questions/:id` (`observe`) — full question, options, brief, snapshot,
  `briefStatus`, answerable flag; `404` when unknown, not pending, or not visible
  to the caller.
- `POST /api/questions/:id/answer` (`control`) — body either `{ answer: string }`
  or `{ cancelled: true }`; both or neither → `400`.

Question ids SHALL be opaque, URL-safe, unguessable, and stable for the lifetime
of the pending prompt including across bridge re-sends after reconnect (prompt ids
are unique per prompt, so a repeated prompt id is a re-send of the same prompt).

The `answer` string SHALL use the same encoding the dashboard chat sends for that
prompt type: `confirm` → `"true"`/`"false"`; `select` → one of the options;
`multiselect` → a JSON-encoded array of distinct options (empty array allowed,
distinct from cancel); `input` and `editor` → any string including empty;
`batch` → a JSON-encoded array with one entry per sub-question, each valid for
that sub-question's type. When the prompt (or batch sub-question) is opted into
the inline Other answer, a `select` answer MAY instead be one custom string, and
a `multiselect` array MAY contain at most one custom string beside distinct
options. Opted in means it carries `allowOther: true` and none of its options is
already an "Other" option, by the same definition the dashboard uses to show the
inline "Other" row. A custom string is one that is not exactly an option, is non-empty, and has no
leading or trailing whitespace (the shape the dashboard UI produces); a padded
non-option string is invalid. Duplicates remain invalid. The question
record and the question detail SHALL keep the prompt's opt-in, so validation and
the question dialog can apply it. A valid answer SHALL be transmitted exactly as
posted. Invalid → `400`, nothing transmitted. REST answers are
text-only: image attachments that the dashboard chat can add to `input` and
`batch` answers are not supported on this road.

At most one user answer SHALL ever be transmitted per question, regardless of
concurrent answers from any road (REST, dashboard chat, dialog, another device).
The claim SHALL be released if transmission fails, so the question can be answered
again. The route SHALL respond with `{ transmitted: boolean }` (not a delivery
guarantee). An answer for a question whose answer was transmitted within the last
10 minutes SHALL return `409` naming that disposition (this window is held in
server memory and does not survive a restart); otherwise an unknown id SHALL
return `404`. Transmitting an answer SHALL remove the entry from the stack at once
while the pending prompt itself stays registered until the session confirms it. Answers to file-access prompts SHALL return `403`. Answers to
prompts of chat-gateway sessions SHALL follow the same authorization as answering
them in the dashboard chat.

#### Scenario: Answer through the API

- **WHEN** a `control`-tier caller posts a valid answer for an open question it may see
- **THEN** the response SHALL be `{ transmitted: true }` and the question SHALL leave the stack

#### Scenario: Concurrent double answer

- **WHEN** two answers for the same question arrive concurrently from the API and the chat
- **THEN** exactly one SHALL be transmitted and the other SHALL be rejected (`409` on the API road)

#### Scenario: Transmission fails

- **GIVEN** the asking session's bridge is disconnected
- **WHEN** an answer is posted
- **THEN** the response SHALL be `{ transmitted: false }`, the question SHALL stay open, and a later answer SHALL be accepted

#### Scenario: Invalid option

- **WHEN** a select answer is not one of the options
- **AND** the prompt does not carry `allowOther: true`
- **THEN** the server SHALL return `400` and the question SHALL stay open

#### Scenario: Custom select answer accepted

- **WHEN** a select prompt carrying `allowOther: true` receives the answer `"something else"`
- **THEN** the answer SHALL be transmitted unchanged

#### Scenario: Blank custom answer rejected

- **WHEN** a select prompt carrying `allowOther: true` receives the answer `"   "` (not an option)
- **THEN** the server SHALL return `400` and the question SHALL stay open

#### Scenario: Multiselect with one custom value

- **WHEN** a multiselect prompt with options `["A","B"]` carrying `allowOther: true` receives `["A","D"]`
- **THEN** the answer SHALL be accepted
- **WHEN** it receives `["D","E"]` (two custom values)
- **THEN** the server SHALL return `400`

#### Scenario: Padded custom answer rejected

- **WHEN** a select prompt carrying `allowOther: true` with options `["A","B"]` receives `" A "`
- **THEN** the server SHALL return `400`

#### Scenario: Own Other option disables custom

- **WHEN** a select prompt carrying `allowOther: true` has options `["Approve","Other (describe)"]` and receives `"maybe"`
- **THEN** the server SHALL return `400`

#### Scenario: Duplicate custom value rejected

- **WHEN** a multiselect prompt carrying `allowOther: true` receives `["D","D"]`
- **THEN** the server SHALL return `400`

#### Scenario: Batch sub-question opt-out

- **WHEN** a batch answer gives a custom value to a select sub-question that does not carry `allowOther: true`
- **THEN** the server SHALL return `400`

#### Scenario: Both answer and cancel

- **WHEN** the body has both `answer` and `cancelled: true`
- **THEN** the server SHALL return `400`

#### Scenario: File-access prompt

- **WHEN** an answer is posted for an agent file-access prompt
- **THEN** the server SHALL return `403` and the prompt SHALL stay pending

#### Scenario: Insufficient tier

- **WHEN** an `observe`-tier caller posts an answer
- **THEN** the server SHALL reject it and the question SHALL stay open

### Requirement: The stack stays usable on small screens

In the dashboard's mobile layout tier the header pill SHALL remain, activating it
SHALL open the list as a bottom sheet, and question dialogs SHALL render
full-screen. Neither the panel nor the sheet SHALL cover the chat composer while
closed, and touch targets SHALL be at least 44 by 44 CSS pixels.

#### Scenario: Mobile badge

- **WHEN** the mobile layout tier is active and two questions are open and nothing is to review
- **THEN** the header pill SHALL show 2 and activating it SHALL open a bottom sheet listing both

### Requirement: Unread sessions are listed for review

The panel SHALL show a "To review" section below "Needs you" listing each session in the browser's loaded session list that is unread, not hidden, not ended, not working (streaming, retrying, resuming, compacting, running a tool), not needing input, and has no open question. Working and needing input are judged as this browser's session card judges them. Entries SHALL be ordered by latest unread time, newest first, with the same 5-entry cap and "+N more" row as questions.

#### Scenario: Turn finished while nobody watched

- **GIVEN** a visible idle session `A` that became unread with reason `turn_end`
- **WHEN** the panel opens
- **THEN** the "To review" section SHALL list `A`

#### Scenario: A questioned session is not listed twice

- **GIVEN** an unread session `Q` that has an open question
- **WHEN** the panel opens
- **THEN** `Q` SHALL appear only in "Needs you" and SHALL NOT appear in "To review"

#### Scenario: Hidden, ended and read sessions are not listed

- **GIVEN** a hidden unread session `H`, an ended unread session `E` and a visible session `R` that is not unread
- **WHEN** the panel opens
- **THEN** none of `H`, `E` or `R` SHALL appear in "To review"

#### Scenario: Working sessions wait until they settle

- **GIVEN** unread sessions that are streaming, retrying a provider call (including while its error card is shown), resuming, compacting, or showing a running tool
- **WHEN** the panel opens
- **THEN** none of them SHALL appear in "To review"
- **AND** each SHALL appear once it settles while still unread

#### Scenario: Review entries are ordered newest first and capped

- **GIVEN** 7 review entries
- **WHEN** the panel opens
- **THEN** "To review" SHALL show the 5 entries with the latest unread triggers and a "+2 more" row that expands the section

#### Scenario: A later trigger moves an entry to the top

- **GIVEN** review entries `A` (unread 10 minutes ago) and `B` (unread 2 minutes ago)
- **WHEN** `A` receives another unread trigger while still unread
- **THEN** `A` SHALL be listed first with an age of under a minute

### Requirement: Review entries show name, reason and age

Each review entry SHALL show the session's board display name (the same name its card shows), the attached change name when present, a reason and the time since its latest unread trigger. Reason labels: `turn_end` "Turn finished"; `crash` "Crashed" in the error text colour; `input` "Prompt closed"; absent "Turn finished". The reason SHALL carry an icon and text, not colour alone, at AA contrast. No message preview.

#### Scenario: Crashed session seen from another browser

- **GIVEN** session `C` crashed while unviewed, and this browser never opened `C`
- **WHEN** the panel opens
- **THEN** `C` SHALL be listed with a "Crashed" marker in the error colour

#### Scenario: Prompt closed without a later turn

- **GIVEN** idle session `P` became unread when a prompt opened, and the prompt was cancelled or timed out with no turn finishing afterwards, without `P` being opened in a browser
- **WHEN** the panel opens
- **THEN** `P` SHALL be listed with the reason "Prompt closed"

#### Scenario: Answered prompt followed by a finished turn

- **GIVEN** session `P` became unread when it asked a question, the question was answered from the terminal, and the turn then finished, all without `P` being opened in a browser
- **WHEN** the panel opens
- **THEN** `P` SHALL be listed with the reason "Turn finished"

#### Scenario: Unnamed sessions are distinguishable

- **GIVEN** two unnamed unread sessions in the same folder with different first messages
- **WHEN** the panel opens
- **THEN** each entry SHALL show the same display name as its session card

#### Scenario: Unread from before the upgrade

- **GIVEN** a session that was already unread before the server recorded reasons and times
- **WHEN** the panel opens
- **THEN** it SHALL be listed as "Turn finished" with an age taken from the best available session timestamp, or no age when none exists

### Requirement: Opening a reviewed session clears its entry

Activating a review entry SHALL open the session through the same path as a visible question entry (reveal only while a session list is on screen), and close the panel. Viewing the session by any route (review entry, its card, another browser) SHALL clear its unread state for every browser, and its review entry SHALL then disappear. There SHALL be no separate dismiss or mark-read control.

#### Scenario: Activate a review entry

- **GIVEN** a review entry for session `A`
- **WHEN** the user activates it
- **THEN** the panel SHALL close and session `A` SHALL be selected and, with a session list on screen, revealed through filters and collapsed folders
- **AND** the review entry for `A` SHALL disappear once `A` is no longer unread

#### Scenario: Viewed from the card or another device

- **GIVEN** a review entry for session `A` on two browsers
- **WHEN** the user opens `A` by clicking its session card on one browser
- **THEN** the review entry for `A` SHALL disappear on both browsers

#### Scenario: No dismiss control

- **WHEN** the panel lists a review entry
- **THEN** the entry SHALL offer no dismiss or mark-read action

### Requirement: The panel holds both sections in one bounded scroll area

The panel SHALL stay open until the user closes it or activates an entry that opens a session or a dialog, also when its last entry leaves. These two sections and those of `notification-center` SHALL share one scroll area: no taller than 60% of the viewport on desktop and within the 80% bottom sheet on mobile, so expanding both "+N more" rows never pushes entries off screen. The panel's accessible name SHALL be "Notifications".

#### Scenario: Last question answered while reviews remain

- **GIVEN** the panel is open with 1 question and 2 review entries
- **WHEN** the question is answered
- **THEN** the panel SHALL stay open showing the "To review" section

#### Scenario: Both sections expanded

- **GIVEN** 8 questions and 9 review entries
- **WHEN** both "+N more" rows are activated
- **THEN** all entries SHALL be reachable by scrolling one area no taller than 60% of the viewport

#### Scenario: Last entry leaves while the panel is open

- **GIVEN** the panel is open with 1 question and nothing else
- **WHEN** the question is answered on another device
- **THEN** the panel SHALL stay open and say that there is nothing new

### Requirement: The pill shows one count and announces arrivals

The pill SHALL be one bell with one number: open questions plus review entries. The number SHALL use the needs-you colour while a question is open and the unread colour otherwise, and SHALL NOT render at zero. The pill SHALL always render, and its accessible name SHALL be "Notifications" followed by both non-zero counts. `notification-center` defines its other markers. A one-time arrival ring SHALL play when a new question appears or a session that becomes unread through a live update is listed for review; never for a load, a server switch, paged-in sessions or unlisted sessions, nor under reduced motion.

#### Scenario: Only review entries

- **GIVEN** no open questions and 3 review entries
- **WHEN** the header renders
- **THEN** the pill SHALL show 3 in the unread colour
- **AND** activating it SHALL open the panel with the "To review" section and no "Needs you" section

#### Scenario: Both kinds present

- **GIVEN** 2 open questions and 5 review entries
- **WHEN** the header renders
- **THEN** the pill SHALL show 7 in the needs-you colour
- **AND** its accessible name SHALL state both counts

#### Scenario: A live unread rings the pill

- **GIVEN** the stack has loaded
- **WHEN** a session becomes unread through a live update and is listed for review
- **THEN** the pill SHALL play the arrival ring once

#### Scenario: A late-listed arrival still rings

- **GIVEN** a session became unread through a live update while it was not yet listable (for example retrying)
- **WHEN** it becomes listed for review while still unread
- **THEN** the pill SHALL play the arrival ring once

#### Scenario: Loads never ring

- **WHEN** the browser connects, switches server, or pages in sessions that are already unread or already have open questions
- **THEN** no arrival ring SHALL play

#### Scenario: An unlisted session never rings

- **GIVEN** the stack has loaded
- **WHEN** a hidden session becomes unread through a live update
- **THEN** no arrival ring SHALL play and the counts SHALL NOT change

#### Scenario: Reduced motion

- **GIVEN** the user prefers reduced motion
- **WHEN** a new question or review entry appears
- **THEN** no arrival ring SHALL play

#### Scenario: Mobile bottom sheet

- **GIVEN** the mobile layout tier with 1 open question and 2 review entries
- **WHEN** the user activates the pill
- **THEN** a bottom sheet SHALL open listing the "Needs you" section followed by the "To review" section

#### Scenario: Nothing waits

- **GIVEN** no open question and no review entry
- **WHEN** the header renders
- **THEN** the pill SHALL render as a bell without a count, named "Notifications"
