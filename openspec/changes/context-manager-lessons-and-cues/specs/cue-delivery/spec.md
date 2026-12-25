# Spec Delta

## Purpose

Defines when a lesson reaches the model without being searched for: the triggers that are matched, where the card appears, how much may be delivered, and what is counted.

## ADDED Requirements

### Requirement: Lessons are matched on tool activity and prompts
In an active session the system SHALL match active lessons by `path`, `command`, `error` and `tool` triggers. A lesson matches when any of its triggers matches. When nothing matches, the system SHALL add nothing.

#### Scenario: Error trigger
- **WHEN** a shell command fails with text that matches a lesson's `error` trigger
- **THEN** the lesson's card is delivered

#### Scenario: Same text without an error
- **WHEN** a successful command prints that text
- **THEN** the `error` trigger does not match

#### Scenario: No match
- **WHEN** no trigger matches a tool result
- **THEN** the result reaches the model unchanged

### Requirement: Prompt triggers follow a setting
`prompt` triggers SHALL be matched against the user's prompt when the setting `lessons.promptTriggers` is on, and ignored when it is off. A prompt matches when it contains every listed term as a whole word. The card SHALL be delivered in the per-turn message within its existing cue budget.

#### Scenario: Setting on
- **WHEN** the setting is on, a lesson has the trigger `prompt:release tag` and the user writes "tag a new release"
- **THEN** the turn's message carries the card

#### Scenario: Setting off
- **WHEN** the setting is off and the same prompt is sent
- **THEN** no card is delivered

### Requirement: Trigger patterns are literal text with wildcards
A trigger pattern SHALL be literal text in which `*` matches any run of characters. No other character SHALL have a special meaning. `path` patterns and tool names SHALL match the whole value, other patterns any part of the text. A pattern with fewer than 4 non-wildcard characters SHALL be invalid. Matching time SHALL grow at most linearly with the length of the matched text.

#### Scenario: Regex characters are literal
- **WHEN** a lesson has the trigger `command:foo(a+)+$` and the command is `fooaaaa`
- **THEN** the trigger does not match

#### Scenario: Whole path
- **WHEN** the trigger is `path:src/config.ts` and the file is `packages/a/src/config.ts`
- **THEN** the trigger does not match, while `path:*/src/config.ts` does

#### Scenario: Too short
- **WHEN** a lesson is added with the trigger `command:rm*`
- **THEN** the trigger is rejected

#### Scenario: Hostile pattern
- **WHEN** a pattern with many wildcards is matched against 8 KB of repeated characters
- **THEN** matching completes within the latency budget

### Requirement: A card appears next to its cause
A card matched on a tool result SHALL be appended to that result as a delimited block naming the lesson id, after the context manager's other changes to the result. The result's own content, structured content and error state SHALL stay unchanged.

#### Scenario: Structured result
- **WHEN** a card is appended to a result that has structured content
- **THEN** the structured content is still present and equal

#### Scenario: Result of an untrusted tool
- **WHEN** a trigger matches the result of a web fetch
- **THEN** no card is appended, and a later match on a trusted result delivers it

#### Scenario: Delimiter in a card
- **WHEN** a card contains the text of the closing delimiter
- **THEN** the delivered block still ends only at the real delimiter

### Requirement: Cards from nested calls appear on the parent result
When a trigger matches a tool call made inside a script, the card SHALL be appended to the result of the script's own tool call.

#### Scenario: Failing command in a script
- **WHEN** a `codemode` script runs two commands that match the same lesson
- **THEN** the script's result carries the card once and the script itself receives the unmodified command results

### Requirement: A blocking lesson stops the call
An approved lesson with severity `block` SHALL stop a tool call that matches its `command` or `tool` trigger, including nested calls. The reason SHALL contain the card, the lesson id and how to retire it.

#### Scenario: Blocked command
- **WHEN** a command matches an approved blocking lesson
- **THEN** the command does not run and the model receives the reason

#### Scenario: Other triggers do not block
- **WHEN** a blocking lesson has only a `path` trigger
- **THEN** no call is blocked and the card is delivered as a warning

