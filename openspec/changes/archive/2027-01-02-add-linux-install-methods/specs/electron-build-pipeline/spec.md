# Spec Delta

## ADDED Requirements

### Requirement: AppImage needs no FUSE 2 library
The x64 and arm64 AppImages SHALL start on a system that has a FUSE mount tool but neither `libfuse.so.2` nor development libraries.

#### Scenario: Only fuse3 is installed
- **WHEN** a normal user runs the AppImage on Ubuntu 24.04 with the `fuse3` package and without `libfuse2`
- **THEN** the app starts and `/api/health` answers

### Requirement: AppImage works with FUSE 2 mount tools
The AppImages SHALL also start on a system whose only FUSE mount tool is from FUSE 2.

#### Scenario: Only FUSE 2 tools are installed
- **WHEN** a normal user runs the AppImage on Ubuntu 22.04 with the `fuse` package
- **THEN** the app starts and `/api/health` answers

### Requirement: CI starts the packaged AppImage
CI SHALL run each built AppImage directly, without unpacking it, and SHALL fail the build when it does not start.

#### Scenario: Launcher cannot start
- **WHEN** the AppImage launcher needs a library that a standard system lacks
- **THEN** the Linux build leg fails and prints the launcher's error

### Requirement: Existing AppImage installs can update
An installed AppImage with the previous launcher SHALL update in-app to one with the new launcher and start afterwards.

#### Scenario: Update from the last release with the old launcher
- **WHEN** the v0.13.0 AppImage installs the in-app update
- **THEN** the updated AppImage starts and reports the new version

## MODIFIED Requirements

### Requirement: AppImage Linux package
The Linux build SHALL produce an AppImage in addition to the existing DEB package.

#### Scenario: AppImage maker configured
- **WHEN** the Linux build runs
- **THEN** electron-builder `--linux AppImage --prepackaged <Forge-packaged dir>` SHALL produce a single `.AppImage` file that runs on any Linux distribution with the supported glibc version and a FUSE mount tool

#### Scenario: AppImage includes app icon
- **WHEN** the AppImage is built
- **THEN** it SHALL embed the app icon for display in desktop environments
