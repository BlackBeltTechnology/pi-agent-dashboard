# DOX — packages/extension/src

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `__tests__/auto-namer-role.golden.test.ts` | Task 1.7 goldens: `createAutoNamer` + bridge `resolveNamingModel` per naming/fast combo (`fixture.naming.configs`) — selection, registry finds, applied name, exact `auto_name_error` stop text. Surface `auto-name`. See change: extract-roles-from-core. |
| `__tests__/claude-compat-pi-docs-canary.test.ts` | #E5 canary: workspace pi `dist/core/system-prompt.js` `buildSystemPrompt` renders one anchored docs block… → see `__tests__/claude-compat-pi-docs-canary.test.ts.AGENTS.md` |
| `__tests__/btw-capability.test.ts` | Side-thread capability in `session_register` (E16, X16), replay wiring (`btwEntries`, no `custom_entry`), bridge wiring source guards. See change: add-btw-side-thread. |
| `__tests__/btw-controller.test.ts` | Side-thread controller: busy, clear/new, abort, staleness, hydration/restart, reconnect snapshot, logs (E34, E41–E45, E52, E53, X1, X3–X6, X9–X11, X16). See change: add-btw-side-thread. |
| `__tests__/btw-dispatch.test.ts` | `btw_command` through `handleInboundMessage`: prompt allowance (E18, E19), side Stop vs main abort (X4, X5). See change: add-btw-side-thread. |
| `__tests__/btw-handoff.test.ts` | Hand-off prepare/confirm and follow-up delivery (E35–E40, E51, X2). See change: add-btw-side-thread. |
| `__tests__/btw-routing.test.ts` | Routing step 8b through the real command handler (E1–E5, E7–E9, E15, X13). See change: add-btw-side-thread. |
| `__tests__/btw-seed-sizing.test.ts` | Context copy, safe cut, bounded size (E20–E28, E46–E50, X12). See change: add-btw-side-thread. |
| `__tests__/claude-compat.test.ts` | Shared compat rewrite: #E1 guards, #E2 anchored match, #E3 idempotence, #E4 other contributions kept, #X3… → see `__tests__/claude-compat.test.ts.AGENTS.md` |
| `__tests__/compaction-announce.budget.test.ts` | #P2 budget lane: `turn_start` peek + flush p95 < 0.5 ms on 2,000 entries, no new entry (1,000 events). See change: context-manager-blackhole-fork. |
| `__tests__/compaction-announce.test.ts` | #E43–#E49: real forwarders + shutdown + `UsageDrain` + replay; synthesized `session_compact` before `turn_start` / `agent_settled` (and follow-up send) / `session_unregister`; announced-id dedupe (real event, peek+drain, reconnect replay, `/tree`); bridge.ts wiring pins. See change: context-manager-blackhole-fork. |
| `__tests__/credential-guard-wiring.test.ts` | E48 default-on (no config import), E53 guard beats gate-off / grant / YOLO with 0 gate prompts, E54… → see `__tests__/credential-guard-wiring.test.ts.AGENTS.md` |
| `__tests__/credential-guard.test.ts` | E49–E52, E55–E63, X15, X16: path tools × protected targets, symlink, grep dir rule, missing path = cwd,… → see `__tests__/credential-guard.test.ts.AGENTS.md` |
| `__tests__/default-model-apply.golden.test.ts` | Task 1.10 bridge goldens: `applyDefaultModel` over the alias-default matrix — `setModel`/level/log calls at session_start, pending when unregistered, retry. Surface `default-apply`. See change: extract-roles-from-core. |
| `__tests__/eventbus-alias-probes-not-forwarded.test.ts` | test-plan #A28 (task 2.16)… → see `eventbus-alias-probes-not-forwarded.test.ts.AGENTS.md` |
| `__tests__/eventbus-rpc-probe-not-forwarded.test.ts` | Pins that RPC probe channels (`flow:list-flows`, `roles:*`, `model:resolve`, `ui:list-modules`…) never reach… → see `__tests__/eventbus-rpc-probe-not-forwarded.test.ts.AGENTS.md` |
| `__tests__/implement-it-decide.test.ts` | implement-it pure decisions: name guard (E1), create body (E5), `classifyCreate` table (E3), `reuseCheck` (E4), `liveSessionsIn` (E9), `preflightDecision` (E14), `spawnTimeoutFor` cap, diff budget 60000 incl. markers (E12), file kinds (E13), `serverTruncated` (E18), malformed reply (X5). See change: implement-it. |
| `__tests__/implement-it-dispatch-cli.test.ts` | Real `dispatch.ts` vs stub: `health` honours `DASHBOARD_PORT` (E15), `bad_change` before HTTP (E2), fatal create (X1), `change_not_in_base` (E17), `base_not_found` (E19). See change: implement-it. |
| `__tests__/implement-it-prompt.test.ts` | `readPrompt` verbatim (E6), `newPromptFile` distinct 0600 files (E8). See change: implement-it. |
| `__tests__/implement-it-report-cli.test.ts` | Real `dispatch.ts report` vs stub: session-scoped query (E16), >64 KB stdout flushed whole (X4), non-2xx → unavailable (X8). See change: implement-it. |
| `__tests__/implement-it-skill-contract.test.ts` | Text guard on `.pi/skills/implement-it/SKILL.md`: one-dispatcher limit + retry rule in the `spawn_unconfirmed` section, no `reconcile`/`.lock` (X6). See change: implement-it. |
| `__tests__/implement-it-spawn-cli.test.ts` | Real `dispatch.ts spawn` vs stub bus: verbatim prompt + file deleted (E7), `session_live` (E10), dispatch context (E11), `spawn_failed` (X2), `spawn_unconfirmed` one send / one line (X3), stalled bus snapshot → `spawn_failed`. See change: implement-it. |
| `__tests__/model-resolve-alias.golden.test.ts` | Tasks 2.2 + 2.10 (A7): `model:resolve` on the real bus with the recorded fixture `@` provider… → see `model-resolve-alias.golden.test.ts.AGENTS.md` |
| `__tests__/model-resolve-alias.test.ts` | Core alias seam on the real bus: A1 (ref level beats literal, bare `.ref`), A6 (missing literal… → see `model-resolve-alias.test.ts.AGENTS.md` |
| `__tests__/model-resolve.golden.test.ts` | Task 1.4 goldens: `model:resolve` probe on pi's REAL `createEventBus` (sync emit, swallowed async errors) per corpus case; probe recorded right after emit + settled (`@role:<level>` → empty probe today). Surface `model-resolve`. See change: extract-roles-from-core. P3: canonical `@x:<level>` rows (divergence 3) pin the fallback to its develop answer derived from `resolver/*` (their `model-resolve/*` golden now records the provider behaviour). See change: extract-roles-from-core. |
| `__tests__/model-resolve-roles-plugin.test.ts` | A2 (3.6) `@fast:low` develop TypeError vs plugin ref level + divergence list check; A3 (3.7) `@fast:weird` offered whole; A4 (3.8) bare `@` plugin text vs generic no-provider error. Loads the real roles bridge (allowlisted integration-keep). See change: extract-roles-from-core. |
| `__tests__/project-access-skill-text.test.ts` | Registration (`pi.skills` + `files`) and text guards for the `project-access` skill and project-init Step 4c:… → see `__tests__/project-access-skill-text.test.ts.AGENTS.md` |
| `__tests__/project-init-openspec-skill-text.test.ts` | Text guards over `packages/extension/.pi/skills/project-init/SKILL.md` Steps 3b/3c/6: config fail-closed +… → see `__tests__/project-init-openspec-skill-text.test.ts.AGENTS.md` |
| `__tests__/project-trust.test.ts` | #E5 #E10–#E16 #E27 #P1 #X1–#X4 #X11: activation + mirror rules, lockless trust.json, identity, spawn token… → see `__tests__/project-trust.test.ts.AGENTS.md` |
| `__tests__/role-model-tools.golden.test.ts` | Task 1.8 goldens: `list_roles` (hydrated/unhydrated) + `update_roles` every action × 5 configs — tool JSON, confirm text, providers.json bytes/parsed/mode (umask 022). Surface `role-tools`. See change: extract-roles-from-core. |
| `__tests__/session-sync.test.ts` | Spawn-token tests capture at activation (`captureSpawnTokenAtActivation`) before register. See change: mirror-dashboard-trust-to-pi. Provider change pump tests (#E33): one push on change after 30 s, none when unchanged. See change: package-registered-provider-loading. |
| `abort-latch.ts` | Pure class `AbortLatch`. Keeps user abort latched so provider backoff (5–60s) outliving 2s persistent-abort… → see `abort-latch.ts.AGENTS.md` |
| `__tests__/typebox-nullable-array-validation.test.ts` | #E35 #E36: drives pi-ai `validateToolArguments` (pi-schema, pi 1.5) on the `ask_user` optional-array shape… → see `__tests__/typebox-nullable-array-validation.test.ts.AGENTS.md` |
| `artifact-roots.ts` | Artifact-root allowlist for Fix B bridge image inlining. `resolveArtifactRoots({homedir,env,realpathSync})` →… → see `artifact-roots.ts.AGENTS.md` |
| `ask-user-attachments.ts` | Persist image attachments for ask_user input responses. Exports `attachmentDirForSession`,… → see `ask-user-attachments.ts.AGENTS.md` |
| `ask-user-tool.ts` | Register `ask_user` pi tool at `session_start` (avoids static-name conflict). Exports `registerAskUserTool`. → see `ask-user-tool.ts.AGENTS.md` |
| `auto-session-namer.ts` | Automatic session topic-naming (bridge-side). Pure helpers `shouldSkipByPrefilter`, `parseTitle`,… → see `auto-session-namer.ts.AGENTS.md` |
| `autostart-guard.ts` | Worktree auto-start refusal + durable log. Exports `isWorktreeCliPath`, `shouldRefuseWorktreeAutoStart`, `appendAutoStartLog`. See change: fix-worktree-server-autostart-leak. |
| `autostart-lock.ts` | Single-flight auto-start lock at `~/.pi/dashboard/autostart-<port>.lock`. → see `autostart-lock.ts.AGENTS.md` |
| `bridge-activation.ts` | Activation gate `shouldActivateBridge(env, readConfig)`: `bridgeEnvOverride(env)` (`PI_DASHBOARD_BRIDGE`… → see `bridge-activation.ts.AGENTS.md` |
| `bridge-context.ts` | Shared mutable bridge state + pure predicates. Exports `BridgeContext`, `DASHBOARD_NATIVE_COMMANDS`,… → see `bridge-context.ts.AGENTS.md` |
| `bridge-default-model-gate.ts` | Pure predicate `shouldApplyDefaultModel({reason, entryCount, hasModelRegistry, hasDefaultModel,… → see `bridge-default-model-gate.ts.AGENTS.md` |
| `bridge-identity-log.ts` | `appendIdentityLog(report, env?)`: one JSON line per server identity failure in… → see `bridge-identity-log.ts.AGENTS.md` |
| `bridge-handlers/` | Handler bodies extracted from `bridge.ts`: lifecycle, inbound dispatch, forwarders, ui-prompt patch, `BridgeInstance`. → see `bridge-handlers/AGENTS.md` |
| `bridge-polling.ts` | Testable seams from `bridge.ts` to the poll-cost machinery: `createPollingHolder` (scan + tracker, replace… → see `bridge-polling.ts.AGENTS.md` |
| `bridge-shutdown.ts` | `BRIDGE_SHUTDOWN_FALLBACK_MS` (5000) + `runBridgeShutdown(ctx, deps?)`: calls `ctx.shutdown()` (errors… → see `bridge-shutdown.ts.AGENTS.md` |
| `bridge-ticket-client.ts` | Mints the credential a REMOTE bridge needs to open a gateway connection (§6 made TCP bridge auth mandatory). → see `bridge-ticket-client.ts.AGENTS.md` |
| `bridge-tls-checks.ts` | `checkTlsCall` runs TLS checks in order `tls-only-token`, `tls-verify-disabled`; `certValidationFor`. See change: prove-vault-bridge-tls. |
| `bridge.ts` | Main bridge extension entry (default export). Connects to dashboard server, forwards pi events via… → see… →… → see `bridge.ts.AGENTS.md` |
| `browser-args.ts` | `splitCommand(str)` quote-aware argv splitter (`'…'`, `"…"` with `\"`/`\\` only, other backslashes literal; no expansion); `UnterminatedQuoteError{offset}`. See change: add-dashboard-browser-tool. |
| `browser-cli.ts` | Pure helpers for the `browser` tool: `sessionName`, `buildArgv` (explicit `--session`, `default`/`close --all` refusals), `judgeVersion` + `BROWSER_CLI_FLOOR`, `fileTargetOf`/`fileUrlToPath`, `parsePid`, `hintsFor`, `redactTickets`, `mimeFor`. See change: add-dashboard-browser-tool. |
| `browser-tool.ts` | `registerBrowserTool(pi, deps?)`: bridge-owned `browser` tool over `agent-browser`; `--session pi-<sha256[:10]>` per pi session, own-only `close` on `session_shutdown` (never reload/relay-attached), `close --all`/`--session default` refused, CLI floor `BROWSER_CLI_FLOOR` 0.41.2 (`PI_BROWSER_ALLOW_OLD_CLI=1` bypass), one start-repair retry, relay/file:// hints, ticket redaction, registers at `session_start` only when no other `browser` tool exists (else warns, never clashes at load). Off: `PI_DASHBOARD_BROWSER_TOOL=off`. Exports `sessionName`, `buildArgv`, `redactTickets`. Registered from `bridge.ts` before the re-entry guard. See change: add-dashboard-browser-tool. |
| `btw-controller.ts` | Side-thread (`/btw`) controller: `createBtwController(deps)`, `btwOpDrawsAllowance`, `createBtwHandoffDelivery`. → see `btw-controller.ts.AGENTS.md` |
| `btw-seed.ts` | Pure seed serializer + request sizing for the side thread: `serializeSeed`, `buildBtwRequest`. → see `btw-seed.ts.AGENTS.md` |
| `canvas-tool.ts` | Registers the `canvas` tool (file/url/server declare; fire-and-forget). Guidelines: declare a loopback server you started (`kind:'server'`), never rely on a pasted `localhost` link when the user may be remote. See change: enable-remote-preview-origins-by-default. |
| `context-breakdown/` | Pure measurement + wire bounds for the context breakdown view. → see `context-breakdown/AGENTS.md`. See change: add-context-breakdown-view. |
| `context-window.ts` | Pure bridge resolver `resolveBridgeContextWindow(ctx)` (getContextUsage → modelRegistry.find → ctx.model), `ctxModelString`, `contextWindowField`. See change: authoritative-context-window. |
| `default-model-apply.ts` | `applyDefaultModel(deps)` → pending model string or `null`. → see `default-model-apply.ts.AGENTS.md` |
| `command-handler.ts` | Command routing: `!`/`!!` bash, `/compact`, slash commands. → see `command-handler.ts.AGENTS.md` |
| `connect-target.ts` | `parseConnectTarget()` / `describeConnectTarget()` — parses the overloaded `/dashboard connect <target>`… → see `connect-target.ts.AGENTS.md` |
| `connection.ts` | WebSocket connection manager with exponential backoff reconnect, message buffering while disconnected,… → see… → see `connection.ts.AGENTS.md` |
| `credential-guard.ts` | Always-on agent credential guard (no switch, not a sandbox): path + text rules over plugin vault files and pi… → see `credential-guard.ts.AGENTS.md` |
| `custom-entry-forward.ts` | Pure mappers for the bridge's custom-content forwarding: `toCustomEntryForward(entry)` (null for… → see `custom-entry-forward.ts.AGENTS.md` |
| `dashboard-context-injector.ts` | Registers `before_agent_start` handler. Writes session-context fragment into structured section `dashboard_session`; never forces the prompt… → see `dashboard-context-injector.ts.AGENTS.md` |
| `dashboard-default-adapter.ts` | Built-in last-resort `PromptAdapter` (priority `9999`). Exports `DashboardDefaultAdapter`. → see `dashboard-default-adapter.ts.AGENTS.md` |
| `dashboard-http-origin.ts` | Pure `resolveDashboardHttpOrigin(endpoint, env)`: HTTP origin a REMOTE bridge uses for `/api/*` (ticket mint,… → see `dashboard-http-origin.ts.AGENTS.md` |
| `dev-build.ts` | Dev build-on-reload helper. Exports `runDevBuild`, `DevBuildOptions`. → see `dev-build.ts.AGENTS.md` |
| `empty-actionable-guard-config.ts` | Resolve empty-actionable guard config from env. Exports `resolveGuardConfig(env)` → `{mode,retryCap}`. → see `empty-actionable-guard-config.ts.AGENTS.md` |
| `empty-actionable-guard.ts` | Bounded continue-or-surface decision for empty-actionable turns. → see `empty-actionable-guard.ts.AGENTS.md` |
| `endpoint-resolution.ts` | Pure D3 precedence ladder + D4 stickiness decisions; the only place the bridge chooses an endpoint. → see `endpoint-resolution.ts.AGENTS.md` |
| `extension-identity.ts` | NEW. `bridgeExtensionIdentity()` (cached) / `resolveExtensionIdentity(dir)`: nearest package dir (realpath) +… → see `extension-identity.ts.AGENTS.md` |
| `git-dir-watcher.ts` | Non-recursive `fs.watch` on a session's git dir; routes HEAD/refs events to the fast lane, index to the slow lane. → see `git-dir-watcher.ts.AGENTS.md` |
| `git-probe-scheduler.ts` | Pure two-lane debounced scheduler for the async `git status` probe. → see `git-probe-scheduler.ts.AGENTS.md` |
| `git-tracker.ts` | Per-bridge git state: facts cache, HEAD-file branch, async status probe, watcher. → see `git-tracker.ts.AGENTS.md` |
| `inbound-limits.ts` | Inbound bounds. `createInboundLimits({env?,now?,log?})` →… → see `inbound-limits.ts.AGENTS.md` |
| `instance-verification.ts` | "Is this the dashboard I meant?" — the question no local credential answers (socket mode + local token are per-HOME, so every same-HOME inst. → see `instance-verification.ts.AGENTS.md` |
| `event-forwarder.ts` | Map pi event objects to `event_forward` protocol messages. Exports `mapEventToProtocol`, boundary-payload redaction helpers. → see `event-forwarder.ts.AGENTS.md` |
| `flow-event-wiring.ts` | Generic EventBus forwarding helpers (no channel map; core maps no plugin channel) + `dashboard:commands-changed` resend. → see `flow-event-wiring.ts.AGENTS.md` |
| `followup-buffer.ts` | Bridge-owned follow-up buffer, extracted from `bridge.ts` so admission is testable + the byte ceiling… → see `followup-buffer.ts.AGENTS.md` |
| `followup-drain.ts` | Pure follow-up drain gate sequence (`drainOneFollowup`): empty → pi-pending → idle → pop → emit → send → catch-and-drop. → see `followup-drain.ts.AGENTS.md` |
| `frame-shortening.ts` | Bridge frame cap (64 MiB). Exports `FRAME_CAP_BYTES`, `TEXT_PREFIX_CHARS`, `exceedsCap(data)`, `shortenCoreFrame(frame, originalBytes)`. Pure copy-on-write staged shortening of over-cap core `event_forward`: outside-`message.content` images → long strings → content images → content text → arrays; `imageTruncated:true`; envelope untouched; ≤ 2 serializations; else `withhold`. See change: bound-bridge-event-payloads. |
| `git-link-builder.ts` | Parse SSH/HTTPS remote URLs into branch + PR links. Exports `parseRemoteUrl`, `detectPlatform`,… → see `git-link-builder.ts.AGENTS.md` |
| `commit-draft.ts` | Pure AI-draft fallback ladder (no pi-SDK coupling). Exports `draftCommitMessage(deps)` → `{message, source}`,… → see `commit-draft.ts.AGENTS.md` |
| `commit-draft-agent.ts` | pi-SDK-coupled half of AI-draft. Exports `buildSessionContextText(ctx, maxChars)` (compacts… → see `commit-draft-agent.ts.AGENTS.md` |
| `git-poll.ts` | Exports `runGitPollTick(deps): Promise<void>`, `createGitPollState`, `GitPollDeps`. Poll-tick body; version every 10th tick. → see `git-poll.ts.AGENTS.md` |
| `hasui-flip.ts` | Flip `ctx.hasUI` to `true` after bridge patches `ctx.ui.*`. Exports `flipHasUI`. → see `hasui-flip.ts.AGENTS.md` |
| `local-token-header.ts` | Bridge side of D6: `readLocalToken(env?)` (`~/.pi/dashboard/local/token`, trimmed; empty ⇒ undefined) +… → see `local-token-header.ts.AGENTS.md` |
| `markdown-image-inliner.ts` | Bridge helper rewriting assistant `![alt](path)` → `![alt](pi-asset:<hash>)` (SHA-256/16, MIME allowlist, 5… → see `markdown-image-inliner.ts.AGENTS.md` |
| `mcp-token-delivery.ts` | Bridge-side per-session registration of the dashboard MCP server with pi's BUILT-IN MCP. → see `mcp-token-delivery.ts.AGENTS.md` |
| `message-update-coalescer.ts` | Bridge-side coalescer for streaming text snapshots. Exports `COALESCE_WINDOW_MS` (50), class… → see `message-update-coalescer.ts.AGENTS.md` |
| `mockup-served-link.ts` | Bridge half of the serve-tool announcement: `createMockupServedLink` sends `canvas_server_declare`, waits ≤ 1500 ms (`RESULT_TIMEOUT_MS`, below the tool's 2 s) for `canvas_server_declare_result`, ignores a later one; `installMockupServedListener` answers neutral `mockup:served` (first listener sets `probe.pending` → `{shown:"canvas"}` / `null`; invalid port/path = unanswered, nothing sent). Shape rules from shared `canvas-server-declare.ts`. Installed in `bridge.ts` next to the base-reservation listener. See change: enable-remote-preview-origins-by-default. |
| `model-refresh.ts` | Shared `ModelRegistry.refresh()` handling: `reportRefresh(pending,label)` surfaces abort/per-provider errors… → see `model-refresh.ts.AGENTS.md` |
| `model-tracker.ts` | Diff-and-send trackers for model / session name / git info / pi version / cwd-missing; `readRunningPiVersion`… → see `model-tracker.ts.AGENTS.md` |
| `multiselect-decode.ts` | Pure helper decoding `PromptResponse` into `string[] | undefined`. → see `multiselect-decode.ts.AGENTS.md` |
| `multiselect-list.ts` | TUI multi-select component implementing pi-tui `ComponentLike`. Exports `MultiSelectList`, `ComponentLike`. → see `multiselect-list.ts.AGENTS.md` |
| `multiselect-polyfill.ts` | Polyfill `ctx.ui.multiselect`. Exports `polyfillMultiselect`, `PolyfillCtx`. → see `multiselect-polyfill.ts.AGENTS.md` |
| `notify-proxy.ts` | `createNotifyProxy({sessionId, send, originalNotify, newId?})` — builds the `ctx.ui.notify` replacement… → see `notify-proxy.ts.AGENTS.md` |
| `openspec-cli-shim.ts` | Provision bare `openspec` in-session: shim pinned CLI onto `process.env.PATH` at bridge init (fail-soft). Exports `provisionOpenspecCli`,… → see `openspec-cli-shim.ts.AGENTS.md` |
| `pi-env.d.ts` | Ambient fallback declarations for current `@earendil-works/pi-*` hosts (fork aliases removed — → see `pi-env.d.ts.AGENTS.md` |
| `pi-retry-settings.ts` | READ-ONLY reader for pi's own retry policy. Exports… → see `pi-retry-settings.ts.AGENTS.md` |
| `pinned-endpoint.ts` | `canonicalEndpointKey(endpoint)` (lowercase host, no trailing dot, IPv6 brackets, scheme-default port) +… → see `pinned-endpoint.ts.AGENTS.md` |
| `plugin-event-forward-registry.ts` | Plugin-declared bus forwarding. `PluginForwardRegistry(bus,… → see `plugin-event-forward-registry.ts.AGENTS.md` |
| `plugin-request-client.ts` | Bridge half of the private plugin request lane (no pi dep). → see `plugin-request-client.ts.AGENTS.md` |
| `poll-cost.ts` | Cumulative poll-cost counters spread into heartbeat metrics. → see `poll-cost.ts.AGENTS.md` |
| `pr-status.ts` | Per-bridge async PR-status scheduler (`gh pr view` off the tick). Exports `createPrStatusScheduler`, `handleGitInfoRefresh`,… → see `pr-status.ts.AGENTS.md` |
| `process-metrics.ts` | Lightweight process metrics collector for bridge heartbeats. → see `process-metrics.ts.AGENTS.md` |
| `process-scan-scheduler.ts` | Pure adaptive (fast/idle) scheduler for the async child-process scan. → see `process-scan-scheduler.ts.AGENTS.md` |
| `process-scanner.ts` | Detect child processes from ONE `ps -A` / CIM snapshot. Exports `getOwnPgid`, `scanChildProcesses`, `scanChildProcessesAsync`,… → see `process-scanner.ts.AGENTS.md` |
| `project-trust-live.ts` | Bridge live-query transport. `createHttpLiveQuery` (local: fresh `X-Pi-Local-Proof`; remote: device bearer to… → see `project-trust-live.ts.AGENTS.md` |
| `project-trust.ts` | `project_trust` auto-decision: `decideBridgeProjectTrust` (dashboard-trust mirror + live rules only; no activation-cwd yes; deps injected). → see `project-trust.ts.AGENTS.md` |
| `pending-prompt-emitter.ts` | ONE emitter for re-sending every PromptBus prompt still awaiting an answer — shared by `onReconnect` replay… → see `pending-prompt-emitter.ts.AGENTS.md` |
| `preview-path-link.ts` | Bridge half of the reserve-path pair (D9): `createPreviewPathLink` sends `preview_path_request`, validates… → see `preview-path-link.ts.AGENTS.md` |
| `prompt-bus.ts` | Prompt dispatch bus — first-response-wins adapter routing + cross-adapter dismissal. → see `prompt-bus.ts.AGENTS.md` |
| `prompt-expander.ts` | Expand prompt templates from disk for dashboard slash commands (`pi.sendUserMessage` skips expansion). → see `prompt-expander.ts.AGENTS.md` |
| `prompt-meta.ts` | `buildPromptMeta(opts, explicitMessage?)` — dialog `metadata`: `message`, `toolCallId`, plus validated… → see `prompt-meta.ts.AGENTS.md` |
| `provider-model-cache.ts` | Per-provider cache of the last successful `/v1/models` discovery, read at bridge activation so a… → see `provider-model-cache.ts.AGENTS.md` |
| `provider-register.ts` | Register custom LLM providers + auto-discovered models from `~/.pi/agent/providers.json`. → see `provider-register.ts.AGENTS.md` |
| `remote-upgrade-preparer.ts` | `createRemoteUpgradePreparer({env,fetchImpl?,log,record,isPinned})` → `(endpoint)` mints a bridge ticket from… → see `remote-upgrade-preparer.ts.AGENTS.md` |
| `server-proof-probe.ts` | `probeServerProof(candidateUrl,deps?)`: upgrade handshake with this HOME's proof, verifies counter-proof,… → see `server-proof-probe.ts.AGENTS.md` |
| `session-move.ts` | `createMoveCoordinator()` + `MOVE_TIMEOUT` — two-connection move handover; forwards path-gate frames via `onServerMessage`. → see `session-move.ts.AGENTS.md` |
| `spawn-new-session.ts` | `buildSpawnNewSessionMessage(sessionId, cwd, readBc)` → `spawn_new_session` frame + current `model`… → see `spawn-new-session.ts.AGENTS.md` |
| `spawn-token.ts` | Spawn token captured + scrubbed from env at bridge ACTIVATION, kept process-global until first register. → see `spawn-token.ts.AGENTS.md` |
| `steer-buffer.ts` | Bridge-owned cancellable steer buffer + `admitSteer`. → see `steer-buffer.ts.AGENTS.md` |
| `stream-forward-buffer.ts` | Bounded retention for `latest`/`stream` plugin channels. `StreamForwardBuffer`: keyed by (pluginId, key… → see `stream-forward-buffer.ts.AGENTS.md` |
| `retry-tracker.ts` | Pure helper class `RetryTracker` synthesizes `auto_retry_start` / `auto_retry_end` by OBSERVING pi's own… → see `retry-tracker.ts.AGENTS.md` |
| `role-manager.ts` | Core `@role` resolution: `lookupRole`, `getModelRole`, `resolveNamingModel`, deprecated `role:resolve-model` alias (`activate`). Re-exports the shared role-config store + schema names. The `roles:*` handlers moved to roles-plugin. See change: decouple-roles-plugin-bridge-wiring. → see `role-manager.ts.AGENTS.md` |
| `role-model-tools.ts` | Agent-facing tools registered via `pi.registerTool` (capability agent-role-model-tools). → see `role-model-tools.ts.AGENTS.md` |
| `remote-registration-gate.ts` | Pre-register D8 gate for REMOTE endpoints: `isRemoteEndpoint`, `gateRemoteRegistration` (needs `env`; HTTP origin via `resolveDashboardHttpOrigin`)… → see `remote-registration-gate.ts.AGENTS.md` |
| `server-pin-store.ts` | `~/.pi/dashboard/pinned-servers.json` (0600) — server identities pinned at pairing time, keyed by FINGERPRINT… → see `server-pin-store.ts.AGENTS.md` |
| `server-auto-start.ts` | Auto-start orchestration: discover dashboard via mDNS → health-check fallback → spawn server process. → see `server-auto-start.ts.AGENTS.md` |
| `server-launcher.ts` | Spawns dashboard server as detached process via shared `launchDashboardServer`. → see `server-launcher.ts.AGENTS.md` |
| `server-probe.ts` | TCP port probe. Exports `isPortOpen(port)` — 1s timeout localhost connect, resolves `true` on connect else `false`. Detects running dashboard server. |
| `session-sync.ts` | Session register/replay/switch lifecycle. Exports `sendStateSync`, `replaySessionEntries`,… → see `session-sync.ts.AGENTS.md` |
| `slash-dispatch.ts` | Extension slash-command dispatch (routing-step 9): ONE in-process… → see `slash-dispatch.ts.AGENTS.md` |
| `source-detector.ts` | Detects session source env. Exports `detectSessionSource(hasUI?, sessionFile?)` → `SessionSource`. → see `source-detector.ts.AGENTS.md` |
| `terminal-reload.ts` | In-process terminal-hosted `/reload`. Exports `createTerminalReload({pi,getSessionId,mintToken?})` →… → see `terminal-reload.ts.AGENTS.md` |
| `tool-update-filter-registry.ts` | Per-tool `tool_execution_update` filter registry. `ToolUpdateFilterRegistry(bus)`: `attach()` listens on… → see `tool-update-filter-registry.ts.AGENTS.md` |
| `tool-result-image-inliner.ts` | Bridge Fix B tool-result image inliner. On `tool_execution_end` scans result text for absolute image paths… → see `tool-result-image-inliner.ts.AGENTS.md` |
| `transcript-backfill.ts` | `readTranscriptChunk(file, cursor, {maxBytes})` + `makeCursor()` — bounded resumable `.jsonl` reads for D12's… → see `transcript-backfill.ts.AGENTS.md` |
| `transport-diagnostics.ts` | `createTransportDiagnostics()` — bounded buffer (32, oldest dropped) that turns the endpoint decision + every… → see `transport-diagnostics.ts.AGENTS.md` |
| `tui-prompt-adapter.ts` | Production PromptBus adapter for Pi's TUI. Exports `createTuiPromptAdapter`, `TuiPromptUi`. → see `tui-prompt-adapter.ts.AGENTS.md` |
| `turn-actionability.ts` | Pure provider-agnostic classifier. Exports `classifyTurnActionability(turn)` →… → see `turn-actionability.ts.AGENTS.md` |
| `ui-modules.ts` | Extension UI system bridge side. Exports `refreshUiModules`, `subscribeUiInvalidate`, `handleUiManagement`,… → see `ui-modules.ts.AGENTS.md` |
| `ui-stale-guard.ts` | `runUiSafely(fn)` — runs a `ctx.ui` thunk and absorbs the throw when the extension ctx has been invalidated… → see `ui-stale-guard.ts.AGENTS.md` |
| `usage-drain.ts` | Non-message usage drain. `UsageDrain` cursor `{sessionId,lastEntryId}` over `getEntries()`: `baseline(sm)` →… → see `usage-drain.ts.AGENTS.md` |
| `vault-delivery.ts` | Bridge half of vault env delivery. `createVaultDelivery(deps)`: applies the complete granted set to… → see `vault-delivery.ts.AGENTS.md` |
| `vault-forwarder.ts` | `createVaultForwardFilter(masker)`: value-scoped forwarding exception. → see `vault-forwarder.ts.AGENTS.md` |
| `vault-masker.ts` | `createMasker(getState)`: exact-occurrence `[REDACTED:<NAME>]` masker. → see `vault-masker.ts.AGENTS.md` |
| `vault-redaction.ts` | `createVaultRedaction`: `tool_result` (deep `content`/`details`/`structuredContent` + chunked latin1 rewrite… → see `vault-redaction.ts.AGENTS.md` |
| `vcs-info.ts` | Gathers git branch/remote/worktree info via shared platform git helpers. → see `vcs-info.ts.AGENTS.md` |
| `visibility-intent.ts` | Resolves `session_register` visibility fields. Exports `resolveVisibilityIntent`,… → see `visibility-intent.ts.AGENTS.md` |
