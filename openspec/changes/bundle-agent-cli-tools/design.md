# Design

## Context

See proposal.md for motivation. The facts that shape the approach:

- **Build precedent.** `packages/electron/scripts/download-git-windows.mjs` with `_git-version.json` already does pinned download, SHA-256 check and unpack, and `packages/electron/scripts/bundle-server.mjs:487` checks the result. That block sits after the `--source-only` exit, so `packages/electron/scripts/docker-make.sh:82` never reaches it.
- **Resources path.** The server child runs under plain Node, where `process.resourcesPath` does not exist. `packages/electron/src/lib/launch-source.ts:556` stamps `PI_DASHBOARD_RESOURCES_PATH`, and `electronResourcesPath()` (`packages/shared/src/platform/spawn-runtime.ts:404`) reads either one.
- **PATH seams.** `ToolResolver.buildSpawnEnv` (`packages/shared/src/platform/binary-lookup.ts:260`) feeds the server launch as well as session spawns. Terminals start from the server's own environment, then run a login shell (`packages/server/src/terminal/terminal-manager.ts:332-338`). A tmux pane inherits the long-lived tmux server's environment, so the spawn environment never reaches it (`packages/server/src/spawn-process/process-manager.ts:629`). The default spawn mode is headless (`packages/shared/src/config.ts:1756`).
- **pi's own copies.** pi puts `~/.pi/agent/bin` first on its shell `PATH` and looks there, then on `PATH`, before downloading (pi's `dist/utils/shell.js` `getShellEnv`, `dist/utils/tools-manager.js` `ensureTool`). A bundled `rg` or `fd` on `PATH` therefore also stops the download.
- **Windows arm64.** The server is x64 under emulation, so `npm_config_target_arch` is `x64` there. CI passes the real architecture as `GIT_TARGET_ARCH` on every leg (`.github/workflows/_electron-build.yml:412`).

- **macOS minimum.** The app supports macOS 13.0 (`packages/electron/scripts/macos-floor.mjs`). `checkMinosFloor` there tests for equality with 13, and `producedBinaryVerdict` lets unreadable files pass with a warning; only `extractMinosValues` fits this use.
- **macOS signing.** `packages/electron/scripts/codesign-strict-check.sh` signs a copy ad hoc before checking it, so it proves nothing about the shipped identity of a nested file.

Measured on macOS arm64 against this repository, both sides over the same files: `rg` 0.06 s vs `grep -rn` 0.42 s; `fd` 0.05 s vs `find` 0.25 s.

## Goals / Non-Goals

**Goals:**
- One mechanism for all four tools and six targets; adding a fifth tool is one entry in the pin file.
- A tool that a session can already find keeps being the one that runs. No `PATH` change outside the desktop app's own sessions.

**Non-Goals:**
- A setting to turn the tools off, or to choose bundled over host. Last place on `PATH` already gives the user control.
- Bundled Python, environments or package baselines (`bundle-python-runtime`).
- Tools in dashboard terminals or in WSL sessions.
- Adding the tools to npm installs or changing the Docker image, which already installs `rg`, `fd` and `jq`.
- Updating tools between app releases.

## Decisions

### D1: `jq`, not `jaq`
`jaq` 3.2.0 matched `jq` on 15 of 16 test filters and was 2-3 times faster on a 36 MB file. It has no Windows arm64 build, no `--stream` and no published checksums, and it is about four times larger. Models write `jq` syntax, and agent inputs are rarely that large.

### D2: One pin file and one download script
`packages/electron/scripts/_cli-tools.json` holds, per tool: version, upstream repository, licence URLs at the release tag with their hashes, and per target the asset name and SHA-256. `download-cli-tools.mjs --platform <p> --arch <a>` fetches and verifies, then unpacks into a staging folder beside `resources/tools/` and swaps it in. The staging folder must be on the same volume: on the Windows runners the system temp folder is on another drive, where a rename fails. `.tar.gz` files are read with `tar` and `.zip` files with `yauzl`; only the named executables are taken out. `jq` files for Linux and Windows are bare executables: they are copied, renamed and made executable. Entries or links that point outside the staging folder fail the build.

Starting pins, read from the GitHub release API on 2026-12-24:

| Tool | Version | Licence |
|---|---|---|
| ripgrep | 16.0.0 | Unlicense OR MIT |
| fd | v10.5.2 | Apache-2.0 OR MIT |
| jq | jq-1.8.2 | MIT, plus notices in upstream `COPYING` |
| uv | 0.14.0 | Apache-2.0 OR MIT |

