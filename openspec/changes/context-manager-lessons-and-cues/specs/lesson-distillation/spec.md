# Spec Delta

## Purpose

Defines how lessons are drafted automatically from a running session, where drafts wait, and how the user accepts or rejects them.

## ADDED Requirements

### Requirement: Automatic lessons are drafts until accepted
Every lesson the system writes without an explicit `lesson` call SHALL be stored as a draft. A draft SHALL NOT be delivered, pinned, used to block or returned by `context_search` before the user accepts it.

#### Scenario: Draft is inert
- **WHEN** a draft exists whose trigger matches a tool result
- **THEN** nothing is delivered

#### Scenario: Not searchable
- **WHEN** `context_search` runs with scope `lessons` and a query equal to a draft's title
- **THEN** the draft is not in the results

### Requirement: Drafts stay outside the repository
Drafts SHALL be stored in the user's home directory, readable only by the user. All worktrees of a repository SHALL share one set of drafts, and removing a worktree SHALL NOT remove a draft.

#### Scenario: Worktree removed
- **WHEN** a draft is created in a worktree and the worktree is deleted
- **THEN** the draft is still listed in the main checkout

#### Scenario: Clean working tree
- **WHEN** a draft is created
- **THEN** `git status` shows no new file

### Requirement: Sessions are reviewed in the background
When a review model is configured, the system SHALL look for lessons after a run settles once 10 turns or 15 tool calls have passed since the last review and the session has at least 3 user messages. At most one review SHALL run per session at a time, and it SHALL NOT delay the user's next prompt.

#### Scenario: Threshold reached
- **WHEN** a run settles after 10 turns since the last review
- **THEN** one review starts and the user can prompt immediately

#### Scenario: Failed review
- **WHEN** a review call fails
- **THEN** no draft is written and the next review covers the same turns again

### Requirement: One stretch of a session cannot block reviews
A review SHALL cover a bounded amount of text, and later reviews SHALL continue where it ended. After three failures on the same stretch, the system SHALL skip it, count it and continue with what follows.

#### Scenario: Long stretch
- **WHEN** 200,000 characters are unreviewed
- **THEN** no single request exceeds the limit and repeated reviews cover all of it

#### Scenario: Repeated failure
- **WHEN** reviews of the same stretch fail three times
- **THEN** the next review starts after it and the status reports one skipped stretch

### Requirement: Corrections are drafted promptly
When a user message corrects the agent, the system SHALL draft a lesson from the correction after the run settles, at most once per 3 turns.

#### Scenario: Correction
- **WHEN** the user writes "no, use pnpm instead of npm" and the run settles
- **THEN** a draft about using pnpm is created

#### Scenario: Not a correction
- **WHEN** the user writes "no problem, continue"
- **THEN** no correction draft is made

### Requirement: A compaction loses no unreviewed turns
Turns that no review has covered SHALL still be reviewed after a compaction, and a compaction SHALL make a review due when the current run settles, whatever the number of turns. The system SHALL NOT delay a compaction.

#### Scenario: Compaction with unreviewed turns
- **WHEN** a session with 5 unreviewed turns is compacted and the run settles
- **THEN** a review runs whose input contains the text of those 5 turns

### Requirement: Distillers have no tools
An automatic review SHALL be a model call that declares no tools and whose only effect is stored drafts. Output that is not valid SHALL be discarded.

#### Scenario: Model asks for a tool
- **WHEN** a review model answers with a request to run `bash`, `edit` or `write`
- **THEN** nothing is executed, no file in the project changes and the answer is discarded

#### Scenario: Partly valid answer
- **WHEN** an answer holds one valid and one invalid draft
- **THEN** the valid draft is stored and the invalid one is counted as discarded

### Requirement: Automatic drafting needs a configured model
The system SHALL draft automatically only when a review model is configured in the user's global context manager settings. A project's settings SHALL NOT enable it or choose the model. Without a model it SHALL make no model call and SHALL say so in `/context status`.

#### Scenario: Configured by a repository
- **WHEN** only the project's context manager file names a review model
- **THEN** no review call is made

