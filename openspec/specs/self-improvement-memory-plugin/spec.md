# self-improvement-memory-plugin Specification

## Purpose
Dashboard surfaces for browsing, reviewing and configuring Self-Improvement Memory at global and project scope, independent of whether a pi session is running.

## Requirements

### Requirement: Problem browser per scope

The dashboard SHALL list problems for a project folder (project scope) and for the user (global scope), each with its name, state and latest date, and its attempt count when there is more than one. The name of a web-derived attempt awaiting a decision SHALL be shown. A problem hidden by the content screen SHALL NOT show its text.

#### Scenario: Project view lists project problems

- **WHEN** the user opens the SIM view for a project folder
- **THEN** only that project's problems SHALL be listed

#### Scenario: Works without a running session

- **WHEN** no pi session is running for the folder
- **THEN** the SIM view SHALL still list the stored problems

#### Scenario: Unapproved note shows its name

- **WHEN** a problem's only attempt is web-derived and not approved
- **THEN** the list and the details SHALL show the problem's name

#### Scenario: Screened note stays hidden

- **WHEN** a problem's only attempt fails the content screen
- **THEN** its name and text SHALL NOT be shown and the reason SHALL be shown

### Requirement: Attempt timeline

Opening a problem SHALL show its current attempt in full: problem, cause, change, files, model, date, and each prediction with its result and where the result came from. The current attempt is the latest non-reverted one, or the latest when all are reverted. The other attempts SHALL be listed below, newest first, and SHALL open to the same content.

#### Scenario: Automatic outcomes are labelled local

- **WHEN** a prediction's effective outcome comes from recurrence or oracle evidence
- **THEN** the page SHALL say that it was found in later sessions on this computer

#### Scenario: Cross-model attempts are distinguishable

- **WHEN** a problem has attempts recorded under two different models
- **THEN** each attempt SHALL display its own model

#### Scenario: Unapproved earlier attempt stays reachable

- **WHEN** an earlier attempt awaits a sharing decision
- **THEN** it SHALL be shown open, with the decision

### Requirement: Unlinked draft review

The dashboard SHALL list unlinked edits for the folder as one entry with their count. An edit SHALL be convertible into an attempt under a chosen or new problem once the user supplies a cause and at least one prediction, or dismissible.

#### Scenario: Linking a draft

- **WHEN** the user links an unlinked draft to problem P with a rationale and one prediction
- **THEN** a new attempt SHALL appear under P and the draft SHALL leave the queue

#### Scenario: Linking applies the same checks

- **WHEN** the user links a draft with a rationale containing an API key
- **THEN** the link SHALL be refused, no attempt SHALL be created, and the typed text SHALL be kept

#### Scenario: Dismissing a draft

- **WHEN** the user dismisses an unlinked draft
- **THEN** the draft SHALL leave the queue and no attempt SHALL be created

#### Scenario: Existing problem keeps its identity

- **WHEN** the user links a draft to an existing problem named `stale-worktree-modules`
- **THEN** the attempt SHALL appear under that problem and no new problem SHALL be created

### Requirement: Withheld attempt review

The dashboard SHALL show why an attempt is withheld from delivery. For a web-derived attempt that passes the content screen it SHALL offer sharing it with agents or keeping it from them. For an attempt that fails the content screen it SHALL offer neither.

#### Scenario: Approving a web-derived attempt

- **WHEN** the user approves a web-derived attempt that passes the content screen
- **THEN** the attempt SHALL be included in later deliveries

#### Scenario: Keeping an attempt from agents

- **WHEN** the user chooses not to share a web-derived attempt
- **THEN** it SHALL leave "Needs you" and still do so after a reload

#### Scenario: Changing the decision

- **WHEN** the user opens a web-derived attempt that was kept from agents
- **THEN** its text SHALL be readable and sharing it SHALL be offered

### Requirement: Manual outcome marking and revert

The dashboard SHALL allow answering each prediction with worked, helped a bit, didn't work or can't tell, stored as fixed, reduced, missed and inconclusive. An answer SHALL be changeable. The user SHALL be able to mark an attempt as undone, which SHALL NOT change any harness file.

#### Scenario: Mark persists

- **WHEN** the user answers that a prediction didn't work and reloads the view
- **THEN** the prediction SHALL show that result with source `manual`

#### Scenario: Revert persists

- **WHEN** the user marks an attempt as undone
- **THEN** the attempt SHALL show that state and SHALL still be viewable

### Requirement: Manual merge

The dashboard SHALL allow merging one problem into another in the same scope, keeping all attempts of both.

#### Scenario: Merge keeps attempts

- **WHEN** the user merges problem A (2 attempts) into problem B (1 attempt)
- **THEN** problem B SHALL show 3 attempts and A SHALL no longer be listed

### Requirement: Folder summary

