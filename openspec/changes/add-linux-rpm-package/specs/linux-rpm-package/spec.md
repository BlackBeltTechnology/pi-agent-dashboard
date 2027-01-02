# Spec Delta

## Purpose

Defines the RPM package of the desktop app: which systems it supports, how it installs, upgrades and uninstalls, and when it may be published.

## ADDED Requirements

### Requirement: One RPM per Linux architecture
When RPM builds are enabled, the Linux build SHALL produce one RPM for x86_64 and one for aarch64 from the same packaged app as the other Linux artifacts.

#### Scenario: Both architectures are built
- **WHEN** the Linux build legs complete with RPM builds enabled
- **THEN** they have produced `PI-Dashboard-<version>-x86_64.rpm` and `PI-Dashboard-<version>-aarch64.rpm`

### Requirement: Supported RPM distributions
The RPM SHALL install with the distribution's default package manager and standard repositories, and the app SHALL start, on RPM distributions with glibc 2.28 or newer.

#### Scenario: Install on a supported distribution
- **WHEN** the signed RPM is installed on Rocky Linux 8, Rocky Linux 10, Fedora or openSUSE Leap 16 with the public key imported
- **THEN** all dependencies resolve
- **AND** the started app answers on `/api/health`

#### Scenario: libXScrnSaver is unavailable
- **WHEN** the RPM is installed on a RHEL 10 family system, which has no `libXScrnSaver`
- **THEN** the installation succeeds

### Requirement: Upgrade keeps the command
After an upgrade, `/usr/bin/pi-dashboard` SHALL start the new version.

#### Scenario: Upgrade to a newer version
- **WHEN** a newer RPM is installed over an older one
- **THEN** the package manager reports the newer version
- **AND** `/usr/bin/pi-dashboard` resolves to the installed app

### Requirement: Foreign command is not replaced
Installing or removing the RPM SHALL NOT replace or delete a `/usr/bin/pi-dashboard` that another installation owns.

#### Scenario: npm version is installed
- **WHEN** `/usr/bin/pi-dashboard` belongs to the npm package and the RPM is installed and later removed
- **THEN** that command is unchanged
- **AND** the app could be started from the desktop menu while installed

### Requirement: Uninstall leaves no package files
Removing the package SHALL remove the command it created and its install directory, and SHALL NOT remove user data.

#### Scenario: Package is removed
- **WHEN** the package is removed
- **THEN** `/usr/bin/pi-dashboard` and `/opt/pi-dashboard` do not exist
- **AND** the user's `~/.pi` directory is unchanged

### Requirement: No conflict with other Electron apps
The RPM SHALL NOT contain files under `/usr/lib/.build-id`.

#### Scenario: Package file list is inspected
- **WHEN** the files of the built RPM are listed
- **THEN** no path starts with `/usr/lib/.build-id`

### Requirement: RPM build does not affect other artifacts
Building the RPM SHALL NOT change the `.deb`, the AppImage or the Linux update metadata.

#### Scenario: Artifacts are compared around the RPM build
- **WHEN** the RPM is built after the other Linux artifacts
- **THEN** the checksums of the `.deb`, the AppImage and `latest-linux*.yml` are the same before and after
- **AND** the update metadata does not list an RPM

### Requirement: Only signed RPMs are released
A GitHub Release SHALL contain an RPM only if it is signed with the project's published RPM key.

#### Scenario: No signing policy is configured
- **WHEN** a release is built without an RPM signing policy
- **THEN** the release is published without RPMs
- **AND** no RPM is built in that run

#### Scenario: Stable release with signing
- **WHEN** a stable release is built with the release signing policy and both requests are approved
- **THEN** both RPMs are attached
- **AND** a check that requires a signature accepts them with only the published key imported

#### Scenario: Signature is missing or foreign
- **WHEN** signing is requested and the returned RPM is unsigned or signed with another key
- **THEN** the build fails and the release is not created

#### Scenario: Signing is misconfigured
- **WHEN** a stable release has an unknown or test signing policy, or the SignPath token is missing
- **THEN** the release fails before npm packages are published

### Requirement: RPM app is not updated in-app
The app installed from the RPM SHALL NOT download or install a newer version of the whole app itself. Updates of the dashboard runtime are not affected.

#### Scenario: A newer release exists
- **WHEN** the app installed from the RPM runs its update check
- **THEN** no app package is downloaded or installed
