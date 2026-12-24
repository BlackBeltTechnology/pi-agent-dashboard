## Why

The repo pins, type-checks and tests against pi `1.8.0`, while the latest release is `1.11.0` (2026-12-21). The lockstep policy (`pi-core-version-check`) moves the floor with the pin. The packed 1.8.0, 1.10.0 and 1.11.0 releases were compared (`dist/*.js`, `dist/*.d.ts`, `docs/settings.md`, `schemas/`), not only the changelog. These differences need dashboard code:

- **New OAuth provider `google-ai-ultra`.** The registry is derived from the runtime, so it appears without code, but `FLOW_TYPE_HINT` (`packages/server/src/auth/provider-auth-registry.ts`) does not name it. It would be labelled `device_code` although it is a browser sign-in.
- **Its terms notice would be lost.** The login sends the sign-in URL, then an `info` notice (Google may log and review prompts), then a `manual_code` prompt. The adapter clears the message on every prompt (`packages/server/src/auth/provider-auth-adapter.ts:433-435`), so only the link would remain. No other bundled pi OAuth login sends an `info` event.
- **It would get an API-key entry that cannot work.** The provider offers OAuth only, but the status route adds an `<id>-api` row for every catalogue id with an OAuth login (`packages/server/src/auth/provider-auth-storage.ts`, `_buildAuthStatus`). A key saved there blocks the real sign-in. `openai-codex`, also OAuth only, has this defect today.
- **`codemode.inlineBudget` default is `0`** (was `3000`). `packages/shared/src/pi-settings-schema.ts:141` still says `3000`.
- **Tool paths are read literally (1.11.0, security-relevant).** pi's file tools no longer drop a leading `@` or turn Unicode spaces into plain ones, and `edit`, `ls`, `find` and `grep` now also try the spellings only `read` tried before. Four guards mirror the old rules: the path gate, the containment guard and the credential guard through `packages/shared/src/tool-path-resolve.ts`, and the teammate guards (`packages/agent-teams-plugin/src/bridge/guard.ts:61`, `packages/team-plugin/src/extension/guard.ts:97`). They would judge `link` while pi opens `@link`.
- **The composer inserts `@path` (1.11.0).** `packages/client/src/components/chat/CommandInput.tsx:655` keeps the `@`. A model that copies it into a tool call now fails to read, or writes into a new `@...` folder.
- **New setting `markdown.showLinkUrls` (1.11.0).** The settings parity test requires it.

## What Changes

### Pin bump + floor (atomic)
- `@earendil-works/pi-coding-agent`, `pi-ai`, `pi-tui` and `pi-agent-core` move to `1.11.0` on every surface that pins them: server dependency and `piCompatibility.minimum`/`recommended`; root and `packages/*/package.json` peers (`>=1.11.0`) and devDependencies (`^1.11.0`); `docker/Dockerfile`; two installs in `.github/workflows/ci-e2e-browser.yml`; `scripts/verify-release-deps.mjs`; `qa/tests/01-install.sh`; `pnpm-workspace.yaml` overrides and release-age exclusions; `pnpm-lock.yaml`. `pi-agent-core` is pinned in `packages/context-manager` and `packages/extension` but is neither overridden nor checked, so a lockfile refresh could pair a newer release with the other packages. It joins the `pnpm-workspace.yaml` overrides, `GOVERNED_PI_PACKAGES` and the package list in `qa/tests/01-install.sh`. The spec already governs its ranges; the override is new.
- `packages/context-manager/src/blackhole/FORK.md` (with its `.AGENTS.md`), `hooks/compact-failed.ts:51` and `om/agents/agent-context.ts:7` state the repo floor, and only those statements move to 1.11.0. The provenance statements in `FORK.md`, the `pi-vendor/*` headers and `NOTICE` keep naming 1.8.0: they record where the copies came from, and the copied code is unchanged.
- `spike/skill-search-retrieval/package.json` stays at `^1.8.0`: it is a finished research record, not a workspace member.
- **BREAKING (publishable peers):** every `@earendil-works` pi peer becomes `>=1.11.0`.
- The only third-party dependency change is pi-coding-agent's `minimatch` 11.0.9 to 11.0.13. `packages/shared` and `packages/extension` raise theirs to `^11.0.13` with it. `exports` of pi-coding-agent, pi-ai, pi-tui and pi-agent-core and every `engines.node` are unchanged.

