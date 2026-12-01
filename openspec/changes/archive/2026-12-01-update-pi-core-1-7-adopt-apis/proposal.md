## Why

pi 1.7.0 is the latest release (2026-11-27). The repo pins, type-checks and tests against `1.6.0` (`pnpm-workspace.yaml:63-65`, `packages/server/package.json:19-20,81`, `docker/Dockerfile:116`), and the lockstep policy (`pi-core-version-check`) moves the floor with the pin. Releases 1.6.1 and 1.7.0 change two things the dashboard mirrors (verified against the packed 1.6.0 and 1.7.0 releases, `docs/settings.md` and `dist/core/settings-manager.js`):

- **`showCacheMissNotices` is replaced by four `notices.*` keys (1.6.1, breaking).** pi documents `notices.cacheMisses`, `notices.cacheWarming`, `notices.compactionCosts`, `notices.reasoningDrops` (all `false`) and removes `getShowCacheMissNotices()`/`setShowCacheMissNotices()`. On load pi migrates a boolean `showCacheMissNotices` into the four keys and deletes it, and **keys already set in `notices` win** (`settings-manager.js:292-304`). The dashboard's "Cache notices" toggle (`packages/shared/src/pi-settings-schema.ts:112`) still writes `showCacheMissNotices`: once `notices.*` exists, flipping it changes nothing. This already misbehaves for users on pi 1.6.1.
- **`enableInstallTelemetry` is removed (1.7.0, breaking).** pi no longer reports installs (`/api/report-install`), and it drops the setting and `PI_TELEMETRY`.
  - Until 1.6.x the same key also gated provider attribution headers (`dist/core/client-identity.js`: `attribution: isInstallTelemetryEnabled(…) ? PI_ATTRIBUTION : null`). In 1.7.0 `attribution` is always `PI_ATTRIBUTION`, and only an extension's `before_provider_headers` returning `null` removes a header.
  - The dashboard's "Install telemetry" toggle (`pi-settings-schema.ts:227`) says it controls "selected provider attribution headers". It now writes a key pi ignores. Users who turned it off will send attribution headers after upgrading, without being told.

`pi-settings-schema-parity.test.ts` reads the installed pi's docs and names both stale keys, so it fails once the pin moves.

## What Changes

### Pin bump + floor (atomic)
- Pin `@earendil-works/pi-coding-agent`, `pi-ai` and `pi-tui` to `1.7.0` on every governed surface:
  - the server dependency (`^1.7.0`) and `piCompatibility.minimum`/`recommended` (`1.7.0`);
  - the root `package.json` peers (`>=1.7.0`) and the pi-ai devDependency (`^1.7.0`);
  - every `packages/*/package.json` pi peer (`>=1.7.0`, still optional) and pi devDependency (`^1.7.0`); the `rg '1\.6\.0'` sweep over `package.json` files is the list (extension, nano-banana, context-budget, video-production, untrusted-content-guard, deck3d, mockup-loop, image-fit-extension, path-containment-guard, video-transcription, sim-extension, kb-extension);
  - `docker/Dockerfile:116`, plus the two `npm i -g …@1.6.0` steps in `.github/workflows/ci-e2e-browser.yml:589,648` that `e2e-browser-workflow-contract.test.ts` (E3) requires to equal the Dockerfile pin;
  - `scripts/verify-release-deps.mjs` `minVersion` and its rationale string (and its `.AGENTS.md` sidecar);
  - the `pnpm-workspace.yaml` `overrides` and the `minimumReleaseAgeExclude` entries (`pi-agent-core`, `pi-ai`, `pi-coding-agent`, `pi-tui`, `pi-codemode`, `pi-mcp`, `pi-telemetry`, `pi-schema`), derived from the lockfile after `pnpm install`.
