## ADDED Requirements

### Requirement: Settings pages show no info-tone notices

Host Settings pages and in-repo plugin settings pages SHALL NOT render info-tone notices: no blue info card, no `SettingsNotice` with tone `info`, no `--severity-info-*` callout between settings. Explanation SHALL live in the row or section HelpTip, or be dropped. Errors, warnings and live-state notices (restart needed, not running, unsaved, plugin disabled) SHALL remain. Third-party plugin settings pages are out of scope.

#### Scenario: Explanation moves into the HelpTip

- **WHEN** the Retry section renders on the Sessions page
- **THEN** no notice painted with `--severity-info-*` SHALL render inside `settings-content`
- **AND** the section HelpTip SHALL carry the explanation formerly shown in a notice

#### Scenario: Plugin settings page has no info card

- **WHEN** an in-repo plugin's settings page renders under `/settings/plugins/<id>`
- **THEN** no info-tone notice SHALL render inside `settings-content`

#### Scenario: Action-needed warnings and live state remain

- **GIVEN** a dashboard restart is pending and a plugin service is not running
- **WHEN** the affected settings pages render
- **THEN** the restart-needed and not-running notices SHALL still render with their warning or live-state tone

### Requirement: Removing a notice leaves no empty row

When an info notice is removed from a settings page, the row or wrapper that held it SHALL be removed too, so no empty row, blank gap or doubled divider is left between the neighbouring settings.

#### Scenario: Updates and privacy has no empty row

- **WHEN** the pi › Updates and privacy section renders
- **THEN** the row above "Condensed changelog" SHALL be a settings row with content, not an empty row
- **AND** no two dividers SHALL render adjacent to each other

### Requirement: Info-tone notices are guarded by a static check

A static check in `npm test` SHALL fail, naming the file, when a scanned source (client `components/{settings,packages,DirectorySettings}/**`, in-repo plugin settings modules) has an info notice surface: a JSX element named `*Notice`/`*Banner`/`*Callout` whose `tone` expression contains `"info"`, or a component so named whose definition holds a `severity-info` or interpolated `severity-${…}` token. Tokens outside such surfaces SHALL NOT be checked. Allowlisted live-state notices are exempt.

#### Scenario: New info notice fails the build

- **WHEN** a change adds `<SettingsNotice tone="info">` to a file under `components/settings/`
- **THEN** the static check SHALL fail in `npm test` and name that file

#### Scenario: Allowlisted live-state notice passes

- **WHEN** a settings component renders the allowlisted "plugin disabled" live-state notice
- **THEN** the static check SHALL pass for that file

#### Scenario: Plugin settings page is covered

- **WHEN** a change adds a `*Notice` component painted with a `--severity-info-bg` class to an in-repo plugin's claimed settings module
- **THEN** the static check SHALL fail and name that file

#### Scenario: Warnings pass the check

- **WHEN** a settings component renders `<SettingsNotice tone="warning">`
- **THEN** the static check SHALL pass for that file

#### Scenario: Package rows and Folder settings are covered

- **WHEN** a change adds `<SettingsNotice tone="info">` to a file under `packages/client/src/components/packages/` or `packages/client/src/components/DirectorySettings/`
- **THEN** the static check SHALL fail and name that file

#### Scenario: Conditional info tone fails

- **WHEN** a settings file renders `<SettingsNotice tone={x ? "info" : "warning"}>` or a `*Banner`/`*Callout` component with tone `info`
- **THEN** the static check SHALL fail and name that file

#### Scenario: Tone-parameterised banner helper fails

- **WHEN** a settings file defines a `*Notice`/`*Banner`/`*Callout` component whose class is a template literal interpolating a tone into `severity-${tone}-*`
- **THEN** the static check SHALL fail and name that file, because the scan cannot see the tone; the helper SHALL be replaced by `SettingsNotice` so the tone is a literal prop

#### Scenario: Status pills are out of scope

- **WHEN** a settings file renders `SettingsStatusPill`, `HealthPill` or another pill, icon or link with a `severity-info-*` class
- **THEN** the static check SHALL pass for that file

#### Scenario: Non-notice info tokens pass

- **WHEN** the check scans `settings/shell/SettingsRail.tsx` and `settings/shell/PhoneSettingsList.tsx` (info icon, `SettingsStatusPill tone="info"`), `packages/plugin-row-parts.tsx` (`LINK_FG`/`LINK_BG`/`LINK_BORDER` constants on an Install button), `packages/AddonFeatureRow.tsx` (`PILL_INFO`), `settings/pages/ServerPage.tsx` (Changed chip) and `settings/kit/Row.tsx` (`NOTE_TONE.info`)
- **THEN** it SHALL pass for each, because none of those tokens sits in a `*Notice`/`*Banner`/`*Callout` element or definition

#### Scenario: Check passes on the cleaned tree and fails on planted cases

- **GIVEN** the info-notice cleanup has landed
- **WHEN** the static check runs on the tree
- **THEN** it SHALL pass
- **AND** a planted `*Notice` with tone `info`, a planted literal `--severity-info-bg` inside a `*Banner`, and a planted tone-interpolating `*Callout` helper SHALL each make it fail
