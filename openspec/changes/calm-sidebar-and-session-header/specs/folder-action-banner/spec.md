# Spec Delta

## ADDED Requirements

### Requirement: A folded folder names its blocking state

A folded folder in a state that would show the banner SHALL show that state in a few words on its name line, with its icon, for example "Trust needed" or "Setup failed". Activating it SHALL expand the folder. The Focus mode rules for the compact chip (`session-card-section-visibility`) SHALL apply.

#### Scenario: Folded folder needs trust

- **GIVEN** Focus mode is off and a folded folder whose init hook needs trust
- **WHEN** it renders
- **THEN** its name line SHALL say "Trust needed", and activating that SHALL expand the folder and show the banner

### Requirement: Start failures use the same notice

A failed session start SHALL render in the folder with the same notice shape as the banner: icon, one sentence, one action, and a dismiss control. Everything the start error offers today SHALL stay (`spawn-error-persistence`): the action its cause calls for, such as "Open Setup Wizard" or "View log", the list of failed checks, and the pi log, collapsed.

#### Scenario: tmux is missing

- **WHEN** starting a session fails because tmux is not installed
- **THEN** the folder SHALL show one notice that says so, with its log behind Details, and Dismiss

#### Scenario: pi is not found

- **WHEN** starting a session fails because the pi binary is missing
- **THEN** the action of the notice SHALL be "Open Setup Wizard"

## MODIFIED Requirements

### Requirement: Calls to action render in a full-width tier-0 banner

Every blocking directory-card call to action — project setup, init-hook run, init progress and init failure — SHALL render in a single full-width banner, never inline on the git row. The git row SHALL become facts-only (branch and dirty state, per the `directory-card-layout` tier-2 contract) and SHALL carry no call-to-action control.

The banner SHALL render **directly below the folder name line**, above the branch line when there is one. It SHALL carry test id `folder-banner-<kind>-<cwd>`.

At most one banner SHALL render per directory. When several conditions qualify simultaneously, the banner SHALL show the highest-severity one, in the order **init failure > hook re-trust > init needed > not a pi project**.

`Clean up broken (N)` SHALL NOT appear in the banner: broken sessions are ended sessions whose directory is gone, which is housekeeping and does not block the folder. It SHALL render as an item in the folder actions menu's `DIRECTORY` group instead.

The banner SHALL render only on a row representing a project root — a git root, or a directory the user explicitly pinned or added to a workspace. An arbitrary non-git subdirectory SHALL NOT receive a "not a pi project" banner; a weak signal that is tolerable on a small inline control is not tolerable on a full-width tier-0 surface.

This gate SHALL be evaluated **client-side**, from the pinned-directory and workspace membership the folder list already holds, plus the git-root signal already available for the row. It SHALL NOT require a new field on the init-status payload.

The banner's test id SHALL name its rung: `folder-banner-{setup,init-needed,retrust,failed,running}-<cwd>`.

#### Scenario: Unconfigured directory shows a setup banner, not a git-row button

- **GIVEN** a directory whose init-status reports zero present setup artifacts
- **WHEN** the directory card renders
- **THEN** a `folder-banner-setup-<cwd>` element SHALL render full-width below the header
- **AND** no "Set up project" control SHALL render inside the git row

#### Scenario: Banner placement without a git row

- **GIVEN** a non-git directory qualifying for a banner
- **WHEN** the card renders
- **THEN** the banner SHALL render directly below the folder header row

#### Scenario: Only the highest-severity banner renders

- **GIVEN** a directory with both a failed init run and a revoked hook trust
- **WHEN** the card renders
- **THEN** only the init-failure banner SHALL render

#### Scenario: Cleanup is not a banner

- **GIVEN** a directory with 3 broken sessions and no blocking init state
- **WHEN** the card renders
- **THEN** no banner SHALL render
- **AND** the folder actions menu's `DIRECTORY` group SHALL offer the cleanup action

#### Scenario: A non-project subdirectory gets no banner

- **GIVEN** a row for an arbitrary non-git directory that the user has not pinned or added to a workspace
- **WHEN** the card renders
- **THEN** no "not a pi project" banner SHALL render