- Pin-encoding fixtures move first (TDD): `verify-release-deps-pi-coherence.test.mjs`, `pi-version-skew.test.ts`, `pi-version-update-handling.test.ts` (X3) and `bundled-node-meets-pi-floor.test.ts` (new `1.7.0` row; pi 1.7.0 keeps Node `>=22.19.0`). The floor smoke test moves: `tests/e2e/pi-1-6-floor-smoke.spec.ts` → `pi-1-7-floor-smoke.spec.ts` (`FLOOR = "1.7.0"`, its `.AGENTS.md` sidecar, the `tests/e2e/AGENTS.md` row) and `qa/tests/01-install.sh` `PI_FLOOR="1.7.0"` (plus `qa/tests/AGENTS.md`).
- **BREAKING (publishable peers):** every `@earendil-works` pi peer becomes `>=1.7.0` (optional, no upper bound); pi devDependencies become `^1.7.0`.
- Dependency delta, verified from the packed manifests:
  - pi-ai: `@google/genai` 2.32.0 → **3.6.1 (major)**; new dependency `@aws-sdk/credential-provider-node` 3.972.82. The repo imports neither through pi-ai; `packages/video-production` keeps its own `@google/genai ^1.52.0`. Their publish dates are listed in the lockfile diff. pnpm 11's default release-age guard applies (the repo sets only `minimumReleaseAgeExclude`), so a blocked third-party version is waited out or excluded by name with a reason.
  - pi-coding-agent, pi-agent-core, pi-tui: only the internal `1.7.0` lockstep (pi-codemode, pi-mcp follow);
  - Node engines (`>=22.19.0`) and every `exports` subpath of all four packages are unchanged.
- **Not a pin surface:** `PLUGIN_HOST_API_VERSION` and `nano-banana` `PI_MIN_VERSION` (a feature gate) stay.

### Adopted
- **Notices settings.** `pi-settings-schema.ts` drops `showCacheMissNotices` and adds four booleans: `notices.cacheMisses`, `notices.cacheWarming`, `notices.compactionCosts` and `notices.reasoningDrops`. Each defaults to `false`, sits in category `model` and uses pi's description as its hint. `notices` joins `PI_SETTINGS_BLOCKS`, so it is patched leaf by leaf. pi migrates the legacy key only in memory and rewrites the file on its next own save (`settings-manager.js:281-304,462-485`), so a stored `showCacheMissNotices` can outlive the bump. The form mirrors pi's migration on read, so the rows show the values pi uses. A write that touches `notices` first applies pi's migration to the file (fill unset leaves, delete the legacy key), so reset works (design D2).
- Mockup: mockups/2026-11-30-pi-settings-notices (in this change); token plan in `mockups/ui-plan.md`.
- **Install telemetry removed.** `pi-settings-schema.ts` drops `enableInstallTelemetry`. A stored value stays in the file untouched (pi ignores it); raw mode stays tolerant because `RAW_LEGACY_TYPED` is frozen (`pi-agent-settings.ts:279`). The CHANGELOG entry states that pi ≥ 1.7.0 always sends provider attribution headers and that the former toggle no longer opts out. A dashboard-side opt-out (a `before_provider_headers` hook in the bridge) is a candidate follow-up, not part of this change.

### Audited, deliberately NOT consumed
- Terminal program resume (OSC 7577, `OSC7577_TOKEN`) (1.7.0): interactive mode in terminals that set the token. Dashboard sessions are started by the dashboard, which never re-runs pi's printed command.
- `--agent-dir` (1.7.0): pi's `getAgentDir()` (`dist/config.js`) now also honours the flag. The flag works by setting `PI_CODING_AGENT_DIR` at startup, so the bridge inside such a pi sees it. The dashboard server's replica `resolvePiAgentDir` (`packages/shared/src/dashboard-paths.ts:61`) still reads only the server's own environment. A user-launched `pi --agent-dir X` therefore uses a different profile than the one the dashboard edits, as `PI_CODING_AGENT_DIR` already does today. This is unchanged and recorded.
- Codemode / `ModelRuntime.generateImages(…, { aspectRatio, size })` (1.7.0): `packages/nano-banana` calls `generateImages` (`src/pi-backend.ts:305`) without these options; adopting them is a nano-banana follow-up.
- `createAgentSessionServices()` reporting an invalid `models.json` as a `diagnostics` warning (1.7.0): candidate follow-up (surface in the session card), not part of the pin.
- `after_provider_response` for HTTP 4xx/5xx and each retry (1.6.1): candidate follow-up (rate-limit / `retry-after` surface).
- Bash `fullOutputError` / `full_output_error` (1.6.1): candidate follow-up (tool card shows why the full output was not saved).
- Dialog `blockedKind` (1.6.1): owned by `add-supervised-tool-approval` (design D3, D16); needs no floor.
- Codemode `models.classify()` `responseId` and decision models (1.6.1): no dashboard caller.

