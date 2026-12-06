## MODIFIED Requirements

### Requirement: Win32 builds prove pi resolves the bundled bash

Every win32 electron build leg that produces a runnable bundle SHALL,
before `electron:make`, run the bundled server's pi-coding-agent shell
resolution in a spawn env built by the bundle's own PATH helpers (no
host Git under `%ProgramFiles%` / `%ProgramFiles(x86)%`, which are
masked; a host Git may remain later on the inherited PATH) and fail the
leg unless pi resolves the bundle's
`usr\bin\bash.exe` running in bash mode. The check SHALL also prove
that pi and the dashboard's shell resolution agree when the shell is
found through pi's `git.exe`-on-PATH step (`git var GIT_SHELL_PATH`),
in a separate run that uses the runner's host Git without the
bundled-git helper.

#### Scenario: Bundled bash resolves in bash mode

- **WHEN** the check runs on a win32 leg with the env produced by the
  shipped system-PATH and bundled-git helpers (bundled git source,
  `windowsBashSource: "bundled"`) AND `%ProgramFiles%` /
  `%ProgramFiles(x86)%` pointing at a directory without Git
- **THEN** pi SHALL resolve the bundle's `usr\bin\bash.exe`
- **AND** on a leg whose target arch matches the runner, a command run
  through it SHALL report a non-empty `$BASH_VERSION` with the `posix`
  option `off`

#### Scenario: Host mode resolves the host shell

- **WHEN** the check runs with the same env but `windowsBashSource:
  "host"` AND a stand-in host directory holding a `bash.exe` is on the
  inherited PATH
- **THEN** pi SHALL resolve the stand-in's `bash.exe`, not the bundle's

#### Scenario: Dashboard readout agrees with pi

- **WHEN** the check runs in each run (bundled, host, git-on-path)
- **THEN** the dashboard's shell resolution (as shipped in the bundle)
  SHALL return the same path pi resolved

#### Scenario: Cross-arch leg checks resolution only

- **WHEN** the target arch differs from the runner arch (win32-arm64
  built on an x64 runner)
- **THEN** the check SHALL still assert that pi resolves the bundle's
  `usr\bin\bash.exe`
- **AND** it SHALL skip executing the shell and log that execution was
  skipped for the cross-arch leg

#### Scenario: Check is Node-native

- **WHEN** the workflow step for the check is defined
- **THEN** it SHALL NOT use `shell: bash`

#### Scenario: Bundle without bash.exe fails the leg

- **WHEN** the bundle lacks `usr\bin\bash.exe` on a win32 leg
- **THEN** the check SHALL exit non-zero naming the shell pi resolved
  instead (or pi's "No bash shell found" error)

#### Scenario: WSL launcher on the runner does not mask the bundle

- **WHEN** the runner has `<SystemRoot>\System32\bash.exe` (bundled
  run)
- **THEN** the check SHALL pass only if pi resolves the bundled
  `bash.exe`, and SHALL fail if pi resolves the WSL launcher

#### Scenario: Non-Windows legs skip the check

- **WHEN** a `darwin` or `linux` leg runs
- **THEN** the check SHALL not run (or SHALL exit 0 without probing)

#### Scenario: Git Bash found through git on PATH agrees with pi

- **WHEN** the check runs with `%ProgramFiles%` / `%ProgramFiles(x86)%`
  pointing at a directory without Git, no bundled-git helper applied,
  and PATH = the runner's Git for Windows `cmd` directory, then a
  stand-in `bash.exe` directory, then the inherited PATH without host
  Git / `sh.exe` / `bash.exe` entries (`<SystemRoot>\System32` kept),
  then that Git's `usr\bin`
- **THEN** pi SHALL resolve that Git's `bin\bash.exe`, not the
  stand-in and not `<SystemRoot>\System32\bash.exe`
- **AND** the dashboard's shell resolution (as shipped in the bundle)
  SHALL return the same path

#### Scenario: Runner without a usable host Git fails the leg

- **WHEN** the runner has no Git for Windows `cmd\git.exe` on PATH, its
  `git var GIT_SHELL_PATH` exits non-zero or prints a path not ending in
  `\usr\bin\sh.exe`, or the reported Git root's `cmd\git.exe` is not the probed
  `git.exe`, or the root has no `bin\bash.exe`
- **THEN** the check SHALL exit non-zero with a message naming the probe
  result, and SHALL NOT pass by skipping the git-on-PATH run
