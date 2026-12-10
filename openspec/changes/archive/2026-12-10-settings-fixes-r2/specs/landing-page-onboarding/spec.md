# Spec Delta

## REMOVED Requirements

### Requirement: Skip setup leaves only the current visit
**Reason**: Users who skipped setup (mainly on a phone) saw it again on every reload, PWA relaunch or new tab, even after using the dashboard. Replaced by "Skip setup is remembered on this device".
**Migration**: None. A device with no stored choice behaves as before until the user skips once.

## ADDED Requirements

### Requirement: Skip setup is remembered on this device
While the start page shows the setup, a secondary "Skip setup" button SHALL be visible at the top right (at the top on a phone). Skipping SHALL hide the setup and SHALL NOT tick any step. The choice SHALL be stored in this browser's `localStorage` (per device, never on the server) and SHALL hold across reloads, new tabs and relaunches: the start page SHALL NOT show the setup again on this device until the user chooses "Run setup again" in Settings or opens `/setup` or a `?setup=<step>` link. Storage that cannot be read or written SHALL fall back to the current visit only.

#### Scenario: Skip setup hides the setup
- **GIVEN** the start page shows the Connect a model step
- **WHEN** the user activates "Skip setup"
- **THEN** the setup steps SHALL be hidden and no step SHALL be ticked
- **AND** Settings SHALL show "Run setup again" in place of Get started

#### Scenario: Skip survives a reload
- **GIVEN** the user skipped setup at Connect a model on this device
- **WHEN** the page is reloaded (a new visit)
- **THEN** the start page SHALL show the normal view without setup steps
- **AND** on a phone `/` SHALL stay the session list, with no redirect to `/setup`

#### Scenario: Another device is not affected
- **GIVEN** the user skipped setup in one browser
- **WHEN** the start page renders in a browser with no stored choice and setup unfinished
- **THEN** it SHALL show the setup

#### Scenario: A direct link still opens the setup
- **GIVEN** setup was skipped on this device
- **WHEN** the user opens `/setup` or `/?setup=folder`
- **THEN** the setup SHALL show at the requested step

#### Scenario: Unavailable storage
- **GIVEN** `localStorage` throws on read and write
- **WHEN** the user skips setup and then navigates within the page
- **THEN** the setup SHALL stay hidden for this visit and no error SHALL surface

### Requirement: In-flow setup choices are remembered on this device
The setup flow SHALL store in the same per-device record the choices that are not derived from live state: "Skip for now" on Connect a model, "Pair later" on Pair your phone, and the last step the user reached. On the next visit the flow SHALL open at the first counted step that is neither done nor skipped (or at the remembered step when that is later), SHALL show a skipped provider as skipped in the indicator, and SHALL NOT tick any skipped step. A step that becomes done clears its skip.

#### Scenario: Provider skip is kept
- **GIVEN** the user chose "Skip for now" on Connect a model and reached Project folder, then reloaded
- **WHEN** the setup opens (for example from "Run setup again")
- **THEN** it SHALL open at Project folder, not Connect a model
- **AND** the Connect a model indicator bar SHALL show as skipped, not done

#### Scenario: Pair later is kept
- **GIVEN** the user chose "Pair later" on Pair your phone, then reloaded
- **WHEN** the setup opens
- **THEN** it SHALL NOT open at Pair your phone

## MODIFIED Requirements

### Requirement: Coming back opens the same start page at the next step
There SHALL be no separate "Continue setup" card and no tour. After leaving without skipping, the start page SHALL stay the same (greeting + setup steps) and open at the next unfinished step with progress kept: earlier indicator bars done, for example "Get started 2 of 3 · Default model". After Skip setup the start page SHALL follow "Skip setup is remembered on this device". After setup is finished (Connect a model, Default model and Project folder done; a phone need not be paired), the start page SHALL show the normal post-setup view, with no setup content.

#### Scenario: Progress is kept
- **GIVEN** "Only this computer" was saved on Welcome, Connect a model is done and the user left the start page
- **WHEN** the user comes back to the start page
- **THEN** it SHALL show the greeting and the Default model step with "Get started 2 of 3 · Default model"
- **AND** the first two indicator bars SHALL show as done

#### Scenario: Normal view after Finish
- **GIVEN** setup is finished
- **WHEN** the start page renders
- **THEN** it SHALL show the normal post-setup view, without setup steps or any setup card