### Documented no-ops
- Default-model changes (`cloudflare-*` → `glm-5.3`, `mistral` → `mistral-medium-latest`, `ant-ling` → `Ling-3.1-flash`) and the catalogue replacement of `qwen4-max-preview` with `qwen4-max`. No repo literal references the old ids (`rg` over the tree, archive excluded).
- Replicas of pi code, diffed `dist/*.js` 1.6.0 → 1.7.0: `core/system-prompt.js`, `core/trust-manager.js`, `extensions/mcp/config.js`, `core/mcp-servers.js` byte-identical; `core/project-trust.js` only adds `{ blockedKind: "permission" }` to the trust select (no logic change for `decidePiTrust`); `core/model-resolver.js` only the default-model table. The claude-compat `<docs>` canary is unaffected.
- Behaviour changes that reach the dashboard with no code change:
  - Radius image models now appear in the built-in catalog. nano-banana lists only `openrouter` image models (`PI_PROVIDER`, `pi-backend.ts:19,186`), so its list is unchanged.
  - Failed OpenRouter image responses now return an error instead of success. nano-banana's `stopReason !== "stop"` path reports them (`pi-backend.ts:308`).
  - Image and classifier `Usage` adds an optional `imageOutput` and counts reasoning tokens. Tool-result usage is summed from the existing fields (`count-non-message-usage`), so totals can rise slightly; `imageOutput` itself is ignored.
  - `getProviderAuthStatus()` returns `{ configured: false, source: "stored" }` for a stored `!command` key that fails (1.6.1). The bridge reads it (`packages/extension/src/provider-register.ts:721-725`), so such a provider now shows as not configured, which is correct.
- Changes with no dashboard surface:
  - first-time setup asking only about analytics, with the theme defaulting to `system`;
  - `compat.supportsStrictMode` for Google models (the dashboard mirrors no `compat` keys);
  - `pi update` refusing to run from WSL;
  - catalogue removals: `gpt-5-chat-latest`, Groq `llama-3.*` and `qwen/qwen3.6-27b`, and `mistral-medium-3.5` (no repo literal);
  - the Copilot decision-model account filter;
  - MCP string request ids;
  - `enabledModels` / `--models` warnings shown once, with RPC mode no longer repeating them on stderr (no dashboard consumer parses that stderr; the keeper log and `stderrTail` are diagnostics only);
  - session-replacement problems reported through `AgentSessionRuntime.takeUnreportedDiagnostics()` (the dashboard hosts no `AgentSessionRuntime`).
- Copilot prompt-cache / cache-warming changes, provider retry classification, Windows Ctrl+Break / SIGHUP shutdown, `/llama`, key-hint, Kitty image and Wayland fixes: no dashboard surface.

### Out of scope
- **`utils/shell.js` gained a step (1.6.1):** on Windows pi now asks the `git.exe` on PATH for `GIT_SHELL_PATH` (Git 2.47+) and uses `<root>\bin\bash.exe` before the generic `bash.exe`-on-PATH lookup. The replica `packages/shared/src/platform/resolve-pi-shell.ts` does not model it, so diagnostics can name the wrong shell for a host Git installed outside Program Files. The bundled dugite-native git ships no `bin\bash.exe`, so the new step returns null for it and the `assert-bundled-bash-resolvable.mjs` gate stays green. Split into its own change `sync-pi-shell-git-on-path` (scaffolded beside this one): the replica step, a `windows-git-bash-runtime` delta and a Windows spike on GitHub Actions.

