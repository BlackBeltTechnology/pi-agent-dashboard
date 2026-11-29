# self-improvement-memory-plugin Specification

## Purpose
Dashboard surfaces for browsing, reviewing and configuring Self-Improvement Memory at global and project scope, independent of whether a pi session is running.

## Requirements

### Requirement: Problem browser per scope

The dashboard SHALL list problems for a project folder (project scope) and for the user (global scope), each with attempt count, latest outcome and prediction hit rate.

#### Scenario: Project view lists project problems

- **WHEN** the user opens the SIM view for a project folder
- **THEN** only that project's problems SHALL be listed

#### Scenario: Works without a running session

- **WHEN** no pi session is running for the folder
- **THEN** the SIM view SHALL still list the stored problems

### Requirement: Attempt timeline

Opening a problem SHALL show its attempts in order with edit, files, rationale, status, provenance (project and model), and each prediction with its effective outcome, source and counts.

#### Scenario: Automatic outcomes are labelled local

- **WHEN** a prediction's effective outcome comes from recurrence or oracle evidence
- **THEN** the timeline SHALL label it as local evidence

#### Scenario: Cross-model attempts are distinguishable

- **WHEN** a problem has attempts recorded under two different models
- **THEN** each attempt SHALL display its own model

### Requirement: Hit rate display

The displayed hit rate SHALL be fixed predictions divided by fixed plus reduced plus missed predictions, counting only attempts that are not reverted or backfilled, and SHALL be shown as not available when that denominator is zero.

#### Scenario: Reverted attempt does not affect hit rate

- **WHEN** a problem has one observed attempt with 1 fixed and 1 missed prediction and one reverted attempt with 1 missed prediction
- **THEN** the hit rate SHALL be 50%

#### Scenario: No resolved predictions

- **WHEN** a problem has only pending or inconclusive predictions
- **THEN** the hit rate SHALL be shown as not available

### Requirement: Unlinked draft review

The dashboard SHALL list unlinked drafts for the folder. A draft SHALL be convertible into an attempt under a chosen or new problem once the user supplies a rationale and at least one prediction, or dismissible.

#### Scenario: Linking a draft

- **WHEN** the user links an unlinked draft to problem P with a rationale and one prediction
- **THEN** a new attempt SHALL appear under P and the draft SHALL leave the queue

#### Scenario: Linking applies the same checks

- **WHEN** the user links a draft with a rationale containing an API key
- **THEN** the link SHALL be refused and no attempt SHALL be created

#### Scenario: Dismissing a draft

- **WHEN** the user dismisses an unlinked draft
- **THEN** the draft SHALL leave the queue and no attempt SHALL be created

### Requirement: Withheld attempt review

The dashboard SHALL list attempts withheld from delivery (web-derived or failing the content screen) with the reason, and SHALL allow approving a web-derived attempt for delivery.

#### Scenario: Approving a web-derived attempt

- **WHEN** the user approves a web-derived attempt that passes the content screen
- **THEN** the attempt SHALL be included in later deliveries

### Requirement: Manual outcome marking and revert

The dashboard SHALL allow marking each prediction fixed, reduced, missed or inconclusive, and marking an attempt reverted.

#### Scenario: Mark persists

- **WHEN** the user marks a prediction missed and reloads the view
- **THEN** the prediction SHALL show `missed` with source `manual`

#### Scenario: Revert persists

- **WHEN** the user marks an attempt reverted
- **THEN** the attempt SHALL show status `reverted` and remain in the timeline

### Requirement: Manual merge

The dashboard SHALL allow merging one problem into another in the same scope, keeping all attempts of both.

#### Scenario: Merge keeps attempts

- **WHEN** the user merges problem A (2 attempts) into problem B (1 attempt)
- **THEN** problem B SHALL show 3 attempts and A SHALL no longer be listed

### Requirement: Folder summary

The project folder in the sidebar SHALL show the problem count, pending attempt count and unlinked draft count, linking to the project SIM view, when the folder has any SIM records or drafts.

#### Scenario: Folder without records shows nothing

- **WHEN** a folder has no SIM records and no drafts
- **THEN** no SIM summary SHALL be shown for it

### Requirement: Settings

The dashboard SHALL let the user configure project harness path patterns (stored in the repository), global patterns, the delivery size budget, the observation window size, automatic observation, and the list of web-content tools.

#### Scenario: Project patterns are stored with the repository

- **WHEN** the user saves a project harness pattern
- **THEN** the pattern SHALL be stored inside that repository's `.pi/sim/` directory

### Requirement: Read access is observe-tier

Reading SIM records and settings SHALL require only the dashboard's observe access tier; writing events, linking or dismissing drafts, triggering observation and saving settings SHALL require the operate tier.

#### Scenario: Unknown folder is refused

- **WHEN** a request names a folder that is not a known dashboard folder
- **THEN** the request SHALL be refused

#### Scenario: Observer can browse

- **WHEN** a client with observe-tier access opens the SIM view
- **THEN** the problems SHALL load
- **AND** marking an outcome SHALL be refused
