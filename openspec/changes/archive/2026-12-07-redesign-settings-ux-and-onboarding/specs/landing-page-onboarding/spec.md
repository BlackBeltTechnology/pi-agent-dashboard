## REMOVED Requirements

### Requirement: Empty-state onboarding surface
**Reason**: The three-step checklist (connect a model provider, create your first project, start your first session) with locked and skipped rows is replaced by the setup steps themselves on the start page (audit F1, F2: locked steps with no way forward, and a fake key counted as done).
**Migration**: See "Start page shows the setup while setup is unfinished" below and the `settings-setup-flow` capability. The empty-state condition (no session, terminal, editor, settings panel or other primary view selected) is kept.

### Requirement: Step ① Setup credentials
**Reason**: Step ① dropped the user into full Settings and counted any stored credential as done.
**Migration**: The setup step Connect a model (`settings-setup-flow`) connects a provider inline with **Test & save** and counts only a tested provider. Settings › Models › Providers stays the place to manage providers.

### Requirement: Step ② Add folder
**Reason**: Replaced by the setup step Project folder, which pins it as a working folder; no access grant.
**Migration**: The Project folder step (`settings-setup-flow`) with its "Change…" folder picker; the sidebar "Add folder" button keeps opening `AddFoldersDialog`. `POST /api/browse/create-project` is not removed.

### Requirement: Step ③ Start session
**Reason**: Replaced by the setup step Ready.
**Migration**: "Start your first session" on Ready (`settings-setup-flow`) starts the first session in the added folder once a provider is connected and a folder is pinned or in a workspace.

### Requirement: Step ① can be skipped
**Reason**: Skipping moves into the setup flow.
**Migration**: "Skip for now" on Connect a model (`settings-setup-flow`) and "Skip setup" on the start page (below). Skipped steps stay unticked; the start page shows the setup again at the next unfinished step on the next visit, and Settings › Get started opens it there.

### Requirement: Step ① done row reports the Claude subscription compat state
**Reason**: The Step ① done row no longer exists on the start page.
**Migration**: The Claude subscription compat switch stays on the `anthropic` provider row in Settings › Models › Providers. Landing still never probes, recommends or installs `pi-anthropic-messages`.

## ADDED Requirements

### Requirement: Start page shows the setup while setup is unfinished
While setup is unfinished (and not skipped in the current visit), the start page in the main content pane SHALL keep the full dashboard around it (sidebar stays; not full-screen) and SHALL show the greeting (π, "Welcome to pi-dashboard", "A few quick steps to get your first session running.") followed by the same setup flow as `/setup`, opened at the first unfinished step.

#### Scenario: First run shows greeting and the first step
- **GIVEN** a fresh install with no setup step done
- **WHEN** the start page renders
- **THEN** the sidebar SHALL stay visible
- **AND** the page SHALL show "Welcome to pi-dashboard" and "A few quick steps to get your first session running."
- **AND** below it the Welcome setup step with the step indicator

#### Scenario: Start page resumes at the next step
- **GIVEN** Connect a model is done
- **WHEN** the start page renders
- **THEN** it SHALL show the Default model step, not Welcome

#### Scenario: No old checklist
- **WHEN** the start page renders while setup is unfinished
- **THEN** it SHALL NOT show the old rows "Connect a model provider", "Needs a model provider" or "Needs a project folder"

### Requirement: Skip setup leaves only the current visit
While the start page shows the setup, a secondary "Skip setup" button SHALL be visible at the top right (at the top on a phone). Skipping SHALL hide the setup for the current visit only and SHALL NOT tick any step or be remembered: on the next visit (a reload or a new open) the start page SHALL show the setup again, at the next unfinished step, until setup is finished.

#### Scenario: Skip setup hides the setup for this visit
- **GIVEN** the start page shows the Connect a model step
- **WHEN** the user activates "Skip setup"
- **THEN** the setup steps SHALL be hidden for the rest of this visit and no step SHALL be ticked
- **AND** Settings SHALL still show Get started with the unfinished count

#### Scenario: Setup is back on the next visit
- **GIVEN** the user skipped setup at Connect a model and then reloaded the page
- **WHEN** the start page renders
- **THEN** it SHALL show the greeting and the Connect a model step again

### Requirement: Coming back opens the same start page at the next step
There SHALL be no separate "Continue setup" card and no tour. After Skip setup or leaving, the start page SHALL stay the same (greeting + setup steps) and open at the next unfinished step with progress kept: earlier indicator bars done, for example "Get started 2 of 3 · Default model". After setup is finished (Connect a model, Default model and Project folder done; a phone need not be paired), the start page SHALL show the normal post-setup view, with no setup content.

#### Scenario: Progress is kept
- **GIVEN** "Only this computer" was saved on Welcome, Connect a model is done and the user left the start page
- **WHEN** the user comes back to the start page
- **THEN** it SHALL show the greeting and the Default model step with "Get started 2 of 3 · Default model"
- **AND** the first two indicator bars SHALL show as done

#### Scenario: Normal view after Finish
- **GIVEN** setup is finished
- **WHEN** the start page renders
- **THEN** it SHALL show the normal post-setup view, without setup steps or any setup card

### Requirement: Start page ticks only verified steps
The start page SHALL tick a setup step only for its verified state, as in `/setup`, derived live: a provider with a stored credential whose model list loads (re-tested on load), a set `defaultModel` that resolves, a folder pinned or in a workspace, a paired phone (optional, never counted). `useProvidersReady()` (any stored credential) alone SHALL NOT tick Connect a model; a stored credential whose model list has not loaded SHALL show as "not tested" with a **Test** button, never a tick.

#### Scenario: Untested key is not done
- **GIVEN** a provider key was stored outside setup and its model list does not load on the re-test
- **AND** `useProvidersReady()` reports `ready=true`
- **WHEN** the start page renders
- **THEN** Connect a model SHALL NOT be ticked
- **AND** the provider SHALL show as "not tested" with a **Test** button

### Requirement: Start page setup on a phone
On a phone, the start page SHALL show the greeting and the setup steps in one column with "Skip setup" at the top; the sidebar stays behind the menu button.

#### Scenario: Phone start page
- **GIVEN** a phone-width browser on a fresh install
- **WHEN** the start page renders
- **THEN** "Skip setup" SHALL be at the top, followed by the greeting and the Welcome step in one column
