# Spec Delta

## Purpose

Defines how a lesson is stored as a file, how the `lesson` tool writes, checks and retires lessons, and when a lesson counts as stale.

## ADDED Requirements

### Requirement: A lesson is one markdown file
Each lesson SHALL be one markdown file named `<id>.md` whose frontmatter carries its id, title, kind, scope, card, severity, delivery, triggers and status, and whose body holds the full text. The card SHALL be at most 200 characters.

#### Scenario: Hand-written lesson
- **WHEN** a valid lesson file is added by hand to a trusted project, committed, and a session starts
- **THEN** the lesson is delivered and searched like one written by the tool

#### Scenario: Unknown field kept
- **WHEN** the `lesson` tool updates a file that holds a frontmatter field it does not know
- **THEN** the field and its value are still in the file

#### Scenario: Quotes in a card
- **WHEN** a lesson whose card contains double quotes is written and loaded again
- **THEN** the card is unchanged

### Requirement: An invalid lesson file is skipped alone
A lesson file that cannot be parsed or fails validation SHALL NOT be delivered, pinned or used to block, SHALL cause one warning naming the file, and SHALL NOT affect other lessons.

#### Scenario: Broken file beside a valid one
- **WHEN** a lesson directory holds one file with malformed frontmatter and one valid file
- **THEN** the valid lesson works and one warning names the malformed file

#### Scenario: Id differs from the file name
- **WHEN** a file `a.md` declares `id: b`
- **THEN** the lesson is not delivered and one warning names the file

### Requirement: Accepted lessons live in the checkout or the user's home
Accepted project lessons SHALL be stored in `.pi/lessons/` of the session's checkout and accepted global lessons in `~/.pi/agent/lessons/`. The system SHALL NOT commit, stage or push them.

#### Scenario: Project lesson written
- **WHEN** a project lesson is written in a git worktree
- **THEN** the file appears in that worktree's `.pi/lessons/` as an uncommitted file

### Requirement: A file alone does not activate a lesson
A lesson SHALL be delivered only when it is a project lesson unchanged from the checked-out commit, or when its current content was activated on this machine by the user or by a `lesson` call that may take effect at once. Other lesson files SHALL be listed as inactive.

#### Scenario: Written with a file tool
- **WHEN** the model or a subagent creates a valid `.pi/lessons/x.md` with `write` and its trigger matches later
- **THEN** no card is delivered, and `/context lessons` lists the lesson as inactive

#### Scenario: Global file
- **WHEN** a file is created in `~/.pi/agent/lessons/` by any program
- **THEN** no session receives its card until the user accepts it

#### Scenario: Committed later
- **WHEN** an inactive project lesson is committed and the user sends another prompt
- **THEN** its card is delivered when the trigger matches

#### Scenario: Activation data unreadable
- **WHEN** the activation file is corrupt
- **THEN** only committed project lessons are delivered, and nothing is blocked or pinned

### Requirement: The lesson tool writes one lesson per call
In an active session the system SHALL offer a `lesson` tool with the actions `add`, `update` and `retire`. A call SHALL change one lesson, plus the lesson it explicitly supersedes. A file SHALL never be observable half-written.

#### Scenario: Add
- **WHEN** the model calls `lesson` with `action: "add"` and valid fields
- **THEN** one new file exists and the result names its path and any dropped trigger

#### Scenario: Supersede
- **WHEN** a lesson is added with `supersedes: "old"`
- **THEN** the new lesson is active and `old` is retired

#### Scenario: Superseding draft
- **WHEN** a call with `supersedes: "old"` stores a draft
- **THEN** `old` stays active until the draft is accepted, and is retired then

#### Scenario: Other scope
- **WHEN** a project lesson names a global lesson in `supersedes`
- **THEN** the call is refused and both scopes are unchanged

#### Scenario: Update of an inactive lesson
- **WHEN** the model updates a lesson file whose content was never committed or activated
- **THEN** a draft is stored and the lesson stays inactive

#### Scenario: Unknown lesson
- **WHEN** `update` names an id that does not exist
- **THEN** the result says so and no file changes