### Requirement: Delivery has a budget
Cards on tool results SHALL be limited to 2 cards and 600 characters of card text per turn. `hint` cards SHALL use at most one of the two places. When one result matches more, `warn` SHALL come before `hint`, and project lessons before global ones. Blocking reasons SHALL NOT count against the budget.

#### Scenario: Three matches on one result
- **WHEN** two `hint` lessons and one `warn` lesson match the same result
- **THEN** two cards are delivered and one of them is the `warn` lesson

#### Scenario: Hints first
- **WHEN** two `hint` lessons match on early results of a turn and a `warn` lesson on a later one
- **THEN** one `hint` card and the `warn` card are delivered

### Requirement: A card is delivered once per compaction epoch
A card SHALL be delivered at most once between two compactions of a session, also across `/reload` and resume. After a compaction it MAY be delivered again.

#### Scenario: Repeated trigger
- **WHEN** a trigger matches five times without a compaction
- **THEN** the card is delivered once

#### Scenario: After compaction
- **WHEN** the session is compacted and the trigger matches again
- **THEN** the card is delivered again

#### Scenario: Reload
- **WHEN** a session reloads after a card was delivered and the trigger matches again
- **THEN** the card is not repeated

### Requirement: Pinned lessons join the pinned prompt section
Approved pinned lessons SHALL be part of the context manager's pinned section, limited to 2 KB, and SHALL stay byte-identical for the whole session, also when a pinned lesson is changed or retired during it. Lessons that do not fit SHALL be left out whole and reported in the status.

#### Scenario: Accepted during a session
- **WHEN** the user approves a pinned lesson during a session
- **THEN** the current session's prompt is unchanged and the next session contains the lesson

#### Scenario: Over the limit
- **WHEN** pinned lessons total 3 KB
- **THEN** at most 2 KB of whole lessons is pinned and the status names the rest

### Requirement: Lessons work in child sessions
Lesson delivery SHALL work in sessions that never raise `session_start`, from their first tool call.

#### Scenario: SDK child session
- **WHEN** a child session without `session_start` runs a command that matches a lesson
- **THEN** the card is delivered

### Requirement: Matching stays within a latency budget
With 1,000 active lessons, matching one tool event SHALL add at most 5 ms at the 95th percentile, and SHALL call no model. Only a match that is about to block a call MAY read a file.

#### Scenario: Large lesson set
- **WHEN** 1,000 lessons are loaded and 1,000 mixed tool events are matched
- **THEN** the 95th percentile of added time is at most 5 ms

### Requirement: Ineffective lessons are muted locally
The system SHALL count, per lesson, deliveries, blocks and repeats, where a repeat is a `command` or `error` match after the card was delivered in the same epoch. After 10 deliveries with more than half repeated, the lesson SHALL no longer be delivered on that machine, without changing its file.

#### Scenario: Muted
- **WHEN** a lesson reaches 10 deliveries of which 6 were repeated
- **THEN** it is no longer delivered on this machine and is listed as muted

#### Scenario: Statistics deleted
- **WHEN** the statistics database is deleted
- **THEN** lessons keep working and counting restarts at zero

### Requirement: Lesson settings are global
Settings that enable prompt triggers, automatic drafting or its model SHALL be read only from the user's global context manager file.

#### Scenario: Project file sets them
- **WHEN** a project's context manager file turns prompt triggers on and the global file does not
- **THEN** prompt triggers are not matched

### Requirement: A matching fault never breaks a tool call
A failure while loading, matching, counting or delivering lessons SHALL leave the tool call and its result as they would be without lessons, and SHALL be reported once per session.

#### Scenario: Statistics database locked
- **WHEN** the statistics database cannot be written
- **THEN** the card is delivered and the tool result is otherwise unchanged

### Requirement: Lessons can be turned off separately
With `PI_CONTEXT_LESSONS=0` the system SHALL offer no `lesson` tool, deliver and block nothing, and draft nothing, while the rest of the context manager keeps working.

#### Scenario: Turned off
- **WHEN** a session starts with `PI_CONTEXT_LESSONS=0` and the context manager enabled
- **THEN** `context_search` works and no lesson is delivered
