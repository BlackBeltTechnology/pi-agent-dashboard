# skill-search-settings Specification

## Purpose
Dashboard settings section for the context manager's search-only skills feature: a global switch, a pinned-skill picker and the hint toggle, persisted to the context manager's global config file without touching its other settings.

## Requirements

### Requirement: The section is reachable on the Library settings page
The plugin SHALL embed its section in the Settings ▸ Library page, beside the Skill Atlas section, so it appears whenever the plugin is installed.

#### Scenario: Section visible
- **WHEN** the plugin is installed and the user opens Settings ▸ Library
- **THEN** the Skill search section is shown with its title

### Requirement: The plugin persists to the global context manager file only
The plugin SHALL read and write only `~/.pi/dashboard/context_manager.json`. The path SHALL NOT be derived from request input or from any setting. The plugin SHALL NOT read or write project-level config files.

#### Scenario: Path is fixed
- **WHEN** a write request body contains a `path` or `cwd` field
- **THEN** the request is rejected as invalid and no file is written

### Requirement: A write changes only the skills object
A valid write SHALL replace only the `skills` object in the file. Every other top-level key, including the kernel's `enabled`, SHALL keep its value. A missing file SHALL be created holding only `skills`. The write SHALL be atomic, so a concurrent reader never sees a partial file, and two concurrent writes SHALL each leave a complete file.

#### Scenario: Kernel flag preserved
- **WHEN** the file holds `{"enabled": false, "git": {"searchWaitMs": 40}}` and the user turns the skills feature on
- **THEN** the file holds `enabled: false`, the same `git` object, and `skills.enabled: true`

#### Scenario: File created
- **WHEN** no file exists and the user turns the skills feature on
- **THEN** the file is created with only the `skills` object

### Requirement: A corrupt file is never overwritten
When the existing file is not a valid JSON object, a write SHALL be refused with a conflict error naming the file, and a read SHALL return the defaults marked corrupt. The file SHALL stay byte-identical, and the section SHALL show the error.

#### Scenario: Invalid JSON on disk
- **WHEN** the file contains `{"enabled": tru` and the user saves the section
- **THEN** the response is a conflict error and the file is unchanged

### Requirement: The write route validates every key
The write route SHALL accept `{enabled?, pinned?, hint?}` only. `enabled` and `hint` SHALL be booleans. `pinned` SHALL be an array of at most 50 unique strings, each a valid pi skill name: 1 to 64 characters of lowercase letters, digits and `-`, not starting or ending with `-` and without consecutive hyphens. An omitted key SHALL be removed from the file, restoring its default. Any other input SHALL be rejected with per-key errors and nothing written.

#### Scenario: Invalid pinned entry
- **WHEN** the body is `{"pinned": ["ok-name", "../etc/passwd"]}`
- **THEN** the response lists an error for `pinned` and the file is unchanged

#### Scenario: Reset to default
- **WHEN** the body omits `pinned` while the file has `skills.pinned`
- **THEN** the file's `skills` object no longer has `pinned`

### Requirement: The routes sit behind the dashboard's plugin route guards
The read and write routes SHALL be registered under the plugin's own route prefix with the dashboard's network guard on each route, a declared route tier, and the rate limiting of the other settings plugins. The write route SHALL require the same authorisation as those routes.

#### Scenario: Remote write without authorisation
- **WHEN** a non-loopback client without the required authorisation sends a write
- **THEN** the request is refused and no file is written

### Requirement: The section shows effective global values
The section SHALL show the skills switch, the pinned skills and the hint switch with their values from the global file. A DEFAULT badge SHALL mark an unset key, and the built-in pinned list SHALL be shown when `pinned` is unset. Each field SHALL have a reset that removes its key.

#### Scenario: Unset pinned list
- **WHEN** the global file has no `skills.pinned`
- **THEN** the section shows the built-in pinned names with a DEFAULT badge

### Requirement: The pinned picker offers discovered skills and free names
The pinned field SHALL offer only global-scope skills from the server's resource scan (user skills and globally installed packages, never the server working directory's project skills), each with its description. Installed skills whose names fail pi's name rules SHALL be listed disabled with the reason. It SHALL also accept a typed name not in that list, such as a project skill. Removing a chip SHALL drop the name from the list.

#### Scenario: Server cwd project skills not offered
- **WHEN** the dashboard server runs in a repository whose `.pi/skills` contains `release-cut`
- **THEN** the picker's offered list does not contain `release-cut`

#### Scenario: Project skill typed by name
- **WHEN** the user types `release-cut`, which the global scan does not report
- **THEN** a `release-cut` chip is added and saved after validation

### Requirement: The section explains scope and precedence
The section SHALL state that changes apply to sessions started afterwards. It SHALL state that a project file `.pi/dashboard/context_manager.json` and the env var `PI_CONTEXT_MANAGER_SKILLS` override the global value per session, and that the feature loads only when pi starts in a folder whose config enables it. It SHALL show an override notice when the server's environment sets `PI_CONTEXT_MANAGER_SKILLS`, and a notice when the context manager extension is not installed.

#### Scenario: Extension not installed
- **WHEN** the context manager pi extension is not installed
- **THEN** the section shows a notice that the setting has no effect until it is installed

#### Scenario: Installation state unknown
- **WHEN** the server cannot determine whether the context manager extension is installed
- **THEN** the section shows no not-installed notice and the read still succeeds

#### Scenario: Env set on the server
- **WHEN** the dashboard server runs with `PI_CONTEXT_MANAGER_SKILLS=0`
- **THEN** the section shows a notice that dashboard-spawned sessions use the env value

### Requirement: The section uses the shared settings components
The section SHALL render its fields through the shared settings field components and its notices through `SettingsNotice`, inside one `SettingsGroup`, with all user-visible strings from the plugin's i18n catalog. Every control SHALL have an accessible name and be reachable and operable by keyboard.

#### Scenario: Keyboard-only edit
- **WHEN** a keyboard-only user tabs through the section
- **THEN** each switch, chip remove button, the name input and the save control receive focus and can be operated