fd must stay at 10.5.1 or later: older versions fail on full-path patterns on Windows. Linux uses the musl builds of `rg`, `fd` and `uv`; `jq` publishes one Linux binary per architecture.

Checked on 2026-12-24 by downloading every file below: all hashes match, every executable has the right architecture, all Linux executables are static, and no binary archive contains a link. The `jq` source archive holds one hard link, under `docs/`, pointing inside the archive. The macOS `rg`, `fd` and `uv` need macOS 11.0 (arm64) or 10.12 (x64). `jq` and `uv` archives carry no licence text, so those come from the release tag.

| Asset | SHA-256 |
|---|---|
| `ripgrep-16.0.0-aarch64-apple-darwin.tar.gz` | `5a145656d5067144001bfce6648767fd3254599aa736f1ffdb7fb907760b8ca1` |
| `ripgrep-16.0.0-x86_64-apple-darwin.tar.gz` | `aa9183b0e0bfac03c5818895ad18b75001c402d230063898abfe5a58cd413caa` |
| `ripgrep-16.0.0-aarch64-unknown-linux-musl.tar.gz` | `374f1886be881e8e8683d7107278f7af1b6017fda75eb97de71f5783f42b0110` |
| `ripgrep-16.0.0-x86_64-unknown-linux-musl.tar.gz` | `54268ab4643c00a290a29b0086066d64b3f56236dd805ec64629a86f9bd29fd0` |
| `ripgrep-16.0.0-aarch64-pc-windows-msvc.zip` | `3302ede09745d33ca2b287bf3c6434c54cb35c3b408a7d3a265939961add5a1a` |
| `ripgrep-16.0.0-x86_64-pc-windows-msvc.zip` | `f418ae83e63046a94a7b5f3a44bf3a169f66e689164856ecee02547131c73931` |
| `fd-v10.5.2-aarch64-apple-darwin.tar.gz` | `81bf98a16d3d7230e4a9123fcede243d71ea31a577113476ed43f1cdf4773162` |
| `fd-v10.5.2-x86_64-apple-darwin.tar.gz` | `0f02e6000a8c896cd254cf4dccc7da1e604e77a32c6783609eed5e4cb07785e3` |
| `fd-v10.5.2-aarch64-unknown-linux-musl.tar.gz` | `63ea52cb31586e6d98efa2f06d73d542f16c7d0c4af0f07b579aaf9714cf907a` |
| `fd-v10.5.2-x86_64-unknown-linux-musl.tar.gz` | `7e2d07fa2b8807642aaec67b7e2972a9fbe4db26fcb340a7372392db42b26694` |
| `fd-v10.5.2-aarch64-pc-windows-msvc.zip` | `0ee570ad513e6e1909642dbd79bf7177cf3457652e912c27726582c0f49df86e` |
| `fd-v10.5.2-x86_64-pc-windows-msvc.zip` | `7edac75ef96b7e9a01ebb251a21ee86ea365a09adcfb865f1ec3346a906153b6` |
| `jq-1.8.2.tar.gz` (source, both macOS targets) | `71b8d6e8f5fe81f6c6d0d110e3892251f6ce76ed095abd315e26e6e1193af3af` |
| `jq-linux-arm64` | `8b85c817833814ddca00a144c33705546355afccf0cf39b188f3cdb48b852309` |
| `jq-linux-amd64` | `b1c22172dd303f3be49e935aa56aa48a8b7a46e0bc838b4997d3bb451495870f` |
| `jq-windows-arm64.exe` | `083b5377392bc57cf27052b6d20a2d927770683bca844632901ff38b4b7b0ac7` |
| `jq-windows-amd64.exe` | `a6fc67fedaf9128a3309a1e2ebb8b986aeccf70122ee46d2cb4849e423f0c627` |
| `uv-aarch64-apple-darwin.tar.gz` | `9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1` |
| `uv-x86_64-apple-darwin.tar.gz` | `07fdb9ee2c47f75a690aa112499a47795d16f4d4c6003e1fb039d129a7f75f45` |
| `uv-aarch64-unknown-linux-musl.tar.gz` | `b2e6fd5c9810c7a510850c23d53b673c46c38cbdf88c20c20a4e2f2fcc6c699c` |
| `uv-x86_64-unknown-linux-musl.tar.gz` | `faea6f7a44be208b108a0356a889cad02491e558920276c8622cf8c9d2caca08` |
| `uv-aarch64-pc-windows-msvc.zip` | `8499027486706f43a068b484e8ff22cc2eafe84d9207da46de848832544ff404` |
| `uv-x86_64-pc-windows-msvc.zip` | `4599e5fcab7f4eb1c1524c2ead0a95f825971b5d32015cdc22477193b4b7e27f` |

