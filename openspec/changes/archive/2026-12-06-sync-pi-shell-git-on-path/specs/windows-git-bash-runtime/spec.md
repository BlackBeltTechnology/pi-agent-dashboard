## MODIFIED Requirements

### Requirement: Active git/bash source is observable via API and UI

The server SHALL expose the resolved active source via `/api/health`
and reflect it in the Settings panel "Currently active" readout and in
Diagnostics. The reported shell path SHALL be the shell pi-coding-agent
would resolve for a child spawned now with no user `shellPath` in its
settings (a user override is not modelled), in pi ≥ 1.6.1 order:
`%ProgramFiles%\Git\bin\bash.exe`, then
`%ProgramFiles(x86)%\Git\bin\bash.exe`, then the Git Bash of the first
existing `git.exe` along the spawn env's PATH — when that git, run as
`git var GIT_SHELL_PATH` with the spawn env, exits 0 and prints a path
ending in `\usr\bin\sh.exe` (leading separator included;
case-insensitive, after trimming and Windows path normalization),
`<root>\bin\bash.exe` if it exists, where `<root>` is that path minus
`usr\bin\sh.exe` — then the first
existing `bash.exe` along the spawn env's PATH (after bundled-git
augmentation). A probe that exits non-zero (including a failed launch),
times out after 5 s, or prints any other path SHALL fall through to the
next step. The probe's output SHALL be used as printed, never derived
from the `sh.exe` entries on PATH (measured: the bundled git prints its
own install's `usr\bin\sh.exe` even when another `sh.exe` comes first
on PATH). A probe timeout SHALL be logged as a warning, and the readout
it produced SHALL be cached for at most 60 s. Not
modelled (documented residuals): the session working directory, which
pi's lookups search first and run in; a synchronous throw from launching
git, which pi propagates.
Existence SHALL be judged as pi ≥ 1.5.0 judges it (`access(F_OK)`, so a
runnable Store alias counts). The resolved shell SHALL be classified as
the WSL launcher as pi (since 1.4.0) classifies it: when the spawn env sets
`SystemRoot`, exactly `<SystemRoot>\System32\bash.exe` or
`<SystemRoot>\Sysnative\bash.exe` (case-insensitive, after Windows path
normalization), and never when `SystemRoot` is not drive-absolute; only
when `SystemRoot` is unset, `<drive>:\Windows\System32\bash.exe` or
`<drive>:\Windows\Sysnative\bash.exe`.
A file named `sh.exe`, or a bundled path that does not exist, SHALL NOT
be reported as the shell.

#### Scenario: /api/health reports git source on Windows

- **WHEN** `GET /api/health` is called against a Windows server
- **THEN** the response SHALL include a `gitSource` object with
  `{ setting, source: "host" | "bundled", gitPath, gitVersion,
  shellPath, bashSetting, shellIsWslLauncher }`

#### Scenario: /api/health omits gitSource on non-Windows

- **WHEN** `GET /api/health` is called against a macOS or Linux server
- **THEN** the response SHALL carry no git-source data: the `gitSource`
  field SHALL be absent or `null`

#### Scenario: Bundled bash path is bash.exe

- **WHEN** the source is `"bundled"`, `windowsBashSource` is
  `"bundled"`, no Git for Windows exists under `%ProgramFiles%` /
  `%ProgramFiles(x86)%`, and the bundle contains `usr\bin\bash.exe`
- **THEN** `shellPath` SHALL be the bundle's `usr\bin\bash.exe`

#### Scenario: Git for Windows outranks the bundle

- **WHEN** the source is `"bundled"` AND
  `%ProgramFiles%\Git\bin\bash.exe` exists
- **THEN** `shellPath` SHALL be `%ProgramFiles%\Git\bin\bash.exe`

#### Scenario: Bundle missing bash.exe is not reported as bundled bash

- **WHEN** the source is `"bundled"` AND the bundle has `usr\bin\sh.exe`
  but no `usr\bin\bash.exe`
- **THEN** `shellPath` SHALL NOT point into the bundle
- **AND** when no other `bash.exe` resolves, `shellPath` SHALL be `null`
  and the Doctor bash row SHALL NOT be `ok`

#### Scenario: Doctor warns when pi would pick the WSL launcher unasked

- **WHEN** the resolved shell is classified as the WSL launcher
  (`<SystemRoot>\System32\bash.exe` or `<SystemRoot>\Sysnative\bash.exe`,
  or `<drive>:\Windows\…` when `SystemRoot` is unset) AND
  `windowsBashSource` is not `"host"`
- **THEN** the Doctor bash row SHALL be a `warning` stating that pi
  would run commands through the WSL launcher