#### Scenario: No model configured
- **WHEN** a long session runs without a configured review model
- **THEN** no review call is made and the status reports automatic drafting as off

### Requirement: Session text is scrubbed before review
Recognised secrets SHALL be replaced in the text sent to a review model.

#### Scenario: Token in the conversation
- **WHEN** the reviewed conversation contains an API key
- **THEN** the request to the review model contains a redaction marker instead

### Requirement: Drafts pass the same checks as lessons
A draft SHALL be validated, scanned for secrets, compared with existing lessons and drafts, and have its triggers measured before it is stored. A draft that repeats an existing lesson, draft or rejected draft SHALL be dropped.

#### Scenario: Rejected before
- **WHEN** a review produces the text of a draft the user rejected earlier
- **THEN** no new draft is stored

### Requirement: Drafts from untrusted content are marked
A draft made from a session that had read untrusted content SHALL be marked, and the mark SHALL be shown in the review list.

#### Scenario: Session fetched a web page
- **WHEN** a review covers turns after a web page was fetched
- **THEN** its drafts are listed as web-derived

### Requirement: The user reviews lessons with commands
`/context lessons` SHALL list active, stale, muted and uncommitted lessons, inactive lessons, lessons that need approval, and waiting drafts, and SHALL offer `show`, `accept`, `reject`, `retire` and `check`.

#### Scenario: Accept
- **WHEN** the user runs `/context lessons accept <id>` for a project draft
- **THEN** the lesson is in the checkout's `.pi/lessons/`, active in the session, and the draft is gone

#### Scenario: Edited into an invalid state
- **WHEN** a draft file was edited so that it no longer validates and is then accepted
- **THEN** it stays a draft and the problem is named

#### Scenario: Secret added while editing
- **WHEN** a token was added to a draft file and the draft is accepted
- **THEN** no lesson is stored and the kind of finding is named

#### Scenario: Ambiguous id
- **WHEN** an id exists as a lesson and as a draft and the user runs `accept` with the bare id
- **THEN** nothing changes and the output lists the qualified ids

#### Scenario: Id already taken
- **WHEN** a draft for a new lesson is accepted whose id belongs to an existing lesson
- **THEN** the existing lesson is unchanged and the user is told

#### Scenario: Draft that changes a lesson
- **WHEN** a draft made by updating a lesson is accepted and that lesson has not changed since
- **THEN** the lesson has the draft's content

#### Scenario: Lesson changed meanwhile
- **WHEN** such a draft is accepted after the lesson was edited
- **THEN** neither changes and the conflict is named

### Requirement: Acceptance covers exactly what was shown
Accepting a draft or lesson file SHALL repeat the checks, show the resulting text or its difference to the replaced lesson, and ask for confirmation. It SHALL store and activate exactly what was shown, and SHALL stop when the source changed meanwhile.

#### Scenario: Changed while the dialog is open
- **WHEN** a draft file changes after its text was shown and the user confirms
- **THEN** nothing is stored or activated and the user is told

#### Scenario: Declined
- **WHEN** the user declines the confirmation
- **THEN** nothing changes

#### Scenario: Unapproved blocking lesson
- **WHEN** the user accepts and confirms a blocking lesson that came through git
- **THEN** it blocks matching calls from then on

#### Scenario: Superseded lesson is gone
- **WHEN** a draft that supersedes a lesson is accepted in a checkout without that lesson
- **THEN** the new lesson is stored and the output says that the old one was not found

### Requirement: The status reports lessons
`/context status` SHALL report the number of active, stale and muted lessons, lessons that need approval, waiting drafts, pinned size, and the state and last result of automatic drafting.

#### Scenario: Waiting drafts
- **WHEN** three drafts wait and `/context status` runs
- **THEN** the output says that three drafts wait for review

### Requirement: Shutdown is not held up by a review
At session shutdown the system SHALL cancel a running review and wait at most 1 second for it. A cancelled review SHALL leave no partial draft.

#### Scenario: Quit during a review
- **WHEN** the session ends while a review call is running
- **THEN** shutdown waits at most 1 second for the review, the existing 2.5-second limit for the whole handler still holds, and every stored draft is complete
