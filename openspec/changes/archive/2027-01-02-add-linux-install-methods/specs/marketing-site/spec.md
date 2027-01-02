# Spec Delta

## ADDED Requirements

### Requirement: Linux install commands
The install section SHALL have a "Linux" tab with copyable commands that install the desktop app on x64 and ARM64.

#### Scenario: Debian or Ubuntu user
- **WHEN** a user pastes the `.deb` commands on a supported Debian or Ubuntu system
- **THEN** the package for that architecture is downloaded and installed with its dependencies

#### Scenario: AppImage user
- **WHEN** a user with a FUSE package pastes the AppImage commands
- **THEN** the AppImage for that architecture is downloaded and the app starts

### Requirement: Install commands follow the release
The release sync SHALL set the version in every install command to the latest release, and SHALL hide a command block whose files that release does not contain for both architectures.

#### Scenario: New release is synced
- **WHEN** the sync runs after a new release
- **THEN** every visible command names files that exist in that release

#### Scenario: Package type is missing
- **WHEN** the release lacks a package type for one architecture
- **THEN** its command block is hidden and the others are updated

### Requirement: AppImage commands appear only with the working AppImage
The site SHALL NOT show the AppImage commands while the latest release still has the old launcher.

#### Scenario: Latest release predates the fix
- **WHEN** the latest release is older than the first one with the new launcher
- **THEN** the AppImage commands are hidden