### Residual risks (recorded, not fixed here)
- Provider attribution headers: the dashboard cannot honour an earlier opt-out on pi ≥ 1.7.0 without a bridge header hook. The CHANGELOG announces it.
- Users on pi 1.6.0 see the new `notices.*` toggles, but pi 1.6.0 ignores them. After the first dashboard `notices` write it also loses the deleted legacy value. The raised floor flags such sessions as below-floor (advisory only).
- `windows-git-bash-runtime` "Active git/bash source is observable via API and UI" fixes pi's lookup order without the 1.6.1 `git.exe`-on-PATH step. It is already stale for users on pi ≥ 1.6.1, and the raised floor makes it stale for everyone until `sync-pi-shell-git-on-path` lands.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `pi-core-version-check`: pin, floor, recommended and peer ranges move from `1.6.0` to `1.7.0`.
- `pi-agent-settings-editor`: the typed-patch boolean list replaces `showCacheMissNotices` with the four `notices.*` keys and drops `enableInstallTelemetry`; the whole-block list gains `notices`; "Form rows for every typed key" and "Filtering the settings page" count a legacy-derived `notices.*` leaf as set; a new requirement mirrors pi's legacy-notices migration on read and on a `notices` write.
- `bridge-extension`: "Bridge session shutdown leaves pi time for a clean exit" drops its stale "at the pi 1.6.0 floor" wording.
- `pi-api-feature-detection`: adds the pi 1.6.1–1.7.0 adoption record (adopted / not consumed / no-op), mirroring the 1.5.1–1.6.0 requirement.
- `provider-auth-server`: "OAuth implementation is resolved from the pi runtime dependency" names the `^1.6.0` server pin and the `1.6.0` minimum literally; both follow the new pin.

## Impact

- **Code:**
  - `packages/shared/src/pi-settings-schema.ts`: 2 keys removed, 4 added, a `notices` block and a `migrateLegacyNotices` helper.
  - `packages/client/src/components/settings/pi-settings-form.ts`: `toForm` reads through the helper.
  - `packages/server/src/pi-agent-settings.ts`: `applyPiSettingsPatch` migrates first when the patch has a `notices` key.
  - Every pin surface listed above, and `pnpm-lock.yaml`.
- **Docs and release notes:** a `CHANGELOG.md` `## [Unreleased]` BREAKING entry for the floor and peers. Stale 1.6.0 mentions in `docs/` (architecture, faq, security supply-chain) go through DocScribe.
- **Tests:** `pi-settings-schema-parity.test.ts` key lists; pin fixtures (`verify-release-deps-pi-coherence`, `pi-version-skew`, `pi-version-update-handling` X3, `bundled-node-meets-pi-floor`); floor smoke spec rename.
- **Compatibility:** publishable pi peers rise to `>=1.7.0`. Settings files keep `enableInstallTelemetry`. They keep `showCacheMissNotices` until the dashboard's first `notices` write or pi's next save of any key, because pi migrates the whole file before every save (`settings-manager.js:462-485`). Provider attribution headers are always sent on pi ≥ 1.7.0.
- **Rollback:** revert the commit. Pins return to 1.6.0 and the schema gets the two keys back. `notices.*` leaves written meanwhile stay in `settings.json`; only pi ≥ 1.6.1 honours them. A `showCacheMissNotices` deleted by a `notices` write is not restored. An npm release already published with `>=1.7.0` peers is rolled back only by publishing a new release.

## Discipline Skills

- `doubt-driven-review` — raising the floor and publishable peer ranges is a public, hard-to-reverse step; the replica and dependency audits are stress-tested before they stand.
- No other discipline skill applies: no auth, untrusted input, latency budget, new endpoint or new runtime path is added.
