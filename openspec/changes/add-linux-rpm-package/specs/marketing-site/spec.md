# Spec Delta

## ADDED Requirements

### Requirement: RPM downloads and install method
When the latest release contains both RPMs, the site SHALL offer them in the Linux download card and SHALL show RPM commands in the Linux install tab.

#### Scenario: Latest release has RPMs
- **WHEN** the release sync runs for a release with an x86_64 and an aarch64 RPM
- **THEN** the Linux card links to both with their sizes
- **AND** the install section shows commands for dnf and zypper that import the public key and install that version
- **AND** the commands refuse an RPM that is unsigned or signed with an unknown key

#### Scenario: Latest release has no RPMs
- **WHEN** the release sync runs for a release that lacks one or both RPMs
- **THEN** the RPM links and the RPM commands are hidden
- **AND** the other downloads are updated as before

### Requirement: RPM public key is served by the site
The site SHALL serve the RPM public key at `https://pi-dashboard.dev/pi-dashboard-rpm.asc`, identical to the key in the repository.

#### Scenario: User imports the key
- **WHEN** a user runs `sudo rpm --import https://pi-dashboard.dev/pi-dashboard-rpm.asc`
- **THEN** the key is imported
- **AND** its fingerprint matches the one in the README
