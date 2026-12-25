# bundled-cli-tools Specification

## Purpose
Defines the command-line tools the desktop app ships for agents, how the build pins and verifies them, how sessions find them, and what agents are told about them.

## Requirements

### Requirement: Desktop app ships the agent CLI tools
Every packaged desktop app SHALL contain runnable `rg`, `fd`, `jq`, `uv` and `uvx` executables built for the app's own platform and architecture, for macOS, Linux and Windows on both x64 and arm64.

#### Scenario: Tools match the target
- **WHEN** the app is packaged for any of the six supported platform and architecture pairs
- **THEN** its resources SHALL contain all five executables for that pair
- **AND** SHALL contain none built for another pair

#### Scenario: Windows arm64 gets native tools
- **WHEN** the app is packaged for Windows arm64, where the dashboard server itself runs as x64
- **THEN** the bundled tools SHALL be arm64 executables

#### Scenario: Linux tools do not depend on the host C library
- **WHEN** a bundled tool runs on a Linux system without glibc
- **THEN** it SHALL start and print its version

#### Scenario: Locally built installers include the tools
- **WHEN** an installer is produced by the local build script or the Docker build
- **THEN** it SHALL contain the same tools as a CI build for that target

### Requirement: Tool downloads are pinned and verified
The build SHALL fetch each tool, or the source it builds the tool from, at a version recorded in the repository and SHALL compare the download with a recorded SHA-256 before unpacking it.

#### Scenario: Checksum mismatch
- **WHEN** a downloaded file does not match its recorded SHA-256
- **THEN** the build SHALL fail before unpacking it
- **AND** the error SHALL name the tool, the expected hash and the actual hash

#### Scenario: Missing pin
- **WHEN** a tool has no recorded hash for the target
- **THEN** the build SHALL fail and name the tool and the target

#### Scenario: Unchanged pins
- **WHEN** the tools for the target are already present and match the recorded versions and hashes
- **THEN** the build SHALL NOT download them again

#### Scenario: Damaged tool from an earlier build
- **WHEN** a tool left by an earlier build no longer has the content that build produced
- **THEN** the next build SHALL replace it before packaging

#### Scenario: Unsafe archive
- **WHEN** a downloaded archive holds an entry, or a link, that points outside the target folder
- **THEN** the build SHALL fail without writing outside that folder

#### Scenario: Changed pin
- **WHEN** a recorded version or hash changes after an earlier build
- **THEN** the next build SHALL replace the earlier tools

### Requirement: Incomplete tool bundles fail the build
The build SHALL fail when any bundled tool or its licence text is missing, both after the bundling step and in the packaged app. It SHALL also run each tool when the build machine can execute the target, and fail when a reported version differs from the recorded one.

#### Scenario: Tool built for another architecture
- **WHEN** an executable's own header names a platform or architecture other than the target
- **THEN** the build SHALL fail and name the tool, even when the target cannot run on the build machine

#### Scenario: A tool is absent
- **WHEN** one of the executables is missing after the bundling step
- **THEN** the build SHALL fail and list every missing path

#### Scenario: Wrong version
- **WHEN** a tool runs on the build machine and reports a version other than the recorded one
- **THEN** the build SHALL fail and name the tool

#### Scenario: Target cannot run on the build machine
- **WHEN** the target architecture cannot run on the build machine
- **THEN** the version check SHALL be reported as skipped
- **AND** the missing-file check SHALL still apply

### Requirement: Bundled tools carry their licences
The desktop app SHALL ship the upstream licence text and the source location of every bundled tool beside the executables.

#### Scenario: Licence texts are present
- **WHEN** a packaged app is unpacked
- **THEN** a non-empty licence text SHALL exist for ripgrep, fd, jq and uv
- **AND** each SHALL be listed with its version and upstream repository

### Requirement: Bundled tools are signed on macOS
On signed macOS builds, every bundled tool SHALL be signed with the app's identity and SHALL support the app's minimum macOS version.

#### Scenario: Signed release
- **WHEN** a signed macOS build completes
- **THEN** each bundled tool SHALL pass strict signature verification under the app's team identity

#### Scenario: Tool signed by someone else
- **WHEN** a bundled tool in a signed build carries a different team identity from the app
- **THEN** the build SHALL fail and name the tool

#### Scenario: Every tool runs on the oldest supported macOS
- **WHEN** the app is packaged for macOS on either architecture
- **THEN** no bundled tool SHALL declare a minimum macOS version above the app's

#### Scenario: Tool needs a newer macOS than the app
- **WHEN** a bundled tool requires a macOS version newer than the app's minimum, or its requirement cannot be read
- **THEN** the build SHALL fail and name the tool