### Adopted
- `google-ai-ultra` gets an `auth_code` hint. The exact-set registry tests and spec gain the id.
- An `info` message stays in the flow status while the next prompt is a `manual_code` prompt, and is cleared when that prompt ends. Every other prompt still clears it at once.
- A provider that pi can only sign in to (`google-ai-ultra`, `openai-codex`) no longer gets an unconfigured API-key row. A row that is configured by any evidence stays, so a stored key can be removed.
- Every guard judges a tool path as pi 1.11.0 reads it and as an older pi reads it, and applies the stricter answer. The path gate runs its flow once per target. The older reading also stops changing Unicode spaces in the working directory, which no pi version does.
- Choosing a file from the composer's `@` list inserts the plain path (`./` before a name starting with `!` or `@`), except in `/view @file`. A directory keeps its `@` so completion can continue inside it.
- `markdown.showLinkUrls` joins the settings schema (boolean, default `false`).
- `codemode.inlineBudget` default `0`, with a description matching pi's new wording.
- The server's mirror of pi's `models.json` block rule (`packages/server/src/model-proxy/pi-models-validator.ts`) accepts a block holding only `imageModelOverrides` or `classifierModelOverrides`, with pi's new message. Its parity test requires it; found during implementation.

### Audited, deliberately NOT consumed
- `pi.registerPendingNamespace()` / `getPendingNamespaces()`, `outputSchema` in `pi.getAllTools()`, model `label` / `rank`, OAuth `signedInLabel`, `ToolDefinition.directCallError`, a provider's `getDefaultModelId`, `ModelRuntime.dispose()`: no dashboard caller.
- Image and decision models in `models.json` (1.11.0), their override maps and the new header order: a follow-up change. The dashboard's proxy, bridge and block editor treat every entry as a chat model, which is what pi did before 1.11.0, so nothing regresses.
- `google-interactions` API: requests go through pi's runtime. It is not added to the custom-endpoint API list or to `VETTED_FETCH_APIS` (`packages/server/src/model-proxy/completion-test.ts:55`), so a test of `google-ai-ultra` with a custom Base URL reports "not testable"; without one it works as for other providers.

### Documented no-ops
- `codemode`'s `reachesTools` now returns no tools (breaking in pi): no use under `packages/`.
- New `model` system-prompt section; connected MCP servers listed under `codemode` instead of `mcp_servers`: dashboard code sets or rewrites only its own, the `docs` and the `skills` sections. The context breakdown lists every section it receives, so the new ones appear there by name (`packages/extension/src/context-breakdown/measure.ts:53`).
- `before_agent_start` now names the live model in `systemPromptOptions`: dashboard handlers write sections and do not read the model. The `LLAMA_BASE_URL` catalogue fix adds models to the list. `pi-ai`'s other new options have no dashboard caller.
- Header-only OAuth through the model proxy: `InternalAuthStorage` returns no provider headers for a built-in, `getStreamSimpleFn` drops the caller's `apiKey` (`packages/server/src/model-proxy/registry-singleton.ts:391`), and pi's runtime resolves the headers itself when it sends the request, as it already does for `kimi-coding`.
- Byte-identical 1.8.0 → 1.11.0: `project-trust.js`, `trust-manager.js`, `core/mcp-servers.js`, `extensions/mcp/config.js`, `config.js`, `core/compaction/*.js` and `schemas/mcp.schema.json`. `core/settings-manager.js`, the source of the vendored `compaction-settings.ts`, changed only by the `radiusIntroShown` and `showLinkUrls` accessors. `utils/shell.js` caches its lookup on Windows; the order our replica copies is unchanged.
- New pi-written settings key `radiusIntroShown`: the intro is disabled since 1.10.0. If 1.9 stored the key, it shows only in the JSON tab, as any unlisted key does.
- `core/package-manager.js`: pi no longer updates, or reports updates for, a project `autoload: false` entry that only filters a global package. The dashboard writes such entries and calls these functions, so its update badges improve with no code change.
- `core/resource-loader.js` and `core/extensions/loader.js` load a file reached through a symlink once. `core/model-resolver.js` ranks fuzzy matches and changes the Radius default to `deepseek-v4.1-flash`. `core/cache-stats.js`, HTML export, llama.cpp, `file-mutation-queue.js`, TUI and `pi-mcp` stdio shutdown fixes: pi-internal, no dashboard copy.
- `pi-ai` `utils/retry.js` treats the AI Ultra allowance errors as final. The dashboard mirrors only `retryDelayMs`, not the classifier (`packages/extension/src/retry-tracker.ts:319`).
- Radius: the browser sign-in now also asks for a pasted redirect URL, which the generic flow shows, and uses a free port when its usual one is taken, so the spec's port-in-use error goes away. The spec's other port example named Anthropic, which has had fallbacks since pi 1.8.0; it is reworded. Its pay-as-you-go warning arrives as an ordinary chat notification; the billing label is terminal only. Its credentials carry their gateway, which `auth.json` keeps like any unknown field. pi may start on the model Radius recommends for the account.
- Extension and resource paths keep their Unicode spaces; the dashboard never replaced them. OpenRouter's per-key catalogue moved inside pi-ai, and providers now list the APIs they implement: no dashboard caller.
- Provider auth checks no longer refresh an expired token; the server's status check already avoided it. Package commands run git and ssh without prompts. `schema_enforcement_failed` is retried. `read` names the file in image results. TUI, footer, Mermaid and transcript rendering: pi-internal.
- Model catalogue changes (239 ids added, 122 removed, among them `openai/gpt-5` and `openai/o3`) reach the dashboard through the model list.