- **AND** when the source is `"bundled"` and the bundle lacks
  `usr\bin\bash.exe`, the remedy SHALL be to update or reinstall the
  dashboard app
- **AND** when the source is `"host"`, the remedy SHALL be to install
  Git for Windows (2.47 or newer when it lives outside Program Files) or
  set `windowsGitSource` to `"bundled"`

#### Scenario: Host bash requested but bundled bash used

- **WHEN** `windowsBashSource` is `"host"` AND the resolved shell is
  the bundle's `usr\bin\bash.exe` (no host `bash.exe` found)
- **THEN** the Doctor bash row SHALL be `ok` with a detail stating
  that host bash was requested, none was found, and the bundled bash is
  used

#### Scenario: Explicit host choice of the WSL launcher is not a warning

- **WHEN** the resolved shell is the WSL launcher AND
  `windowsBashSource` is `"host"`
- **THEN** the Doctor bash row SHALL be `ok` with a detail noting that
  an installed WSL distro is required

#### Scenario: Settings UI hidden on non-Windows

- **WHEN** the Settings panel renders on a `darwin` or `linux` server
- **THEN** the "Git & Bash source" select field SHALL NOT appear in the
  DOM

#### Scenario: Settings UI shows live active source on Windows

- **WHEN** the Settings panel renders on a Windows server
- **THEN** the "Currently active" readout SHALL display the active
  source name, the resolved git path and version, and the resolved
  shell path

#### Scenario: WSL-launcher classification follows SystemRoot

- **WHEN** the spawn env has `SystemRoot=D:\WINNT` and the resolved
  shell is `D:\WINNT\System32\bash.exe`
- **THEN** `shellIsWslLauncher` SHALL be `true`
- **AND** with the same `SystemRoot`, a resolved
  `C:\Windows\System32\bash.exe` SHALL report `shellIsWslLauncher: false`
- **AND** with `SystemRoot` unset, `C:\Windows\System32\bash.exe` SHALL
  report `shellIsWslLauncher: true`

#### Scenario: Host Git outside Program Files is found through git on PATH

- **WHEN** no `Git\bin\bash.exe` exists under `%ProgramFiles%` /
  `%ProgramFiles(x86)%` AND the first `git.exe` on the spawn PATH is
  `D:\Tools\Git\cmd\git.exe`, whose `git var GIT_SHELL_PATH` prints
  `D:/Tools/Git/usr/bin/sh.exe` AND `D:\Tools\Git\bin\bash.exe` exists
  AND the PATH entry `<SystemRoot>\System32` (holding `bash.exe`) comes
  before `D:\Tools\Git\cmd`
- **THEN** `shellPath` SHALL be `D:\Tools\Git\bin\bash.exe`
- **AND** `shellIsWslLauncher` SHALL be `false`

#### Scenario: Failing git probe falls through to bash on PATH

- **WHEN** no `Git\bin\bash.exe` exists under `%ProgramFiles%` /
  `%ProgramFiles(x86)%` AND the first `git.exe` on the spawn PATH exits
  non-zero (e.g. Git < 2.47) or times out for `git var GIT_SHELL_PATH`
  AND a `bash.exe` exists on PATH
- **THEN** `shellPath` SHALL be the first existing `bash.exe` on PATH

#### Scenario: Git shell not ending in usr\bin\sh.exe is ignored

- **WHEN** no `Git\bin\bash.exe` exists under `%ProgramFiles%` /
  `%ProgramFiles(x86)%` AND `git var GIT_SHELL_PATH` exits 0 AND either
  (a) prints a path that does not end in `\usr\bin\sh.exe` (e.g.
  `/bin/sh` or `C:\foousr\bin\sh.exe`), or (b) prints
  `<root>\usr\bin\sh.exe` and `<root>\bin\bash.exe` does not exist
- **THEN** the git-on-PATH step SHALL yield no shell and `shellPath`
  SHALL be the first existing `bash.exe` on PATH, or `null` when none

#### Scenario: Bundled git yields no shell through the git-on-PATH step

