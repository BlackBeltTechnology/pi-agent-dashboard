# DOX — docs

Files in this directory. One row per file. Topic docs + repo-root config (root config files have no directory owner; catalogued here). Supersedes deleted `docs/file-index*.md` splits. See change: migrate-file-index-to-agents-tree.

| File | Purpose |
|------|---------|
| `.gitattributes` | (root) `packages/docs-site/frames/**` → Git LFS (`git-lfs`). `frames/manifest.json` excluded. Old `public/screenshots` rule removed. See change: add-end-user-docs; add-public-docs-animated-tutorials |
| `CONTRIBUTING.md` | (root) Human-facing contribution guide. Spec-first 5-phase pipeline (EXPLORE→PLAN→BUILD→SHIP→CI). 6 Mermaid diagrams + PNGs, cross-ref docs/pipeline-map/. |
| `acme-dns01-certs.md` | ACME DNS-01 domain cert guide. See change: add-acme-dns01-certs. |
| `acp-sessions.md` | ACP agent sessions: `acpAgents`/`acp.*` config, pi-vs-ACP matrix, hosts A/B, replay. → see `acp-sessions.md.AGENTS.md` |
| `agent-teams-in-process.md` | Agent Teams in-process teammate mode guide: choosing mode + precedence (`TeamCreate` > template >… → see `agent-teams-in-process.md.AGENTS.md` |
| `agent-teams.md` | Agent Teams templates, hooks, plan approval, `/agent-team`, config, routes. → see `agent-teams.md.AGENTS.md` |
| `architecture-notes/worker-offload-roadmap.md` | Worker offload roadmap. Main-loop CPU + sync-fs work → worker_threads. → see `architecture-notes/worker-offload-roadmap.md.AGENTS.md` |
| `architecture.md` | Full architecture reference (bridge + server + client, data flow, protocols; home frame + bridge protocol v1 (`.pi/home.json`, `/api/home/:dirId/*`, See change: add-welcome-tutorial); subagent dock background roster rows; bridge boundary strip + 64 MiB frame cap; dock surfaces `dock-surfaces` + Preview lane, D1/D2 persisted closes `pi-dashboard:dock-surface-dismissed:<sessionId>`). → see `architecture.md.AGENTS.md`. Electron embedded browser (`@electron`) adds native `WebContentsView` host, explicit-only target, pane pop-out/dock, `chrome-headless-shell` fallback; See change: add-electron-local-agent-browser; ticket-handler-cli. voiceprint forget clears unnamed recording samples (See change: add-speaker-names-from-video). Blender craft runner: Python core + thin TS shell, uniform in/out path model, `_craft.zip` closure, manifest capability matrix, native backend rules, sidecar one-backend-per-workflow (`packages/blender/src/craft/*`, `_craft_boot.py`); See change: port-blender-craft-skills. Notification center (bell + five sections, history `sessionStorage` binding); See change: centralize-notification-center. OpenSpec CLI 2.x skills layout/scope/readiness/update; See change: upgrade-openspec-cli-2. App-bar status slot; See change: add-app-bar-status-slot. Chat command-line sign-in D1/D7; See change: add-mid-turn-tool-oauth. Dictation plugin D1/D2/D5 + `composer-toolbar-action` slot + `wasm-unsafe-eval` CSP + `trustedWorkerUrl` seam; See change: add-dictation-plugin. |
| `biome.json` | (root) Biome 2.5.1 config. formatter off. vcs defaultBranch develop. → see `biome.json.AGENTS.md` |
| `blender-wasm.md` | Headless Blender via WASM + Sculta proxy/render/companion runtimes. `packages/blender`, bin `pi-blender`, MCP `blender-wasm`. Node 24 JSPI for Blender. 10 tools (`blender_*`, `sculta_*`, `render`). MEMFS sandbox; Sculta/Jolteon companion pins sha512. Serial gate 32. Jolteon release workflow. See change: add-blender-wasm-mcp; add-sculta-modelling. |
| `btw-side-thread.md` | `/btw` side thread guide. Commands (`/btw`, `:new`, `:clear`, `:inject`, `:summarize`), no tools, one-time… → see `btw-side-thread.md.AGENTS.md` |
| `chat-display-preferences.md` | `DisplayPrefs` gate chat chrome (thinking, tool cards, results, separators, stats bars). → see `chat-display-preferences.md.AGENTS.md` |
| `chat-gateway.agent.md` | Pull-only companion for `chat-gateway.md`. Setup, boundaries, team controls, config keys, dashboard-session… → see `chat-gateway.agent.md.AGENTS.md` |
| `chat-gateway.md` | Operator setup for `@blackbelt-technology/pi-dashboard-chat-gateway-plugin`. → see `chat-gateway.md.AGENTS.md` |
| `chat-motion.md` | Fluid chat motion. `chatMotion` pref (rollback PATCH). Arrival entry, paced reveal, trailing edge, glide follow-scroll attributed as `pin-bottom`, idle/energy bound. See change: add-fluid-chat-motion. |
| `ci.md` | Affected-test CI, OS pool (`unit-macos`/`unit-windows`), pytest wrappers (D1–D5), budget lane, slow tier, nightly rerun-once, PR rerun-once (D6), local gate/load, stress check. → see `ci.md.AGENTS.md` |
| `ci.agent.md` | Pull-only map for `ci.md`: selection, budget lane, rerun-once, PR rerun-once, gate/load, stress. → see `ci.md`. |
| `code-quality.md` | Biome ratchet. Rules graduate one-way off→warn→error; cleanup lands first, severity flip second. CodeQL ratchet section. → see `code-quality.md.AGENTS.md` |
| `codegraph-code-plane.md` | Code plane: CodeGraph federation (`codegraph-driver`/`-extension`/`-plugin`). Binary ladder, lifecycle, env knobs, diagram. See change: add-codegraph-code-plane. |
| `codeql-baseline.json` | (root) CodeQL ratchet baseline; edit via `scripts/codeql-local.mjs`. → see `codeql-baseline.json.AGENTS.md` |
| `context-manager.md` | Kernel. `PI_CONTEXT_MANAGER`/`context_manager.json` (off). States disabled/refused/active. pi-blackhole fork (boundary compaction, `/context` subcommands). → see `context-manager.md.AGENTS.md` |
| `context-mode-roi-report.md` | ROI analysis. context-mode MCP plugin vs kb extension. Verdict: trim not drop. → see `context-mode-roi-report.md.AGENTS.md` |
| `context-mode-roi-report.pdf` | Rendered PDF of context-mode-roi-report.md. 13 pages. Built via document-converter facade (DOCX) + LibreOffice (DOCX→PDF). |
| `craft-apps.md` | ArtCraft craft apps (13) headless via `pi-craft`. Provision `<CRAFT_HOME>/<app>/<v>/`;… → see `craft-apps.md.AGENTS.md` |
| `craft-web-plugin.md` | ArtCraft web editors in editor pane. Provision, sandbox/CSP, shim v3, §14 spikes, §15 `craft_control` live… → see `craft-web-plugin.md.AGENTS.md` |
| `credential-vault.md` | Hub `vault.json`: encrypted at rest (§12), bindings, grants, TLS trust gate. → see `credential-vault.md.AGENTS.md` |
| `default-model-role-ref.md` | Settings `defaultModel` `@role[:level]` follows role. Resolve per use; pi mirror; re-mirror rule; unresolved fallback. See change: default-model-follows-role. |
| `dictation.md` | Dictation plugin maintainer guide. Engine contract, add-a-speech-engine steps, routes + tiers, config keys, storage, tinyasr model upgrade, E2E notes. See change: add-dictation-plugin. |
| `docs-site-recordings.md` | Recorded frames + animated walks. Script-free HTML frames in LFS `packages/docs-site/frames/`. Walk schema + `manifest.json`. `planCapture` fresh harness per profile/walk. `scrubFrame`, `check-frames`, `check-inventory`. Add-a-walk steps. See change: add-public-docs-animated-tutorials. |
| `doctor-skill.md` | Modular doctor diagnostic skill. Router + 10 capability modules + _lib. → see `doctor-skill.md.AGENTS.md` |
| `electron-bootstrap-flow.md` | Electron startup state machine. `app.whenReady()` → dashboard window. → see `electron-bootstrap-flow.md.AGENTS.md` |
| `electron-build-methods.md` | 3 Electron build paths: local native (`npm run electron:build`), Docker cross-compile (--windows/--linux), CI publish.yml (tag push). Per-platform artifact/signing/node-pty matrix. Windows Authenticode via SignPath only when `WINDOWS_SIGNING_POLICY` set, stable only. See change: `windows-authenticode-signing`. |
| `electron-immutable-bundle.md` | Invariant: Electron bundle read-only at runtime. Runtime overlay in `~/.pi/dashboard/runtime/versions/<X>/`… → see `electron-immutable-bundle.md.AGENTS.md` |
| `electron-server-windows.md` | Paired-server windows. Main-process discovery + knock pairing + fp keyring; one window per server, partition… → see `electron-server-windows.md.AGENTS.md` |
| `electron-session.md` | Implementation session log. 21 phases. Branding/icons, packaging (NSIS/AppImage), `__dirname`/tsx saga, dead… → see `electron-session.md.AGENTS.md` |
| `embedding-chat-view.md` | Subpath export `@blackbelt-technology/pi-dashboard-web/chat-embed` mounts live chat in sibling workspace. → see `embedding-chat-view.md.AGENTS.md` |
| `examples/c4-example.md` | C4-model diagram example. Mermaid fenced blocks: `C4Context`, `C4Container`. → see `examples/c4-example.md.AGENTS.md` |
| `faq.md` | Recurring how-to + troubleshooting Q&A. Folder marker `.pi/home.json`, welcome tutorial, no runtime screenshot refresh, docs-site `capture:welcome` (See change: add-welcome-tutorial). macOS "finds update, won't install" entry (ZIP + signing + `Update… → see `faq.md.AGENTS.md`. OpenSpec 2.x skill layout/update/readiness entries; See change: upgrade-openspec-cli-2. |
| `features.md` | Full feature catalog. 562 capabilities. Derived from README.md + openspec/specs/. Categorized by surface. → see `features.md.AGENTS.md`. Notification center + Forget in Active access; See change: centralize-notification-center. |
| `heap-limits.md` | V8 heap reference. Config keys `sessionHeap` (`maxOldSpaceMb` 512, `initialOldSpaceMb`, `maxSemiSpaceMb`) +… → see `heap-limits.md.AGENTS.md` |
| `grammar-checker.md` | User + dev feature doc. LLM grammar + spelling + style check for composer + OpenSpec Explore/New Change…… → see `grammar-checker.md.AGENTS.md` |
| `grammar-model-guidance.md` | LLM models for composer grammar check + latency/quality/cost tradeoffs. → see `grammar-model-guidance.md.AGENTS.md` |
| `gmail-plugin.agent.md` | Pull-only companion for `gmail-plugin.md`. Sign-in, error codes, setup run/steps/checkpoints/handoff, lease gates, levels, tools, routes, storage, security. → see `gmail-plugin.md` |
| `gmail-plugin.md` | Gmail tools, levels, lease delegation → Google Connect, legacy fallback, REST 410/503, storage (rollback… → see `gmail-plugin.md.AGENTS.md` |
| `google-plugin.md` | Google Connect owner: clients (built-in + own), accounts/grants/products, sign-in paths + return page,… → see `google-plugin.md.AGENTS.md` |
| `identity-auth-plugin-guide.md` | Build dashboard auth plugin. Three-way split; login view + resolver + host access policy; break-glass. → see `identity-auth-plugin-guide.md.AGENTS.md` |
| `identity-plane.md` | Multi-user identity ref. Gate on `request.principal`/`ws.principal`; owner-equality every session road; break-glass D23; `ctx.identity` D24. → see `identity-plane.md.AGENTS.md` |
| `install-invoice-bot-extension.md` | Install `@blackbelt-technology/invoicebot` (local `../pi-invoice-bot`) as global pi extension. → see `install-invoice-bot-extension.md.AGENTS.md` |
| `installation-windows.md` | Windows 10/11 install guide. 2 paths: Electron Setup.exe NSIS (per-user, bundled Node) + tarball/npm (advanced). Runtime layout `%USERPROFILE%\.pi-dashboard\` + `%USERPROFILE%\.pi\`. |
| `kb-freshness.md` | kb freshness budget (`KB_FRESHNESS_BUDGET_MS`). See change: bound-kb-search-freshness. |
| `kb-git-scope.md` | kb `git` scope (`scope:"git"`): commits/PRs/issues, `git.*` config, request budget, lease, credentials, rollback. See change: add-kb-git-forge-scope. |
| `kb-read-discipline.md` | Trust verdicts on `kb_search` agents hits (FRESH/STALE/MOVED/GONE/UNVERIFIED, cap 8, ack sidecar v2) + search… → see `kb-read-discipline.md.AGENTS.md` |
| `knip-baseline.json` | (root) Knip dead-code zero-debt baseline (all classes 0), measured 2026-12-15. Debt ceiling, not target. → see `knip-baseline.json.AGENTS.md` |
| `knip.json` | (root) Knip 6.32.2 whole-graph dead-code config. 75 workspaces. → see `knip.json.AGENTS.md` |
| `lora-dataset-export.md` | On-demand LoRA dataset export. Skill → pipeline stage→module map, CLI flags, output files, record schema, invariants, known limits. See change: add-lora-dataset-export-skill. |
| `local-ticket-cycle.md` | Design: changes `ticket-handler-cli`, `add-ticket-api`, `add-ticket-common-format` (`add-ticket-common-format` + `tix` CLI built; `add-ticket-api` planned). `tix` CLI (`packages/tix`) thin over `tix-api`; lifecycle skill; lock/claims/journal; `tix resolve`; schema/config change loop; no transition graph, no CI, no `index.md`. → see `local-ticket-cycle.md.AGENTS.md`. See change: ticket-handler-cli; add-ticket-api; add-ticket-common-format. |
| `managed-services.md` | Managed services layer. `pi.tools` vs services; `services.json` / `services-run/<id>/` files; drivers… → see `managed-services.md.AGENTS.md`. No-start `ensure`/`exec` (`--no-start`); See change: add-app-bar-status-slot. |
| `migration/slot-pill-actions-to-folder-menu.md` | Plugin-author migration. `SlotPill.actions?: ReactNode` removed; replace with `useFolderMenuItem` +… → see `migration/slot-pill-actions-to-folder-menu.md.AGENTS.md` |
| `models/` | AI-model catalog dir (AI Search channel, by function + hardware tier). Generated by `youtube-model-catalog` skill (maintainer skill, outside this repo); `picks.md` hand-curated. → see `models/AGENTS.md` |
| `obs-studio.md` | OBS Studio plugin, `packages/obs-studio-plugin/`. `pi-obs` CLI ↔ obs-websocket. → see `obs-studio.md.AGENTS.md`. App-bar chip, chat group, `live` route, no-start bridge; See change: add-app-bar-status-slot. |
| `openspec-pipeline.md` | Contributor guide to `packages/openspec-pipeline`. Skills + one CLI, config/trust/isolation/review flow (Mermaid), no-dashboard degradation, vendoring, task tick guard. See change: add-portable-openspec-pipeline. See change: guard-task-ticks. |
| `passkey-users.md` | Passkey login + user directory ref. Enable via `auth.passkeys.enabled`; `groupTiers` fail-closed; tiers… → see `passkey-users.md.AGENTS.md` |
| `perf-ws-broadcast-load.md` | WS broadcast load harness. Measures head-of-line blocking on single browser WS. `createDrainingWs` timing-aware fake socket drives real gateway. Test-only, regression-gated. |
| `plan/electron-app.md` | Electron desktop-app plan. Bundle dashboard standalone macOS/Linux/Windows, zero prereqs,… → see `plan/electron-app.md.AGENTS.md` |
| `playwright.config.ts` | (root) Playwright config. testDir `tests/e2e`, `use.baseURL` imports `BASE_URL` from lifecycle.ts,… → see `playwright.config.ts.AGENTS.md` |
| `playwright.docs-site.config.ts` | (root) Harness-free L3 docs E2E. Builds + serves `dist` under `/docs/` via… → see `playwright.docs-site.config.ts.AGENTS.md` |
| `playwright.electron.config.ts` | (root) Playwright config for Electron-E2E suite. testDir `tests/e2e-electron`. → see `playwright.electron.config.ts.AGENTS.md` |
| `pi-settings-editor.md` | pi global `settings.json` editor (Settings → pi). REST `/api/pi-settings`. Shared schema, etag, lock + tmp+rename. → see `pi-settings-editor.md.AGENTS.md` |
| `plugin-apps.md` | Plugin React apps embedded + standalone. `<EmbeddedApp>` (`./embedded-app`), `EmbeddedAppShellProvider`,… → see `plugin-apps.md.AGENTS.md`. `app-bar-status` slot docs; See change: add-app-bar-status-slot. |
| `plugin-claim-gates.md` | `predicate` vs `shouldRender` contract for plugin claims; slot-claims invalidation store; badge-gate rule;… → see `plugin-claim-gates.md.AGENTS.md`. `app-bar-status` no-gate section; See change: add-app-bar-status-slot. |
| `plugin-intent-protocol.md` | Server-driven plugin UI. Plugins emit JSON intent trees; clients render via local primitive registry. → see `plugin-intent-protocol.md.AGENTS.md` |
| `plugin-seams.md` | Plugin authoring guide. `tool-renderer` claim fields `summary`/`icon`/`displayCategory`; manifest… → see `plugin-seams.md.AGENTS.md` |
| `plugin-ui-primitives.md` | Plugins access dashboard React primitives via runtime registry. → see `plugin-ui-primitives.md.AGENTS.md` |
| `pnpm-workspace.yaml` | (root) pnpm workspace + config source of truth (package.json `pnpm.*` ignored when this exists). → see `pnpm-workspace.yaml.AGENTS.md` |
| `team-plugin.md` | Phase 1 AI Team. `packages/team-plugin` + `packages/team-app`. → see `team-plugin.md.AGENTS.md` |
| `vendored-relay-refresh.md` | Operator page for the vendored Playwright relay: per-file provenance kinds, the non-reorderable fetch →… → see `vendored-relay-refresh.md.AGENTS.md` |
| `vitest.budget-exclude.ts` | (root) Budget switch leaf module: exports `BUDGET_TEST_EXCLUDE` (`[]` when `RUN_BUDGET_TESTS=1`); re-exported by `vitest.workers.ts` → see `vitest.budget-exclude.ts.AGENTS.md` |
| `vitest.workers.ts` | (root) Single source of truth for the vitest parallel worker target: exports `PARALLEL_MAX_WORKERS`, `resolveParallelMaxWorkers`, `BUDGET_TEST_EXCLUDE` → see `vitest.workers.ts.AGENTS.md` |
| `settings-ux.md` | Settings shell + setup. Session cards drafts, folder switches, setup memory. Settings search index + drift guard + fuzzy. Browse package details form: no in-app README, link out (D1). `ItemRow` `onOpen` stretched title button (D2). See change: settings-fixes-r2. See change: settings-search-coverage. See change: addons-package-details-dialog. |
| `provider-settings.md` | Providers env pane: detect, key-file, env PUT, masking, piReady. Package sign-in, native providers, author guide. See change: add-provider-env-config, settings-fixes-r2 |
| `publishing-plugins.md` | Publish plugin package to npm. Lockstep versioning, OIDC Trusted Publisher, erasable plugin TS. `useDockSurface()` section (hostApi `^3.1.0`). → see `publishing-plugins.md.AGENTS.md` |
| `release-process.md` | Cut release how-to. Promote CHANGELOG `[Unreleased]` → versioned, bump + tag; CI publishes npm + Electron +… → see `release-process.md.AGENTS.md` |
| `research/` | Research dossiers + explore-only spikes. Per-file rows → see `research/AGENTS.md` |
| `runtime-plugin-clients.md` | Runtime-delivered plugin clients: import map, `/host/*` shims, trustedPlugins pin. → see `runtime-plugin-clients.md.AGENTS.md` |
| `security-map.md` | Security audit: trust boundaries, gate chain, tool-call guards, findings. → see `security-map.md.AGENTS.md` |
| `service-bootstrap.md` | 3 starters (Electron/Bridge/Standalone) × 2 surfaces (GUI/shell). Tool resolution (pi, openspec, node, tsx, bridge). `DASHBOARD_STARTER` env, `launchSource` on `/api/health`. |
| `session-actions-menu.md` | Desktop session card `⋯` menu. `deriveSessionMenu` → `SessionActionsMenu`; groups… → see `session-actions-menu.md.AGENTS.md`. Relay badge no longer session-card-badge; See change: add-app-bar-status-slot. |
| `skill-atlas.md` | Skill Atlas plugin graph doc. → see `skill-atlas.md.AGENTS.md` |
| `skills-as-subagents.md` | Skill↔subagent bridge analysis. Wrap skill via thin `.pi/agents/<Name>.md` (model role, `inherit_context`,… → see `skills-as-subagents.md.AGENTS.md` |
| `slash-command.md` | Bridge routes typed `/foo` chat text to pi handlers. `parseSendPrompt` + `bridge.ts::sessionPrompt` 11-step… → see `slash-command.md.AGENTS.md` See change: update-pi-core-1-0-adopt-apis. |
| `system-one.md` | Shared decision registry. `@blackbelt-technology/pi-system-one` library (`predict` over… → see `system-one.md.AGENTS.md` |
| `ticket-boardui.md` | Design: change `add-ticket-boardui`. Read-only board plugin `packages/ticket-boardui-plugin`. Ships before Jira cutover. Moved judo-ng. → see `ticket-boardui.md.AGENTS.md`. See change: add-ticket-boardui. |
| `ticket-common.md` | Design: `tickets/` data format (format core built in `packages/tix-api`; CLI built in `packages/tix`; API, tool, board planned). Layout `tickets/<KEY>/`, events = source of truth, repo-owned unversioned schemas, free workflow, Git LFS attachments, ticket-specific FTS5 search index; `ticket_handling` T1–T9; measurements history. → see `ticket-common.md.AGENTS.md`. See change: add-ticket-common-format; add-ticket-api; add-ticket-handling-tool; ticket-handler-cli; add-ticket-boardui. |
| `ui-contract.md` | (root) Cross-screen design control plane. Single source of truth for visual consistency. → see `ui-contract.md.AGENTS.md` |
| `untrusted-plugin-ui-gap.md` | Read-only gap analysis. Untrusted plugin UI via descriptor protocol vs React path. 53% claims blocked. → see `untrusted-plugin-ui-gap.md.AGENTS.md` |
| `user-features.md` | End-user feature subset curated from features.md. → see `user-features.md.AGENTS.md`. App-bar relay/OBS chips; See change: add-app-bar-status-slot. Chat sign-in card for gh/gcloud/npm/rclone/wrangler; See change: add-mid-turn-tool-oauth. Dictation; See change: add-dictation-plugin. |
| `vitest.config.ts` | (root) Root Vitest config. `defineConfig`. Vitest 5 current. `vitest.workspace.ts` dropped in Vitest 4. → see `vitest.config.ts.AGENTS.md` |