### Residual risks
- When `edit` changes a file under another spelling than the one given (`it's.md` for a curly apostrophe), the session's changed-files list keys it by the given name (`packages/server/src/session/session-diff.ts:77`), as it already does for a leading `@`.
- An in-root `@` path still prompts, or is rejected by the containment guard, when its older reading lies outside (`@/etc/hosts`, `@../x`, `@link/x`), although pi 1.11.0 would stay inside.
- A selected directory still leaves `@dir/` in a message.
- Until the follow-up, an image or decision entry in `models.json` is listed as a chat model in the dashboard and fails when used there, and a header set in both a definition and an override can differ between a session and the proxy.
- While the server's OAuth registry is unavailable, a held bridge catalogue still lists the two sign-in-only providers as API-key rows. No sign-in works in that state and `/api/health` reports it.
- `PUT /api/provider-auth/api-key` still accepts a key for a sign-in-only provider from a direct client. The row then appears and the key can be removed.
- A stored `google-ai-ultra` credential holds a private DPoP key in `auth.json`. The file is already a secret store; the key must not reach an HTTP response, a WebSocket message or a log line. Sessions read the same `auth.json` directly, as for every provider.
- Google ends the AI Ultra sign-in after 7 days; the dashboard cannot show that date in advance. The row shows the access token's one-hour expiry, and reads "expired" when idle for longer although pi can still renew it. This is existing behaviour for every provider with short-lived tokens.
- Sessions on pi 1.8.x to 1.10.x show the below-floor warning. It is advisory; they still connect.
- A model id removed from pi's catalogue but saved in a user's settings no longer resolves.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `pi-core-version-check`: pin, floor, recommended and peer ranges move to `1.11.0`.
- `provider-auth-server`: the registry includes `google-ai-ultra`; an `info` message survives a `manual_code` prompt; the Radius browser sign-in no longer fails on a taken port; a sign-in-only provider gets no unconfigured API-key row; the pinned floor is `1.11.0`.
- `agent-path-confinement`, `path-containment-guard`, `credential-file-guard`, `agent-teams-openspec-apply`, `agent-teams-teammate-scope`, `team-agent-sessions`: tool paths are judged under both pi path rules.
- `file-autocomplete`: a selected file is inserted as a plain path.
- `pi-agent-settings-editor`: `markdown.showLinkUrls`.
- `pi-runtime-selection`: an example that selects 1.9.0, now below the floor, uses newer versions.
- `pi-api-feature-detection`: records the 1.9.0 to 1.11.0 classification.

## Impact

- Code: `packages/server/src/auth/provider-auth-registry.ts`, `packages/server/src/auth/provider-auth-adapter.ts`, `packages/server/src/auth/provider-auth-storage.ts`, `packages/server/src/auth/pi-oauth-types.ts`, `scripts/verify-release-deps.mjs`, `packages/shared/src/pi-settings-schema.ts`, `packages/shared/src/tool-path-resolve.ts`, `packages/extension/src/path-gate/decide.ts` and `handler.ts`, `packages/extension/src/credential-guard.ts`, `packages/path-containment-guard/src/decide.ts`, `packages/agent-teams-plugin/src/bridge/guard.ts`, `openspec-guard.ts`, `index.ts` and `inproc-child.ts`, `packages/team-plugin/src/extension/guard.ts`, `packages/client/src/components/chat/CommandInput.tsx`. Everything else is manifests, tests and docs.
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/providers-health.mdx
- Docs: packages/docs-site/src/content/docs/chat/sending-prompts.mdx
- Docs: screens (the pi settings page gains a row)
- Internal docs (`docs/`, via DocScribe): `architecture.md`, `faq.md`, `context-manager.md`, `security/deployment-process-supply-chain.md`.
- Frontend: the composer inserts a plain path for a selected file, and the settings form gains one generated row. The sign-in UI needs no change.
- Mockup: skipped — the user chose the plain path without a mockup; only inserted text changes.
- Compatibility: publishable packages require pi ≥ 1.11.0.
- Migration: none; no dashboard data or file format changes.
- Rollback: revert the commit and reinstall. pi 1.8 does not know a stored `google-ai-ultra` credential: it stays in `auth.json`, the dashboard still lists it as connected, and models on it stop resolving. Sign out of it before or after the rollback. Peer ranges already published to npm cannot be withdrawn; a rollback after a release needs a new release with the old ranges.

## Discipline Skills

- `doubt-driven-review`: raising the floor and public peer ranges is hard to reverse once published.
- `security-hardening`: the path guards are a trust boundary; a new credential shape carries a private key.
- `review-code`: before the commit.
