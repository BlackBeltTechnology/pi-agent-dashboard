# Bundle agent CLI tools (ripgrep, fd, jq, uv)

## Why

pi's system prompt tells the model to use `rg`, but by its source pi downloads `rg` and `fd` only in interactive mode or when its own grep/find tools run. A headless session on a fresh machine can therefore lack both, and nothing provides `jq` or a way to run Python where they are not installed. The desktop app already ships Node and, on Windows, git; these four tools close the remaining gap.

## What Changes

- Every packaged desktop app ships `rg`, `fd`, `jq` and `uv` (with `uvx`) for its own platform and architecture, plus their licence texts, in one resources folder.
- The build takes them from their upstream GitHub releases at pinned versions, checks each download against a pinned SHA-256, and fails if a tool is missing or does not match.
- `jq` for macOS is built from its pinned source, because the upstream macOS files need macOS 14 and the app supports macOS 13.
- pi sessions started by the desktop app get that folder at the **end** of `PATH`. A copy already on the session's `PATH` always wins. Dashboard terminals stay as they are today.
- The dashboard's own file search uses the bundled `rg` when the machine has no other.
- Agents that have a shell tool get a short system-prompt section naming the tools that are available in their session and the one trap that matters: `rg` and `fd` skip hidden and ignored files by default.
- `uv` ships as a tool only. No Python interpreter is bundled; `uv` may download one the first time an agent runs Python with it.
- No standard command is aliased or replaced.

Not included, after measuring each: `jaq` (no Windows arm64 build, no `--stream`; `jq` chosen instead), `sd`, `bat`, `eza`, `dust`, `git-delta`, `zellij`, `bottom`, `yazi`, `fnm`, `rav1e`.

## Capabilities

### New Capabilities
- `bundled-cli-tools`: which command-line tools the desktop app ships, how the build pins and verifies them, how sessions find them, and what agents are told about them.

### Modified Capabilities
<!-- None. ripgrep-binary-detection keeps its PATH lookup unchanged. -->

## Impact

- **Build:** new download script, pin file and check in `packages/electron/scripts/`; wiring in `bundle-server.mjs`, `build-installer.sh`, `build-windows-zip.sh`, `docker-make.sh`, `forge.config.ts`, `.dockerignore` and `_electron-build.yml`; `yauzl` and `tar` as declared dev dependencies of `packages/electron` (both already in the workspace). Building the macOS app needs the Xcode command line tools and adds about 20 seconds.
- **Runtime:** one internal variable, `PI_DASHBOARD_TOOLS_DIR`, set by `process-manager.ts`; a small `PATH` helper in `packages/shared/src/platform/`; the `PATH` step and the prompt section in `packages/extension/src/`; a fallback in the search route; clean-up at server start in `cli.ts`.
- **Size:** 19-25 MB of downloads per target before installer compression, 15-19 MB of it `uv`. Full update downloads grow by a similar amount.
- **Compatibility:** no protocol, config or stored-data change. npm and Docker installs ship no binaries; only the prompt section applies there.
- **Rollback:** revert the change and release; nothing on the user's disk needs migrating. A Python or cache that `uv` downloaded stays in the user's `uv` folders.
- **Related change:** `bundle-python-runtime` also plans to ship `uv`. This change becomes the owner of the `uv` binary, and that one should reuse it.
- **Docs:** `packages/docs-site/src/content/docs/getting-started/desktop-app.mdx`
- **Docs:** catalog

## Discipline Skills

- `security-hardening`: third-party executables are downloaded at build time and shipped to users.
- `doubt-driven-review`: `uv` ownership and `PATH` order should be challenged before they stand.
- `review-code`: non-trivial change across build, shared and extension code.