Alternatives: npm packages that carry the binaries add another publisher to trust and do not cover all four tools; downloading on the user's machine fails offline, which is the case this change fixes.

### D3: Build `jq` from source for macOS
The upstream macOS files of `jq` 1.8.0 to 1.8.2 all declare macOS 14.0. The last ones that declare 13.0 are 1.7.1, from 2023, which lack the security fixes released in 1.8.2.

The macOS build therefore unpacks the pinned 1.8.2 source release without its `docs/` folder and compiles it with `MACOSX_DEPLOYMENT_TARGET=13.0`, the built-in regex library and static linking. Tried on an arm64 Mac: 16-20 seconds per architecture, both results declare 13.0 and link only `libSystem`, and `jq`'s own test suite passes on arm64. The build fails with a clear message when no C compiler is present.

Alternatives: raising the app's minimum to macOS 14 drops users for one tool; leaving `jq` out on macOS 13 means two behaviours to explain; `jaq` on macOS only would give agents different commands per platform.

### D4: Layout keeps licences off `PATH`
`resources/tools/bin/` holds the five executables, `resources/tools/licenses/` the texts, and `resources/tools/manifest.json` the platform, architecture, versions, download hashes and the SHA-256 of each executable as unpacked or built. Only `bin/` goes on `PATH`. The script skips the work only when the manifest matches the pins and every executable and licence text still has its recorded hash, so a damaged or replaced file is never packaged. That is about a dozen files, well inside the 5% margin of the file-count budget.

### D5: Architecture comes from the installer target
The script takes `--arch`, else `GIT_TARGET_ARCH`, `npm_config_target_arch`, `TARGET_ARCH`, then the build machine's own, in the same order as the git script. CI passes `GIT_TARGET_ARCH` on every leg; without it, `npm_config_target_arch` would put x64 tools in the Windows arm64 app. `build-installer.sh`, `build-windows-zip.sh` and `docker-make.sh` pass `--arch` themselves.

The check reads the architecture from each executable's own header, because on cross-built targets nothing can be run to prove it.

`bundle-server.mjs` runs the script in full mode. `build-installer.sh` runs it outside both the bundle freshness check and the block that skips Windows for the Node download, so a fresh server bundle cannot hide missing tools. `docker-make.sh` runs it for its own target.

`forge.config.ts` includes `resources/tools` only when it exists, like the other optional folders, so a developer can still package without it. The check therefore runs again on the packaged app, in CI and in the local installer scripts, where a missing folder fails. In CI it is skipped for source-only bundles, like the other bundle checks. The packaged check does not compare the recorded executable hashes, because macOS signing rewrites the files. The local script passes the exact app path, since `out/` can hold both architectures. `.dockerignore` excludes the folder, otherwise a local macOS build would be copied into the Docker image.

On signed macOS builds the packaged check also verifies each executable on its own and compares its team identifier with the app's.

### D6: The session's own extension adds the folder, last on `PATH` (durable)
The server tells each session where the tools are through one variable, `PI_DASHBOARD_TOOLS_DIR`. The bridge extension, which runs inside the session, appends that folder to `process.env.PATH` when it loads. pi builds its shell environment from `process.env` for every command (`dist/core/tools/bash.js:77`), so every command sees it. Loading comes before pi's interactive mode looks for `rg` and `fd`, so pi finds the bundled ones and downloads nothing.

- **Setting the variable.** `buildSpawnEnv` in `process-manager.ts` sets it when `<resources>/tools/bin` exists, using `electronResourcesPath()`, and deletes any inherited value otherwise. For tmux it travels only in the per-window `-e` list, as its own parameter and always present, with an empty value cancelling a stale one. It is left out of the environment given to the `tmux` command itself: a tmux server started that way would hand it to panes the user opens later by hand. For the same reason the command that creates the tmux session also unsets the variable in that session's environment afterwards: `new-session -e` stores it there, `new-window -e` does not (found during implementation, checked with tmux 3.6a). WSL panes always get the empty value.
- **Appending.** A small pure helper in `packages/shared/src/platform/` removes any existing entry for the folder and appends it, comparing entries on Windows without regard to case, slash direction or a trailing separator, and using whichever of `Path` or `PATH` is in effect. It does nothing when the variable is empty or the folder does not exist, which also covers an AppImage that has closed. Any error leaves `PATH` as it was.
- **Not leaking.** A session can start a new dashboard server, through the bridge or by running `pi-dashboard`. Every server therefore removes the inherited folder from its `PATH` and then the variable, once, at start-up in `packages/server/src/cli.ts`, before it spawns anything. That covers the launcher, the foreground command and restarts in one place and leaves the launcher's environment contract (`server-launch`) unchanged.
- **The server's own search.** The search route uses `detectRipgrep()` first and the bundled `rg` second, so the server's `PATH` stays unchanged.