### Requirement: Sessions find the bundled tools
pi sessions that the desktop app starts on the host system SHALL have the bundled tools folder on `PATH`, after every entry the session would otherwise have.

#### Scenario: Tool not installed on the machine
- **WHEN** the user has no `rg` installed and an agent runs `rg --version` in a desktop app session
- **THEN** the bundled `rg` SHALL run

#### Scenario: User has their own copy
- **WHEN** the session's `PATH` already holds a `jq` and an agent runs `jq`
- **THEN** the user's copy SHALL run

#### Scenario: Repeated setup
- **WHEN** a session environment that already holds the folder is prepared again
- **THEN** the folder SHALL appear on `PATH` once, in last position

#### Scenario: tmux session with an older tmux server
- **WHEN** sessions use tmux and the tmux server was started before the desktop app
- **THEN** a new session SHALL find the bundled tools
- **AND** SHALL keep every `PATH` entry it had

#### Scenario: WSL session
- **WHEN** the desktop app on Windows starts a session inside WSL
- **THEN** that session's `PATH` SHALL NOT contain the bundled tools folder

#### Scenario: Server started from a session
- **WHEN** a session that has the bundled tools starts a new dashboard server, automatically or by running `pi-dashboard`
- **THEN** that server's `PATH` SHALL NOT contain the bundled tools folder

#### Scenario: Pane opened by hand
- **WHEN** the user opens their own pane in a tmux server that the desktop app started, and runs pi there
- **THEN** that session's `PATH` SHALL NOT contain the bundled tools folder

#### Scenario: Another agent's session
- **WHEN** the desktop app starts a session for an ACP agent
- **THEN** that agent's `PATH` SHALL be unchanged

#### Scenario: Tools folder has disappeared
- **WHEN** a session starts and the tools folder it was given does not exist
- **THEN** its `PATH` SHALL be unchanged

#### Scenario: Dashboard terminal
- **WHEN** the user opens a terminal in the dashboard of a desktop app
- **THEN** its `PATH` SHALL NOT contain the bundled tools folder

#### Scenario: Outside the desktop app
- **WHEN** the dashboard runs from an npm install, a source checkout or Docker, with no bundled tools
- **THEN** `PATH` SHALL be unchanged
- **AND** no error SHALL be raised

### Requirement: Standard commands keep their meaning
The desktop app SHALL NOT alias, shadow or replace `grep`, `find`, `sed`, `pip`, `python` or any other standard command with a bundled tool.

#### Scenario: Standard command in a session
- **WHEN** an agent runs `grep` or `find` in a desktop app session
- **THEN** the system's own command SHALL run

### Requirement: File search uses the bundled ripgrep
The dashboard's file content search SHALL use the bundled `rg` when the machine has no other copy.

#### Scenario: Search on a fresh machine
- **WHEN** a user searches file contents in a desktop app on a machine without `rg`
- **THEN** the search SHALL run through the bundled `rg` rather than the slower built-in scan

### Requirement: Agents are told which tools they have
The agent's system prompt SHALL contain one short section naming those of `rg`, `fd`, `jq` and `uv` that are runnable in that session. The section SHALL be at most 600 characters and SHALL stay identical from turn to turn.

#### Scenario: All tools available
- **WHEN** a session starts with all four tools runnable
- **THEN** the section SHALL name all four
- **AND** SHALL state that `rg` and `fd` skip hidden and ignored files, with the flags that include them
- **AND** SHALL state that `uv` can download Python on first use

#### Scenario: Some tools missing
- **WHEN** `uv` is not runnable in the session
- **THEN** the section SHALL NOT mention `uv`

#### Scenario: No tools available
- **WHEN** none of the four is runnable
- **THEN** the section SHALL be absent

#### Scenario: Session without a shell tool
- **WHEN** the session offers the agent neither a `bash` nor a `powershell` tool
- **THEN** the section SHALL be absent

#### Scenario: Detection fails
- **WHEN** looking up the tools raises an error
- **THEN** the session SHALL start normally without the section

### Requirement: uv is shipped without Python
The desktop app SHALL ship `uv` without a Python interpreter and SHALL NOT set any `UV_*` variable for sessions or terminals.

#### Scenario: User's uv settings are respected
- **WHEN** the user has a `uv` configuration file or `UV_*` variables
- **THEN** the bundled `uv` SHALL use them

#### Scenario: Offline without Python
- **WHEN** an agent runs Python through `uv` on a machine with no Python, no `uv` cache and no network
- **THEN** the command SHALL fail with `uv`'s own error
- **AND** the session SHALL continue