The project folder in the sidebar SHALL link to the project SIM view when the folder has any SIM records or drafts. It SHALL show how many items need the user, or the number of fixes when none do.

#### Scenario: Items need the user

- **WHEN** a folder has one note awaiting a decision and four unlinked edits
- **THEN** the summary SHALL say that 5 need the user

#### Scenario: Folder without records shows nothing

- **WHEN** a folder has no SIM records and no drafts
- **THEN** no SIM summary SHALL be shown for it

### Requirement: Settings

The dashboard SHALL let the user configure project harness path patterns (stored in the repository), global patterns, the delivery size budget, the observation window size, automatic observation, and the list of web-content tools. The page's settings SHALL also start an observation run and show the last run's time and result.

#### Scenario: Project patterns are stored with the repository

- **WHEN** the user saves a project harness pattern
- **THEN** the pattern SHALL be stored inside that repository's `.pi/sim/` directory

#### Scenario: Observation is described truthfully

- **WHEN** the user opens the page's settings
- **THEN** the observation control SHALL say that it reads later sessions, not that it runs checks

#### Scenario: Settings in the user-wide view

- **WHEN** the user opens the settings while viewing user-wide fixes
- **THEN** the observation control SHALL be shown and project path patterns SHALL NOT be shown

### Requirement: Read access is observe-tier

Reading SIM records, suggestions and settings SHALL require only the dashboard's observe access tier; writing events, linking or dismissing drafts, starting an agent session, ignoring a suggestion, triggering observation and saving settings SHALL require the operate tier.

#### Scenario: Unknown folder is refused

- **WHEN** a request names a folder that is not a known dashboard folder
- **THEN** the request SHALL be refused

#### Scenario: Observer can browse

- **WHEN** a client with observe-tier access opens the SIM view
- **THEN** the problems SHALL load
- **AND** marking an outcome and starting an agent session SHALL be refused

### Requirement: Fixes are grouped by next step

The SIM page SHALL show one list. "Needs you" SHALL hold problems with a non-reverted web-derived attempt awaiting a sharing decision, problems whose current attempt is shareable and has a prediction that didn't work, and unlinked edits. "Did these work?" SHALL hold the other problems whose current attempt is shareable and has a pending prediction. All others SHALL be under "Finished". The current attempt is the latest non-reverted one.

#### Scenario: Unapproved note needs the user

- **WHEN** a problem has a web-derived attempt with no sharing decision
- **THEN** it SHALL be listed once, under "Needs you"

#### Scenario: One failed and one pending check

- **WHEN** the current attempt has one prediction that didn't work and one pending prediction
- **THEN** the problem SHALL be under "Needs you"

#### Scenario: Second try replaces the failed state

- **WHEN** a new attempt that is not web-derived is recorded for a problem whose previous attempt didn't work
- **THEN** the problem SHALL move to "Did these work?"

#### Scenario: Undone second try

- **WHEN** the latest attempt is marked as undone and the one before it didn't work
- **THEN** the problem SHALL be under "Needs you"

#### Scenario: Screened note asks nothing

- **WHEN** the current attempt fails the content screen and has a pending prediction
- **THEN** the problem SHALL be under "Finished" with the reason it is hidden

#### Scenario: Nothing recorded

- **WHEN** the scope has no records and no unlinked edits
- **THEN** the page SHALL explain when the first note appears

### Requirement: List and details stay readable

Problem names of any length SHALL wrap inside the list and SHALL NOT cover the details. On a narrow screen the page SHALL show either the list or one item, with a way back to the list.

#### Scenario: Long unbroken name

- **WHEN** a problem name is a 60-character text without spaces
- **THEN** the list SHALL NOT overlap the details at 768 px and 1440 px width

#### Scenario: Phone

- **WHEN** the user opens the page at 375 px width and selects a problem
- **THEN** only that problem SHALL be shown, with a control that returns to the list

### Requirement: Agent check on request

For a project-scope attempt that may be shared with agents and is not reverted, the user SHALL be able to start an agent session that checks one command prediction. No check session SHALL start without a user action. The session SHALL be told not to change files and SHALL NOT have file editing tools. At most one agent session per problem SHALL run in a checkout.

#### Scenario: Starting a check

- **WHEN** the user asks an agent to check a prediction
- **THEN** a session SHALL start in that project and the page SHALL show it as running, with a link to the session

#### Scenario: Note names a directory outside the project

- **WHEN** a note says it was recorded in `../other-repo`
- **THEN** the session SHALL start in the project's root

#### Scenario: Agent sees the exact command

- **WHEN** a check starts for a prediction whose command has several lines and is 1000 characters long
- **THEN** the session SHALL receive that command unchanged

#### Scenario: Unapproved note is not checked by an agent

- **WHEN** a web-derived attempt has not been approved
- **THEN** the page SHALL NOT offer an agent check and a direct request SHALL be refused

