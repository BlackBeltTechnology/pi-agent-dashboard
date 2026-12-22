# Spec Delta

## MODIFIED Requirements

### Requirement: Settings Save Bar

Provider credentials, custom provider endpoints, every entity action (see "Entity actions apply at once and confirm destructive ones"), every action on the Services pages, the Session cards switches in Folder settings, and the per-cwd OpenSpec Workflow Schema actions are NOT a Save Bar source: they commit on their own action and SHALL NOT contribute a draft, a baseline, or an unsaved-changes count.

The Save Bar SHALL sit at the bottom of the content column, present only while the draft is dirty or a save result is showing. Its states SHALL be: **dirty** ("<n> unsaved change(s)" · Discard · Save), **saving**, **saved** ("Saved" with a check, then hidden after about 2 s), **restart** ("Saved." + what the restart applies + "Restart now"), and **error** ("Couldn't save. <reason>" · Discard · Retry). Save SHALL be interactive in the dirty state except while a field or editor holds invalid input; then Save SHALL be disabled and the bar SHALL name the problem field. Pages with unsaved edits SHALL be shown by the rail dirty dots (see "Per-page dirty indicators"); saving remains a single global fan-out.

#### Scenario: Bar hidden when clean
- **WHEN** the user opens Settings and makes no edits
- **THEN** no Save Bar SHALL be shown
- **AND** no unsaved-changes prompt SHALL fire on navigation

#### Scenario: A provider write does not open the Save Bar
- **WHEN** the user adds, edits, or removes a provider credential or a custom endpoint
- **THEN** the write SHALL commit on its own action
- **AND** the Save Bar SHALL NOT appear on account of that write

#### Scenario: The Providers page keeps its dirty attribution for other sources
- **WHEN** the user adds a model alias on Models › Model proxy, whose `modelProxy` key is attributed to the Model proxy page
- **THEN** the Save Bar SHALL appear with "1 unsaved change" and the Model proxy rail item SHALL show the dirty dot
- **AND** the navigation guard SHALL still fire for that edit

#### Scenario: Bar appears on first edit
- **WHEN** the user changes any setting from its loaded value
- **THEN** the Save Bar SHALL appear showing "1 unsaved change", Discard, and Save

#### Scenario: Discard reverts to baseline
- **WHEN** the user clicks Discard in the Save Bar
- **THEN** every source's draft SHALL reset to its baseline
- **AND** the Save Bar SHALL disappear

#### Scenario: Saving and saved states
- **WHEN** the user clicks Save with dirty sources
- **THEN** the Save Bar SHALL show a saving state while requests are in flight
- **AND** on full success SHALL re-baseline all committed sources, show "Saved" with a check, then hide

#### Scenario: Error state offers retry
- **WHEN** Save completes with at least one failed source
- **THEN** the Save Bar SHALL remain visible reading "Couldn't save. <reason>" with Discard and Retry
- **AND** the unsaved-changes count SHALL reflect only the still-dirty sources

#### Scenario: Bar names every dirty page
- **WHEN** the user has unsaved edits on the Server page and then, without saving, opens `/settings/plugins/goal` and edits a control there
- **THEN** the Server and Goal rail items SHALL both show the dirty dot and the Save Bar count SHALL cover both edits
- **AND** activating the Server rail item SHALL navigate to `/settings/server`

#### Scenario: One Save commits every page
- **WHEN** two pages hold unsaved edits and the user clicks Save
- **THEN** a single fan-out SHALL commit the dirty sources of both pages
- **AND** both pages' dirty dots SHALL clear

#### Scenario: Service actions do not dirty the draft
- **WHEN** the user stops a service and saves a secret value on the Services pages
- **THEN** the Save Bar SHALL stay absent and the unsaved-changes count SHALL be unchanged

#### Scenario: Restart state after a port change
- **GIVEN** the Server page shows the configured port `:8300` and the user saved Web port `8400`
- **WHEN** the save answers `restartRequired: true`
- **THEN** the Save Bar SHALL read "Saved. Restart the server to apply port changes." with a "Restart now" button

#### Scenario: Invalid input disables Save
- **WHEN** the Chat page's Large-file limit holds `5000`
- **THEN** the Save Bar's Save SHALL be disabled and the bar SHALL name the invalid field

#### Scenario: Global Session cards edits join the Save Bar
- **WHEN** the user switches "Git row" off on the Normal tab and "Tags strip" off on the Focus mode tab of the global Session cards page
- **THEN** the Save Bar SHALL show "2 unsaved changes" and the Session cards rail item SHALL show the dirty dot
- **AND** Save SHALL write both, and Discard SHALL revert both
