## ADDED Requirements

### Requirement: Spawn PATH covers Homebrew on Apple Silicon

`ToolResolver.buildSpawnEnv` SHALL add `/opt/homebrew/bin` ahead of the inherited PATH when that directory exists and is not already on PATH. It SHALL NOT move the entry when it is already present.

#### Scenario: GUI-launched server
- **GIVEN** the inherited PATH is `/usr/bin:/bin:/usr/sbin:/sbin` and `/opt/homebrew/bin` exists
- **WHEN** the spawn env is built
- **THEN** PATH SHALL contain `/opt/homebrew/bin` before `/usr/bin`

#### Scenario: Directory absent
- **GIVEN** `/opt/homebrew/bin` does not exist
- **WHEN** the spawn env is built
- **THEN** PATH SHALL NOT contain it
