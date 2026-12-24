# Test Plan — bundle-agent-cli-tools

Stage: design   Generated: 2026-12-24

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|---|---|---|---|---|---|---|
| E1 | Desktop app ships the agent CLI tools | decision table | L1 | automated | the pin file; 4 tools × 6 platform and architecture pairs | read every entry | 24 entries, each with a 64-character hash; both macOS `jq` entries point to the source archive |
| E2 | Tool downloads are pinned and verified | equivalence partitioning | L1 | automated | one `.tar.gz`, one `.zip` and one bare file on a local test server, correct hashes | run the download | `bin/` holds exactly the named executables, mode 755 on POSIX; `manifest.json` records a hash for each |
| E3 | Tool downloads are pinned and verified | state transition | L1 | automated | finished tools folder, unchanged pins | run the download again | 0 requests reach the test server; files keep their modification time |
| E4 | Tool downloads are pinned and verified | state transition | L1 | automated | finished tools folder; one pin's version and hash changed | run the download again | old executable replaced; manifest shows the new version |
| E5 | Tool downloads are pinned and verified | state transition | L1 | automated | finished tools folder with 1 byte changed in `rg`; separately, one licence text deleted | run the download again | file restored; its hash equals the recorded one |
| E6 | Desktop app ships the agent CLI tools | decision table | L1 | automated | small Mach-O, ELF and PE header files for x64 and arm64; target `win32-arm64` | check each header against the target | only the PE arm64 file passes; each other failure names the tool and the architecture found |
| E7 | Bundled tools are signed on macOS | boundary value analysis | L1 | automated | minimum versions 10.12, 13.0, 13.1, 14.0 and no value | compare with app minimum 13.0 | 10.12 and 13.0 pass; 13.1, 14.0 and no value fail and name the tool |
| E8 | Incomplete tool bundles fail the build | equivalence partitioning | L1 | automated | tools folder without `uvx` and without the fd licence | run the check | exit code not 0; both missing paths are listed |
| E9 | Incomplete tool bundles fail the build | decision table | L1 | automated | tool stub reporting (a) the pinned version, (b) another version, (c) target that cannot run here | run the check | (a) passes; (b) fails and names the tool; (c) prints `skipped` and still fails when a file is missing |
| E10 | Bundled tools carry their licences | equivalence partitioning | L1 | automated | finished tools folder; one licence text emptied | run the check | fails and names the licence; with all four present the list shows version and repository for each |
| E11 | Desktop app ships the agent CLI tools | decision table | L1 | automated | `GIT_TARGET_ARCH=arm64`, `npm_config_target_arch=x64`, and each alone, and neither | resolve the tools architecture | arm64, then arm64, x64, and the build machine's own |
| E12 | Desktop app ships the agent CLI tools | decision table | L1 | automated | `docker-make.sh`, `build-installer.sh` and `build-windows-zip.sh` texts | read the tool download and check calls | each passes an explicit platform and architecture; the call in `build-installer.sh` is outside the freshness and non-Windows blocks |
| E13 | Desktop app ships the agent CLI tools | equivalence partitioning | electron | automated | all six matrix targets | on-demand Electron build | the packaged-app check exits 0 on every leg and the file-count budget still passes |
| E14 | Desktop app ships the agent CLI tools | decision table | electron | automated | legs `win32-arm64`, then `linux-x64` | on-demand Electron build | the arm64 runner job reports 5 versions and no `skipped`; it does not start for `linux-x64` |
| E15 | Sessions find the bundled tools | equivalence partitioning | L1 | automated | `PATH` with the folder absent, first, twice, and last | append the folder | one entry, in last position; other entries keep their order |
| E16 | Sessions find the bundled tools | decision table | L1 | automated | Windows `PATH` holding the folder in other case, with `/`, and with a trailing `\`; key spelled `Path` | append, then remove | one entry after append, none after remove; only one path key exists |
| E17 | Sessions find the bundled tools | decision table | L1 | automated | folder value empty, missing on disk, and a lookup that throws | append the folder | `PATH` is unchanged and nothing is thrown |
| E18 | Sessions find the bundled tools | decision table | L1 | automated | resources path with tools, without tools, and unset with an inherited `PI_DASHBOARD_TOOLS_DIR`; headless, wt, tmux, wsl-tmux | build the session environment | set only for headless and wt with tools present; absent in every other case; `PATH` identical to today |
| E19 | Sessions find the bundled tools | decision table | L1 | automated | tmux with a folder, tmux without, WSL | build the tmux command | `-e PI_DASHBOARD_TOOLS_DIR=<folder>`, then an empty value, then an empty value; pane command text unchanged |
| E20 | Sessions find the bundled tools | state transition | L1 | automated | temporary folder holding a stub `rg`; `PATH` without `rg`, then with another `rg` earlier | load the extension, then resolve `rg` | the stub is found; with an earlier copy, the earlier copy is found |
| E21 | Sessions find the bundled tools | state transition | L1 | automated | server environment holding the variable and the folder on `PATH` | start in foreground mode and in launched mode | both are gone from `process.env` before the first child process starts |
| E22 | Sessions find the bundled tools | equivalence partitioning | L1 | automated | desktop app server with tools present | open a terminal | shell environment has neither the folder nor the variable |
| E23 | Sessions find the bundled tools | equivalence partitioning | L1 | automated | desktop app server with tools present; an ACP agent | build the agent's environment | `PATH` equals the server's; no `PI_DASHBOARD_TOOLS_DIR` |
| E24 | File search uses the bundled ripgrep | decision table | L1 | automated | host `rg` present or absent × bundled `rg` present or absent | `GET /api/grep` | host copy, host copy, bundled copy, built-in scan |
| E25 | uv is shipped without Python | equivalence partitioning | L1 | automated | server environment with `UV_CACHE_DIR=/x` and no other `UV_*` | build the session environment | `UV_CACHE_DIR=/x` and no other `UV_*` name |
| E26 | Agents are told which tools they have | decision table | L1 | automated | all four tools; without `uv`; without `rg` and `fd`; none | build the section | names exactly the tools present; the hidden-file sentence only with `rg` or `fd`; Python sentence only with `uv`; no section for none |
| E27 | Agents are told which tools they have | boundary value analysis | L1 | automated | all four tools | build the section | length is at most 600 characters; holds `--hidden --no-ignore`, `-HI` and `download Python` |
| E28 | Agents are told which tools they have | decision table | L1 | automated | `selectedTools` with `bash`, with `powershell`, with neither, and with `bash` also in `hiddenTools` | `before_agent_start` | section present, present, absent, absent |
| E29 | Agents are told which tools they have | state transition | L1 | automated | session with all tools; `rg` deleted after the first turn | second `before_agent_start` | text is byte-identical to the first turn |
| E30 | Sessions find the bundled tools | state transition | L2 | automated | packaged app on Linux; no `rg`, `fd`, `jq`, `uv` on the machine; tmux server started before the app | start one headless and one tmux session, run each tool with `--version` | 5 pinned versions in both; the tmux session keeps every earlier `PATH` entry |
| E31 | Sessions find the bundled tools | state transition | L2 | automated | tmux server started by the packaged app | open a pane by hand and print its environment | no `PI_DASHBOARD_TOOLS_DIR` and no tools folder on `PATH` |
| E32 | Sessions find the bundled tools | equivalence partitioning | L2 | automated | packaged app on Windows; fake `jq` earlier on `PATH`; Windows Terminal closed, then already open | start a session, run `jq`, `rg`, `fd`, `uv` | the fake `jq` runs; the others report the pinned versions; record whether the already open terminal case passes |
| E33 | Standard commands keep their meaning | equivalence partitioning | L2 | automated | packaged app session | `command -v grep find sed python3 pip3` | same paths as in a shell outside the app; none inside the tools folder |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|---|---|---|---|---|---|---|
| X1 | Tool downloads are pinned and verified | fault injection | L1 | automated | served archive differs from its pinned hash | run the download | exit code not 0; message holds tool name, expected and actual hash; nothing unpacked; an earlier tools folder is untouched |
| X2 | Tool downloads are pinned and verified | fault injection | L1 | automated | pin file without a hash for `fd` on `linux-arm64` | run for `linux-arm64` | exit code not 0; message holds `fd` and `linux-arm64`; 0 requests sent |
| X3 | Tool downloads are pinned and verified | fault injection | L1 | automated | archives with (a) entry `../evil`, (b) link to `/etc/passwd`, (c) link that stays inside | unpack each | (a) and (b) exit not 0 and write nothing outside staging; (c) succeeds |
| X4 | Tool downloads are pinned and verified | fault injection (delay and abort) | L1 | automated | test server that (a) sends no data, (b) closes half-way | run the download with the idle limit set to 200 ms | both exit not 0 naming the URL; no partial tools folder is left |
| X5 | Bundled tools are signed on macOS | fault injection | L1 | automated | macOS target, no C compiler on `PATH` | run the download | exit code not 0; message names the Xcode command line tools |
| X6 | Bundled tools are signed on macOS | fault injection | L1 | automated | stubbed `codesign` output with team `AAAA` for the app and `BBBB` for `uv` | run the check with `--app` | fails and names `uv`; equal teams pass |
| X7 | Agents are told which tools they have | fault injection | L1 | automated | tool lookup throws | `session_start`, then `before_agent_start` | no section, no error passed to pi, session section still present |
| X8 | uv is shipped without Python | fault injection (no network) | L2 | automated | no Python, empty `uv` cache, network blocked | agent runs `uv run python -c "print(1)"`, then `echo ok` | first exits not 0 with `uv`'s message; second prints `ok` |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|---|---|---|---|---|---|---|
| M1 | Bundled tools are signed on macOS | platform check | — | manual-only | signed and notarised macOS release on macOS 13 | start a session, run all 5 tools, then `uv run python -c "print(1)"` | [judgment: needs macOS 13 hardware or a VM and the signing identity] no Gatekeeper prompt; all run |

## Coverage summary

- Requirements covered: 10/10
- Scenarios by class: edge 33 · perf 0 · frontend 0 · error 8 · manual 1
- Scenarios by level: L1 34 · L2 5 · L3 0 · electron 2
- Scenarios by disposition: automated 41 · manual-only 1
- No performance rows: the spec sets no time or memory limit. No browser rows: nothing on screen changes.

## New infra needed

- A Windows arm64 runner job in `_electron-build.yml` (task 2.6).