#### Scenario: Error prediction is not checked by an agent

- **WHEN** a prediction names an error that should stop, not a command
- **THEN** the page SHALL NOT offer an agent check and SHALL still offer the user's own answer

#### Scenario: Second start is refused

- **WHEN** an agent session for the problem is already running in that checkout
- **THEN** another start SHALL be refused and the running session SHALL be identified

#### Scenario: User answers during a check

- **WHEN** the user answers a prediction while an agent is checking it
- **THEN** the answer SHALL be stored, the check session SHALL be ended and no suggestion SHALL appear

#### Scenario: Sharing is withdrawn during a check

- **WHEN** the user decides not to share a note while an agent is checking it
- **THEN** the check session SHALL be ended and no suggestion SHALL appear

#### Scenario: Session ends without a suggestion

- **WHEN** a check session ends without suggesting a result
- **THEN** the page SHALL say so and SHALL offer to ask again

#### Scenario: Extension missing

- **WHEN** a started session does not load the SIM extension
- **THEN** no prompt SHALL be sent to it and the page SHALL give that reason

#### Scenario: Dashboard restarts

- **WHEN** the dashboard restarts after a check ended and the user later chats in that session
- **THEN** the check SHALL NOT be shown as running and a new check SHALL be possible

#### Scenario: Dashboard restarts during a check

- **WHEN** the dashboard restarts while a check session is still working
- **THEN** a second start for that problem SHALL be refused until the session ends

### Requirement: The user decides on a suggestion

The page SHALL show a check session's suggested result with its reason and, when the fix didn't work, an optional next step. A suggestion SHALL take effect only when the user accepts it. The user SHALL be able to ignore it. Any answer the user gives to the prediction SHALL end its suggestion.

#### Scenario: Saving the suggested result

- **WHEN** the user saves a suggestion that the fix worked
- **THEN** the prediction SHALL show that result with source `manual` and the suggestion SHALL be gone

#### Scenario: Ignoring a suggestion

- **WHEN** the user ignores a suggestion
- **THEN** the prediction's outcome SHALL be unchanged and the suggestion SHALL be gone after a reload

#### Scenario: Answering without the suggestion

- **WHEN** a suggestion is shown and the user gives a different answer
- **THEN** the user's answer SHALL be stored and the suggestion SHALL be gone after a reload

#### Scenario: Note is out of date

- **WHEN** the agent suggests that the note is out of date and the user accepts
- **THEN** the attempt SHALL be marked reverted and no harness file SHALL be changed by that action

#### Scenario: Another checkout

- **WHEN** a suggestion was made in one checkout of a repository
- **THEN** the page for another checkout SHALL NOT show it

### Requirement: Another try by an agent

When a prediction of a shareable, non-reverted project-scope attempt didn't work, the user SHALL be able to start an agent session that tries another fix. The session SHALL receive the note, the failed prediction and the last suggested reason when there is one. An attempt it records SHALL belong to the same problem.

#### Scenario: Second try is recorded

- **WHEN** the retry session changes a harness file and records its fix, giving any problem name
- **THEN** the problem SHALL show two attempts and the new one SHALL be the latest

#### Scenario: Reason reaches the retry

- **WHEN** the user accepts a suggestion that the fix didn't work and starts a retry
- **THEN** the retry session SHALL receive the suggested reason

#### Scenario: Retry ends without a fix

- **WHEN** the retry session ends without recording an attempt
- **THEN** the page SHALL say so, SHALL say that files may have changed, and the first result SHALL be unchanged

#### Scenario: Reload during a retry

- **WHEN** the retry session is reloaded before it records its fix
- **THEN** the attempt it records SHALL still belong to the same problem

#### Scenario: Not offered for a working fix

- **WHEN** no prediction of the attempt is marked as didn't work
- **THEN** a request to start a retry session SHALL be refused

### Requirement: Notes from another computer need confirmation

Before an agent session starts for an attempt whose current content was not recorded on this computer, the page SHALL show the note with its command and SHALL require confirmation. The server SHALL refuse a start without confirmation of exactly that content. An attempt with unknown origin SHALL be treated as not recorded on this computer.

#### Scenario: Pulled note

- **WHEN** the user asks for a check of an attempt that arrived through git
- **THEN** no session SHALL start until the user confirms

#### Scenario: Local note

- **WHEN** the attempt was recorded on this computer and is unchanged
- **THEN** the session SHALL start without a confirmation

#### Scenario: Local note edited elsewhere

- **WHEN** the stored content of a locally recorded attempt has changed
- **THEN** a confirmation SHALL be required

#### Scenario: Content changes after it was shown

- **WHEN** the attempt's content changes between display and confirmation
- **THEN** the start SHALL be refused and the new content SHALL be shown