- **WHEN** the source is `"bundled"` AND `windowsBashSource` is
  `"bundled"` (the bundle's `cmd\git.exe` is the first `git.exe` on the
  spawn PATH and prints the bundle's own `usr\bin\sh.exe`) AND the
  bundle has no `bin\bash.exe` AND no `Git\bin\bash.exe` exists under
  `%ProgramFiles%` / `%ProgramFiles(x86)%`
- **THEN** the git-on-PATH step SHALL yield no shell
- **AND** `shellPath` SHALL be what the `bash.exe`-on-PATH step resolves

#### Scenario: Foreign sh.exe earlier on PATH does not redirect host bash mode

- **WHEN** the source is `"bundled"`, `windowsBashSource` is `"host"`,
  no Git for Windows exists under `%ProgramFiles%` /
  `%ProgramFiles(x86)%`, the bundle's `cmd\git.exe` is the first
  `git.exe` on the spawn PATH and prints the bundle's own
  `usr\bin\sh.exe`, AND a host `D:\msys64\usr\bin` holding `sh.exe`
  precedes the bundle's `usr\bin` on the spawn PATH AND
  `D:\msys64\bin\bash.exe` exists, `D:\msys64\bin` is not on the spawn
  PATH, and the bundle has no `bin\bash.exe`
- **THEN** the git-on-PATH step SHALL yield no shell
- **AND** `shellPath` SHALL be the first existing `bash.exe` on PATH,
  not `D:\msys64\bin\bash.exe`

#### Scenario: Probe timeout is logged and re-probed after 60 s

- **WHEN** the `git var GIT_SHELL_PATH` probe times out after 5 s
- **THEN** the readout SHALL fall through to the next step and log one
  warning naming the probed `git.exe` and the 5 s budget
- **AND** readouts within the next 60 s SHALL return that result without
  probing again
- **AND** the first readout after 60 s SHALL probe again

### Requirement: Bundled shell is resolvable by pi as bash.exe

When the active git source is `"bundled"` and `windowsBashSource` is
`"bundled"` on Windows, the shell pi-coding-agent resolves for its
`bash` tool, user `!` commands and `!cmd` config values SHALL be the
bundled GNU bash, running in bash mode, unless Git for Windows is
installed under `%ProgramFiles%` / `%ProgramFiles(x86)%` (pi prefers
it) or the user set `shellPath` in pi settings. With `windowsBashSource: "bundled"`, pi's git-on-PATH lookup
(`git var GIT_SHELL_PATH`, pi ≥ 1.6.1) SHALL NOT redirect the shell
away from the bundle: the bundled `cmd\git.exe` is the first `git.exe`
on the spawn PATH and prints the bundle's own `usr\bin\sh.exe`, and
the bundle has no `bin\bash.exe`. The dashboard SHALL NOT add or change `shellPath` in any pi
`settings.json`.

#### Scenario: pi resolves bundled bash without host Git

- **WHEN** a pi session is spawned on win32 with bundled git source and
  `windowsBashSource: "bundled"` AND no
  `%ProgramFiles%\Git\bin\bash.exe` / `%ProgramFiles(x86)%\Git\bin\bash.exe`
  exists
- **THEN** pi SHALL resolve the bundle's `usr\bin\bash.exe`
- **AND** a `bash` tool call SHALL succeed instead of failing with
  "No bash shell found"

#### Scenario: Bundled bash wins over the WSL launcher

- **WHEN** `<SystemRoot>\System32\bash.exe` exists AND the session uses
  bundled git source with `windowsBashSource: "bundled"`
- **THEN** pi SHALL resolve the bundle's `usr\bin\bash.exe`, not the
  WSL launcher

#### Scenario: Host bash chosen explicitly

- **WHEN** the session uses bundled git source with
  `windowsBashSource: "host"` AND `<SystemRoot>\System32\bash.exe` is
  on the inherited PATH
- **THEN** pi SHALL resolve the first host `bash.exe` on PATH (here the
  WSL launcher), not the bundle's
- **AND** bundled `git` SHALL still resolve and run, including
  `#!/bin/sh` hooks

#### Scenario: Host bash requested but none present falls back to bundled

- **WHEN** the session uses bundled git source with
  `windowsBashSource: "host"` AND no host `bash.exe` is on the inherited
  PATH AND no Git for Windows exists under `%ProgramFiles%`
- **THEN** pi SHALL resolve the bundle's `usr\bin\bash.exe`

#### Scenario: Bundled bash runs in bash mode

- **WHEN** a command runs through the resolved bundled shell
- **THEN** `$BASH_VERSION` SHALL be non-empty AND the `posix` shell
  option SHALL be `off`

#### Scenario: Dashboard does not write shellPath

- **WHEN** the dashboard spawns or configures pi sessions on win32
- **THEN** no pi `settings.json` SHALL gain or change a `shellPath` key

#### Scenario: pi's git-on-PATH step does not bypass the bundled bash

- **WHEN** a pi ≥ 1.6.1 session is spawned on win32 with bundled git
  source, `windowsBashSource: "bundled"` and no Git for Windows under
  `%ProgramFiles%` / `%ProgramFiles(x86)%`, even with a host Git's
  `usr\bin` (holding `sh.exe`) later on the inherited PATH
- **THEN** pi SHALL resolve the bundle's `usr\bin\bash.exe`
- **AND** the dashboard's reported `shellPath` SHALL equal pi's choice
