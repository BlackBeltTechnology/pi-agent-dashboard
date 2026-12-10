## MODIFIED Requirements

### Requirement: Provisioning state shown as a word pill with a fix-naming notice

The settings section SHALL show the provisioning state as a status pill carrying a human word, an icon and a severity tone, never the raw state token (for example `OS_TOO_OLD`) and never colour alone. The pill SHALL be chosen in this order. First, two UI-only labels that are NOT members of the closed enumeration and never appear in the CLI or diagnostic vocabulary: "Checking" (neutral) while the status request has not settled, and "Not installed" (neutral) when the status payload reports `READY_PENDING_GRANTS` with `appPresent: false` (check mode predicts that state for an absent app when an install method exists). Every failure member below takes precedence over `appPresent`. Otherwise the pill maps the reported member one-to-one: "Installed" (success) for `READY_PENDING_GRANTS` with the app present, whose warning notice SHALL name the outstanding manual step (grant access in the iMCP menu-bar app); "macOS too old" (warning) for `OS_TOO_OLD`; "macOS version unknown" (warning) for `OS_VERSION_UNKNOWN`; "Unsupported platform" (neutral) for `UNSUPPORTED_PLATFORM`; "Can't install automatically" (warning) for `NO_INSTALL_METHOD`; "Install failed" (error) for `INSTALL_FAILED`; "Config unreadable" (error) for `CONFIG_UNPARSEABLE`; "Config not saved" (error) for `CONFIG_WRITE_FAILED`. The settings section reads only the status route's check-mode result, which never reports `READY` (a live-access result); the section SHALL NOT probe live MCP access itself, so it shows no "Ready" pill and "Installed" is its healthy state. Whenever the pill is not Installed or Checking, a notice in the matching tone SHALL say in one sentence what to do next; a neutral pill takes a warning-tone notice. The section SHALL render no info-tone notice (`plugin-settings-consistency` "Settings pages show no info-tone notices").

#### Scenario: macOS too old names the fix

- **WHEN** the check reports `OS_TOO_OLD` on a Mac running 14.6.1
- **THEN** the section shows a warning-tone "macOS too old" pill
- **AND** a warning notice states the minimum macOS version iMCP needs, the version this Mac runs, and to update macOS before installing iMCP
- **AND** the text `OS_TOO_OLD` does not appear

#### Scenario: Not installed

- **WHEN** the status payload reports `READY_PENDING_GRANTS` with `appPresent: false` on a supported Mac
- **THEN** the section shows a "Not installed" pill, not "Installed"

#### Scenario: Failure state wins over an absent app

- **WHEN** the status payload reports `NO_INSTALL_METHOD` with `appPresent: false`
- **THEN** the section shows a warning-tone "Can't install automatically" pill, not "Not installed"

#### Scenario: Not installed offers the command

- **WHEN** the section shows "Not installed"
- **THEN** the section shows a "Not installed" pill and a warning notice naming `pi-apple-tools-install` with "Copy command" and "Check again" actions

#### Scenario: Installed names the manual step

- **WHEN** the status payload reports `READY_PENDING_GRANTS` with `appPresent: true`
- **THEN** the section shows a success-tone "Installed" pill
- **AND** a warning notice says to grant Calendar, Contacts and other access in the iMCP menu-bar app

#### Scenario: Permissions guidance stays visible

- **WHEN** the section shows "Installed"
- **THEN** the guidance that Apple permissions are granted in the iMCP menu-bar app and cannot be changed from this page remains visible

#### Scenario: Checking

- **WHEN** the status request has not settled
- **THEN** the section shows a neutral-tone "Checking" pill and offers no run-installer action yet
