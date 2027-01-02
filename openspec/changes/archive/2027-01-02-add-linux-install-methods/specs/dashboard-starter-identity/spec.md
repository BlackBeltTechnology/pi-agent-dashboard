# Spec Delta

## MODIFIED Requirements

### Requirement: Electron routes runtime and shell updates separately

With the Electron starter, updates to the dashboard runtime SHALL go through the runtime overlay, and updates to the shell (Electron + bundled Node) SHALL go through the in-app whole-app updater, or through the releases page on installs that cannot update themselves. A runtime that requires a newer shell SHALL direct the user to the whole-app update.

#### Scenario: Runtime update available

- **WHEN** a newer runtime release exists on the selected channel AND the shell satisfies its minimum shell version
- **THEN** the UI SHALL offer a runtime update without an app update

#### Scenario: Runtime needs newer shell

- **WHEN** the newest runtime release requires a newer shell
- **THEN** the UI SHALL offer the whole-app update instead

#### Scenario: Newer shell needed on an install without self-update

- **WHEN** the newest runtime release requires a newer shell on a Linux install that did not start from an AppImage
- **THEN** the user SHALL be directed to the releases page
