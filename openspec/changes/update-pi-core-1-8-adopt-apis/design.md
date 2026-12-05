# Design

## Context

The repo pins pi `1.7.0`. pi 1.8.0 (2026-12-03) was verified against packed tarballs (`npm pack @earendil-works/{pi-coding-agent,pi-ai,pi-agent-core,pi-tui,pi-mcp}@{1.7.0,1.8.0}`), diffing `package.json` dependencies/exports, `dist/*.js` of every file the repo replicates, `dist/*.d.ts`, `docs/*.md`, pi-ai's bundled catalogs and the new `schemas/mcp.schema.json`.

Findings that drive this design:

- `docs/settings.md`, `system-prompt.js`, the trust replicas, `config.js`, `settings-manager.js` and `client-identity.js` are byte-identical → no settings-editor, trust or claude-compat canary work.
- pi-mcp `validateMcpServerConfig` (`pi-mcp/dist/config.js`) checks, in order: server name → object → base fields (`enabled`, `protocol` (new), `description`, `timeout`) → `type: "sse"` → HTTP (`url`, `headers`, `validateOAuth`) or stdio (`args`, `env`, `cwd`). pi-coding-agent's wrapper (`dist/core/mcp-servers.js:122-133`) then checks exposures, then HTTP `auth`. pi-mcp's `validateOAuth` is byte-identical between 1.7.0 and 1.8.0 and includes `clientRegistration` rules the dashboard mirror never had.
- The dashboard mirror `validatePiEntry` (`packages/mcp-core/src/pi-rules.ts:130-175`) checks exposures first, then base fields; its `validateOAuth` (`pi-rules.ts:96-128`) lacks `clientRegistration`.
- pi publishes `schemas/mcp.schema.json` (in `files`, not in `exports`). `mcpServers.patternProperties["^[A-Za-z0-9_-]+$"].anyOf` has three branches: stdio (has `command`), HTTP (has `url`), and an override-only object (`enabled`, `exposure`, `toolExposure`). `protocol` is declared as `anyOf` of `const` values, not `enum`. The stdio ∪ HTTP key set equals the dashboard `ServerEntry` keys plus `protocol`.
- `utils/shell.js` only changes how the command is passed (`commandTransport: "env"`, `PI_BASH_COMMAND`); the Electron gate already handles it (`packages/electron/scripts/assert-bundled-bash-resolvable.mjs:125-127,212`).
- `model-resolver.js` is unchanged apart from the `opencode` default; its glob branch (`:265-269`) calls minimatch without a catch. Exact references are tried before globbing (`:250-264`), which the replica `matchesPattern` (`packages/shared/src/enabled-models-match.ts:37-42`) does not do — a pre-existing difference this change does not touch.
- Engines (`>=22.19.0`) and the `exports` maps of pi-coding-agent, pi-ai, pi-agent-core and pi-tui are unchanged.

## Goals / Non-Goals

**Goals:** pins and floor at 1.8.0 on every governed surface; the MCP mirror classifies file entries exactly as pi 1.8.0 does, with pi's first message (writes keep the stricter save policy: one transport, schema-validated fields); the path gate keeps a resumed session's own transcript readable; a test catches the next MCP schema drift; the `enabledModels` replica runs on minimatch with the GHSA fixes and cannot throw.

**Non-Goals:** `pi.appendUsage()` adoption for subagents or nano-banana (follow-up, double-count analysis needed); writing `$schema` into `mcp.json`; a lint hint for Windows `command` strings with embedded arguments; importing pi-mcp's validator instead of mirroring it; the exact-reference and fuzzy non-glob lookups pi does before globbing, which `matchesPattern` does not (pre-existing); the `resolvePiAgentDir` trim/`file://` differences (pre-existing; `config.js` is unchanged); validation on `setEnabled` and adapter-leftover writes (pre-existing); any change to `resolvePiShell` (owned by `sync-pi-shell-git-on-path` for the lookup step).

## Decisions

