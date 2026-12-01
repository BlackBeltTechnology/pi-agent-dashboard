## ADDED Requirements

### Requirement: pi 1.6.1–1.7.0 changes SHALL be recorded as adopted, not consumed, or no-ops

The adoption record SHALL classify every pi 1.6.1–1.7.0 change that reaches a dashboard surface as adopted, audited but not consumed, or a documented no-op, and SHALL give the reason for each. The scenarios below list the items.

#### Scenario: Adopted items are recorded
- **WHEN** the change is archived
- **THEN** the record SHALL name as adopted the floor raise to 1.7.0 (`pi-core-version-check`, `provider-auth-server`)
- **AND** the four `notices.*` settings replacing `showCacheMissNotices`, with pi's load-time migration mirrored on read and on a `notices` write (1.6.1, `pi-agent-settings-editor`)
- **AND** the removal of `enableInstallTelemetry` from the typed settings (1.7.0, `pi-agent-settings-editor`), announced in the CHANGELOG with its side effect: pi ≥ 1.7.0 always sends provider attribution headers, and the former toggle no longer opts out (`client-identity.js`)
- **AND** the pi-ai dependency delta: `@google/genai` 2.32.0 → 3.6.1 and the new `@aws-sdk/credential-provider-node` (no repository import through pi-ai)
- **AND** the residual risks: a session on pi 1.6.0 ignores `notices.*`, loses the legacy value after the first dashboard `notices` write, and is flagged below the floor; `windows-git-bash-runtime` "Active git/bash source is observable via API and UI" stays stale until `sync-pi-shell-git-on-path`

#### Scenario: Audited items are recorded with reasons
- **WHEN** the change is archived
- **THEN** the record SHALL name as audited but not consumed terminal program resume (OSC 7577; the dashboard never re-runs pi's printed command)
- **AND** `--agent-dir` (the server's `resolvePiAgentDir` replica reads only its own environment, as before; a user-launched `pi --agent-dir` edits another profile, as `PI_CODING_AGENT_DIR` already did)
- **AND** `generateImages()` `{ aspectRatio, size }` (nano-banana calls `generateImages` without them; follow-up there)
- **AND** Radius and Copilot decision models and `models.classify()` `responseId` (no dashboard caller)
- **AND** `createAgentSessionServices()` reporting an invalid `models.json` in `diagnostics` (candidate follow-up; the dashboard's only SDK use is the one-shot commit-draft session)
- **AND** `after_provider_response` firing for HTTP 4xx/5xx and each retry (candidate follow-up; the bridge does not subscribe to it)
- **AND** the bash tool's `fullOutputError` / `full_output_error` (candidate follow-up; no dashboard renderer reads it)
- **AND** dialog `blockedKind` (owned by `add-supervised-tool-approval`; it needs no floor)

- **AND** pi's Windows shell lookup step through the `git.exe` on PATH (`git var GIT_SHELL_PATH`, 1.6.1) as split into its own change `sync-pi-shell-git-on-path`, because the `resolvePiShell` replica and the `windows-git-bash-runtime` requirements must change together and need a Windows run

#### Scenario: Documented no-ops are recorded with reasons
- **WHEN** the change is archived
- **THEN** the record SHALL list as no-ops: default-model moves for `cloudflare-workers-ai`, `cloudflare-ai-gateway`, `mistral` and `ant-ling`, and the Qwen Token Plan catalogue replacement (no repository literal references the old ids)
- **AND** behaviour changes with no code change: failed OpenRouter image responses reported as errors through nano-banana's `stopReason` path; image/classifier `Usage` reasoning tokens summed and `imageOutput` ignored (`count-non-message-usage`); `getProviderAuthStatus()` reporting a failing stored `!command` key as not configured (bridge `provider-register.ts`); Radius image models in the built-in catalog (nano-banana lists only `openrouter`)
- **AND** pi's project-trust prompt passing `blockedKind: "permission"` (no decision logic changed; `decidePiTrust` replica unaffected)
- **AND** pi's default system prompt, `trust-manager.js`, `extensions/mcp/config.js` and `mcp-servers.js`, byte-identical between 1.6.0 and 1.7.0
- **AND** first-time setup asking only about analytics, `compat.supportsStrictMode` (no `compat` keys mirrored), `pi update` refusing to run from WSL, catalogue removals (no repo literal), the Copilot decision-model account filter, MCP string request ids, `enabledModels` warnings no longer repeated on RPC stderr (no consumer parses it), and `takeUnreportedDiagnostics()` session-replacement problems (no `AgentSessionRuntime` hosted)
- **AND** changes inside pi with no dashboard code: GitHub Copilot prompt-cache and cache-warming changes, provider retry classification and thinking-level fixes, Windows Ctrl+Break / SIGHUP shutdown, `!!` output excluded from the context estimate, `/llama`, key hints, Kitty images, Wayland copy, Mermaid width notes and session-loading performance fixes