### Requirement: Blocking and pinned lessons need approval on each machine
A lesson with severity `block` or delivery `pinned` SHALL block or be pinned only while the user of this machine has approved its current content. Changing the file SHALL end the approval until its content is approved or returns to approved content: a changed lesson SHALL NOT block, and SHALL NOT be pinned in later sessions. An unapproved blocking lesson SHALL be delivered as a warning instead.

#### Scenario: Blocking lesson arrives through git
- **WHEN** a `git pull` adds a blocking lesson to a trusted project and a matching command runs
- **THEN** the command runs, its result carries the card as a warning, and the lesson is listed as needing approval

#### Scenario: Committed pinned lesson
- **WHEN** the model creates and commits a pinned lesson file
- **THEN** the next session's prompt does not contain it until the user approves it

#### Scenario: Approved lesson edited
- **WHEN** the file of an approved blocking lesson changes
- **THEN** it no longer blocks until the new content is approved

### Requirement: The lesson tool cannot approve or disable approved lessons
A `lesson` call that would create or produce a `block` or `pinned` lesson SHALL store a draft. A call that would update, retire or supersede an approved `block` or `pinned` lesson SHALL be refused and SHALL name the user's command.

#### Scenario: Blocking lesson from the model
- **WHEN** the model adds a lesson with `severity: "block"`
- **THEN** a draft is stored, no call is blocked by it, and the result says that acceptance is needed

#### Scenario: Model retires a blocking lesson
- **WHEN** the model calls `retire` for an approved blocking lesson
- **THEN** the lesson still blocks and the result names the command for the user

### Requirement: Global and unattended changes need the user
`add` and `update` for a global lesson, or made in a session that is not known to be attended by the user, SHALL store a draft. Subagent children and pi's `print` and `json` modes are unattended. `retire` SHALL be refused in the same cases.

#### Scenario: Global lesson from the model
- **WHEN** the model adds a cue lesson with `scope: "global"`
- **THEN** a draft is stored and no session receives its card until the user accepts it

#### Scenario: Subagent
- **WHEN** a subagent adds a project lesson
- **THEN** a draft is stored

#### Scenario: Unrecognised child
- **WHEN** an in-process session that never raised `session_start` adds a project lesson
- **THEN** a draft is stored

#### Scenario: Dashboard session
- **WHEN** the model adds a project cue lesson in a session the user runs from the dashboard
- **THEN** the lesson works at once

### Requirement: The tool cannot change lessons after untrusted content
In a session that has read content from an untrusted tool, directly, inside a script or through a subagent's result, `add` and `update` SHALL store a draft and `retire` SHALL be refused.

#### Scenario: Page fetched inside a script
- **WHEN** a `codemode` script fetches a web page and the model then adds a lesson
- **THEN** a draft is stored

#### Scenario: Retire after a web page
- **WHEN** a session has fetched a web page and the model then retires a lesson
- **THEN** the lesson stays active and the result names the command for the user

#### Scenario: After a subagent
- **WHEN** a subagent has returned a result and the model then adds a lesson
- **THEN** a draft is stored

#### Scenario: Page read before a resume
- **WHEN** a session that fetched a web page is resumed and the model adds a lesson
- **THEN** a draft is stored

#### Scenario: After a web page
- **WHEN** a session has fetched a web page and the model then adds a lesson
- **THEN** a draft is stored and the result says why

### Requirement: External lesson changes apply from the next prompt
Lesson files added, changed or removed outside the session's own tools, commits, branch switches and acceptances in another session SHALL take effect no later than the next user prompt.

#### Scenario: Pulled during a session
- **WHEN** `git pull` adds a cue lesson to a trusted project and the user sends another prompt
- **THEN** the lesson is delivered when its trigger matches

### Requirement: Lesson text has no hidden characters
The system SHALL reject a card, title or trigger that contains control, invisible or bidirectional-override characters, and SHALL NOT deliver a lesson file that contains them there.

#### Scenario: Zero-width characters in a file
- **WHEN** a lesson file's card contains zero-width characters
- **THEN** the lesson is not delivered and one warning names the file

### Requirement: Near-duplicates are reported before writing
Before adding a lesson the system SHALL compare it with active lessons and waiting drafts. When one is found, it SHALL return the candidates and write nothing, unless the call supersedes a lesson or confirms that the lesson is new.

