## ADDED Requirements

### Requirement: Folder settings page support in the runtime API

The runtime SHALL add the following public surface, with a host API minor version bump and an updated surface manifest:
- `folderSettingsHref(cwd, pluginId)` in `./sdk`;
- `useShellToast()`;
- `SettingsHelpTip`;
- `SettingsOverflowMenu`;
- `SettingsGroup` `collapsible?` (default `true`), plus `actions` and `help` in the non-collapsible header;
- `SettingsItem` `icon`;
- `SettingsDraftSource.saveLabel?`;
- the `ui:dialog` Cancel `autoFocus`;
- `FolderMenuContribution.homePage?`.

`saveLabel` is shown as the Save bar's action label while that source is the only dirty one.

#### Scenario: Save label
- **GIVEN** the KB page's draft source is dirty with `saveLabel: "Save and reindex"` and no other source is dirty
- **THEN** the Save bar's action reads "Save and reindex"

#### Scenario: Href encodes segments
- **WHEN** `folderSettingsHref("/Users/robson/My Project", "kb")` is called
- **THEN** it returns a URL ending in `/settings/addon/kb` whose folder segment round-trips to `/Users/robson/My Project`

#### Scenario: Overflow menu keyboard
- **WHEN** a user opens `SettingsOverflowMenu` with Enter and presses ArrowDown then Enter
- **THEN** the second item's `onSelect` runs and focus returns to the trigger

#### Scenario: Surface manifest
- **WHEN** the host API surface check runs
- **THEN** every listed addition is in the manifest and the minor version is bumped