Bundled git goes first on Windows because pi needs a known shell. These tools have no such need: a user's newer `rg` or a project's `uv` should win.

Alternative, rejected in review: appending in `ToolResolver.buildSpawnEnv`. It reaches the server too, and from there terminals and WSL; it misses panes of an older tmux server; and fixing that with `PATH="$PATH":...` in the pane command breaks in shells such as nushell and adds the folder twice.

### D7: Prompt section computed once per session
At `session_start`, after D6, the extension looks the tools up where pi's shell would: the `bin` folder of pi's agent directory (`resolvePiAgentDir`, `packages/shared/src/dashboard-paths.ts:61`, which expands `~`), then `PATH`. By then any download pi does itself has finished. A tool counts when it exists, is not a folder and can be executed, or on Windows has an executable extension. Whether the session has a shell tool (`bash` or `powershell`) is read on each turn from what pi passes to `before_agent_start`: `selectedTools` without `hiddenTools`.

It writes the text into its own structured section, `cli_tools`, using the same mechanism as `dashboard_session` (`packages/extension/src/dashboard-context-injector.ts`). A fixed text keeps the provider's prompt cache valid; reloading extensions looks the tools up again. It applies to every install type where the dashboard extension is active, because the hidden-file trap exists wherever `rg` does.

Each sentence appears only when its tool is present. Proposed text with all four:

> Command-line tools available in the shell: rg, fd, jq, uv. rg and fd skip hidden and gitignored files; for a complete search use `rg --hidden --no-ignore` or `fd -HI`. Run Python with extra packages via `uv run --with <pkg> script.py`; the first use may download Python.

### D8: This change owns the `uv` binary
`bundle-python-runtime` planned `resources/uv/`. Two copies would cost about 15 MB compressed. It keeps its interpreter, environment and settings work, and takes `uv` from `resources/tools/bin/`. When its environment is active it comes first on `PATH`, so `python` resolves there while `uv` still resolves here.

## Risks / Trade-offs

- [A compromised upstream release] → Hashes are recorded in the repository and checked before unpacking; a version bump is a reviewed change.
- [Every update download grows by about 18-25 MB, mostly `uv`] → Accepted for this request; `uv` can be dropped by deleting its pin entry.
- [`uv` downloads Python at run time, about 71 MB in our test] → The prompt section says so. An agent with bash could already download and run software, so this grants no new power.
- [A model trusts an incomplete `rg` or `fd` result] → The prompt section states the flags.
- [An old user copy wins over the bundled one] → Intended; same behaviour as today.
- [A tool raises its minimum macOS version in a later release] → The build compares every tool with the app's full minimum version and fails when it cannot read one.
- [A user copy in a folder that desktop-launched sessions do not see, such as `~/.cargo/bin`, is passed over for the bundled one] → Accepted. Those sessions cannot find that copy today either; now they find a working tool instead of none.
- [Sessions can outlive the app, and an AppImage's folder disappears when it closes] → Accepted. The commands then report "not found", as they do today.
- [Sessions of other agents (ACP) and pi sessions with the dashboard extension turned off do not get the tools] → Accepted. ACP agents run without the extension and with an allowlisted environment; adding them is separate work.
- [In-process subagents get the tools but not the prompt section] → Accepted; the parent's task text can name them.
- [A Windows Terminal that is already open may not pass the variable to a new tab] → It did pass it on a Windows CI runner (task 6.6). If another setup does not, those sessions simply lack the tools.
- [pi pins fd 10.3.0 on macOS x64 and we do not know why] → 10.5.2 has the right architecture and minimum version there. The Intel CI leg must run it before release (task 6.2).
- [Only the macOS arm64 executables have been run] → The version check runs on every CI leg that can execute its target. Windows arm64 is packaged on an x64 machine, so a separate job runs those tools on an arm64 runner whenever that target is selected (task 2.6).

## Migration Plan

Nothing to migrate: no config, protocol or stored data changes. Rollback is a revert and a release. After rollback the folder is gone, the `PATH` entry is not added, and pi downloads `rg` and `fd` again as it does today.