### D1 — Pins move atomically, fixtures first
Same mechanics as `update-pi-core-1-7-adopt-apis` D1: the pin-encoding fixtures (`scripts/__tests__/verify-release-deps-pi-coherence.test.mjs`, `packages/server/src/__tests__/pi-version-skew.test.ts`, `pi-version-update-handling.test.ts` X3, `packages/shared/src/__tests__/bundled-node-meets-pi-floor.test.ts`) move to `1.8.0` first and go red; then every surface moves in one commit. `pnpm-workspace.yaml` `overrides` keeps exactly its three governed packages (`pi-coding-agent`, `pi-ai`, `pi-tui`, `:63-65`; `scripts/verify-release-deps.mjs` `GOVERNED_PI_PACKAGES`); only `minimumReleaseAgeExclude` lists the eight earendil packages, moved from `1.7.0` to `1.8.0` (the existing convention: exact versions, never a pattern). The third-party bumps are `cross-spawn@7.1.2` (published 2026-11-29) and `minimatch@11.0.9` (2026-11-16). If pnpm's release-age guard still refuses one at implementation time, the implementer excludes it by exact `name@version` with a one-line reason; `pnpm install --frozen-lockfile` is the pass criterion. The `pi-core-version-check` and `provider-auth-server` deltas are the current main text with `1.7.0` → `1.8.0` (scripted, every scenario kept).

### D2 — Re-port the MCP mirror from pi 1.8.0, schema-driven editor
Schema (`packages/mcp-core/schema/mcp-config.schema.json`):
- `$defs.ServerEntry.properties.protocol`: `{ "type": "string", "enum": ["auto", "2026-07-28"], "description": "MCP protocol revision to use (pi default: auto)." }` (pi-mcp `config-schema.js` wording). No `default` keyword: the dashboard schema declares none for `timeout` or `enabled` either; the editor's unset `(inherit)` option means pi's default.
- `$defs.OAuthConfig` gains `clientRegistration`: `{ "type": "string", "enum": ["auto", "dcr", "cimd"] }`.

`validatePiEntry` (`packages/mcp-core/src/pi-rules.ts`) follows pi's order: name → object → `enabled` → `protocol` → `description` → `timeout` → `sse` → HTTP (`url`, `headers`, `validateOAuth`) / stdio (`args`, `env`, `cwd`) → exposures/`toolExposure` → HTTP `auth`. `validateOAuth` adds pi-mcp's `clientRegistration` block verbatim in position (after `clientName`, before `authServerMetadataUrl`): not `auto`/`dcr`/`cimd` → `oauth.clientRegistration must be "auto", "dcr", or "cimd"`; `cimd` with `clientId` or `clientName` → the combine error; `cimd` with a `callbackUrl` that is `[::1]` or whose path is not `/callback` → `oauth.clientRegistration "cimd" requires oauth.callbackUrl on localhost or 127.0.0.1 with path /callback` (pi-coding-agent passes `isClientMetadataDocumentCallback`, so the "not supported" branch never fires under pi). Messages are copied byte-for-byte. The header comment names pi 1.8.0.

Editor: `protocol` is not in the hard-coded `TRANSPORT_FIELDS` lists (`packages/mcp-client-plugin/src/client/schema.ts:190-199`), so `visibleUnderTransport` shows it on both tabs; `clientRegistration` renders inside the `oauth` object. Both are `enum`, which `fieldFor` turns into a select. No client code change is expected; a test proves it.

`ProjectOverride` is unchanged: pi's `OVERRIDE_KEYS` are unchanged.

Alternatives rejected: vendor pi's `mcp.schema.json` (it lacks the UI markers `x-secret`, `x-transport`, `x-global-only` and the `ProjectOverride` def); import `validateMcpServerConfig` from `@earendil-works/pi-mcp` (transitive-only dependency, `pi-rules.ts` ships in the browser client, and pi-coding-agent's own checks are not exported).

