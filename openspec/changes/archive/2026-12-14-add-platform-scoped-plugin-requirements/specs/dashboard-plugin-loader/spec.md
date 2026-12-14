# Spec Delta

## ADDED Requirements

### Requirement: Per-OS plugin requirements
`PluginRequirements` SHALL accept an optional `platforms` object whose keys are `darwin`, `linux` or `win32` and whose values are `PluginRequirements` without `platforms`. The requirement probe SHALL use the union of the base lists and the running OS's entry, de-duplicated by name, and SHALL NOT probe or report any other OS's entry.

#### Scenario: Only the running OS is probed
- **WHEN** a plugin declares `requires: { platforms: { darwin: { binaries: ["pmset"] }, linux: { binaries: ["systemd-inhibit"] } } }` and the server runs on Linux
- **THEN** the report lists `systemd-inhibit` only, and `missingRequirements` never contains `pmset`

#### Scenario: Base and OS lists merge
- **WHEN** a plugin declares `requires: { binaries: ["git"], platforms: { linux: { binaries: ["git", "loginctl"] } } }` on Linux
- **THEN** the report lists `git` once and `loginctl` once

#### Scenario: Manifests without platforms are unchanged
- **WHEN** a plugin declares `requires` without `platforms`
- **THEN** the probe report is identical to the report before this change

### Requirement: Per-OS requirement validation
The manifest validator SHALL reject a `requires.platforms` key other than `darwin`, `linux` or `win32`, a nested `platforms` inside an OS entry, and a `piExtensionVersions` key whose range differs between the base and an OS entry. Each OS entry SHALL pass the same checks as a base `requires`.

#### Scenario: Unknown OS key rejected
- **WHEN** a plugin declares `requires: { platforms: { macos: { binaries: ["pmset"] } } }`
- **THEN** the validator throws `ManifestValidationError` naming `requires.platforms.macos`

#### Scenario: Nested platforms rejected
- **WHEN** an OS entry itself contains `platforms`
- **THEN** the validator throws `ManifestValidationError`

### Requirement: Supported platforms
A plugin manifest MAY declare `platforms: ("darwin" | "linux" | "win32")[]` (non-empty, no duplicates). On a host whose OS is not listed, the loader SHALL NOT run the plugin's server entry, SHALL NOT register its claims, SHALL NOT probe its requirements, and SHALL report the plugin with `unsupportedPlatform: true`, `loaded: false` and no error.

#### Scenario: Plugin skipped on an unsupported OS
- **WHEN** a plugin declares `platforms: ["darwin", "linux"]` and the server runs on Windows
- **THEN** its server entry is not called, no claim renders, and `GET /api/plugins` reports `unsupportedPlatform: true` without an error

#### Scenario: Plugin page on an unsupported OS
- **WHEN** the user opens the plugin's settings page on Windows
- **THEN** the page shows "Not available on Windows" and no Needs-setup card or "Failed to load" pill

#### Scenario: No platforms field
- **WHEN** a manifest omits `platforms`
- **THEN** the plugin loads on every OS as before