#### Scenario: Similar lesson exists
- **WHEN** the model adds a lesson that nearly repeats an active one
- **THEN** no file is written and the result lists the existing lesson's id and card

#### Scenario: Similar draft exists
- **WHEN** the model adds a lesson that nearly repeats an automatic draft
- **THEN** the result says that a similar draft waits, without its id or text, and no file is written

#### Scenario: Confirmed as new
- **WHEN** the same call is repeated with `confirm_new: true`
- **THEN** the lesson is written

### Requirement: Lesson text is scanned for secrets
The system SHALL reject a lesson whose text contains a recognised secret and, for project scope, an e-mail address. The result SHALL name the kind of finding and SHALL NOT repeat the value.

#### Scenario: Token in the body
- **WHEN** a lesson body contains a GitHub token
- **THEN** no file is written and the result names `github-token` without the token

#### Scenario: E-mail in a project lesson
- **WHEN** a project lesson's card contains an e-mail address
- **THEN** no file is written and the result asks for the address to be removed

### Requirement: Each trigger is measured against recent sessions
Before keeping a trigger the system SHALL measure in how many other recent sessions it would have fired, and SHALL drop it when that is more than 3% and at least 3 sessions. Triggers SHALL be judged one by one. With fewer than 30 sessions, or when measuring exceeds 5 seconds, the trigger SHALL be kept and reported as unmeasured.

#### Scenario: One broad and one precise trigger
- **WHEN** a lesson has a trigger that fired in 20% of recent sessions and one that fired in 1%
- **THEN** the lesson is stored with the second trigger only and the result names the dropped one

#### Scenario: One match in a small sample
- **WHEN** a trigger fired in 1 of 30 sessions
- **THEN** the trigger is kept

#### Scenario: No trigger left
- **WHEN** every trigger of a lesson is dropped
- **THEN** the lesson is stored for search only

#### Scenario: New project
- **WHEN** the project has 5 recorded sessions
- **THEN** the triggers are kept and reported as unmeasured

### Requirement: Retired lessons are kept but inactive
Retiring a lesson SHALL mark it retired with a date and SHALL NOT delete its file. A retired lesson SHALL NOT be delivered or used to block, and SHALL NOT be pinned in later sessions.

#### Scenario: Retire
- **WHEN** a lesson is retired
- **THEN** its file remains with `status: retired` and it is no longer delivered in the same session

### Requirement: An anchored lesson is inactive while its file differs
A project lesson MAY name files inside the repository it depends on, up to 1 MiB each, recorded with their content hash. While an anchored file's content is known to differ, is missing or has not been checked yet, the lesson SHALL NOT be delivered or block. Global and pinned lessons SHALL NOT have such files; one that does is invalid. The content SHALL be checked when lessons are loaded and after a file tool changes the file.

#### Scenario: Anchored file changed
- **WHEN** a session starts after an anchored file was edited
- **THEN** the lesson is not delivered and is listed as stale

#### Scenario: Edited during the session
- **WHEN** the `edit` tool changes an anchored file and the lesson's trigger matches afterwards
- **THEN** the lesson is not delivered

#### Scenario: Path outside the repository
- **WHEN** a lesson file from git names an anchor `../secret.txt`
- **THEN** the file is not read and the lesson is not delivered

#### Scenario: Change reverted
- **WHEN** the anchored file has its recorded content again at the next session start
- **THEN** the lesson is delivered again

#### Scenario: Accepted again
- **WHEN** the user accepts a stale lesson
- **THEN** the lesson and the names of the changed files are shown first, and after confirmation the recorded hash is updated and the lesson is active

### Requirement: Project lessons are used only in trusted projects
Only when pi reports the project as trusted SHALL project lessons be delivered, pinned, used to block or returned by the `lessons` scope. A file whose real path is outside the lesson directory SHALL NOT be used or returned.

#### Scenario: Untrusted clone
- **WHEN** a session starts in an untrusted project that contains a blocking lesson
- **THEN** no project lesson is delivered, pinned or used to block, and a `lessons` search returns only global lessons

#### Scenario: Symlink out of the directory
- **WHEN** a lesson directory contains a symlink to a file outside it
- **THEN** the lesson is not delivered, and `context_search` and `context_get` do not return the file's text
