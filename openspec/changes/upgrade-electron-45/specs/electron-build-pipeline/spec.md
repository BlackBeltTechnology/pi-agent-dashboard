## MODIFIED Requirements

### Requirement: Supported macOS versions
The Electron app SHALL support macOS 13 (Ventura) and newer.

macOS 12 (Monterey) and older are NOT supported. Electron 44 dropped macOS 12, and the pinned
prebuilt declares `LC_BUILD_VERSION.minos 13.0`, so no build on a supported Electron line can
launch there.

#### Scenario: Electron version
- **WHEN** the app is built
- **THEN** it SHALL use an Electron version on a currently-supported release line (one of the latest three stable majors at the time the pin is set)
- **AND** the version SHALL NOT be from a line that has reached end-of-life and no longer receives security backports
- **AND** the pinned major SHALL be greater than or equal to `45`, so a later change cannot silently regress the runtime to an unsupported line