### D3 — Parity test against the installed pi schema
New `packages/server/src/__tests__/pi-mcp-schema-parity.test.ts`, beside `pi-settings-schema-parity.test.ts`: the server declares the pi dependency, while `packages/mcp-core` declares none and would only find pi by hoisting (adding one would put mcp-core into the governed pin set). It reads the dashboard schema from `packages/mcp-core/schema/mcp-config.schema.json` by repository path and walks up from the test dir to the first `node_modules/@earendil-works/pi-coding-agent/schemas/mcp.schema.json`, as `packages/server/src/__tests__/pi-settings-schema-parity.test.ts:45-48` does for `docs/settings.md`. A missing file fails the test ("pi ≥ 1.8.0 required"): the pin guarantees it. It resolves `$ref`s into pi's `$defs` and asserts:
1. stdio-branch keys ∪ HTTP-branch keys (branches identified by `properties.command` / `properties.url`) == `$defs.ServerEntry.properties` keys;
2. override-branch keys (the branch with neither) == `$defs.ProjectOverride.properties` keys;
3. pi's `$defs.McpOAuth` keys == the dashboard `$defs.OAuthConfig` keys;
4. the `const` values under pi's `protocol` `anyOf` == the dashboard `protocol` `enum`, and pi's `clientRegistration` values == the dashboard enum (read either `enum` or `anyOf`/`const`).
Each failure names the differing keys or values.

### D4 — minimatch security bump; the replica never throws
`packages/shared/package.json` and `packages/extension/package.json` `minimatch` → `^11.0.9`. minimatch 11.0.9 throws on a pattern it rejects (`pattern is too long`, observed for `{a,…,j}` ×6 followed by `*`; brace expansion past 100,000 alternatives per pi CHANGELOG 1.8.0). pi tries an exact reference first and globs only a pattern containing `*`, `?` or `[` (`model-resolver.js:250-269`); for such a pattern the throw is uncaught, so pi fails with an error. `matchesPattern` wraps both minimatch calls in one `try` and returns `false` on a throw, because its callers (bridge model filtering, the settings scope editor) must not crash on user input. This is a deliberate, documented difference: pi errors, the dashboard shows the model out of scope.

### D5 — Breaking changes: path-gate fix, one catalog test
- `SessionManager.open` directory: the scanner's behaviour is unchanged (it reads per-cwd subfolders of one root); only where pi writes changes. The path gate (`packages/extension/src/path-gate/roots.ts:135-147`) gets two fixes: the own-session read carve-out covers both `getSessionDir()` and the folder of `getSessionFile()` (the bridge already captures both, `lifecycle.ts:352-353`), and the static-roots cache key adds whether the session directory exists, so the roots are rebuilt with the real path once pi creates it. The read-write root stays the reported directory.
- OpenRouter catalog: nano-banana never reads `api` (`pi-backend.ts:179-190`), so a stub test with different `api` values could not fail. The one real risk is the defaults disappearing from the catalog: a nano-banana test reads the installed pi-ai `dist/providers/data/openrouter.json` and asserts `DEFAULT_PI_MODEL` and `FLASH_PI_MODEL` (`pi-backend.ts:20-21`) are OpenRouter image models in it.

## Risks / Trade-offs

- [Raising the floor drops pi 1.7.x for publishable peers] → same lockstep policy as every bump; below-floor sessions are flagged, not blocked.
- [Session on pi 1.7.x with `protocol` set] → ignored by 1.7 (`validateBaseFields` ignores unknown keys); flagged below floor.
- [The parity test reads pi's schema layout] → a future layout change fails loudly, which is the desired signal.
- [Reordering `validatePiEntry` changes which message an entry with several errors shows] → intended: it now shows pi's first message.
- [Removed OpenRouter image ids] → a user who named one gets nano-banana's "unknown image model" error listing the known ids.

Rollback: revert the commit. No file written by the dashboard becomes unreadable by pi 1.7 (`protocol` and `clientRegistration` are ignored or already understood by 1.7).
