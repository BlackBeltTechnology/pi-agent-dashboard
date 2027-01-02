# Changelog

All notable changes to **pi-agent-dashboard** are documented in this file.

The format is based on [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

For the release workflow (including how `Unreleased` becomes a versioned section),
see [`docs/release-process.md`](docs/release-process.md).

## [Unreleased]

### Added

- **Dictate into the message box** (add-dictation-plugin): press the microphone next to Send, speak, and press Done. The text appears above the box while you speak and goes into your draft when you stop; it is never sent by itself. Choose Soniox (cloud, needs your own API key) or tinyasr (on your device, free, about 35 MB per language) under Settings, Plugins, Dictation. Works with a dashboard on another computer; the browser needs HTTPS or localhost for the microphone. The desktop app cannot record yet.
- **Plugin authors: slot `composer-toolbar-action`** (host API 3.6, add-dictation-plugin): a control beside the send button with a bounded handle on the draft, a first look at keys, and a region above the composer. `trustedWorkerUrl` gives a plugin's Web Worker an accepted URL.
- **OBS Studio in the top bar** (add-app-bar-status-slot): once an OBS is set up, a button above the session list shows from anywhere whether it is recording, has its virtual camera on, or is not running. Press it to switch the scene, record, turn the virtual camera on or off, or open the OBS panel. The chat shows the same controls in an **OBS** group. Looking at it never starts OBS, and an OBS you opened yourself is found. Controls need operate access.
- **`pi-dashboard service ensure|exec --no-start`** (add-app-bar-status-slot): attach to a managed service only if it already runs. `exec --no-start` ends its command when the service is gone.
- **Plugin authors: slot `app-bar-status` and the `AppBarChip` button** (host API 3.5, add-app-bar-status-slot) show machine-wide plugin status once, in the top bar. `session-card-badge` is for the state of one session.
- **Keep the last tool call readable** (keep-last-tool-call-open). Two new display settings, both off by default, for all sessions in Settings, Chat or for one session in its View menu: **Keep last** holds the newest tool group open until the next one starts or the turn ends, and **Open last** shows the output of the last finished call in every open group. Keep last does not open groups on phones or groups with more than 8 visible calls.

### Changed

- **Windows code signing is prepared, but not switched on yet** (windows-authenticode-signing). Once SignPath Foundation issues the certificate, stable Windows installers (x64 and ARM64) will be signed and show *SignPath Foundation* as the publisher. Until then they stay unsigned.
- **The strict Content-Security-Policy allows compiling WebAssembly** (`'wasm-unsafe-eval'`, add-dictation-plugin), which speech recognition on the device needs. JavaScript `eval` stays blocked. Scanned PDFs also decode faster under this policy.
- **Browser tabs: one button instead of a badge on every session card** (add-app-bar-status-slot). The browser relay's tab list is now in the top bar. It opens tabs in the selected session, or in the last one you used, and names it.
- **Another server opens in a new tab** (open-remote-server-in-new-tab): in a browser, picking a server in the server menu opens that server's own address in a new tab, and the current tab stays connected. A page always connects to the server it came from and is no longer switched to another one. You may have to pair once on the other server's page. The desktop app keeps opening its own window per server.
- **OpenSpec 2.5** (upgrade-openspec-cli-2): the bundled OpenSpec CLI goes from 1.14.3 to 2.5.0. Its generated skills now live in the project's `.agents/skills/` instead of `.pi/skills/`. **Update** on a folder card, or **Update all projects** in Settings → OpenSpec, moves a project's skills; until then the old ones keep working. Initialize always installs into the project, unless its `openspec/config.yaml` sets `skillsScope: global`.
- **Breaking: the `/opsx-*` commands are gone** (upgrade-openspec-cli-2). OpenSpec 2 no longer generates them, and **Update** removes them. Use the skills instead, for example `/skill:openspec-explore`. The dashboard's buttons already do.
- **The standalone extension needs Node 22.20 or newer** (was 22.19; upgrade-openspec-cli-2). The desktop app and the server are not affected.
- **Lighter reconnects** (negotiate-bridge-replay): after a short disconnect, an idle session with nothing new since it last connected no longer sends its whole history again. Update the server and the bridge extension together to benefit; mixed versions behave as before.
- **The View menu is regrouped** (keep-last-tool-call-open): seven headings with a `?` that explains the short labels, an even three-column grid, and pickers for tool groups and notifications. In Settings, Chat, "Start tool groups folded" became the **Tool groups** choice (Auto / Keep last open / Folded); a stored choice is kept.
- **Plugin authors: the client preset of `@blackbelt-technology/dashboard-plugin-runtime` needs Vite 8.4 or later** (upgrade-build-toolchain). Raise `vite` in your plugin when you update the package. If you pass extra `vite` options to the preset, rename `rollupOptions` to `rolldownOptions` and `esbuild` to `oxc`. Plugins that are already built keep working. A bundled CommonJS package that requires React now gets the dashboard's React. Check default imports of CommonJS packages: Vite 8 gives you the whole module, so write `import { Icon } from "@mdi/react"`, not `import Icon`.
- The flows plugin no longer exports `FlowGraph`, `computeLayout` and `flowStateToGraphSteps` from its client entry; nothing in this repository used them there (upgrade-build-toolchain).
- The mock site accepts Vite 6.4.6+, 7.3.8+ and 8.4+; Vite 8.0 to 8.3 are refused on the network, and `@vitejs/plugin-react` 6 is supported (upgrade-build-toolchain).
- **Faster image fitting** (upgrade-media-libs): `jimp` 2 fits a large photo in less than half the time, in the dashboard server and in `@blackbelt-technology/pi-image-fit-extension`. JPEGs keep full colour resolution, so coloured text in screenshots stays sharp.
- **Speaker identification on Windows arm64** and on older macOS and Linux versions (upgrade-media-libs): `@blackbelt-technology/pi-dashboard-video-transcription` uses `sherpa-onnx-node` 2. Stored voiceprints and cached models stay valid. The expected size of the speaker model matches the file that upstream replaced on 2026-11-19.
- `@blackbelt-technology/pi-dashboard-deck3d` uses `opentype.js` 2; decks look the same (upgrade-media-libs).
- `@blackbelt-technology/pi-dashboard-shared` uses `amaro` 2, 1.4 MB instead of 7.6 MB (upgrade-media-libs).
- `@blackbelt-technology/frontend-mockup-loop` no longer installs `eslint-plugin-tailwindcss`, which nothing loaded; `validate_mockup` reports the shadcn L1 tool as `token-lint` (upgrade-media-libs).

### Fixed

- **Editor links open the file again**: opening `/session/<id>/editor?file=…` in a fresh tab, or following such a link from another session, showed only the chat. The session's saved layout was loaded over the file the link had just opened.
- **Security: agents no longer get silent access from an outdated permission.** A stored permission for a protected folder (such as `~/.aws`, or a folder containing one, like your home folder) was ignored by the dashboard and hidden in Settings, but agents could still read and write there without being asked. Reload open sessions to apply the fix.
- **Agents use the dashboard's question tool when pi-flows is installed**: pi-flows ships its own, simpler `ask_user`, and the server moved the dashboard's extension behind it on every start. The dashboard's extension is now first in pi's package list, so several questions at once and details under a question work again. Reload open sessions to pick it up.
- Removing a worktree whose folder was already deleted outside the dashboard now says the folder no longer exists and points to "Prune stale registrations", instead of advising you to pin the repository.
- Opening a saved HTTPS server from the server menu no longer fails with "Staging socket error" (#1445).
- On a page without a port in its address, such as `https://<host>`, the server menu recognises the current server.
- **`/compact` reports its result** (#1463): the row ends as completed or failed, with pi's reason such as `Already compacted`, instead of staying "in progress". After any compaction the context size is no longer the old one; it is unknown until the next reply.
- **OpenSpec skills installed for your whole user account count** (upgrade-openspec-cli-2): a project no longer shows "skills missing" when `~/.agents/skills/` has the OpenSpec skills. Skill files in `.agents/skills/` also open from the Resources view, and session cards show their OpenSpec phase.
- **A failed OpenSpec update says why** (upgrade-openspec-cli-2): the message of the OpenSpec CLI is shown, also for each failed project after **Update all projects**.
- Relative links inside a previewed Markdown file open the linked file in the editor pane or the preview instead of leaving the dashboard (#1246).
- Answers and questions in the `/btw` side thread render Markdown, code, formulas and file links like the main chat (#1446).
- Deleting a role preset asks for confirmation first (#1238).
- The chat no longer shows empty cards for extension entries without content (#1232).
- Links inside a previewed PDF open in a new tab, and the pdf.js worker is served pre-compressed (#1454).
- The "How MCP configuration works" link in the MCP settings works again (#1214).
- **Missing messages after a dropped connection** (repair-incomplete-replay): when a connection was lost while a session was sending its history, the dashboard could keep the partial history. The next reconnect now replaces it.
- **View menu settings now reach tool groups** (keep-last-tool-call-open). A session's folded override was ignored by tool groups, and its tool-type and result overrides were ignored inside tool groups and repeated-call (×N) groups. A session that already stores such an override starts to follow it.
- The `?` help opens on the first tap on touch screens, and Escape closes only the help, not the menu around it (keep-last-tool-call-open).
- **Safer reconnects** (harden-protocol-reconnect): a turn that finishes while a session is disconnected shows once; waking a laptop no longer drops every session's connection; an action clicked while offline expires after 10 seconds with a notice instead of running later; switching servers never leaves a second connection open; errors while handling a message are logged.
- Copy buttons no longer do nothing when the browser's clipboard call hangs: after 500 ms the fallback copy runs, and a copy that still fails shows an error icon instead of failing silently.

## [0.13.0] - 2026-12-26

### Added

- **Logo and brand identity skill** (`anti-slop-logo-identity` in `@blackbelt-technology/anti-slop-frontend`): takes a logo from brief to final files with a blind reading test and a decision point before colour, and covers brand font choice and the brand guide.
- **Git-native ticket format** (add-ticket-common-format): new package `@blackbelt-technology/tix-api` with the JSON Schemas, repo templates and a pure format core (`checkTree`, `regenerate`, `readFolderState`, …) for a `tickets/` folder committed next to the code.
- **`tix`, tickets on the command line** (ticket-handler-cli): new package `@blackbelt-technology/tix` with one command per `tix-api` operation (`init`, `new`, `list`, `search`, `show`, `next`, `claim`, `release`, `move`, `link`, `unlink`, `note`, `attach`, `fetch`, `edit`, `resolve`, `validate`), a versioned `--json` contract with published schemas, and the `ticket-cycle` lifecycle skill, which moved here from `tix-api`.
- **Board reads in `tix-api`** (add-ticket-api-board-reads): `board({ keys? })` returns the workflow config and one record per ticket from one read, `preview(key)` a shortened ticket for one too large to show. Whole-tree reads run 32 at a time. A search snippet no longer cuts an emoji in half.
- **`ticket_handling` agent tool** (add-ticket-handling-tool): new package `@blackbelt-technology/pi-dashboard-ticket-cycle-extension`. Its submodule `ticket_search` finds tickets of a `tickets/` tree by words or key, with filters on their current state. No kb setup needed; `TIX_ROOT` selects a tree outside git.
- Package **job queue** (rework-addons-browse-tab): installs, removes, updates, moves and resets queue FIFO on the server, with dedupe, cancel of queued jobs (`GET /api/packages/queue`, `DELETE /api/packages/queue/:id`; MCP `list_package_queue`, `cancel_package_job`), and WS `package_queue_state` / `package_queue_drained` / `package_reload_settled`. When the queue ends, the dashboard asks once whether to reload sessions.
- The pi row updates through pi's own `pi update` with an npm fallback; its latest version comes from `https://pi.dev/api/latest-version` (npm fallback).
- First-steps **welcome tutorial** (add-welcome-tutorial): a marker-driven folder home (`.pi/home.json`, opaque-origin sandboxed frame, versioned `postMessage` bridge, trust tiers) hosts a localized (en/hu/zh-CN), themed tutorial shipped in `packages/welcome` and pinned once (`welcomeSeeded`; unpin is permanent). Live specimens + screenshots recorded by the docs-site capture pipeline (`pnpm --filter ./packages/docs-site capture:welcome`: same seeded docker harness, light + dark WebP). Upgrade: restart the server (new `/api/folder-home`, `/api/home/:dirId/*` routes).
- **Google AI Ultra sign-in** (update-pi-core-1-11-adopt-apis): pi 1.11.0's `google-ai-ultra` provider signs in from Settings ▸ Providers, with Google's logging notice, its terms link and the field for the pasted address shown together.
- pi settings: `markdown.showLinkUrls`; `codemode.inlineBudget` now defaults to `0`, as in pi. (update-pi-core-1-11-adopt-apis)
- MCP editor: pi 1.8.0's `protocol` key (`auto` / `2026-07-28`) and `oauth.clientRegistration` (`auto` / `dcr` / `cimd`) render as selects; the pi-rule mirror follows pi 1.8.0's check order and messages, and a parity test against pi's published `mcp.schema.json` catches the next schema drift. (update-pi-core-1-8-adopt-apis)
- **Roles plugin REST routes** (extract-roles-from-core): `POST /api/plugins/roles/batch` (one tab's Save: `{ preset?, set: {role: model}, remove?: [role] }`, one atomic write), `POST /api/plugins/roles/preset` (`load` / `save-as { name, fromPreset? }` / `delete`), `POST /api/plugins/roles/remove-role` and the read-only `GET /api/plugins/roles/feed`. Writes are `operate` tier, MCP-denylisted, capped at 64 KB, literal models only (no `@` → `@` chains). Role writes and the Roles section no longer need a live pi session. `GET /api/roles` and `GET /api/roles/used-by` keep their paths.
- The bridge now ships its own `browser` tool (agent-browser wrapper): one isolated browser per pi session (`--session pi-<hash>`), quote-aware arguments, own-only shutdown, CLI floor 0.41.2, one-shot start repair, relay/`file://` hints and a warning when `npm:pi-agent-browser` is still installed. Opt out with `PI_DASHBOARD_BROWSER_TOOL=off`.
- **Prompt rail beside the chat** (add-chat-prompt-rail): on desktop, one mark per prompt in a narrow gutter to the left of the chat. Hover to preview the prompt and its reply, click to jump to it, step with the buttons or the arrow keys. Hidden on phones, in narrow panes and with fewer than two prompts.
- **`/btw` side thread** (add-btw-side-thread): ask a side question while the agent works. The thread starts from a copy of the session's context, runs without tools on the session's model and never enters the main agent's context. `/btw:new`, `/btw:clear`, `/btw:inject` and `/btw:summarize` start over, discard, or hand the thread to the main agent after a preview. These commands take precedence over an installed `pi-btw`.
- **Context breakdown** (add-context-breakdown-view): click the context ring in the session header to see how the window is used: system prompt, tools, project context, skills, messages and free space. **Details** lists each tool, context file, skill and prompt section. Only sizes leave the pi process, never the prompt text. Token counts are estimates.
- **To review** (add-review-rows-to-question-stack): the question panel also lists sessions that finished, crashed or had a prompt closed and that you have not opened yet, with the reason and age. The header pill shows both counts; opening a session clears its row.
- **Agent teams in the session view** (agent-teams-docked-panel): a collapsible team panel docked above the chat, a `Team · n working` chip in the composer, and one TEAM section on the lead's session card with the teammates folded into it. Open a member to read its chat.
- **Preview lane** (move-canvas-server-chip-to-dock-lane): a dev server the agent starts now appears in a Preview lane above the message box instead of a floating chip.
- **First-run setup on the start page** (redesign-settings-ux-and-onboarding, settings-fixes-r2): usage preset, connect and test a model, default model, project folder and optional phone pairing. **Skip setup** is remembered on the device; **Run setup again** in Settings and `/setup` bring it back.
- **Settings search** (redesign-settings-ux-and-onboarding, settings-search-coverage): `/` or ⌘K finds any built-in setting by name, option, help text or config key, tolerates a typo, and jumps to the field.
- **Provider test** (add-provider-completion-test, fix-completion-test-model-types): **Test** on a connected provider sends one tiny request to prove that a model answers. It also runs once by itself after a sign-in or a saved key, which uses a few tokens. Providers that cannot be tested from the dashboard say why.
- **Model providers from installed packages** (package-registered-provider-loading, package-provider-setup, refresh-session-models-on-provider-change): the dashboard loads the providers that your global pi packages register and lists them under **From packages** in Settings ▸ Providers. **Needs setup** opens the same dialog as for built-in providers, for a sign-in or for an API key with its variables. Their models reach the pickers of open sessions without a restart. A package cannot take over the name of a provider you already have.
- **Embedded agent browser in the desktop app** (add-electron-local-agent-browser): "Electron embedded browser" is a new choice for agent browsing (`@electron`). It shows natively in the pane, pops out to its own window and docks back, and can open the page in your system browser. Server hosts without Chrome can use `chrome-headless-shell`.
- **`rg`, `fd`, `jq` and `uv` ship with the desktop app** (bundle-agent-cli-tools): sessions started by the app can use them without installing anything. Copies already on your `PATH` win. The dashboard's file search uses the bundled `rg` when the machine has none.
- **CodeGraph code search** (add-codegraph-code-plane, codegraph-project-config-wizard): new package `@blackbelt-technology/pi-dashboard-codegraph-extension` gives agents a `codegraph_explore` tool for "who calls this" and "what breaks if I change it". A Code graph panel shows the index state and has a setup wizard that writes `codegraph.json`. Needs the separate `codegraph` program; without it the tool only says how to proceed. Docker: build with `CODEGRAPH_ENABLED=1`.
- **Knowledge base page in Folder settings** (redesign-kb-folder-page-and-stale-resolver): sources, index, files and a trial search on one page with a Save bar; `/folder/:cwd/kb` redirects there. **Resolve…** starts a visible session that checks stale documentation rows and leaves the changes uncommitted.
- **Context manager, off by default** (context-manager-kernel, context-manager-blackhole-fork, add-context-manager-skill-search, adopt-pi-blackhole-0-6): new package `@blackbelt-technology/pi-dashboard-context-manager` combines retrieval tools (`context_search`, `context_get`), a fork of pi-blackhole 0.6.0 for compaction and memory, and `/context` commands. Turn it on with `PI_CONTEXT_MANAGER=1` or `context_manager.json`; it stays inactive while pi-hermes-memory, pi-blackhole or context-mode is loaded. Its **search-only skills** work on their own (Settings ▸ Library ▸ Skills): only pinned skills are listed in the prompt and the agent finds the rest with `skill_search`.
- **Portable OpenSpec pipeline** (add-portable-openspec-pipeline, dashboard-grant-pipeline-trust, guard-task-ticks): new package `@blackbelt-technology/pi-dashboard-openspec-pipeline` with the `plan-proposal`, `ship-it` and `ship-change` skills for any project, configured in `.pi/openspec-pipeline.json` by a setup wizard. Its commands run only after you trust the config, in a terminal or with **Review & trust** in the dashboard or the desktop app. A guard holds agents to one ticked task per tool call (`tasks.tickGuard`: `block`, `warn` or `off`).
- **Semantic search for the knowledge base, off by default** (add-omni-embedding-retrieval, add-kb-semantic-annotation-plane): new package `@blackbelt-technology/pi-dashboard-omni-embed` runs a local embedding model (about 11 GB). `kb embed`, `kb search --hybrid` and `kb omni-search` use it for text, images, PDF pages, audio and video. Separately, `kb annotate` lets a model propose typed metadata for documents, which you approve or reject. The agent's `kb_search` tool is unchanged.
- **Suggest with AI in the pull request dialog** (add-ai-pr-description): fills in a title and description from the commit messages and the list of changed files. File contents are not sent, and you edit before creating the pull request.
- **Choose which pi to run from one list** (pi-runtime-install-registry): the built-in pi, installs found on the computer and installs you add by path. The choice is applied with Save; versions below the floor are shown but cannot be selected.
- **Google access changes in one step** (batch-google-product-changes): edit several product levels, then **Apply** them together with at most one Google sign-in.
- **Restore missing plugin bridges** (warn-missing-plugin-bridges, fix-plugin-bridge-entry-loss): Settings ▸ Add-ons ▸ Needs attention and Doctor report plugin bridges missing from pi's `packages[]`, and **Restore** puts them back after a backup.
- **Blender modelling, rendering and craft skills** (add-sculta-modelling, port-blender-craft-skills): `pi-blender` adds the Sculta modelling tools, a `render` tool (Jolteon, or your own Blender with Cycles), and eight craft skills for hard surfaces, materials, lighting, cameras, people and animation, run by `blender_craft` or `pi-blender craft`. Sculta and Jolteon are downloaded on first use.
- **Speaker names from a meeting video** (add-speaker-names-from-video): `pi-voiceid frames` names transcript lines from the highlighted tile of a Google Meet or Teams recording, on your machine. The result is usually partial. `pi-voiceid forget --name` now also removes the unnamed voice data stored from that person's recordings.
- **New skills:** `deepen-modules` and `domain-glossary` in the engineering disciplines package (add-deepen-modules-and-domain-glossary-skills); code-first game assets in the new package `@blackbelt-technology/pi-dashboard-skap`; an optional actors and permissions view in the `rebuild-package-diagrams` catalog; a `build-lora-dataset` export command and a session step table in `session-distiller` (add-lora-dataset-export-skill, add-session-step-table).
- **End-user documentation** at https://pi-dashboard.dev/docs/ with recorded screens and animated walkthroughs (add-end-user-docs, add-public-docs-animated-tutorials).
- **For plugin authors:** public capability routes and `ctx.requestPrincipal` for trusted plugins (add-plugin-capability-routes), route tiers declared in the manifest with `operate` for undeclared routes (plugin-declared-route-tiers), per-OS requirements and supported `platforms` (add-platform-scoped-plugin-requirements), plugin-scoped slots `plugin:<owner>:<slot>`, and a worktree option when spawning a session (make-worktree-add-async).

### Changed

- **BREAKING (behavior): logs of ended headless sessions are emptied after 7 days** (harden-log-retention-and-meta-writes), or earlier, oldest first, while all keeper logs together exceed 1 GiB. The check runs at start and hourly; files are emptied, never deleted, and running sessions are not touched. To keep them, set `keeperLog.retentionDays` and `keeperLog.maxTotalBytes` to `0` (`keeperLog.sweepIntervalMinutes` sets the cadence).
- `server.log` is bounded (harden-log-retention-and-meta-writes): at 50 MiB (`serverLog.maxBytes`, `0` disables) its content moves to `server.log.1` and the file restarts empty.
- **Automation run sessions are named after the automation and its start time** (`nightly 2026-01-05 07:03`, server-local time), so runs of the same automation can be told apart.
- **Google accounts: nothing is preselected when you connect an account.** Gmail, Calendar and Drive used to be ticked; now you tick the products the agent may use, and **Continue with Google** stays disabled until you do.
- **BREAKING (REST):** package routes no longer answer the busy `409`. `/api/packages/{install,remove,update}` answer `202 { operationId, position, deduped? }`; `move` / `reset-to-npm` add `operationId` and `position`. `/api/pi-core/update`, `/api/packages/cleanup`, `/api/addons/:id/toggle` and `/api/runtime/update` wait in the queue instead of failing busy. (rework-addons-browse-tab)
- **BREAKING (WS):** `package_operation_complete` no longer carries `sessionsReloaded` (`package_queue_drained` reports the end of the queue) and gains `cancelled?`. `pi_core_update_complete` is unchanged. (rework-addons-browse-tab)
- npm permission hint for pi core updates is now `sudo npm install -g <pkg>@latest`.
- **BREAKING (pi events):** `role:resolve-model` is removed. Resolve any model ref through `model:resolve`; `@` refs are answered by an alias provider (the roles plugin). (extract-roles-from-core)
- **BREAKING (WS / bus-client):** the `request_roles`, `role_set`, `role_remove`, `role_preset_load`, `role_preset_save` and `role_preset_delete` verbs are removed from the server, the ACP bridge and `@blackbelt-technology/pi-dashboard-bus-client` (`request_roles` is gone from its public verbs). Use the roles plugin REST routes; a stale client sending an old verb gets the unknown-type path (no throw, socket stays open, nothing written). (extract-roles-from-core)
- **Role refs need the Roles plugin** (extract-roles-from-core). Core resolves only literal `provider/id[:level]` refs; with the roles plugin disabled or uninstalled every `@role` ref fails with `No alias provider answered "@role".`, the composer pickers show no Role tab, an `@role` Default model spawns on pi's own default with a warning, and auto-naming stops with its "no naming model is configured" text. `list_roles` / `update_roles` session tools now come from the roles plugin bridge (same JSON, same `providers.json` bytes).
- `@role:<level>` refs now resolve session-side (the level overrides the role's own); before they threw inside `model:resolve` and left the probe empty. (extract-roles-from-core)
- `PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE=1` also keeps the roles bridge out of pi's `packages[]`, so pi sessions have no `@` alias provider: session-side `@role` refs (subagent / tool models, an `@role` Default model applied by the bridge) fall back to the no-provider behaviour. Server-side resolution (spawn, briefs, Settings) still works. (extract-roles-from-core)
- **macOS code signing + notarisation** (macos-notarization): the `electron-forge package` step now signs (hardened runtime, `entitlements.plist`) and notarises via an App Store Connect API key or Apple ID, the DMG is notarised + stapled, and the build verifies `codesign`/`spctl`. Gated on `APPLE_IDENTITY`; stable release tags fail early when signing secrets are missing (prereleases warn). Setup + rollback: `docs/release-process.md`.
- **Live previews get their own origin by default (tier 3 port pool `18600-18699`).** Without any `liveServer.previewOrigins` config, a signed-in browser that opens the dashboard by its LAN IP now gets a preview on `http://<ip>:<port>` (root-absolute assets and Vite dev servers work) instead of the `/preview/<pid>/` path. Nothing listens until a preview is opened. If you reach the dashboard through a forwarded or published port inside `18600-18699`, tier 3 is disabled for you with a log line naming the key, or set `liveServer.previewOrigins.portPool: "off"` to opt out explicitly (an invalid value also disables it and never falls back to the default). IP origins on ports `18600-18699` are now treated as preview origins on every IP host (never routed to the dashboard, never CORS-admitted), and the dashboard page CSP no longer allows `http://127.x:*` frames. Refused `/live/<id>/~c/…` and `/preview/…` requests are logged as `reason=capability-unvalidated`. In the Docker image the range is on by default but only mints for a `Host` IP the container owns; see `docker/README.md` "Live previews".
- **BREAKING (publishable peers):** pi floor, pin and every `@earendil-works` pi peer move to `1.11.0` (`>=1.11.0`, optional), `pi-agent-core` included. Sessions on an older pi still connect and show the below-floor warning. (update-pi-core-1-8-adopt-apis, update-pi-core-1-11-adopt-apis)
- `minimatch` raised to `^11.0.13` in `shared` and `extension` (pi's version, GHSA fixes); an `enabledModels` pattern minimatch rejects now counts as no match instead of throwing. (update-pi-core-1-8-adopt-apis, update-pi-core-1-11-adopt-apis)
- **Choosing a file from the composer's `@` list inserts its plain path** (`src/a.ts`, `./` before a name starting with `!` or `@`): pi 1.11.0 reads a leading `@` as part of the file name. `/view @file` and directories keep the `@`. (update-pi-core-1-11-adopt-apis)
- Providers pi can only sign in to (`google-ai-ultra`, `openai-codex`) no longer offer an API-key entry: pi cannot use such a key and it blocked the real sign-in. An entry with a stored key stays, so the key can be removed. (update-pi-core-1-11-adopt-apis)
- **Google accounts: groundwork for the built-in pi-dashboard.dev sign-in** (ship-google-builtin-app). The built-in client IDs stay empty until Google verification is approved, so nothing changes for sign-in yet. A release check (`builtInProblems`) rejects placeholder or malformed built-in clients, and remote requires local. A Google-rejected built-in client (`invalid_client`, deleted or disabled) now ends with the new `client_rejected` code and offers organisation sign-in instead of a transient error; Gmail tools show the same message. The data-use notice can be accepted from a remote browser when the return-page client is offered there. The return-page switch is offered only with a public dashboard address and returns to the product choice with Gmail off. `gdrive_pick` and `/picker-token` refuse at once with `picker_unavailable` until file picking ships (`PICKER_SHIPPED`), and the Drive level is labelled **Files the agent creates**. The pi-dashboard.dev privacy policy and terms are filled in, and the site deploy fails on leftover `[[placeholders]]`. Upgrade: restart the server.
- `pi-agent-browser` is no longer in the recommended extensions; install the CLI with `npm install -g agent-browser && agent-browser install`. Migration: remove `npm:pi-agent-browser` from `packages` in `~/.pi/agent/settings.json` (keep it if the bridge is disabled or `PI_DASHBOARD_BROWSER_TOOL=off`). The new tool does not support Windows yet.
- **Settings search for plugins, and role presets** (settings-hotfix): plugins can declare `searchEntries` in `pi-dashboard-plugin` (`label`, optional `configKey`, `keywords`) to appear in Settings search and jump to a field via `configKey` on the shared `settings-fields` components. Roles: `role_set` / `roles:set` accept optional `preset` (writes a non-active stored preset alone); `roles:preset-save` accepts optional `fromPreset` (copy a stored preset; refuses existing names).
- **Upgrade: run `npm run reload` after upgrading.** Pi sessions keep the old bridge until reload. Old bridge ignores `preset` (non-active-tab edit lands in live roles and the active preset) and `fromPreset` (`+` copies live roles and can overwrite an existing name).
- **BREAKING (behavior): sessions no longer reload by themselves after add-on installs, removals or pi updates** (addons-queue-strip-and-result-banners). When the queue ends, the dashboard asks **Reload all sessions?**; **×** leaves sessions on the old code until you reload them. The answer applies to every open browser (`POST /api/packages/queue/reload` with `{ endId, reload }`).
- **BREAKING (REST): `POST /api/git/worktree/init` no longer records trust** (worktree-init-confirm-over-ws). A request with `confirmHash` answers `400 confirm_over_ws`; this includes the MCP tool `git_worktree_init`. Confirm with the new WebSocket message `worktree_init_confirm` from an operator connection, then call the route to run the script. Approving now needs operate tier instead of control. In the dashboard, approving also works from the compact folder chip, and a refused approval says why.
- **BREAKING (plugin host API 3.x):** the `automation-action-editor` slot is removed; claim `plugin:automation:action-editor` instead (decouple-automation-plugin-core-hooks). Separately installed plugins that declare `hostApi: "^2.x"` are refused until they declare `^3.0.0`. Bundled plugins are not affected.
- **BREAKING (WS / bus-client):** the core `roles_list` message is gone; the roles plugin sends its role list as a plugin message (decouple-roles-plugin-bridge-wiring). The long-unused `architect_prompt_response` verb is removed too (externalize-flows-and-subagents).
- **BREAKING (health output):** `droppedFrames.deferredSubagentFrames` in `/api/health` is replaced by `deferredFramesByOwner`, a count per plugin (externalize-flows-and-subagents).
- **BREAKING (skill scripts):** `redact.py` (`footage-redaction`), `register-workspace.sh` and `grep-tui-surface.sh` (`dashboard-plugin-scaffold`) are now `.ts` files, run with `npx --yes tsx`. The old paths are removed. (port-skill-scripts-to-typescript)
- **BREAKING (`mock-decide`):** `mock-decide accept` refuses a mock without a current passing `mock-check` record. Run `mock-check <id>` first. (mock-site-load-budget)
- **Reload waits for running work** (fix-reload-during-run): a session that is working, compacting, retrying, or running a flow or background subagent is never killed by a reload. The reload is queued, runs once the session is idle, and is dropped with an error after 10 minutes. The chat history stays in place.
- **Settings and Folder settings redesigned** (redesign-settings-ux-and-onboarding, settings-window-viewport-size, settings-fixes-r2, fix-session-cards-layout-width): Settings is now global only and opens in a larger window. "Directory Settings" is **Folder settings**, opened from the folder's cog menu, and marks each row as inherited or set in this folder. Trust presets set host access, sign-in and tunnel together. Session cards has Normal and Focus mode tabs with a live preview, and its global changes now apply with Save. Old page links redirect.
- **Add-ons ▸ Browse** (addons-browse-hide-installed, addons-package-details-dialog, fix-addons-browse-schema-drift): installed packages are hidden, one **Install** menu installs the suggested or all missing ones, and a click on a row opens package details with links to npm and the repository. The in-app README view is removed.
- **Notifications share one stack** (addons-queue-strip-and-result-banners): banners no longer overlap, each can be closed, and while Settings is open they sit at the bottom of the page.
- **Return on a touch device inserts a new line** (mobile-enter-newline): send with the Send button, or with Ctrl/Cmd+Return. On desktop Return still sends. A **Send** button also shows beside **Stop** while the agent works.
- **Older images are sent to the model as small thumbnails** by `pi-image-fit-extension`: the newest two stay at full size, older ones become JPEGs of at most 512 px. The session file is not changed. Set `PI_IMAGE_FIT_KEEP_RECENT=0` to keep all images at full size.
- **Background subagent cards** (add-designed-subagent-cards, dock-background-roster-rows): full results, failures and run details open in place, and the lane above the message box uses the same rows.
- **One Advanced section in the provider dialog** (merge-provider-env-into-advanced): environment variables moved to Advanced ▸ Variables.
- **Less work and traffic, faster start** (fix-monaco-eager-preload, lazy-load-route-views-and-previews, reduce-live-stream-bandwidth, reduce-client-per-event-cost, bound-client-session-memory, reduce-server-main-thread-work, async-git-operations-on-http-routes, chunked-jsonl-header-scan): the code editor, file previews and secondary pages load only when opened, text streaming in hidden chats is held back, large browser messages are compressed, long chats use less browser memory, and Git actions no longer pause the server.
- The editor has a collapse knob on its divider, and the session list can be made up to 800 px wide.
- `list_models` returns one model per line to save context.
- The `pi-spec-driven` workflow schema adds planning rules for proposals, designs and tasks. Projects that use it are offered an **Update**; nothing changes until you accept it. (add-workflow-schema-planning-rules-patch)
- Live mock site (`frontend-mockup-loop`): scripted panes play only after you click Play and pause when out of view, decided mocks are closed, a failing mock no longer blanks the page, and starting the site twice returns the running one. (redesign-settings-ux-and-onboarding, harden-mock-site-lifecycle, fix-mock-site-stability, mock-site-load-budget)

### Fixed

- Session metadata is no longer lost when the disk is full (harden-log-retention-and-meta-writes): a failed `.meta.json` write is retried, up to 60 s apart, until it succeeds, and no longer aborts the save of other sessions.
- A provider quota failure is logged when it starts, changes or ends, not on every poll (harden-log-retention-and-meta-writes).
- **Security: path guards follow pi 1.11.0's path rules** (update-pi-core-1-11-adopt-apis): pi now opens `@link` and names with Unicode spaces as written, and `edit`/`ls`/`find`/`grep` also try the filename variants only `read` tried. The path gate, the containment guard, the credential guard and both teammate guards judge a path as pi 1.11.0 and as an older pi read it, and the stricter answer wins. A teammate's skill allowlist now looks at the real file, so a link with another name no longer reads an ungranted `SKILL.md`.
- With an `openspec` CLI too old for `status --all`, a change without `.openspec.yaml` now follows the project's default schema, so its `dependencies` artifact is no longer missing.
- AgentControl wait card: a running agent row with a long title (an agent's full description) now truncates with a tooltip instead of overflowing the card and adding a horizontal scrollbar.
- Path gate: a session resumed from outside its default folder (pi 1.8.0 reports the cwd's default session directory) can read its own transcript folder without a prompt; the gate's roots refresh once pi lazily creates the session directory. (update-pi-core-1-8-adopt-apis)
- **macOS update ZIP packaging.** Each macOS build now ships a per-arch update ZIP (`PI-Dashboard-<version>-<arch>.zip`) next to the DMG, and `latest-mac.yml` lists it. Before, no release carried a package a Mac could install in-app. In-app installation on macOS still needs Developer-ID-signed builds (the separate `macos-notarization` change); until then Squirrel.Mac rejects the update and the new dialog says so. The release fails before publishing if the macOS metadata misses a ZIP or carries a wrong hash, size or version. A failed update after you click **Download** now shows a dialog with the cause, the log path and a link to the Releases page instead of doing nothing.
- **In-app updates never worked in a shipped release; reinstall once by hand.** From v0.2.0 through v0.12.1 the packaged app could not load its updater: "Check for Updates…" answered "Updater unavailable", no scheduled check ran and the update log was never written. The updater now loads on every platform, logs `auto-updater ready`, and names the log file if it cannot load. No installed version can update itself to this one, so install the next release manually (DMG, AppImage or Windows installer); later releases then update in-app. On macOS that also needs a Developer-ID-signed release on both sides: installing an unsigned build does not enable in-app updates. This supersedes the 0.12.1 note about Windows-on-ARM machines that "auto-updated to 0.12.0". (fix-electron-updater-packaging)
- `browser` tool: `eval "…"` and quoted arguments work, shutdown no longer closes other sessions' browsers.
- **Default model follows role changes live** (#1358, extract-roles-from-core): with an `@role` Default model, switching preset or reassigning the role updates the Default model page and pickers in every open tab without a reload; `defaultModel` stays `@role`.
- Role writes against a corrupt `~/.pi/agent/providers.json` are refused (the file is quarantined, `409`) instead of overwriting it with only the role keys and wiping provider credentials. Every role write (REST route or `update_roles`) leaves the file `0600` and fsyncs it. (extract-roles-from-core)
- **Image-heavy sessions no longer reset over and over with "No messages yet"** (bound-bridge-event-payloads): the bridge stops sending the whole conversation with every turn and shortens messages above 64 MiB.
- **Context usage uses the real window size** (authoritative-context-window, custom-provider-metadata): models with a 1M window no longer show as 200k after a reconnect or restart, and custom endpoints that report `max_model_len` or `context_window` get their true limit.
- **An open tab recovers after an update** (fix-stale-chunk-recovery): it reloads once, or offers **Reload**, instead of showing an error or a white page. Desktop windows retry a failed page load.
- **pi's `settings.json` is safe at startup** (preserve-settings-file-identity): a file that cannot be parsed is left alone instead of being replaced, and symlinks and permissions are kept.
- **Plugin bridges no longer disappear from pi's `packages[]`** after a restart, install or move (fix-plugin-bridge-entry-loss). Switching between a development checkout and the installed app no longer reports a bridge path conflict, and bridges whose file is gone are not added again.
- **Reload or stop never hits another session**: after a server restart a session could be linked to another session's process.
- **Local sessions reach the dashboard's MCP server when sign-in providers are configured** (fix-mcp-oauth-gate); before, it showed as failed.
- **Large repositories: creating a worktree no longer fails after 15 seconds** (make-worktree-add-async), and it no longer blocks the server.
- A background subagent that is steered after it finished shows as running again, with its new result (subagent-multi-run-liveness).
- Worktree setup and project init (fix-worktree-init-hooks): Homebrew is found on Apple Silicon, the Go check works offline and leaves `go.mod` and `go.sum` alone, and Maven projects build with `./mvnw` when present, multi-module ones included.
- File links with accented letters open the right file, and an approved path that does not exist now says so.
- The provider test and other server-side model calls send a session id, so OpenCode Go no longer rejects them.
- Additional fixes: a change created by the agent attaches to its session once it appears; deleting an OpenSpec group keeps the order of the others; multi-line questions keep their paragraphs and lists; the model picker shows long names and opens upward when space is short (fix-model-selector-flip-threshold); an early click on a folder warning chip is not lost (fix-folder-banner-chip-lost-click); the `kb` index waits for a lock instead of failing, and its database files are git-ignored; the Hermes memory page accepts the 0.14.2 settings; the Blackhole page shows session fallback as off by default (fix-blackhole-plugin-session-fallback-default); the image-fit footer message disappears after 10 seconds; Doctor names the right Git Bash on Windows (sync-pi-shell-git-on-path); the desktop app clears an old runtime failure once that runtime works; two Claude Code plugin starts at once launch one dashboard; session links are correct with Homebrew's `base64`; `deck3d check` no longer times out without a GPU; the project template names the right `openspec` command.

### Security

- **BPMN/DMN viewers and parsers re-vendored** (revendor-bpmn-assets): the `bpmn-package-explorer` skill ships `dmn-js` 18.2.0 (ReDoS GHSA-827x-p4p3-vpw8), `moddle-xml` 13.0.0 (GHSA-x3vc-q6mj-47vp, GHSA-7f6h-27xg-f2fh) and `bpmn-js` 18.33.1. `scripts/vendor.mjs` now checks the hash of every vendored file.
- `GET /api/sessions/:sessionId/entry/:entryId` checks the session's owner, like the other session routes (add-designed-subagent-cards). Before, another signed-in user could read an entry of a session they do not own.
- The temporary copy of pi's `settings.json` is created readable by its owner only (harden-settings-temp-file).

## [0.12.1] - 2026-12-05

### Added

- **Manual Discord re-announce.** A new `Announce release` workflow (dispatch with a release tag) posts the notes of an already-published release to Discord, for releases finished outside the normal pipeline.

### Fixed

- **Gateway socket unbind no longer deletes a replacement socket.** Shutting down the server compares the socket file's device, inode and change time before removing it, so it never deletes a socket that a newer server created and that reused the same inode. This fix shipped in the 0.12.0 desktop apps but was missing from the 0.12.0 npm packages.
- **Windows auto-update serves each architecture its own installer.** The release now publishes one `latest.yml` listing both the x64 and arm64 installers (x64 first), checked against the installer files before the release goes public. Before this, one architecture's update metadata overwrote the other's.
- **Windows on ARM: reinstall once.** If your Windows-on-ARM machine auto-updated to 0.12.0 before the 0.12.0 metadata was corrected, it now runs the x64 build under emulation and will keep updating to x64. Install `PI-Dashboard-Setup-0.12.1-arm64.exe` once by hand to switch back to the native build.

## [0.12.0] - 2026-12-03

### Fixed

- **Release darwin-arm64 legs run on `macos-latest`; the runtime assets are rehearsed every night.** GitHub no longer schedules `macos-14`, so the darwin-arm64 Electron and runtime-asset legs of a tag run would never start; both now use `macos-latest`. The release `runtime-asset` job moved into the reusable `.github/workflows/_runtime-asset.yml`, which the nightly also calls against a loopback Verdaccio (no upload, no public write), so a Windows `tar` failure surfaces the next morning instead of at release time. The no-bash-on-Windows lint now also covers flow-style and `fromJSON` matrices, `defaults.run.shell` and unnamed steps; the bash it found in `_electron-build.yml` and the `ci.yml` `blender-real` job is gone. See change: rehearse-runtime-asset-matrix.
- **`npm install -g @blackbelt-technology/pi-agent-dashboard` works on npm 12 again.** npm 12 defaults `allow-remote=none` and rejected the server's `xlsx` URL-tarball dependency with `EALLOWREMOTE`. SheetJS 0.20.3 (the patched build; the registry copy stops at the vulnerable 0.18.5) is now vendored unmodified under `packages/server/vendor/xlsx` with sha512 provenance, so the published install graph has no remote dependency and `cdn.sheetjs.com` no longer needs to be allowlisted. `verify-release-deps.mjs` rejects any remote/git dependency spec, and the release smoke gate installs the packed tarballs under npm 12 defaults.
- **A running flow survives a dashboard restart, and an aborted run stays closed** (`@blackbelt-technology/pi-dashboard-flows-plugin`). Flow events are now reduced per run, so runs whose `seq` interleave after replay no longer corrupt each other, and the flow slot shows the latest-started run. The flows bridge reports the run active in pi as a `flow_run_snapshot` whenever the server asks for reports, so the live run reattaches with its cards after a restart or a windowed replay. Clicking Abort (panel or pill) also closes the run by `runId`, so it never reopens. See change: fix-flow-reattach-per-run-state.
- **Mock site: ring lines are never cut or covered, and never move the layout** (`@blackbelt-technology/frontend-mockup-loop`). The ring is drawn as a 2px line 2px outside the part (was a 3px outline 4px out) above the part's children and neighbours; at a pane edge or a clipping box it is drawn just inside, and it adds no scrollable overflow. A keyboard-focused ring shows a thicker accent line, also with Highlights off. Existing mocks change look, never layout.
- **Mock site: scripted panes no longer scroll the page or grow while looping** (`@blackbelt-technology/frontend-mockup-loop`). Focus and `scrollIntoView` inside an embedded pane (the runner's clicks and the mocked components' own calls) scroll only the pane, never the reviewer's page. A scripted pane first measures one fast loop behind its loading line, then appears at its tallest height and keeps it; the health bar stays one line.
- **Saving an automation keeps it disabled.** The editor now carries keys it does not show (`disabled`, `maxConcurrentSpawns`) through Save instead of silently re-arming a disabled automation.
- **CSP violation reports now reach the dashboard on plain-http installs.** Chromium and Firefox dropped every report while the policy carried `report-to` + `Reporting-Endpoints`, so the `/api/health` `cspReports` counters stayed at zero. Dashboard and live-preview policies now use `report-uri` only.

### Added

- **Plugin host API 2.2.0: tool-row seams and the shared status pill.** `tool-renderer` claims may declare `expandWhenComplete` (an exported sync predicate that opens a completed row, including after a burst reopen, unless the user toggled it) and receive an optional `startedAt` prop; `@blackbelt-technology/dashboard-plugin-runtime` exports `StatusPillView`, `PILL_STATES`, `PillState` and `StatusGlyphEntry` (the agent-teams glyph + label pill, markup unchanged). A collapsed `AgentControl` row now reads like "Wait bg-12f7db · until all" with the robot icon. Change: `add-agent-control-renderer`.
- **Mock site: Locate frame** (`@blackbelt-technology/frontend-mockup-loop`). A mock declares `locate`: the whole app page and the user's path from the landing view to the reviewed part. The site shows it first (`#<id>/locate`, phone walk `#<id>/locate-phone`; not counted as a frame, existing refs unchanged) as a looping walk with pointer and captions, scaled to the review column, ending on a new `spot` script step that dims the page except the part and labels it `You are here: …`. A mock without it shows `NO LOCATE` (also `NO PHONE LOCATE`, `LOCATE WITHOUT SPOT`, `SPOT WITH UNLESS`) in the problem list, its sidebar entry and its title. `mock-check <mock-id>` reports those and runs the Locate and every scripted frame, one line per pane with its mean loop time. `npm run check:mockups` also reports added or edited mocks without Locate. Dashboard mocks build Locate from the shared real-shell page `@locate/dashboard-page.tsx`.

- **Agent teams: OpenSpec team templates.** Two bundled templates, `openspec-group` (one teammate and one worktree `.worktrees/os-<change>` per change of an OpenSpec group, launched lazily by the server, completion gated on the change being shipped, `ResourceLock` `harness` mutex, relaunch route `POST /api/plugins/agent-teams/openspec-relaunch`) and `openspec-apply` (tasks seeded from `tasks.md` with `<!-- after: -->` hints plus a `reviewer`, the runtime is the sole writer of checkboxes). Seven `openspec*` config keys. The plugin reaches dashboard REST through the new host service `host.localRequest` (loopback request with a local-credential proof, fixed route allowlist) so worktree creation and checkbox sync work under `requireLocalProof`. See `docs/agent-teams.md`.

- **Mock site step controls** (`@blackbelt-technology/frontend-mockup-loop`). A paused scripted pane gets ◀ / ▶ to step back and forward one step at a time; the caption names the step it rests after (`0/N start` at the beginning). Back remounts with fresh fixtures and replays the earlier steps silently.
- **Default model can follow a role.** Settings › Sessions › Default model has Models | Roles tabs; picking a role saves `@role` and new sessions start on whatever that role resolves to in the active preset, so loading another preset changes the next new session's model with no Settings edit. The thinking level adopts the role's level until you pick one. A hint names the active preset and resolved model; an unassigned role warns and new sessions fall back to pi's own default. pi's `settings.json` default is re-mirrored when the role's resolution changes. Rollback: re-pick a concrete default model before downgrading.
- **Mock site `Highlights` switch.** The top bar has a checkbox that hides every ring outline, badge and tip (shell and phone panes, no reload); the choice persists in `localStorage`.
- **Queued subagents and per-subagent stop.** Subagent calls past the limit wait in a visible queued state instead of failing. Each subagent has a stop control: `POST /api/plugins/subagents/stop` (operate authority; emits `subagents:stop`). Set the limit in Settings → Plugins → Subagents → **Max parallel subagents** (default 4, `0` = unlimited, applies live).
- **Live-component mock site** (`@blackbelt-technology/frontend-mockup-loop`). Mocks render the app's real components in Current | Proposed frames, with numbered rings around the elements that change, a page decision stored next to each mock in git, and a link for every page, frame, side and ring. New `serve_mock_site` tool and `mock-decide` CLI, with which the agent records accept or reject. Rejected mocks are never offered when a proposal adopts mockups; accepted ones are offered first. The dashboard's own mock site: `npm run mocks`.
- **Mock site: exact app environment, fixtures and scripted interaction** (`@blackbelt-technology/frontend-mockup-loop`). The mock site starts through the project's own launcher and inherits the app's build config (aliases, plugins, CSS, defines): declare `"mockSite": { "launcher", "config" }` in `package.json`, or a root `vite.config.*` is detected. `mockups/mock-site.config.ts` is now an optional options object (`defineMockSite`; build plugins are refused). Mocks can declare network `fixtures` for HTTP and WebSocket (fresh per pane and per loop; unanswered requests are listed as missing fixtures), a `surroundings` app shell shared by both panes, and a `script` of real clicks / typing on the real components with a visible pointer, captions, a fixed-start clock and looping (reduced motion shows one live pane per step, linkable as `#<id>/<frame>/<side>/step-<k>`). New CLIs: `mock-capture` (record HTTP traffic as redacted fixtures; refuses to write a surviving secret), `mock-check` (headless loops, non-zero on a failed loop), `mock-video` (record one loop). `score_mockup` and `mock-video` fall back to an already-installed Chromium build when Playwright's pinned one is missing. Advisory `npm run check:mockups -- --base <rev>` reports new static mock boards without a `STATIC.md` exception. The dashboard's own mocks inherit `packages/client/vite.config.ts`.
- **Claude subscription compat switch.** Settings › Providers asks "Keep Claude requests on your subscription?" after an Anthropic subscription sign-in, and the `anthropic` row carries a switch (off by default; Landing Step ① shows a notice while it is off). When on, the flows-plugin bridge rewords two lines of pi's built-in docs prompt section ("pi itself", "pi packages") for `anthropic` runs in the main session and in pi-flows agents, so requests count against the Claude subscription instead of extra usage. Tool names are no longer renamed. New routes `GET/PATCH /api/preferences/claude-subscription-compat`.
- **pi-flows 0.10 in the flows panel.** A fan-out step shows one group card with a card per item and an ok / failed count, so a failed item is no longer hidden by a later success. A multi-route decision shows the routes it chose (with item counts) and marks the other branches "not taken". Untaken steps read **skipped** instead of staying pending. The graph adds short words after each step name (`skipped`, `x3 (1 failed)`, the chosen route). The YAML preview keeps object-form branches (`{ to, means }`, `{ to, for_each }`). Older pi-flows keeps working.
- **Graph-first flow panel.** The expanded panel shows the header and the graph; every agent card sits in an **Agent cards** section, collapsed by default, whose header shows the step count and done / running / failed / skipped counts. Clicking a graph node opens the section and scrolls to that card. The section's open state is remembered per session.
- New flows plugin route `POST /api/plugins/flows/control { sessionId, action, flowName?, task?, enabled? }` (operate). Actions: `flow.abort`, `flow.toggle-autonomous`, `flow.dismiss-summary`, `flow.run`, `flow.delete`, `flow.set-edit-mode`. MCP tool `flows_control`.
- Plugins can declare the persisted session entries they own (`pi-dashboard-plugin.replayEntryTypes`); the dashboard replays them on reload and never shows them as generic custom rows. `/api/health` gains `pluginEntries` (declared replay types, replayed plugin entries, rejected plugin actions).
- **"Turn on / Turn off edit mode for this project"** in the session actions menu (flows). It is the only way the dashboard changes a repo's flows edit mode: pi-flows writes `flows.editFlow` to that repo's `.pi/settings.json`, and the project value then overrides the global default. Every session in the same folder updates.
- **Google accounts (Google Connect)** — new `@blackbelt-technology/pi-dashboard-google-plugin`: one place (**Settings → Google accounts**) for Google OAuth clients, accounts, per-product grants and server-side token leases. Built-in pi-dashboard.dev app (ships empty until Google verification) or your own Desktop/Web clients linked to email domains; local, paste, own-callback and return-page sign-in paths. Set `PI_GOOGLE_DEFAULT_CLIENTS=off` on server deployments to disable the built-in app (`PI_GOOGLE_REMOTE_RETURN=off` disables return-page sign-in).
- **New agent tools** for Calendar (`gcal_*`), Drive (`gdrive_*`), Docs (`gdocs_*`), Sheets (`gsheets_*`), Slides (`gslides_*`), Tasks (`gtasks_*`) and Contacts (`gcontacts_*`), all taking an `account` argument, confirmed on write, with bounded 429/5xx backoff and classified 403s (`api_disabled`, `scope_insufficient`).
- **pi-dashboard.dev site pages for Google verification:** `privacy.html`, `terms.html` (text pending legal review) and the static OAuth return page `oauth/return.html` (meta-CSP pinned by sha256; never stores tokens).
- **Agent teams: a lead pi session can run named teammates with a shared task list and mailbox** (`@blackbelt-technology/pi-dashboard-agent-teams-plugin`). The new bundled `agent-teams` plugin gives every session Claude-Code-style team tools (`TeamCreate`, `TeammateSpawn`, `SendMessage`, `TaskCreate`/`TaskList`/`TaskGet`/`TaskUpdate`, `TeamStatus`, `ShutdownRequest`/`ShutdownResponse`, `TeamDelete`), mail delivery between sessions, a shared task list and an idle / shutdown handshake. The dashboard adds a Team view, mail cards, tool renderers, a badge and user controls. Teams can start from file-based templates (`<cwd>/.pi/teams/<name>.md`, `<piAgentDir>/teams/<name>.md`) with teammate types, hooks and plan approval. Teammates can also run in-process on `pi-dashboard-subagents` 0.9.0 (`teammateMode`, default `session`) instead of as their own pi session, which is lighter and spawns faster. See changes: add-agent-teams-core, add-agent-teams-ui, add-agent-teams-templates-hooks, add-agent-teams-in-process.
- **Self-improvement memory (SIM)** (`sim-extension`, `sim-plugin`). A new pi extension records why harness edits (`AGENTS.md`, `.pi/skills`, `.pi/agents`, global pi skills and settings) were made, what they were meant to fix and whether they worked, per project and model, at global (`~/.pi/agent/sim/`) and project (`<repo>/.pi/sim/`) scope. The dashboard plugin adds a folder page, timeline, review queues, settings and a sidebar row. See change: add-self-improvement-memory.
- **Provider settings pane and advanced provider editing.** Settings › Providers can show and set the provider-specific variables pi reads from a credential's `env` in `~/.pi/agent/auth.json` (Vertex project / location / service-account file, Bedrock profile and region, Azure, Cloudflare, proxies, …) through one pane with a "Sign in with" dropdown, host detection (gcloud login, AWS profiles), key-file inspection, a background Vertex key check and an Advanced `NAME=value` area. Edit now opens the provider dialog for every provider kind, with `models.json` overrides (base URL, headers, per-model overrides, extra models), copies and a Vertex API-key Project + Region. See changes: add-provider-env-config, add-provider-advanced-settings.
- **Choose model, thinking level or `@role` when you start a session, on every spawn road.** The worktree dialog, folder "New Session", the OpenSpec board, sibling spawns, the bridge's "new session", `POST /api/session/spawn`, MCP `spawn_session` and the bus client accept `provider/id`, `provider/id:<level>`, `@role` or `@role:<level>`; a role is resolved once at spawn time. See change: add-spawn-model-choice.
- **Agent `flow_open` tool, FLOWS dock chip and parent-mailbox flow questions** (`@blackbelt-technology/pi-dashboard-flows-plugin`). An agent can show a catalog flow (`flow_open { flow }`, runnable) or a flow file inside the session working directory (`flow_open { path }`, view-only) in the flow slot. A FLOWS chip in the composer dock shows the open or last flow's name and status with Run, Open and Edit / New / Delete actions, and the panel header gains Run again / Open flow… / Edit…. With pi-flows 0.14, a flow step that asks a question shows as a purple "asking" node and card with a countdown; you can answer it or use **Ask session** to let the session's model answer, and the AUTO toggle is gone. Flow code nodes can run any dashboard-registered tool (`bash`, `git`, `node`, `npm`, …) through a tool-registry facade instead of bare `PATH` names. One graph and card pipeline now draws idle, running, finished and `flow_write` flows alike. See changes: add-flow-open-tool, flows-dock-chip-and-panel-actions, adopt-flow-parent-mailbox, add-flow-code-node-tools, unify-flow-rendering.
- **Background subagents show as rows everywhere** (`@blackbelt-technology/pi-dashboard-subagents-plugin`). A background `Agent` call shows a "Started in background" card in the chat and a row in the composer dock. An agent waiting for an answer shows an "asking" state; `AgentControl` calls and subagent mail render as chat entries; stale rows reconcile quietly and one full-screen page shows a subagent's detail. The row ■ is the single per-subagent stop (the card keeps the "stopping…" / "refused" feedback). Ghost rows left by a lost end frame are cleared, and wait rows stay running with a stable row order. See changes: background-subagent-ux, show-background-subagents-in-dock, drop-subagent-card-stop-button, fix-background-subagent-ghost-rows. (#1247)
- **Rich chat links.** File links show a type icon and open in the editor pane (also `~/…`, absolute and out-of-cwd paths; write-mode grants; unsaved edits are guarded); web links show a provider icon and can open in a web pane, with batched link pre-confirmation. Both render as one no-wrap pill that shortens long paths at the start and long URLs at the end. See changes: rich-chat-links, fix-file-link-editor-routing, render-file-links-as-pill, render-web-links-as-pill.
- **Sudo password prompt.** When pi runs a command that needs `sudo` in a dashboard session (macOS / Linux, on by default), the dashboard asks you for the password through `SUDO_ASKPASS` instead of the command failing. An `SUDO_ASKPASS` you set yourself is never overridden. See change: add-sudo-credential-prompt.
- **Download files from the viewer menu and the file-tree row menu.** `GET /api/file/raw?download=1` returns the file as an attachment with its name; admission, containment and Range handling are unchanged. See change: add-file-download.
- **Plugins can spawn a session in a created-or-reused worktree.** `PluginSpawnOptions.worktree { branch, base?, ifExists: "reuse" | "fail", attachChange? }` with `mode: "worktree"` now creates the worktree through the same path as `POST /api/git/worktree` (it used to fall back to `local`). See change: add-plugin-spawn-worktree.
- **`POST /api/session/:id/prompt` and MCP `send_prompt` accept `delivery: "steer" | "followUp"`.** An invalid value is refused with 400; nothing is defaulted server-side. See change: add-rest-prompt-delivery-mode.
- **Dashboard steers can be cancelled before they reach pi.** The bridge holds a steer you send from the dashboard and hands it to pi at the next completed `turn_end`; until then each pending steer bubble can be cancelled (or Clear all) and shows an image-count marker for steers carrying images. See change: bridge-owned-cancellable-steer.
- **Per-server device keys and a mutual device check.** Each client keeps one Ed25519 key per server (created only when you pair), so the server list can tell whether this device is already paired there, and a revoked device is kept as a held state rather than deleted. See change: device-key-mutual-check.
- **Known folders are seeded with pi project defaults.** A folder the dashboard knows about that has no `.pi/settings.json` no longer stays "not initialized": the shipped `coding` profile is scaffolded gap-fill only (never overwriting existing files), once per repo across its worktrees. See change: auto-seed-project-defaults.
- **Sidebar: "Remove from sidebar".** One folder-menu item unpins a folder and removes it from its workspaces, with a confirm dialog listing live sessions that will end. Focus hides the folder chip and compact cards are slimmer; the folder Session cards page links to the global defaults (**Edit global defaults →**, options read `Global (…)`). See changes: sidebar-folder-ux, card-sections-global-pointer.
- **Automations board: honest Stop, run history and selector-style selection.** Stop works on orphaned runs after a server restart; every run links to its session and to Monitor; each card has a collapsible per-automation run history (latest 3); result / log render as markdown. The selected card uses the calm selector style instead of the rainbow neon. See changes: polish-automation-board, use-selector-style-for-automation-selection.
- **Skill Atlas graph uses a live d3-force layout** with a rounded outline around each connected group of skills, click-to-zoom, drag and a calm camera. See change: add-skill-atlas-forest-aura.
- **Live previews work for loopback dev servers (Vite, Next, the mock site).** Previews are served from a per-capability origin (`http://<capId>.localhost:<port>/` on loopback, or a configured wildcard domain) so root-absolute module URLs no longer leave the preview and render a blank page. See change: serve-live-previews-on-capability-origin.
- **Recommended extensions list now includes `obs-studio`, `craft-web` and `sim`.** Electron users get the pi-side skill / extension that pairs with the dashboard plugin they already have. See commit: 2940bbfd0.

### Changed

- **BREAKING (automation plugin client):** `CreateAutomationDialog` is no longer exported from the automation plugin client barrel; the editor is the inline `AutomationEditor`. No in-repo consumer.
- **Automations are edited inline on the board.** Edit, the name or the trigger summary expand that card into the editor (Edit becomes "Close editor"); + Create Automation adds a draft card at the top of the list; the folder menu "New automation" item opens the board with the draft open. One editor at a time: switching or closing with unsaved changes shows Discard / Save & switch (Save & close). A sticky save bar shows the write path, the unsaved count and Cancel / Save (or Create with the next run). On phones, planned trigger kinds fold into one "+N coming soon" chip.
- **Text fields render with a visible border.** The dashboard now defines the `.input` class (theme tokens) used by the automation editor and the flows input wiring.
- **Keeper logging off means off.** The Settings > Developer toggle "Capture pi session output (debug)" (`keeperLog.capturePiOutput`) now gates all keeper log output. Off (the default): a new headless session writes no `keeper-<id>.log` and no `keeper-launch-<id>.log`. On: unchanged (lifecycle lines + pi output with in-place rotation, startup stderr in the launch log). An inherited `PI_KEEPER_CAPTURE_PI_OUTPUT` in the server's environment can no longer turn logging on behind the toggle. The `PI_CRASHED` message now says to enable the toggle (off) or names both log files (on). Also fixes a leaked file descriptor per headless session start. Existing empty launch logs are not deleted automatically; to clean them up once:
  - POSIX: `find ~/.pi/dashboard/sessions -name 'keeper-launch-*.log' -size 0 -mmin +60 -delete`
  - PowerShell: `Get-ChildItem $HOME\.pi\dashboard\sessions\keeper-launch-*.log | Where-Object { $_.Length -eq 0 -and $_.LastWriteTime -lt (Get-Date).AddHours(-1) } | Remove-Item`
- **BREAKING: pi 1.6.0 is the new floor and lockstep pin** (`piCompatibility.minimum` = `recommended` = `1.6.0`; every `@earendil-works` pi peer `>=1.6.0`, optional; devDeps `^1.6.0`). A session on pi below 1.6.0 shows the below-floor warning: update with `npm install -g @earendil-works/pi-coding-agent@1.6.0`. The Docker image installs pi 1.6.0.
- **BREAKING: pi 1.7.0 is the new floor and lockstep pin** (supersedes the 1.6.0 entry above: `piCompatibility.minimum` = `recommended` = `1.7.0`; every `@earendil-works` pi peer `>=1.7.0`, optional; devDeps `^1.7.0`). A session on pi below 1.7.0 shows the below-floor warning: update with `npm install -g @earendil-works/pi-coding-agent@1.7.0`. The Docker image installs pi 1.7.0. pi 1.7.0 always sends provider attribution headers (OpenRouter, NVIDIA NIM, OpenCode); the former Install telemetry toggle no longer opts out of them.
- **pi settings: Notices rows replace Cache notices; Install telemetry row removed.** Settings › pi settings › Model and thinking shows four toggles under a Notices sub-heading: Cache misses, Cache warming, Compaction costs, Reasoning drops (pi 1.6.1+ `notices.*`). A file that still holds `showCacheMissNotices` shows the values pi derives from it, and the first write to a Notices row migrates the file the way pi does. The Install telemetry row (`enableInstallTelemetry`, removed in pi 1.7.0) is gone; Updates and privacy states that attribution headers are always sent.
- **`cacheWarming` defaults to `"idle"`.** Unset dashboard setting now means `"idle"` (pi 1.5.1 default). Stored `"streaming"` stays valid.
- **`!` command killed on timeout reports exit code 143.** pi 1.6.0 `pi.exec` returns 128+signal; was 0. Killed `!` commands now show as failed.
- **Bulk `/reload` of a busy session is refused.** pi refuses `/reload` while the session streams or compacts: "Wait for the current response to finish before reloading." Shown as a `/reload` error.
- **Bridge shutdown fallback 500 ms → 5 s.** `BRIDGE_SHUTDOWN_FALLBACK_MS` = 5000 so pi finishes its credential write before forced exit. Residual risks: `docs/architecture.md` § "Bridge shutdown fallback".
- **Project trust follows pi 1.5's order.** A recorded `trust.json` entry (yes or no) now decides before implicit trust, also for a folder with no trust-requiring project resources; dashboard trust and `defaultProjectTrust` apply only to folders that have such resources. Recorded entries match as pi's `pathsEqual` does (resolved; case-insensitive on Windows) in the bridge's recorded-entry check, the resource toggle's own-folder check and the remote-trust digest's user-skills exclusion, so a refusal saved under different casing or a non-normalised key is no longer overridden.
- **Settings form accepts `"disabled"` for `httpIdleTimeoutMs` and `websocketConnectTimeoutMs`.** A stored `"disabled"` (any casing, as pi parses it) shows as `0` and is kept unless you edit the row. `extensionChangelogVersions` (written by pi) joins the read-only managed list.
- **`mcp.json` with a UTF-8 BOM is read like pi 1.4+ reads it**: the MCP page, the config writer, the Radius MCP offer and the blender / craft-apps `mcp --register` no longer report such a file as invalid JSON.
- The Windows shell diagnostic follows pi 1.4+: the WSL launcher is `<SystemRoot>\System32\bash.exe` (or `Sysnative`) rather than a fixed `C:\Windows` path.
- pi 1.5 no longer renders "pi itself" / "pi packages" in its built-in docs prompt, so the Claude subscription compat rewrite finds nothing to change on pi 1.5 sessions.
- **BREAKING:** the mock site no longer records decisions: the **Accept page / Reject page / Reopen** buttons and the `POST /__mock/decide` endpoint are removed. The site shows each page's decision read-only; the agent records it with `mock-decide accept|reject|reopen <ref>` after your verdict in conversation. `mock-decide` now refuses notes over 500 characters and exits with a one-line error on a refused write. Existing `decision.json` files (including `by: "user"`) are still read. Tool texts no longer name a host display tool; they say to show the URL to the user.
- **BREAKING:** flow commands moved into the flows plugin. Removed: the `flow_control` / `flow_management` WebSocket messages, `POST /api/session/:id/flow-control`, the MCP tool `flow_control`, and the bus-client verbs `flow_control` / `flow_management`. Use `POST /api/plugins/flows/control` (or the `plugin_action` message with `pluginId: "flows"` and the actions above). The `/dashboard:flow-abort` and `/dashboard:flow-auto` commands keep their names. Reload open dashboard tabs after upgrading: an old tab's Abort / Auto buttons do nothing.
- Flow run events are now forwarded by the flows plugin, not by the dashboard core. With the flows plugin disabled, flow runs are not shown and persisted runs stay hidden.
- The EventBus probe `flow:get-available-models` is renamed `models:get-available`.
- **BREAKING: Node.js 26 is now required for npm installs** (`engines.node` `>=26.0.0 <27`; Node 26 became Active LTS on 2026-10-28). The server refuses to start on Node 22, 24 or 25 and prints `Required: >=26.0.0 <27` with `nvm install 26` / `brew install node`. Run `nvm install 26 && nvm use 26` (or install Node 26 from nodejs.org), then reinstall: `npm install -g @blackbelt-technology/pi-agent-dashboard`. The desktop app needs no action — it now bundles Node 26.13.0.
- pi sessions still run on Node 22.19+/24: pi's own Node floor is unchanged. When a pi session auto-starts the dashboard, the bridge now looks for a Node 26 (`runtime.override`, `PATH`, nvm/volta/asdf/mise/fnm defaults, the managed runtime, then pi's own Node) and starts the server with it. If none qualifies it does not start the server: it shows one warning per session naming the required range, pi's Node version and the fix, and logs every skipped candidate to `~/.pi/dashboard/server.log`. A Node that is only reachable through shell initialisation (nvm without an `alias/default`) is not found.
- Electron dev / local-link launches without a bundled Node use a Node 26 from `PATH` or a version manager; Electron's own embedded Node (24.x) is no longer used to run the server, and the app shows an error when no Node 26 is found.
- The Docker image is based on `node:26-bookworm-slim`; CI and the install smoke run on Node 26 only, and the server's separate nodejs/node#58515 startup check is gone (the affected versions are below the new floor).
- **BREAKING (plugin API, `@blackbelt-technology/dashboard-plugin-runtime` — next minor, 0.12.0 at release):** per-session subagent state left the shell. `SessionState.subagents` is replaced by the generic `SessionState.pluginState: Map<pluginId, unknown>`; `ToolContext.session` is now `{ pluginState }`. Plugin host API is now **2.0.0** (`PLUGIN_HOST_API_VERSION`; a manifest `hostApi: "^1.x"` no longer matches — rebuild against `^2.0.0`). New manifest field `requires.piExtensionVersions` (the subagents plugin needs `@blackbelt-technology/pi-dashboard-subagents` >= 0.7.0). Removed from the runtime: `useSessionSubagents`, `SubagentStateSnapshot`, `EMPTY_SUBAGENTS` and the `PluginContextProvider` prop `useSessionSubagents`. Added: `useSessionPluginState(pluginId, sessionId)` (and the provider prop of the same name), `ToolRowFinalizer.onTurnSettled`, host-only `findFinalizerForEventType` and `listToolRowFinalizers`. The subagent types and `subagentHeapBudget` / `SUBAGENT_HEAP_GUIDANCE_MB` moved out of `pi-dashboard-shared` into the subagents plugin; out-of-repo plugins that read subagent state must read their own slot through `useSessionPluginState`. The `get_subagent_result` and `steer_subagent` tool summaries were dropped from the shell.
- **BREAKING:** the dashboard admission gate for subagent fan-out is removed, with its `maxConcurrentSubagents` config key, `subagentSaturation` key, saturation sampler and `subagent-admission-refused` entries. The key in `config.json` is ignored. The one limit is now the subagents producer `maxConcurrent` (requires `@blackbelt-technology/pi-dashboard-subagents` >= 0.6.0). Effective default rises from 2 to 4. Automatic narrowing to 1 under host saturation is gone: lower the limit by hand on constrained hosts. Excess calls queue instead of being refused.
- **BREAKING:** `pi-anthropic-messages` is no longer a required extension and is no longer installed after an Anthropic sign-in. Once the compat switch is on, uninstall it: `pi remove npm:@blackbelt-technology/pi-anthropic-messages` (a one-time notice reminds you). It also wrote every prompt to a world-readable `/tmp/pi-am.log`.
- **BREAKING:** the `flows-anthropic-bridge` plugin and its `/api/flows-anthropic-bridge/status` route are removed. A leftover `dashboard-flows-anthropic-bridge` entry in `~/.pi/agent/settings.json` is stale and can be deleted.
- **BREAKING:** the dashboard no longer sends flows edit mode to a session on its own. Opening a repo, reloading the page or saving settings used to write `flows.editFlow` into that repo's `.pi/settings.json` (and dirty its git tree); now nothing is written unless you use the per-project menu item.
- The flows **Edit mode** toggle (Settings › Plugins › Flows) now saves `flows.editFlow` in `~/.pi/agent/settings.json`, the file pi-flows reads. This also applies to pi sessions started from a terminal, in every repo. `PI_CODING_AGENT_DIR` is ignored here because pi-flows ignores it too. New routes `GET/PUT /api/plugins/flows/edit-mode-default`, `GET /api/plugins/flows/edit-mode-state`.
- A previous dashboard Edit mode setting of "on" is moved once to `~/.pi/agent/settings.json` (unless that file already has a value), then removed from the plugin config.
- **New / Edit…** now follows the session's effective edit mode (project value, else the global value).
- Repos that already got `flows.editFlow` from the old behaviour keep it, and it overrides the global toggle. To follow the global value again, delete the `flows.editFlow` key from that repo's `.pi/settings.json`.
- Upgrade pi-flows to **0.8.1 or later** (`pi install npm:@blackbelt-technology/pi-flows`). Older versions still write `.pi/skills/manage-flows/SKILL.md` into each repo at session start.
- **Gmail now runs on Google Connect.** On the first start after upgrading, the legacy Gmail client and accounts are imported once into Google accounts (client "Gmail client (migrated)"; levels, aliases, filters and tokens kept; a disconnected account is never re-imported). The Gmail-only setup wizard is gone — set up and manage accounts in **Settings → Google accounts**. If the Google accounts plugin is disabled, Gmail tools stop and Gmail settings say "Turn on Google accounts to manage Gmail accounts".
- **BREAKING (REST): Gmail management routes moved.** While Google accounts is usable, every one of `PUT /api/plugins/gmail/client`, `PUT …/setup`, `GET|POST …/accounts`, `PATCH|DELETE …/accounts/:sub`, `POST …/accounts/:sub/level`, `POST …/accounts/:sub/reauth`, `POST …/accounts/:sub/filters`, `POST …/setup/run`, `GET|DELETE …/setup/run/:id`, `POST …/setup/run/:id/continue` and `POST …/setup/run/:id/takeover` answers `410 {"error":"moved"}`; while it is off they answer `503 {"error":"google_connect_unavailable"}`. `GET …/state` reports `{moved:true}`. Use the Google plugin's routes instead.
- **Rollback limits (Gmail):** rolling back to the previous build keeps Gmail working only for accounts whose legacy token is still valid. It does not cover accounts first connected after the migration, accounts re-signed after `reauth_required`, accounts whose access was removed at Google, or Google invalidating older refresh tokens when it issues new ones. Levels, aliases and filters changed after migration are not written back.
- **Electron Windows / Linux menu is grouped into Dashboard / Edit / View / Help.** (#1191, #1121)
- **Slimmer Windows install.** The Electron build ships the workspace source once, shares one prune step and gates on a file-count budget. (#1089)
- **Electron "Use Local Folder…" refuses a checkout whose native addon was built for a different Node ABI** than the bundled Node instead of failing at runtime. See change: electron-local-link-node-compat.
- **The roles guideline for the `Agent` tool is a pointer, not a list.** It tells the model to call `list_roles`, which now returns only roles whose model is usable (registered and credentialed), so no role is silently cut at 12. (#1091)
- **Replay collapses adjacent unfinished text snapshots** so a cold join during a long response serializes and folds far less data, keeping survivor objects, sequence numbers and event barriers. (#1163)
- **kb: reindex and retrieval run off the main thread.** A reindex of a large knowledge base no longer pins the dashboard server for tens of seconds: the engine fingerprint now covers only the row-producing files, and proximity search is bounded so Stop works during a search. See changes: throttle-kb-reindex, #1075.
- **Untrusted-content guard prompt.** The taint gate asks **Allow once / Always allow this session / Deny** (fallback: confirm); "Always allow" is per tool name, kept in memory only, survives taint resets and is cleared at `session_start`. (`@blackbelt-technology/pi-untrusted-content-guard`)

### Fixed

- **kb: search-hit parents and unknown sections.** A markdown hit's `parent` is now its direct enclosing heading, or absent when that heading has no chunk of its own — it no longer names a sibling or the section itself, and the `child_of` graph edges follow. `SCHEMA_VERSION` 3 → 4: every index re-chunks once on the first pass after upgrade. `kb_get` / `kb get` with a found path but an unknown section prints `(section not found: <section> in <path> — sections:)` plus up to 50 of the file's heading paths instead of `(not found: <path>)`. **Public type:** `FetchResult` gains a `section-missing` variant and `FetchStore` gains a required `getChunks(root, path)`; custom stores and exhaustive switches must add them.
- **`!`, `!!` and slash-exec commands report their real exit status.** The bridge read a field pi's `exec` result does not have, so every failed command (and, on pi 1.5, a run cut off at the output cap) was reported with exit code `0`.
- **pi-flows agent steps on Anthropic models no longer bill as extra usage with the Claude subscription compat switch on.** pi-flows builds agents without loading your installed packages, so the flows plugin again hands the compat rewrite to every flow agent through pi-flows' agent-extension hook.
- **Claude subscription compat now covers sessions that were already open.** pi 1.4 sends a session's first system prompt as Anthropic's `system` field for the whole session, so turning the switch on did not fix sessions started before it, and their requests kept failing with "You're out of extra usage". The rewrite now also applies to each outgoing Anthropic request.
- **Upgrades keep Claude subscription billing working.** On the first start after upgrading, the compat switch turns on by itself when `~/.pi/agent/auth.json` already holds an `anthropic` credential, and off when it doesn't. The choice is saved once and never overrides a later change. New installs stay off and are asked at their first Anthropic sign-in.
- **Linux Electron bundles `libatomic.so.1` with the bundled Node.** Node 26 links it dynamically, so the AppImage / `.deb` failed to start Node on systems without `libatomic1` (for example Ubuntu 22.04). The libatomic is fetched pinned and SHA-256-verified and the Node RPATH points at it. See commit: dcbf86cfd.
- **Server exit no longer cuts off credential writes.** Idle stop, `/api/shutdown`, `/api/restart` and SIGTERM / SIGINT close an auth gate and wait up to 2 s for in-flight OAuth credential writes (rotated refresh tokens) before exiting; a restart's exit code can no longer be turned into a shutdown by a racing signal. See change: settle-server-credential-writes-on-exit.
- **Sessions started from an Electron-launched server no longer inherit its runtime-overlay identity**, which made a checkout dev server claim the bundled runtime, re-register the bundled bridge extension and reload sessions. The runtime-overlay reload guard is keyed by session file, so a session that re-registers under a new id no longer reloads every ~10 s. (#924)
- **`/api/health` no longer stalls the server.** The synchronous `ps` fork on macOS and the 10k-file keeper-log stat walk are gone from the health path, and old zero-byte `keeper-launch-*.log` files are pruned at boot. The automation run store uses async I/O with write-behind, so run-record I/O no longer stalls the event loop. See change: fix-automation-run-store-eventloop-block.
- **The OpenSpec "slow tick" warning no longer counts its deliberate per-folder stagger**, which logged ~15 000 ms for every tick on large installs.
- **A bridge watchdog reconnect no longer crashes pi** ("WebSocket was closed before the connection was established"), and each reconnect dial gets its full handshake budget. A large replay can no longer evict `session_register` from the bridge's outbound buffer (resume / fork killed after 30 s). Bridge registration releases on session replacement, pins control frames and reports an honest watchdog. See changes: fix-session-bridge-registration, fix-bridge-keep-session-register-on-overflow. (#1138, #1175, #1127, #1128)
- **Remote browsers in `pair` mode can request access.** `/api/health` reports `networkAccess: { error: "network_not_allowed", hint }` for a refused caller, so a fresh remote browser shows **Request access** instead of "Disconnected… Retrying…". See change: surface-network-denial-on-health.
- **Process identity is verified before any kill or link.** A recorded pid's namespace (host / WSL / foreign) is resolved first; restored headless pids are checked by start time so a reused pid is never signalled; Windows and WSL sessions get a verified start-time probe and kill. See changes: scope-pids-to-namespace, guard-restored-headless-identity, add-windows-process-identity.
- **Archived sessions stay archived.** Folder history discovery no longer re-seeds archived sessions (and erases their archived / automation identity), and an ended session superseded by a new registrant on the same transcript can be archived again. See changes: fix-discovery-resurrects-archived, #1149.
- **Dismissed flow runs survive replay; the flow graph follows pi-flows' engine order.** A dismissed or closed run stays closed after reload; the graph draws fall-through edges between segments, `on_error` handlers that rejoin the flow and the right parent for each step. See changes: persist-flow-run-close, fix-flow-graph-engine-order.
- **Chat and composer state.** Image-only prompts send, an inline "Other" replaces your own earlier "Other", and prompt drafts persist. Live model / thinking metadata wins over replayed selections. A tool that is still running keeps running across lazy backfill instead of showing "result not loaded". Retry countdown is capped at pi's `maxAgentDelayMs`. See changes: fix-input-state-consistency, live-model-state, fix-backfill-elides-live-tools, fix-retry-delay-cap.
- **UI polish.** Failed cards show a label, token arrows are unified, the automation board shows load / error states and the server chip lays out correctly; the dock peek overlay joins the bar and the View popover stays open; a running tool burst auto-opens only with ≤ 8 members, the inline inspector sizes to content and a pinned transcript re-pins when the scroller shrinks; the session-card branch link is clickable only on its text; ended-only unpinned folders are hidden and every workspace-folder drag has an eject zone; the automation board and run monitor scroll their own overflow. See changes: fix-ui-status-indicators, fix-dock-peek-join-and-view-menu-close, fix-chat-transcript-layout, narrow-branch-link-hit-area, fix-sidebar-folder-visibility, fix-automation-board-scroll.
- **Custom-provider `--model` starts work.** Custom-provider models are registered (from a per-provider discovery cache, or live) before pi resolves `--model`, so spawns, resumes and automation runs on `proxy/…`-style models no longer exit with "Model not found". See change: register-custom-provider-models-at-activation.
- **Spawned sessions' `PWD` names the spawn cwd.** See change: fix-spawned-session-pwd.
- **OpenSpec readiness counts the shared `.agents/skills` layout, and re-probes** a folder first probed before `git init` / `.pi/settings.json` existed after 60 s instead of staying "skills missing" until restart. See change: fix-openspec-readiness-shared-skills. (#1165)
- **kb: reindex no longer fails with "database is locked"** (batch write lock taken with `BEGIN IMMEDIATE`), and `kb_get` resolves every indexed root, GitHub repo URLs clone as git, and the read guard counts indexed-markdown reads. See change: fix-kb-get-roots-and-guard.
- **Mock site no longer crashes on a protocol-relative request path** (`//…` killed the Vite process), and the optional `@vitejs/plugin-react` peer of `@blackbelt-technology/frontend-mockup-loop` is `>=4.0.0 <6.0.0`, so installs on npm 11 no longer hit ERESOLVE. See commits: 16a27e43e, 8552a07fc, 047764f50.
- **`video-transcription`: Soniox uses the `stt-async-v6` model, and the `pi-transcribe` / `pi-voiceid` bins run through `tsx` launchers** (`ERR_MODULE_NOT_FOUND` from a shell is gone). (#1160)

### Security

- **Bridge session claims are bound to the session's recorded origin (WS-02, WS-03).** A claim on any
  non-placeholder session record (every status: live, in reconnect grace, ended, restored) from a different
  origin is refused with a terminal `origin-mismatch` before the unheld / closed / placeholder / same-pid rules,
  on every path that takes a routing entry: register, first-frame auto-claim and the session-move commit. A
  refused first frame or move commit has none of a refused register's side effects; an id change refused for
  origin keeps the socket and its own session. The first-frame placeholder records its creator's origin, and a
  `sessions_list` history record is seeded with (and rewritten only by) the reporting socket's origin. One
  rate-limited line per refusal: `[bridge-claim] origin-refused session=<id> recorded=<class> presented=<class>`
  (counted in `/api/health` `bridgeContentionCount`; no pids, no full device id).
  - **BREAKING:** a session id recorded for one origin cannot be re-registered from another until the record is
    archived or removed (a transcript copied to another machine and resumed under the same id; a device
    re-paired after revoke). The refusal names the reason.
  - **BREAKING:** records the hub creates from its own disk (bootstrap, directory scan, scanner) bind as
    hub-local, so a remote-attributed bridge on the same host or a shared/synced `HOME` resuming such a session is
    refused; archive the record or fork the session from the hub.
- **The plugin request lane carries the sender's origin and channel, and credential handlers opt in (WS-05).**
  A `plugin_request` is attributed only to the socket that owns its session. Handlers receive
  `{ sessionId, origin, channel }`; `registerPiRequestHandler(type, handler, { hubLocalOnly: true })` makes the
  host refuse a session that is not hub-local and locally admitted (`unix` / `local-proof` / in-process) with
  `origin_denied: …`. `gmail/lease`, `gmail/accounts` and the flows file report register hub-local-only;
  the `browser/*` and craft-web handlers are deferred (register row WS-05b).
  - **BREAKING:** remote sessions (a paired device, or `grace` / `legacy-token` / `local-ticket` /
    `device-ticket` admissions) lose Gmail (`gmail_accounts` lists nothing) until they reconnect hub-local.
  - **BREAKING:** flow-file previews for remote sessions disappear (they read the hub's same-path file and never
    worked correctly).
- **Bridge-ticket mint enforces `operate` itself (D2).** `decideBridgeTicketMint` reads the bearer's tier; a
  below-operate bearer falls through to the genuinely-local branch or is refused. The `/api/ws-ticket` route
  tier is unchanged.
  - **BREAKING:** an `observe` / `control` device of a `legacy`-mode trusted network can no longer mint a bridge
    ticket.
- **BREAKING — agent reads of pi provider secrets are blocked, other pi state asks (TOOL-04).** The credential guard now
  hard-blocks every agent tool on `~/.pi/agent/{auth,mcp-auth,providers}.json` and `system-one/auth.json` (and the same
  files under `PI_CODING_AGENT_DIR`, `<name>.*` siblings, symlinks) with no operator override. An agent `read` of
  `models.json`, `mcp.json` and another project's `sessions/**` transcripts now asks (`Allow once` / `Deny` only, marked
  sensitive, never `Always allow`); a session without a UI is blocked. The session's own session dir, skills, prompts and
  `settings.json` stay silent. Legacy plain keys in `settings.json` remain a residual (see `pi-legacy-credentials`).
- **BREAKING — a dashboard spawn no longer auto-trusts a folder dashboard trust does not cover (TOOL-08).** A session
  started (UI, MCP `spawn_session`, REST, WebSocket, automation, goal, `/new`, worktree) into an unpinned, non-workspace,
  ungranted folder runs without its project `.pi/` resources (extensions, skills, MCP) unless pi's `trust.json` or
  `defaultProjectTrust: "always"` trusts it. **Remedy:** pin the folder, add it to a workspace, or record trust with
  `/trust` in a terminal pi. `piTrustMirror.enabled: false` now also disables the activation-cwd auto-trust. A folder
  you pinned, added to a workspace or granted stays trusted for every spawner (a clone inside a pinned folder included).
- **BREAKING — credential directories and browser profiles cannot be granted or YOLO-admitted (TOOL-05).** `~/.aws`,
  `~/.config/gh`, `~/.gnupg`, `~/.kube`, `~/.docker`, `~/.netrc` and the Chrome / Chromium / Edge / Brave / Firefox user-data
  roots are sensitive everywhere the shared list is used: no `Always allow`, no grant, no ladder rung, no YOLO auto-allow
  (operator-activated unscoped YOLO now asks for them). A directory that contains one (`~/.config`, macOS
  `~/Library/Application Support`, Windows `%LOCALAPPDATA%`) is no longer a grant / YOLO root or ladder rung; persisted
  grants that now match are not admitted but are kept in the store file (a rollback restores them). Non-local file browse
  of those directories is refused, and `~/.config`-like roots outside `$HOME` stop being shared browse roots. A grant store
  that is invalid or written by a newer build is moved aside to `<file>.corrupt-<UTC ts>` on the next grant; a store over
  1 MiB is neither loaded nor rewritten. Residual: only the exact `~/.netrc` (not `~/.netrc.*` or Windows `_netrc`) and no
  snap / flatpak profile locations.
- **BREAKING — a project's settings can no longer lower the untrusted-content guard (TOOL-09).** In
  `@blackbelt-technology/pi-untrusted-content-guard` the project `.pi/settings.json` layer is tighten-only: `mode` can
  only rise (`off < warn < strip < block`), `untrustedTools` / `sensitiveTools` are unioned, `taintScope` can only become
  `session`, `allowHosts` is ignored, `preset: "strict"` is honoured. Each ignored lowering logs one line (field name
  only). The guard is now **strongly suggested** in the recommended-extensions list but is still not installed by default.
  Still open: non-default taint sources, ungated sinks (`write`, `edit`, `read`, MCP control tools), any-input taint reset
  in `run` scope, unattributed `selfConfirming`.
- **BREAKING — a custom chat `guardExtension` must announce readiness (TOOL-07).** The chat-gateway guard announces
  `chat_gateway_guard_ready` (with the spawn's token) at `session_start`; the gateway delivers the triggering message
  through `send_prompt` only after the announcement from the session the spawn resolved to, and ends a session whose guard
  does not announce within 30 s ("session refused: its tool guard did not start"). A host without plugin-message handlers
  refuses guarded chat spawns instead of starting an unverified session. No `toolPolicy` still means the full tool set
  (documented). A second message while a guarded spawn awaits readiness is answered "A session is already starting for
  this channel".
- Documented, no code change: guard self-disable through `bash` (TOOL-03) adds no capability while `bash` is ungated.

- **BREAKING — pi-agent credential files are always refused (DEP-01).** `~/.pi/agent/auth.json`, `mcp-auth.json`,
  `providers.json`, `plugin-credentials.json`, `models.json`, `mcp.json` and `system-one/auth.json` (plus same-dir
  `<name>.*` siblings, symlinks and hard links to them) can no longer be opened through the file, grep, session-file,
  pi-resource-file, write-binary, live-server or plugin file routes, whatever the caller's tier or access grants.
  Re-checked after open on every content-serving site.
- **BREAKING — OAuth login fails closed for public identity providers (HTTP-01).** A public provider (`github`,
  `google`, or an issuer on a public IdP) with neither `auth.allowedUsers` nor `auth.groupTiers` now refuses login
  (403 remedy page), already-issued sessions of that provider are rejected, and open sockets are closed on config
  reload. Private issuers (`keycloak`, own `oidc`) keep allow-all with a startup warning. **Review Settings ▸ Users and
  Paired devices after upgrading**: passkey users, invites and device bearers created while sign-in was open stay valid.
  `GET /api/auth/diagnostics` now reports `openEnrolment`; Settings → Security shows a banner.
- **BREAKING — `prompt_response` and `extension_ui_response` leave the MCP surface for all tokens (TOOL-01, re-rated
  Low).** They never answered a prompt (the host wrapped the object as `send_prompt` text). Chat-gateway button answers
  are unaffected.
- **Trusted Types mode is now configurable: `security.trustedTypes`, Settings → Security → Trusted Types.** The mode
  (`off` / `report` / `enforce`) can be set in `~/.pi/dashboard/config.json` or in Settings, not only with
  `PI_DASHBOARD_TRUSTED_TYPES`; the variable still wins over the config key, and a change needs a server restart. The
  default is **unchanged** (`report`, or `off` when `PI_DASHBOARD_CSP=off`); flipping it to `enforce` is a separate,
  soak-gated follow-up. This is also the rollback for that future flip. **Behaviour changes:** the variable is now
  trimmed and case-insensitive (`OFF` now means `off`; it used to fall back to `report`), and a present but
  unrecognized value (env or config, e.g. `reprot`) resolves to `report` with one startup warning naming the source
  (never the value), even when `PI_DASHBOARD_CSP=off` (it used to resolve to `off` there). `GET /api/config` gains a
  computed, never-persisted `trustedTypesEnvOverride`; the dev server states the same mode as the server.

- **Plugin credentials and the credential vault are now encrypted at rest.** `~/.pi/agent/plugin-credentials.json`
  and `~/.pi/dashboard/vault.json` are stored as an AES-256-GCM envelope (`pi-dashboard-encrypted:v1`). The data key
  lives in the OS keychain (macOS Keychain, Linux Secret Service, Windows Credential Manager; service
  `pi-dashboard-credential-key`) or, when `PI_DASHBOARD_DATA_KEY_FILE` names an owner-only file, only in that file. The
  key is created lazily (first credential write, or to migrate an existing plaintext file at startup) and never leaves
  the server process. Without a usable key the host never falls back to plaintext: existing plaintext stays readable,
  writes are refused (`store_locked`, vault `vault_locked` → 409) with a remedy. On Linux the key is stored only in the
  Secret Service, never the non-persistent kernel keyring. A new always-on bridge guard blocks agent tool calls that
  target the credential files, the key file or the keychain entry (`credential_guard`; best effort, not a sandbox).
  New local CLI: `pi-dashboard credentials status|decrypt|reset`.
  - **Before downgrading, run `pi-dashboard credentials decrypt`** with the server stopped. An older version sees an
    encrypted file as corrupt: its vault refuses writes, its plugin store backs the file up and starts a new plaintext
    one.
  - **Docker:** mount `/home/pi/.pi-key` as a named volume (`compose.yml` does). The entrypoint generates
    `/home/pi/.pi-key/data-key` on first start and refuses to generate one while an encrypted file exists (restore the
    volume instead). A copy of the `/home/pi/.pi` volume alone carries no key.
  - **Key loss** (keychain reset, restore on a new machine) leaves the files locked; restore the key or run
    `pi-dashboard credentials reset` and enter the credentials again.

- **File reads follow symlinks by real path (DEP-02).** **BREAKING:** an in-cwd link to a file outside the anchor is now refused (403) instead of served; grant the target's directory from the denial remedy to read it. Opens are bound to the decided real path, so a link swapped in after the check is refused; `/api/open-in-system` and reveal act on the real path, and `/api/session-file` no longer has a lexical in-cwd shortcut.
- **Electron default-session permission policy (ELEC-01).** **BREAKING:** the default session grants only `clipboard-sanitized-write`, `notifications` and `fullscreen`, to the main frame at the server origin; everything else (camera, microphone, geolocation, `openExternal`) is denied and logged once.
- **`serve_mockup` binds loopback (NET-02).** **BREAKING:** it listens on `127.0.0.1` by default and serves under a token URL (root-relative links like `/style.css` no longer resolve; use relative links). Pass `lan: true` for the LAN. Dotfiles, symlink escapes and rebinding `Host` headers are refused, and `dir` must stay inside the session cwd.
- **Document-converter containers publish on loopback (NET-03).** **BREAKING:** the PDF and PlantUML containers publish `127.0.0.1:<port>` only; an existing container with a wildcard binding is removed and recreated on next use.

- **Provider Test no longer sends a saved secret to a different Base URL (NET-04).** `POST /api/providers/test` resolves a `***` or `$ENV` key only for a saved provider with the same Base URL, so an unsaved `$ENV` key is refused: "Environment-variable keys can only be tested with the Base URL saved with them". Every provider probe (Test, the probe after a save or refresh, model discovery) refuses a link-local / cloud-metadata target or the dashboard's own port before any request; localhost and LAN providers still work.
- **Automation WebSocket actions admit their working directory.** The automation plugin's browser `create` and `run` actions run `payload.cwd` through the same admission as the REST routes before any scan or write; a folder-scope `create` without a cwd is refused (no `process.cwd()` fallback). The same change checks YOLO before the recent-denial cache and forwards signals in `exec`. See change: harden-path-and-process-guards. (#1104)

## [0.11.0] - 2026-10-26

### Added

- **Edit FilmCraft projects (`.fcproj`) in the editor pane with their media.** The craft-web plugin now opens a
  FilmCraft project together with the media it references from the project's own folder (up to 64 files, 64 MiB each,
  256 MiB in total), shows how many media could not be delivered, and saves the project back with its original media
  paths. EffectCraft projects stay unsupported (its web build cannot resolve project media yet).

- **Headless Blender for agents, with no native install.** New optional package `@blackbelt-technology/pi-dashboard-blender`
  (`pi-blender` CLI, `blender` skill, `blender-wasm` stdio MCP server) runs the published Blender WebAssembly build
  (`@knervous/blender-web` 0.0.5) inside Node 24 (WebAssembly JSPI). The runtime (~175 MB, GPL-3.0-or-later, never bundled)
  downloads on first use, verified against a sha512 pin in source, and is cached under `<pi agent dir>/tools/blender-wasm/`
  (`BLENDER_WASM_DIR` serves offline installs). Five tools (`blender_python`, `blender_scene`, `blender_import`,
  `blender_export`, `blender_reset`) work in one persistent scene; file access is confined to the project root with
  all-or-nothing output commits, agent Python gets an in-memory filesystem with no network or subprocess, and a timed-out,
  crashed or idle session is killed and rebooted (`sessionReset: true` reports the lost scene). Registration is opt-in:
  `pi-blender mcp --register`. On Node 22 the tools answer `jspi-unavailable` and nothing downloads.

- **Agents can now edit a document that is open in an editor pane, live (`craft_control`).** The craft-web plugin adds a
  `craft_control({path, method, params?, instance?})` pi tool that runs one command in the editor tab the user is looking
  at (VectorCraft `.svg` first, VectorCraft web build 0.16.0), with a `craft-live-edit` skill. One request reaches at most
  one live, visible instance (probe → claim → run, path-matched per session; the most recently used device wins, else
  `ambiguous`); the host allowlists `engine.execute` commands per app, caps replies at 192 KiB, keeps one request in
  flight per tab and reports `timeout` as outcome unknown. Agent edits mark the tab unsaved (the app's own `dirty:false`
  cannot clear it), agent saves go through the same save routing as the user's (notices, conflict and sibling dialogs) and
  are read back with `host.state`, and an export the agent triggers without user input asks before it downloads. The tab
  shows an "Agent: …" chip and a 50-row activity log (time, method, outcome, bytes, preview). Kill switch: `plugins['craft-web'].liveControl: false`.
  **Compatibility:** craft-web shim v2 → v3 (other apps' prepared trees keep loading, Settings offers an update);
  VectorCraft's web build moves 0.13.1 → 0.16.0 and re-prepares once. Other apps stay `pending` on their own prerequisite
  (LightCraft: it is view-only, control needs an edit claim; FilmCraft and EffectCraft: the media-project edit claims;
  the rest: an upstream page API) — status table in `docs/craft-web-plugin.md` §14.9. Test-only: with `PI_DASHBOARD_FIXTURE_PLUGINS=1` the
  plugin also mounts a FakeCraft fixture and a driver route.

- **Session UI deep links for agents.** `GET /api/sessions` rows carry absolute `uiUrl` / `diffUrl`
  built from the origin the caller used (a matching public base or tunnel, an admitted `Host`, else
  `http://localhost:<port>`), and accept `?id=<id>` (exact id or a prefix of 8+ characters). A
  `/session/:id` URL with a unique prefix now converges to the full id; an unknown or ambiguous id
  shows a "Session not found" page instead of redirecting home, and an ended session outside the
  snapshot window opens through the id lookup. `?embed=1` shows a session without the session list
  (sticky per tab until `?embed=0`). The Claude plugin's control skill and the API reference document
  the UI routes, `uiUrl`, the `encodedCwd` encoding and embed mode.

- **OBS: unfreeze screen captures after sleep.** On macOS, OBS 31 screen captures stop when the Mac sleeps
  and never restart, so the virtual camera keeps sending a frozen desktop. `pi-obs capture refresh
  [--input <name>]` switches each screen capture to another display and back, restoring its exact
  settings. `pi-obs wake-hook install` adds a LaunchAgent that runs the refresh after every wake
  (`wake-hook uninstall` removes it). `devices list --kind display` no longer reports every display as the
  main one, and now includes each display's position.

- **Live and remote dashboard trust for pi.** A pi session whose folder the dashboard trusts only for as long as the
  server runs (worktree-init trust "until dashboard restarts", session access grants, YOLO roots) now gets that
  trust at `project_trust`, and so does a pi on another machine (paired device, `PI_DASHBOARD_TOKEN`). When the
  snapshot does not cover the cwd, the bridge asks `POST /api/pi-trust/query` once, under one deadline
  (`piTrustMirror.liveQueryTimeoutMs`, default 300 ms local / 1000 ms remote, clamped 50–1000); every failure is
  undecided with a reason code (`live-timeout`, `live-unreachable`, `live-refused`, `live-unsupported`,
  `live-rate-limited`, `live-not-covered`, `live-error`, `identity-weak`). The folder must be the same folder: a local
  bridge compares the device and inode recorded when the entry was created, a remote bridge compares a salted
  digest of the content of pi's trust-requiring resources. The snapshot carries a `liveCount` only, never a path.
  New settings `piTrustMirror.liveQuery` (rollback switch) and `piTrustMirror.sources.yolo`; `/api/health` gains
  `piTrustMirror.live` counters; the Access page lists live entries with their lifetime.
  **`pi-dashboard-shared` minor:** additive `PiTrustMirrorConfig.liveQuery|liveQueryTimeoutMs|sources.yolo`,
  `PiTrustSnapshot.liveCount`, `MirrorSourceKind` `yolo`, route tier `POST /api/pi-trust/query` (`operate`).
  An older server answers 404 (`live-unsupported`, undecided); an older bridge never queries.
  **Behaviour change: YOLO now also confers pi trust on its roots by default** (until YOLO ends; unscoped YOLO never).
  Turn it off with `piTrustMirror.sources.yolo: false`; the YOLO activation surfaces say so.

- **Craft web editors for ten ArtCraft apps.** The opt-in Craft Web Editors plugin now edits more file
  types in the editor pane: GridCraft (`.xlsx`), PdfCraft (`.pdf`), CADCraft (`.dxf`), DesignCraft
  (`.designcraft`) and SoundCraft (`.scraftz`) save in place; PhotoCraft (`.psd`, and `.png .jpg .jpeg
  .webp .tif .tiff` saved as a `.psd` next to the file), VectorCraft (`.svg` → `.vectorcraft`) and
  DeckCraft 0.7.0 (`.pptx` → `.deckcraft`, `.deckcraft` in place) save their native format as a new
  sibling file; LightCraft views camera RAW files (`.dng .cr2 .cr3 .nef .arw .raf .orf .rw2`) without
  ever changing them. Every save passes a per-format validator (SVG saves are filtered for script). New apps
  use their verified web build only; an installed WordCraft build keeps loading and is offered an update.
  The binary-file notice now offers the matching editor. **`pi-dashboard-shared` minor:** additive
  `siblingExtensions` on `editor-pane-file-handler` claims, `FileHandlerProps.save({target:"sibling", ext})`
  and optional `FileHandlerProps.openFile(path, claimId?)`; `POST /api/file/write-binary` accepts
  `mode=copy&siblingExt=<.ext>`. An older runtime drops the claim field (native saves then download).

- **Versioned plugin host API.** `@blackbelt-technology/dashboard-plugin-runtime` now has a
  public surface (`src/public.ts`, re-exported by the package root) versioned by
  `PLUGIN_HOST_API_VERSION` (`1.0.0`), a new `./sdk` subpath with the pure helpers a plugin bundles
  (`encodeFolderPath`, `decodeFolderPath`, `folderRouteHref`, `HOST_FX_CLASSES`, the primitive and
  slot-props types, `satisfiesHostApiRange`), and an optional manifest field `hostApi` (`^MAJOR.MINOR`
  or an exact version). Installed plugins built for an incompatible host API are refused at
  discovery. The surface is snapshotted in `host-api-surface.json`; removing a name needs a major
  bump, adding one a minor bump. `shell-overlay-route` claims now also receive a decoded `cwd`.

- **Agent event stream (`GET /api/events/stream`) and the `pi-dashboard-watch` skill.** An external controller can react instead of polling: the observe-tier SSE stream emits compact `status` changes, `question_opened` / `question_closed` and `session_added` / `session_removed`, filtered by session-list visibility, with `?session=` and `?types=` filters (repeatable) and a heartbeat. The Claude plugin's new `pi-dashboard-watch` skill runs `watch-events.sh` (POSIX sh + curl) under the Monitor tool, with a `--once` fallback for a background call. The API reference documents the endpoint.

- **Operator-approved access provisioning for project folders.** A project profile (`.pi/access.json`) can ask for folder access ahead of time via `POST /api/access/provision` (up to 32 folder lines). The request writes nothing: a dialog shows each line's real path, reason and classification (`grantable`, `covered`, `in-root`, `forbidden`, `sensitive`, `missing`, `invalid`), and nothing is preselected. Approved lines become ordinary persisted grants (`via: "provision"`). `~/.aws`, `~/.gnupg`, `~/.kube`, `~/.docker`, `~/Library/Keychains` and their ancestors cannot be provisioned. Remote-access goals open the Remote access dialog instead of writing anything. The bridge ships a `project-access` skill (`map` is a read-only report of effective access). Provisioning follows `accessGrants.promptEnabled` and is refused with `prompting-disabled` when it is off.

- **One composer dock above a one-row composer toolbar.** Processes (subagents, running commands, background processes with **Kill**), Changes, OpenSpec, Queue and Context lanes share a single dock, with the YOLO footer below. Below 520 px the lanes fold into one row of summary chips. A **Hide** control collapses the dock into a one-line summary bar (stored per session in `localStorage`), and resting on the bar peeks the dock as an overlay on hover devices (**Pin** expands it again). Changes rows get per-file **Open** (editor pane) and **Diff** (that file's diff tab); a file missing on disk shows `File no longer exists: <path>`.

- **Fluid chat motion.** Newly arriving prompt, steering and tool cards fade and rise in. Streaming text is revealed at a pace that follows the backlog (every received character is visible within 500 ms), with a soft trailing edge and a glide-follow scroll. A completing tool pops its icon in. It is on by default, switchable with the `chatMotion` display preference (Settings chat display, or per session in the View popover). `prefers-reduced-motion: reduce` disables all of it.

- **OpenSpec change dependency graph.** Each change can carry a `dependencies.yaml` (`blocked_by`, `not_blocked_by`, `related`). Edges are also inferred from proposal labels (`Blocked by`, `Depends on`, `Builds on`, `Blocks`), cycles are reported and execution waves are computed in the status poll worker. Read and write through `GET`/`PUT /api/openspec/dependencies` (also MCP tools). The `pi-spec-driven` schema patch v2 adds a `dependencies` artifact.

- **Automatic Gmail OAuth client setup.** Gmail settings get **Set up automatically**, which drives the dedicated agent browser through the Cloud console (project, Gmail API, branding, audience, Desktop OAuth client) and hands the captured client ID and secret to the plugin's existing `PUT /api/plugins/gmail/client`. Run routes are local-only.

- **Desktop app checks for server version skew on attach.** When the app attaches to a server whose `/api/health` version differs from the runtime it would launch, an Electron-launched server gets a **Restart with v<expected>** / **Leave running** prompt (merged into the zombie-adoption prompt when both apply), and an externally launched server gets an informational notice with the matching fix text and **Don't show again for this version pair**. It never stops an external server. No prompt for unpackaged, dev or unknown-version cases, and `--no-zombie-prompt` also suppresses it.

### Changed

- **Plugins must declare the event types they emit (migration).** `ctx.emitEventToSession` now refuses any event
  type that is not listed in the calling plugin's manifest `emits` (`"emits": ["flow:run"]`: exact names, at most
  64 entries of at most 128 characters, no whitespace, no reserved `roles:` / `role:` / `model:` / `prompt:` /
  `dashboard:` / `ui:` prefix, checked case-insensitively; an invalid list rejects the manifest). A plugin without
  `emits` emits nothing: the call returns `false`, sends nothing and logs one warning per (plugin, event type)
  naming the missing `emits` field. The automation plugin may additionally emit the types of the actions it
  accepted, and an action is accepted only when its `emits` is within the manifest `emits` of the plugin that
  published it. Publishing under `automation.action.<source>` is now refused unless the publishing plugin's id is
  `<source>` (`automation.action.core` is host-owned; automation merges its built-ins directly), and
  `consumeAll` entries gain a `provider` field. In-tree plugins (`flows`, `automation`) are updated; out-of-tree
  plugins that emit events must add `emits` to their manifest. **`pi-dashboard-shared` minor:** additive
  `PluginManifest.emits`. **`dashboard-plugin-runtime` minor:** additive `ConsumeAllFn` `provider` field.

- **Automation and flow-inputs routes need a `cwd` (migration for agents and API callers).** The server's own
  working directory is no longer a fallback folder. Every `cwd` an automation route or `GET
  /api/plugins/flows/flow-inputs` receives must be a known folder (a session cwd, a pinned folder, or one an
  `automation.folderscope.*` plugin contributes): otherwise `403`, or `503 cwd-admission-unavailable` with
  `Retry-After` when that cannot be decided right now. Folder-scope `create`, `update`, `DELETE`, `definition`,
  `runs` and `result` (and `/flow-inputs`) answer `400 cwd_required` without one; `scope: "global"` needs none
  and uses the home directory; `GET /list` without `cwd` lists global automations only and `GET /result?sessionId=`
  without `cwd` searches global only. A `cwd` that is not a single string is `400 invalid_cwd`, and a flow id of
  `.`, `..` or one with a path separator is `400 invalid_flow_id`. The MCP tools `plugins_automation_create`,
  `plugins_automation_update`, `plugins_automation`, `getplugins_automation_definition`, `list_automation_runs` and
  `getplugins_automation_result` now list `cwd` as a required argument (even for `scope: "global"`, where any
  known folder will do); agents that relied on the server-cwd fallback must pass `cwd`. `DELETE
  /api/plugins/automation` also accepts `name`/`scope`/`cwd` in a JSON body, which is what the MCP tool sends.

- **File, package, canvas and resource routes admit the folder the same way (widening and tightening).** The file
  routes (`/api/file*`, `/api/grep`, open-in-system, reveal, editor-pane saves, live preview) used to accept only
  a `cwd` that matched a live session, so a pinned folder or a worktree without a session got "unknown session
  path". They now use the shared folder check: a session cwd, a pinned directory, a workspace folder, or a
  worktree / subdirectory of a known repository is admitted; a cwd known only through a sibling worktree is
  refused (as on the git routes). `/api/packages/*`, `/api/canvas-types`, `/api/resources/toggle`,
  `/api/openspec/groups*` and the `watch_files` message check a supplied `cwd` too (the package, canvas and
  resource routes did not check one before); a request without a `cwd` keeps today's fallback. Workspace folders
  now count as known folders everywhere (plugins, git, openspec, files, add-ons). Refusals keep each route's
  status and `error` and add `code: "cwd_unknown"`; when the check cannot decide, the route answers `503
  { code: "cwd-admission-unavailable" }` with `Retry-After: 1`. A relative or non-string `cwd` is refused, never
  treated as "no cwd". Closes 12 CodeQL baseline entries on the file, canvas and md routes.

- **Git and OpenSpec routes now admit the folder first (tightening).** A `cwd` sent to a `/api/git/*` or
  caller-`cwd` `/api/openspec*` / `/api/pi-resources*` route must be a known folder (a session cwd or a pinned
  directory) or lie in a git repository whose main checkout is one. Anything else is refused before any
  work: git answers `400 { code: "cwd_unknown" }` with "pin the repository to allow git operations", the
  previously open openspec routes answer `403 { code: "cwd_unknown", reason, hint }`. **What stops working:**
  a repository known only through a session in a *sibling* linked worktree, the *main checkout* of a repository
  known only through a linked worktree, and a child repository of a pinned non-repository folder — pin the
  repository (or open a session in it). An unknown path no longer gets an existence message (`cwd does not
  exist`); `cwd does not exist` / `cwd is not a directory` now only describe a known cwd. `branches`,
  `checkout`, `init` and `stash-pop`, which took a raw `cwd`, are gated too. An undecidable admission (git
  cannot run, or one known folder is unreadable) is `503` with `Retry-After: 1` and code
  `cwd-admission-unavailable`; in `remove-batch` it is a per-item code and the envelope stays 200, whose
  items now report `cwd_unknown` / `cwd-admission-unavailable` instead of a blanket `cwd_invalid`. Worktrees and
  subdirectories of a known repository are now admitted on the OpenSpec read/toggle routes; the OpenSpec
  `init`, `workflow-schema` and dependencies routes keep their exact known-folder check. OpenSpec change names
  must be one portable path segment (`400 invalid_name`): Windows-reserved names such as `aux` and names
  ending in a dot are refused on `tasks` / `tasks/toggle`. The MCP server plugin surfaces these refusals as
  tool errors. The client resolves the three new codes through `err.cwd_unknown`,
  `err.cwd_admission_unavailable` and `err.invalid_name`, and the post-spawn worktree auto-init re-probes for
  up to 10 s until the new session registers its folder.
  **`pi-dashboard-shared` patch:** a `cwd` that is a regular file is now refused (it was `503`) by the shared
  admission guard.

- **Plugin runtime root split (deprecation).** Shell-internal names (every `*Slot` consumer,
  `createSlotRegistry`, the providers, the `publish*`/`clear*` stores, `setSender`, `intentStore`,
  `IntentRenderer`, `SlotErrorBoundary`, `use*ClaimsVersion`, `useSlotRegistry`, graph helpers, ...)
  moved to the new `@blackbelt-technology/dashboard-plugin-runtime/host` subpath. The package root
  still re-exports them as `@deprecated` for one minor release; **build-time consumers of the root
  should import them from `./host` now — the deprecated root re-exports will be removed in the
  release after.** The `__reset*ForTests` helpers moved to `./test-support` and are no longer
  exported by the root. `./context` stays one minor release as a deprecated alias; prefer the root
  for plugin hooks.

- **Access-grant prompts are now on by default.** `accessGrants.promptEnabled` defaults to `true` when it
  is absent from `config.json`, so a fresh or never-configured install raises the "Allow access?" dialog
  (and the new agent-proposed access requests) instead of silently recording denials. An explicit value
  is kept as written: set `accessGrants.promptEnabled` to `false` (Settings ▸ Access) to turn prompting
  off, or set `PI_DASHBOARD_DISABLE_GRANT_PROMPT=1` in automated environments. No config migration.
  A grant approved from a provisioning request is never evicted by the 200-grant cap.

- **Canvas and live previews: HTML renders as authored, with fail-closed isolation.** A local `.html`
  file now opens as an in-memory, capability-only *static target* of the live-server viewer, so relative
  CSS/JS/images resolve and scripts run inside the opaque-origin sandbox (the old `srcdoc` no-script
  preview is gone; a "Static" toggle restores script-free rendering). Previews are egress-restricted
  unless the operator opened them; blocked CDN origins show in a banner with "Allow once" or a per-project
  `preview-egress` grant (reviewed on the Access page). The viewer header is an editable address bar, and
  the `canvas` tool shows a clickable card. **Breaking:** tokenless browser access to `/live/` (any request
  with `Origin: null` or `Sec-Fetch-*`) now returns 404 — use a minted capability path. Agent-declared
  localhost URLs show the confirm chip and are no longer persisted as live-server targets.

- **Servers are grouped by identity.** One row/card per server fingerprint, with its addresses as proven *routes* (loopback, LAN, mDNS name, tunnel, public URL). A route that proves a different identity is shown as refused and never receives a credential. Settings ▸ Servers merges "Known servers" and "Network discovery" into one list. A row with no credential on this device gets **Request access…** or **Pair with code…**. **Compatibility:** `knownServers` entries become `{ fingerprint?, label?, routes[], addedAt }` but keep `host`/`port` mirroring the primary route, so an older build still reads them. `GET /api/known-servers` returns `routes`, `POST` accepts `scheme` and attaches a route to the entry that already holds the proven identity (the `409 already_known` refusal is gone), and `DELETE` can remove one route or a whole identity. An approved `POST /api/pair/poll` answer now carries the server's `https` routes.

- **Session header reorganized.** A 48 px three-zone header: back, title menu and **Reveal in sidebar** on the left; plugin segments in the middle; Modules, Changed files, Resume/Fork, a larger **Chat / Split / Editor** switch and the View menu on the right. The title menu holds Rename (F2), Reveal in sidebar, Edit tags and **Reload transcript**. The pencil button, double-click rename, header Attach button and the context bar row are gone (a context ring replaces it). Mobile gets a one-row header.

- **Editor pane has a pane bar and a document bar.** The pane bar holds the **Files** toggle, the tabs, **`+`** (Terminal, Live preview, Open file…, Cmd-P), **Search tabs** and close. The document bar for a file tab holds a breadcrumb, the handler mode switcher, Reload, Open in default app, Reveal and a `⋯` menu (Show in file tree, Copy full path/relative path/file name). Tabs gain bulk close, and Search is available as a tab and from the rail.

- **Sidebar header decluttered.** A single Appearance dropdown holds the Light/System/Dark mode and the palette list. The server selector becomes a connection chip (status dot, name, chevron). Discord sits next to the logo. The filter row is one search box with a **Sessions / Folders** scope toggle (both queries stay active), and **Include archive** and **Show hidden** move into a filter funnel with a count badge. Header icon buttons share one 28 px size.

- **Add Folders uses a file-manager picker.** Click selects, ⌘/Ctrl-click toggles, Shift-click selects a range, and double-click (touch: tap) opens a folder. Touch long-press enters select mode. Nothing selected adds the browsed folder (never an implicit home). The per-row checkboxes, descend chevrons and the pill basket are removed. **Compatibility:** the old `path-picker-check-*`, `path-picker-open-*` and `add-folders-pill-*` test ids are gone.

- **Gmail setup wizard handles existing projects.** Step 1 offers new or existing project with inline project-ID validation, an optional owner account (`authuser=` on console links, `--account` on `gcloud` commands), and consent copy for both Google consent shapes. An opt-in per-account filters option adds three confirmed Gmail filter tools (list, create, delete; label actions only) and requests `gmail.settings.basic`.

- **Desktop release bundles install from the published runtime lock.** A release build installs the bundled server's third-party tree with `npm ci` from `server@X`'s `runtime-lock.json`, verifies each tarball's integrity and audits the result. The build fails closed instead of falling back to a floating install.

### Fixed

- **Desktop app: a paired remote server window no longer shows "Server offline".** The app sets the
  device cookie behind the scenes, but the remote page never learned it was paired, so it opened the
  live connection without a ticket and the server refused it. The window now marks the page as paired,
  and a dashboard page on a network address also tries its cookie for a ticket on its own.

- **Killing a process now kills its whole process group on Linux and macOS.** `killProcess` signals the group (SIGTERM then SIGKILL) when the target leads its own group, matching Windows `taskkill /T`, and the headless keeper fallback reaps pi's orphaned children even after the keeper has exited (#912).

- **Port conflicts at startup are reported, not swallowed.** A held pure-TCP pi-gateway port now fails startup with a message naming `host:port` instead of running degraded with no bridge listener (#978), and a foreground `pi-dashboard` whose HTTP port is held reports `PortConflictError` instead of a generic early exit (#977).

- **Remote bridges connect to the dashboard's HTTP port.** A bridge on another machine used to mint its ticket and identity challenge against the gateway port and got `426`, so it never connected. It now uses the dashboard HTTP origin (the new `PI_DASHBOARD_HTTP_URL` pins it explicitly; otherwise the endpoint host with `PI_DASHBOARD_PORT`/8000).

- **Resuming a large session no longer freezes the dashboard, and replayed history no longer looks live.** Replayed events are marked and never raise unread badges, pushes or activity timestamps, and the replay ends on completion, idle or a time cap (#928, #929).

- **Chat selections larger than the render ceiling survive.** The selection is kept, the endpoint rows stay mounted, and copy returns the full span with an announced ceiling. A swipe-back selection guard was added.

- **`list_models` reflects current config.** It re-syncs from the global `providers.json`, `models.json` and `auth.json` on every call (failures degrade to the last catalogue and report `refreshErrors`). An unreadable or keyless `providers.json` no longer unregisters custom providers.

- **Windows: bundled `bash.exe` and `windowsBashSource`.** The bundle now ships `usr/bin/bash.exe`, so pi resolves the bundled bash. The new `windowsBashSource` setting (`"bundled"` default, or `"host"` to prefer the host's first `bash.exe`, such as WSL) is in Settings next to "Git & Bash source". `/api/health` `gitSource` and the Doctor "bash source" row report the shell pi will actually use.

- **Resize drags end on release.** A shared drag hook ends every drag-to-resize on pointer release, cancel or lost capture, and a transparent shield stops embedded iframes from swallowing the release.

- **Read-only archived session view.** The header now shows the archived session, and the editor pane no longer keeps a stale artifact tab or requests a file tree for an empty cwd.

- **Additional fixes.** Concurrent Claude-plugin bootstraps no longer launch a second dashboard when the lock holder is mid-write. The composer dock and its card join as one panel and the quota chips align. The worktree-init chip fits its banner. Folder-card and session-card pills meet light-theme contrast. The session-actions edge pill stays opaque on hover.

### Security

- **BREAKING (security): a container can no longer drive the dashboard through the host loopback.** A container
  that reaches the host's `127.0.0.1` (Docker Desktop's `host.docker.internal`, `--network host`, a relay) used to be
  indistinguishable from a local tool, so it could mint device tokens and bridge tickets, read `/api/config` and
  restart or shut the server down. `requireLocalProof` now defaults to **`true`**: a bare-loopback caller can read
  observe-tier routes and nothing else; every other REST route and WebSocket needs local proof (`pi-dashboard open`,
  the desktop app, the CLI, the bridge, or a signed-in/paired principal). Only an explicit boolean `false` opts out
  (live, no restart); a missing or non-boolean value is `true` and the server logs a warning once. **Opting out
  re-exposes the control plane to every container on the host.**
  - **Before upgrading, stop every dashboard instance.** The first start rotates the local token and `auth.secret`
    once (a container may already have read them through the `~/.pi` file anchor), so **everyone signs in again once**
    and every local proof cookie is reissued. A still-running older instance on the same HOME keeps its old token until
    it restarts. If rotation cannot complete (lock held, disk error) the server exits 1 before listening and names the
    failed step and the lock and epoch paths.
  - **Forwarded-loopback users** (`ssh -L`, VS Code port forwarding, WSL) arrive as bare loopback and now see a banner:
    run `pi-dashboard open` on the server (use `--print` and a same-port forward from another machine) to authorize the
    browser. `/auth/login` no longer bounces such a tab to an OAuth provider; it shows the same remedy.
  - **New `pi-dashboard api <METHOD> <path> [--data <json>]`** calls the running dashboard with a freshly minted proof
    (exit 0 on 2xx, 1 on any other status, 2 on a usage error or when the server is not running); it replaces
    `curl http://localhost:8000/api/...` for non-observe routes. **An unknown subcommand word now exits 2 with a usage
    line** instead of silently starting a foreground server (an older binary still falls through, so the minimum
    version is the one that ships `api`). Slash-command templates get `PI_DASHBOARD_CLI` (use
    `eval "$PI_DASHBOARD_CLI" api GET /api/config`).
  - **The dashboard state directory is out of reach of every path-taking route.** `~/.pi/dashboard/local/**` and
    `identity.key` are refused for every caller in every mode (this is not undone by `requireLocalProof: false`);
    `config.json` and the rest are refused unless the caller is locally trusted or signed in. `/api/grep` skips the
    directory. An unauthorized local caller's containment miss no longer raises an operator access prompt.
  - **The `pi_dash_local` proof cookie is bound to the port that issued it** and expires after 12 h idle (re-signed on
    use after 1 h; 30-day absolute cap). Browsers send it to every `localhost:<port>` site, so a local web app could
    capture it; a dedicated loopback host is the planned follow-up.
  - **Browser relay:** `cdpUrl` and the extension's relay URL now carry a single-use ticket (`?ticket=`, 60 s, bound to
    the guid and role). Pass the whole `cdpUrl` to `agent-browser connect` unchanged; a client that drops needs a fresh
    `connect`. Plugin WS scopes may declare `peerCredential: "plugin"` to authenticate their peer themselves.
  - **A container that mounts `~/.pi` or `$HOME` can still mint proofs**: possession of the token is the credential.
    Never mount the dashboard directory into a container.

- **BREAKING (security): a bridge that holds the local token now requires the server's counter-proof on EVERY loopback
  dial** (`ws:` and `wss:` — the configured endpoint, auto-start, a discovered mDNS advert, a retarget and every
  reconnect), not only when its spawner set `PI_DASHBOARD_REQUIRE_SERVER_PROOF`. A rogue process on a loopback port
  that advertises `_pi-dashboard._tcp` and answers `/api/health` can no longer receive a session's data. `ws+unix:` is
  exempt. A refusal logs `server_proof_missing` or `server_proof_invalid` and backs off. **Version skew:** servers older
  than 0.10.0 cannot answer a counter-proof and are refused; set `PI_DASHBOARD_ALLOW_UNPROVEN_LOCAL_SERVER=1` on the
  bridge to opt out (exactly `1`; logged each dial). A same-user process can still read the token — out of scope.

- **Browser-held device bearers now expire and rotate.** A bearer a browser keeps in its own storage (cross-origin
  ServerSelector use) now expires 7 days after issue (never later than 30 days after pairing) and the client rotates
  it before then via the new `POST /api/paired-devices/rotate` (authenticated by the bearer alone, tier `observe`, 10 per
  minute per device). The previous bearer stays valid for 60 seconds, then dies; an expired bearer gets
  `401 {"code":"bearer_expired"}` from every peer, including loopback and trusted networks. Electron, CLI and manual
  MCP tokens never declare a browser holder and stay non-expiring; revoke still kills a device immediately.
  **Compatibility:** cross-origin browsers re-pair once (the old global `pi-dashboard:device-bearer` slot is discarded,
  never exchanged or sent), and a browser idle for more than 7 days, or past 30 days from pairing, re-pairs.
  Same-origin browsers are unaffected. Old clients against a new server keep non-expiring rows; registry rows gain
  optional `expiresAt`/`pairedAt`/`previousHash`/`previousExpiresAt` fields (a server rollback ignores them and the
  rows become non-expiring).

- **The paired-device bearer is no longer sent to a discovered host.** The ticket mint goes only to a pinned endpoint:
  the configured one or a pin-store `lastEndpoint` (canonical `host:port` equality). A lone stored pin no longer pins
  any other host. Refusal logs `bridge ticket unpinned_discovered_host`.

- **Bridge inbound bounds.** `server_restarting.quiesceMs` is normalized inside `pauseAutoStart` (invalid ignored,
  fractions rounded up, capped at 120000 ms). Concurrent `!`/`!!`/exec-template bash is bounded per session
  (`PI_DASHBOARD_BRIDGE_MAX_BASH`, default 4) and turn-starting inbound commands share one token bucket per bridge process
  (`PI_DASHBOARD_BRIDGE_PROMPT_RATE=<burst>/<refillPerSec>`, default `30/10`); a refusal is shown inline as a
  `command_feedback` error, never dropped silently. Invalid values fall back to the default with one log line.

- **Git remote credentials never leave the bridge.** `https://user:token@host/o/r` is stripped of all userinfo (and
  `ssh://user:pass@host` of its password) before links are built and before the vault sync origin is sent; the hub
  strips again on receipt. A remote with userinfo that cannot be parsed yields no origin and no links.

- **Bash output reaches tunnel viewers by design** — only vault values are masked; there is no pattern redaction
  (documented in the architecture notes, FAQ and README).

- **Remote vault delivery now needs a hub-proven TLS channel.** Bridges can connect over the built-in HTTPS listener with the opt-in `tls.acceptBridges` switch (off by default, ticket-only auth). A paired device gets remote vault delivery only when its upgrade and ticket both arrived on the hub's own TLS socket, the device is active, its bearer was never exposed off a proven channel, and the bridge enforces certificate validation. Operator tokens issued for a bridge on another machine carry a `pi_tls_` prefix and are never sent to a non-`https` origin. Revoking or holding a device, or turning Accept bridges off, withdraws delivery from its connected sessions within 5 s. Refusals name the cause (`local-unproven`, `plain-transport`, `bearer-exposed`, `history-unknown`, `bridge-outdated`, …) in the session view, the token dialog and the log. **Compatibility:** hub-local vault delivery now requires the unix socket, a local credential proof or the in-process connection, so loopback by address alone no longer qualifies (such sessions report `local-unproven`). Devices paired before this release have unknown bearer history and need a new token for remote delivery.

- **A machine's own address can no longer pass for another server.** Pairing proof is bound to the address literal that proved it (a `.local` name cannot re-resolve to another machine between proof and use). A proof is classified as `self` (this machine's own dashboard, a wrong address and never an alarm) or `foreign` (strict handling). An mDNS advert counts as local only when its fingerprint equals this machine's own. When re-verification fails, the desktop app re-selects another address instead of ending the pairing. Adding a known server whose address proves this server's own fingerprint now returns `409 self_address`. mDNS advertising skips macOS virtual bridge interfaces (`bridgeN`, `vmnet`, `vboxnet`). **Residual:** on plain `http`, address takeover between proof and use is not closed (that needs TLS key pinning).

- **Auth credential hardening.** JWT verification is pinned to `HS256`, and new HMAC secrets are 32 bytes. Existing secrets are kept, and a secret shorter than 32 characters logs one startup warning. The session cookie is `Secure` when the active tunnel's public origin is https, even if the configured base URL is http. Device revocation and provider-credential writes now write audit log lines (device id or actor and source IP, never the secret).

- **CORS and CSP changes.** The `*.share.zrok.io` CORS read path is now off by default. Set `cors.allowZrokWildcard: true` to re-enable it; the live tunnel's own origin stays allowed. Tunnel origins are compared case-, port- and trailing-dot-normalized. The dashboard now ships a strict nonce CSP as a second `Content-Security-Policy-Report-Only` header, and collects violation reports at `POST /__pi/csp-report/:policy` with a persisted counter exposed as `cspReports` in `/api/health`. The default stays report-only. `PI_DASHBOARD_CSP=enforce` enforces the strict policy (opt-in). **Compatibility:** zrok users who relied on the wildcard for non-active tunnels must opt in.

- **Client navigation and HTML sinks are policy-checked.** One URL policy classifies every navigation as internal, loopback, external, mailto or blocked, and all links and `window.open`/`location` sinks go through `SafeLink` / `openUrl()` / `navigateTo()`. Plugins get them from `dashboard-plugin-runtime`. OIDC discovery endpoints must be `https:` (`http:` only for loopback). Trusted Types policies cover sanitized HTML, static SVG and worker URLs. `PI_DASHBOARD_TRUSTED_TYPES` selects the mode and the default stays report. Report mode also counts what enforcement would block or alter (`ttShadow` under `cspReports` in `/api/health`). Operator actions that open a preview use short-lived signed navigation intents (`POST /api/nav-intent`), and agent-declared targets never get one.

- **Git, terminal and plugin boundaries.** Git error responses redact absolute paths, URL userinfo and token shapes. Git routes reject refs that are empty, start with `-` or contain control characters with `400 invalid_ref`. Terminal spawns validate the requested `cwd` against known and pinned folders and answer a refusal as `terminal_error` to the requesting socket only (inline terminals always start in the session's cwd).

- **Media tools and Electron Doctor argument safety.** `maxAudioMb` is now enforced on the audio extracted for transcription, before upload. nano-banana passes the prompt via `--prompt`, so a prompt starting with `-` is not parsed as a flag. On Windows no argument reaches `cmd.exe`, and media paths are resolved to absolute before spawning. The Electron Doctor window is sandboxed with a navigation guard, only `http(s)` links open from it, and the node probe no longer interpolates a shell string.

- **Scriptable files opened directly are sandboxed.** `/api/file/raw` serves `.svg`, `.html` and `.htm` with `Content-Security-Policy: sandbox; default-src 'none'; …` and `X-Content-Type-Options: nosniff`, so a directly opened file renders in an opaque origin and cannot read dashboard cookies or call the API. **Compatibility:** scripts in a directly opened SVG/HTML file no longer run. `<img>` previews and other content types are unchanged.

- **Server capability bounds.** PTY spawns are capped at 32 globally and 16 per owner (`terminals.maxConcurrent`, `terminals.maxPerOwner`). A refused spawn shows a dismissible `terminal_limit_reached` notice, and inline terminals with no attached client for 10 minutes are reaped (tab terminals never are). Folder browse and mkdir requests that are not genuinely local (tunnel, LAN, relayed loopback) are confined to `$HOME`, pinned folders, session cwds, workspace folders and granted folders (`403 path outside allowed roots`). Opt out with `browse.confineRemote: false`. A remote `pin_directory`, `add_folder_to_workspace` or `move_folder_to_workspace` outside those roots is refused. The recovery server binds the configured host (loopback by default) and gates `retry`/`reinstall` on the local token or a same-origin loopback request. **Compatibility:** remote browsers can no longer browse arbitrary server folders.

- **Team plugin guard follows dangling symlinks.** The tool-path guard resolves dangling and relative symlinks component-wise (hop-bounded), so a link pointing out of the root is refused. A symlink loop or unresolvable link now fails closed (`invalid_path` / refused) instead of escaping the root.

## [0.10.0] - 2026-10-20

### Added

- **Three more recommended extensions.** The recommended-extensions list now offers
  `pi-untrusted-content-guard` (strips hidden prompt-injection payloads from web/search/email
  results and asks before sensitive tools run afterwards), `pi-dashboard-deck3d` (Markdown or
  PPTX to a 3D HTML deck) and `pi-dashboard-music-production` (beat-grid audio analysis,
  cut-to-length and beat-synced video cues). All optional.
- **Coloured action menus.** Session and folder action menus now tint each action icon by intent
  (go, create, caution, danger); danger rows also tint on hover/focus. Plugins opt in with the new
  optional `tone` field on `FolderMenuContribution` and `UiActionListItem` (`"go" | "create" |
  "caution" | "danger"`; invalid values render neutral). The lifecycle row shows a glyph per state.
- **Type your own answer on `ask_user` choices.** `select`, `multiselect` and batch select/multiselect
  steps now show an inline "Other" row in the dashboard (chat card and the pending-question dialog).
  Choosing it reveals a text field; the answer reaches the agent as a plain string, and the tool
  result tells the model when an answer is custom. It is opt-in per prompt (`allowOther: true` on
  `ctx.ui.select` / `ctx.ui.multiselect`); the dashboard `ask_user` tool enables it by default, so the
  model may now receive text it did not list. Pass `allowOther: false` when the answer must be exactly
  one of the options. Other callers (path-gate approval, ACP permission, pi-flows) are unchanged. The
  REST answer route accepts one custom value on opted-in prompts only (blank, padded and duplicate
  values are rejected).
- **OpenSpec status in one spawn.** The server now reads every change's status with a single
  `openspec status --all --json` per project (was `1 + N` spawns on refresh, ~25 s on macOS for 100
  changes; now ~1.3 s). Custom workflow schemas are reported correctly, and one broken change
  (invalid `.openspec.yaml`, unknown schema) shows an error badge on its card and blocks Continue /
  Fast-forward instead of blanking the whole project. Edits to `openspec/config.yaml`, `schemas/**`
  and schema-declared outputs now refresh the board. Older OpenSpec CLIs without `--all` keep
  working through the previous `list` + local-derivation path.
- **A new git worktree's kb index starts from the main checkout's index.** The first docs
  index in a linked worktree copies a consistent snapshot of the main checkout's index and
  re-chunks only the files that differ (4 s instead of ~100 s on this repository), then
  produces the same result as a cold first index. A source is reused only when the main
  checkout recorded the same schema version, index options and kb engine for it. Each first
  index prints `[kb] seed=<main> sources=<n>/<m>` or `[kb] seed-skipped=<reason>` on stderr.
  Opt out with `seedFromMainWorktree: false` in `knowledge_base.json` or `kb index --no-seed`.
  Every source now records the kb engine that produced its rows, so the first pass after
  upgrading re-chunks each source once.
- **`shell-headless` plugin slot.** A react-only slot mounted once at shell level, independent of
  layout, selection and session count, for zero-UI plugin-wide hooks such as message
  subscriptions. Claims take no props and must not declare `predicate`/`shouldRender` (the
  manifest validator rejects them). Additive: third-party plugins are unaffected.
- **Edit pi's global settings from the dashboard.** Settings → Sessions gains a
  "pi settings (global)" section over `~/.pi/agent/settings.json`: a typed Form for the
  common keys and a JSON editor for the whole file. Writes share pi's own lock, replace the
  file atomically, and answer `409` instead of clobbering a change made elsewhere. Saving
  reloads running sessions. See [`docs/pi-settings-editor.md`](docs/pi-settings-editor.md).
- **Search a repository's git history with `kb_search`.** `kb_search({scope: "git"})` and
  `kb_get({scope: "git", path: "commit/<sha>" | "pr/<n>" | "issue/<n>"})` cover commits,
  pull/merge requests and issues (GitHub via `gh`, GitLab via `glab`, Gitea/Forgejo/Codeberg
  over HTTPS). One index per repository is shared by every worktree and session; forge
  requests are lazy, incremental and budgeted. Git results are marked untrusted. See
  [`docs/kb-git-scope.md`](docs/kb-git-scope.md).
- **Plugins declare which bus events the bridge forwards.** A plugin's bridge entry
  emits `dashboard:register-event-forward` with its channels and a delivery mode
  (`live`, `latest` or `stream`); core no longer hardcodes plugin channel names.
  `/api/health` reports a `pluginEventForward` roll-up.
- **Live subagent inspector.** With `pi-dashboard-subagents` 0.4.0, tool calls and
  steps appear in the expanded inspector while the subagent runs, and the
  in-progress reasoning block grows like the main chat instead of a 280-char window.
- **Agent tool role guidance.** When the Roles plugin is enabled, the Agent tool
  guidance tells the model to prefer `model: "@role"` and lists configured roles.
- **Team skill access.** Admins manage a skill catalog in a new Skills panel of the
  team app (config entries plus managed entries stored in `skills.json`), with per-skill
  users and targets. Personas get skills from that catalog only; the editor disables
  skills not allowed for the ticked projects. Revoking a skill ends the affected live
  sessions within 5 s.
- **Per-block session-card and directory-card toggles.** Every card block is now
  switchable on its own: the OpenSpec badge is separate from the OpenSpec subcard,
  and a folder group's git row, action banner, OpenSpec section, Create row and
  Ended expander each have their own switch (Settings › General › Session card
  sections, or Directory Settings › Session cards for one folder).
- **Per-plugin badge, action-bar and pill switches.** Plugin contributions to the
  card badge row, card action bar and folder pill grid are listed per plugin, so a
  single noisy plugin can be hidden without turning off the whole row.
- **Card effect switches.** Status animation and the selected-card glow can be
  turned off; both are global (no per-folder override).
- **Focus mode.** A sidebar header toggle collapses the UI to a focused profile.
  Ships with a built-in profile; `Save current` snapshots the live visibility as a
  custom profile and `Reset` returns to the built-in one (Settings › Sessions ›
  Focus). While focus is on, it outranks the per-block switches.
- **Opt-in accordion folder list.** `folderListMode: "accordion"` renders only the
  focused folder in full; the others collapse to their attention cards or a
  `N sessions` row. `folderAttentionPeek` (default `true`) controls that peek, and
  an active search or filter always forces the full list.
- **Role-aware model refs.** Any model setting can hold `@role[:level]` instead of a concrete `provider/id`, so switching a role or preset re-routes every dependent setting from one place. `ui:model-selector` gains an opt-in `allowRoles` prop (Model | Role tabs; hidden when the roles plugin is absent). New roles-plugin service `roles.bindings` projects role-bound fields into third-party config files; blackhole is the first projector (all model slots + fallback chains, with `ok`/`dangling`/`detached` status and Reattach). Composer and OpenSpec run-dialog pickers resolve a role once at pick time ("via @role"). The Model roles page lists what follows each role. New `~/.pi/dashboard/role-bindings.json`.
- **Stable mDNS identity for LAN discovery.** A server now advertises under its own
  name `pi-dashboard-<id12>-<port>` (derived from its identity fingerprint), so macOS
  stops renaming the machine (`-8559`) after multicast conflicts. The advert carries
  the identity fingerprint, a display name and the real version, lists only addresses
  the server serves on, and peers that vanish without a goodbye drop out after three
  missed 60 s sweeps. Known servers can be pinned to an identity; when a pinned
  server moves, Settings and the server selector offer a verified "Moved to …
  Update" action.

- **Web search and fetch entries render as compact cards.** A new client-only `web-access`
  plugin (`pi-dashboard-web-access-plugin`, bundled) renders `pi-web-access`'s
  `web-search-results` entries as one line ("Web search · 2 queries · 8 results", "Web fetch ·
  4 URLs"); expanding shows queries, answers, results and fetched URLs, with only safe `http(s)`
  links clickable. Disabling the plugin falls back to the generic card.
- **Generic custom-entry fallback shows JSON objects as key/value lists.** An untruncated
  object body renders up to 50 keys as a list instead of pretty-printed JSON; everything else
  stays plain text.
- **Request access from a LAN device.** A browser that is denied by the network can now ask to pair
  from its denied screen. The dashboard shows an approval dialog with the requester's address and a
  PIN, and the device waits for approval. This is off unless "Accept LAN requests" is enabled under
  Gateway ▸ Connect a device. Requests are accepted only from private, same-subnet addresses with no
  proxy headers, and are rate-limited (3 live, 10 per 10 min). A request over plain http is labelled
  unencrypted. A Vault refusal for a caller with no credential now offers the same Request access link.
- **One desktop window per paired server.** The Electron app discovers LAN servers, pairs with them
  (on the local network only) and opens each paired server in its own window with separate storage.
  It keeps a keyring (`~/.pi-dashboard/server-keyring.json`) pinned to each server's identity. Device
  credentials are encrypted with the OS keychain. The Connect window lists discovered and paired
  servers, and the app menu/tray gain a Servers submenu. Remote mode is unchanged for thin-client and
  docker installs.
- **Let's Encrypt certificates via DNS-01.** The built-in HTTPS listener can obtain and renew
  certificates for your own domains through Cloudflare or a delegated acme-dns account. It uses
  staging by default until you switch to production. Solver secrets live in the credential vault and
  are never shown again. Manage domains, status and "issue now" under Gateway ▸ Certificates. See
  [`docs/acme-dns01-certs.md`](docs/acme-dns01-certs.md).
- **Settings → Services.** New pages list every managed service with its state, reason and
  endpoints, plus a runtimes matrix. A service detail page offers Start / Stop / Force stop / Retry /
  Pin / Prefetch, recent logs (requires operate authority; secrets redacted), Reset data and Remove
  with purge. A Prune action removes leftover dashboard-owned containers and run folders after a
  dry-run preview. Services started by the dashboard now keep their output in
  `services-run/<id>/output.log`.
- **Plugins can open binary files in the editor pane.** A new `editor-pane-file-handler` slot lets a
  plugin claim non-text file extensions in preview or edit mode. A file tab with such a handler shows
  a mode switcher next to the built-in Preview. Saves (overwrite or copy) go through the new
  `POST /api/file/write-binary` route with a conflict check. See
  [`docs/plugin-seams.md`](docs/plugin-seams.md).
- **context-mode settings page.** A new settings plugin (shown when the `context-mode` extension is
  installed) edits context-mode options in `~/.pi/context-mode/settings.json` and applies them to
  new sessions. A variable you already export yourself takes precedence. Server plugins can now add
  environment variables to every session the dashboard spawns
  (`registerSpawnEnvContributor`, trusted plugins only). The hermes-memory model override uses the
  shared model picker.
- **PhotoCraft package.** The new optional `pi-dashboard-photocraft` downloads a checksum-verified
  PhotoCraft binary on demand. It adds the `pi-photocraft` CLI (`exec`, `mcp`, `mcp --register`,
  `replace-region` with nano-banana) and a `photocraft` skill. `pi-nano-banana` now runs from a
  shell.
- **deck3d: PowerPoint import and camera motions.** `deck3d pptx import <file.pptx>` turns a deck
  into a deck3d baseline. Unsupported elements become visible fallbacks, and `--force` re-imports
  without losing your tuning. Decks gain embedded assets, slide-layer effects, new camera moves
  (revolve, crane, bank, flythrough, keyframed paths) and a cross-fade between slides.
- **Craft office workflows.** craft-apps ships five workflow skills: brand kit, document publish,
  deck, photo pipeline and data visual. It also adds `pi-craft doc prepare`, which fills a DOCX
  template from Markdown frontmatter.
- **anti-slop taste v2.** The design skills gain surface profiles, theme-parity checks and three new
  skills: `anti-slop-redesign`, image direction and brand kit. Upstream sources are recorded in
  `UPSTREAM.md`.

### Changed

- **BREAKING (macOS 12): the minimum macOS is now 13 (Ventura).** Electron 44 dropped macOS 12, so
  the app declares `LSMinimumSystemVersion 13.0`, and the update gate moves to Darwin 22. Macs on
  macOS 12 (Monterey) stay on their installed 0.9.x build and are not offered the update; every
  other platform is unaffected.
- **Bundled components refreshed.** Electron 43.4.1 → 44.9.0, Electron Forge 7 → 8.0.1, bundled
  Node v24.15.0 → v24.22.0, the Windows git bundle (dugite-native) v2.53.0-3 → v2.53.0-4, the
  openspec CLI 1.11.0 → 1.14.3, node-pty 1.2.0-beta.13 → 1.2.0-beta.15 and koffi 3.1 → 3.3.3.
  The unused `@pengx17/electron-forge-maker-appimage` dependency and its patch are removed
  (AppImage has been built by electron-builder).
- **Task counts follow OpenSpec 1.14.3.** `status --all` now counts a task the way the CLI does:
  `+` and ordered-list markers, and non-`x` checkbox markers such as `[~]`, count as unfinished
  tasks; link bullets still do not.
- **BREAKING (security, opt-in): a network match can stop authenticating requests.** A new
  `network.trustMode` (`"pair"` | `"legacy"`) decides what a `trustedNetworks` /
  `auth.bypassHosts` match means. In `pair` the match no longer admits anyone: a LAN device
  must be paired (Request access on its denied screen, approved on the dashboard) and the list
  only says which networks *may request* access. This applies to every admission site at once
  (HTTP guard, OAuth bypass, WebSocket upgrades, device-tier exemption) and changes live,
  without a restart. **Existing installs keep working:** on first boot the server decides the
  mode once — `legacy` when the list holds anything but loopback entries (so a LAN phone keeps
  working), `pair` otherwise — and writes it to `config.json` with `trustModeOrigin: "upgrade"`.
  It is never re-derived from the list, so adding a range cannot widen access. **Rollback:**
  Settings → Security → Network access → "Trust whole networks" (or
  `network.trustMode: "legacy"` in `config.json`); no downgrade needed. In `legacy`, Settings →
  Access counts devices that reach the dashboard by network trust only, so you can pair them
  before switching. A later release moves upgrade-origin `legacy` installs to `pair` once the
  consumer audit has no blockers. Also in `pair`: the network-denial prompt and
  accept-to-trust are off (the denied device pairs instead), and the denial body's hint now says
  "pair this device or sign in" in both modes.
- **Live previews authenticate through a per-preview capability path.** The preview frame is
  sandboxed (opaque origin), so its images, fetches and HMR socket carried no cookie and worked
  remotely only through network trust. The viewer now mints `/live/<id>/~c/<token>/` (needs
  `control` tier; 30 min idle / 12 h, revoked with the device, session or target) and frames it.
  The live proxy also stops forwarding dashboard cookies (`pi_dash_*`) and device bearers to the
  previewed app, and drops upstream `Set-Cookie` for those names.
- **Document converter: mermaid diagrams now render on arm64 hosts (breaking).** The
  `pi-doc-engine` image (now `0.2.0`, also tagged `:latest`) provisions its headless browser per
  architecture instead of an amd64-only binary. `DocConverterErrorCode` gains `MMDC_UNAVAILABLE`
  (exhaustive switches must add a case), raised when a diagram render was attempted and the browser
  cannot launch. Styled (nano-banana) rendering no longer guarantees "never hard-fails": it falls
  back to mmdc and fails the call with `MMDC_UNAVAILABLE` when mmdc itself cannot run. Rebuild the
  image (`npm run build:image -w @blackbelt-technology/pi-dashboard-document-converter`) to upgrade.
- **Settings ▸ Packages is now Add-ons.** The page lives at `/settings/add-ons` (old
  `/settings/packages` and `?tab=packages` links redirect); the rail group is `ADD-ONS`.
  The page explains extensions, skills and dashboard plugins (dismissible card, part
  tooltips), hides the dashboard-managed plugin bridge rows (`index.ts`), lists each
  recommended extension once, collapses local-override rows to one line (reset stays in
  the `⋮` menu), and adds a filter and a local-source banner. The rail's Plugins pages
  start collapsed. **Breaking for external TypeScript only:** the `SettingsTab` literal
  `"packages"` is now `"add-ons"` (JSON plugin manifests with `tab: "packages"` still load).

- **Subagent admission refusals ship hidden.** The durable `subagent-admission-refused`
  record now belongs to a new `diagnostics` custom event group, hidden by default (the refused
  tool call already shows its reason). Enable "Diagnostics" in the chat View popover, or in
  `~/.pi/dashboard/custom-event-groups.json`, to see it again. **Rollback note:** reverting the
  code does not unhide refusals — the `diagnostics` group stays in your
  `custom-event-groups.json` with `default: false`; enable it or delete the entry to restore them.
- **BREAKING: known-server changes are operator-only.** Adding, removing, updating
  (`POST`/`DELETE /api/known-servers`, `accept-move`) and probing known servers now
  require an operator credential (login, local token or a local request). Browsers
  admitted only by a trusted network can still list the servers. Entries whose host
  went stale before this release cannot be repaired automatically — re-add them once.
  Rolling back leaves entries moved to a `pi-dashboard-<id12>-<port>.local` host
  unresolvable; re-add those.
- **Honest server-selector labels.** A known server the browser cannot reach is now
  labelled by what the dashboard server itself sees: "Name not found" (renamed or
  dead hostname), "Moved to …", "Unreachable", or CORS-blocked only when the server
  reaches it but the browser cannot. Previously every `.local` or LAN failure was
  reported as CORS-blocked. Never copy `identity.key` between machines: two servers
  with one key and port collide on the advertised name.
- Grammar model may be `llm: { role: "@fast" }` (resolved per check; new error `model_role_unassigned`). Automation drops its private role dropdown for the shared picker's Role tab, and its `@role` resolution now honors a `:level` suffix on the ref. **Rollback note:** reverting leaves any `llm.role` grammar config unreadable — it falls back to "pick a model" until a model is chosen again.
- **Team personas no longer inherit global, package or extension skills (breaking).**
  Every team session starts with `--no-skills` and only its catalog skills; legacy alias
  keys and single-file (`.md`) `skillCatalog` entries become invalid. `/skill:<name>`
  works in the team chat for granted skills only.
- **BREAKING (pi peers): the supported pi floor is now 1.1.0.** `piCompatibility`
  `minimum`/`recommended`, the server dependency, every `@earendil-works` pi peer
  (`>=1.1.0`) and devDependency (`^1.1.0`), the three workspace overrides and the Docker
  image all move to pi 1.1.0. A session on pi below 1.1.0 (including 1.0.x) shows the
  below-floor warning, and `/api/health` reports an error naming both versions.
  **Rollback:** revert the pin commit and run `pnpm install`; no data migrates.
- **BREAKING (pi peers): the supported pi floor is now 1.3.0.** `piCompatibility`
  `minimum`/`recommended`, the server dependency, every `@earendil-works` pi peer
  (`>=1.3.0`) and devDependency (`^1.3.0`), the three workspace overrides and the Docker
  image all move to pi 1.3.0. A session on pi below 1.3.0 (including 1.1.x and 1.2.x) shows the
  below-floor warning, and `/api/health` reports an error naming both versions.
  **Rollback:** revert the pin commit and run `pnpm install`; no data migrates.
- **Queued follow-ups are delivered once the run has settled.** The bridge's follow-up buffer
  now drains on pi's `agent_settled` event instead of `agent_end` plus a 100 ms x 20 idle-poll
  loop, so a follow-up queued during an auto-retry chain or after an abort ships after the final
  attempt, once.
- **A dashboard Retry turn carries the session context.** On pi 1.3.0 the Retry turn goes through
  the same prompt prelude as any other turn, so it now gets the session-context fragment, the kb
  doctrine, role guidelines and the untrusted-content rule, and a team session's skill filter.
- **New pi setting.** `sessionShareDestination` (`auto` / `gist` / `radius`, default `auto`) is
  editable under Settings → pi → Sessions and context.
- **Tool durations come from pi.** A tool row shows pi's recorded execution time
  (`durationMs`, pi 1.1.0) instead of the timestamp difference, live and after a reload;
  older events keep the timestamp fallback.
- **Per-thinking-level sampling parameters pass through.** `samplingParamsByThinkingLevel`
  from `models.json` now reaches the bridge's re-registered models and the model proxy.
- **Azure provider rename notice.** pi renamed `azure-openai-responses` to `azure`. Settings →
  Providers now shows a warning naming the files where the old id is still used
  (`auth.json`, `settings.json`, `models.json`) with pi's fix (rename, or `/login`).
  Backed by the new read-only `GET /api/provider-auth/legacy-provider-ids`.
- **BREAKING: the jiti server loader is removed.** The dashboard server always runs on
  Node's native strip-only TypeScript loader (`module.registerHooks`), on every Node from
  22.19 to 26. `PI_DASHBOARD_TS_LOADER` is ignored: the server logs one warning at boot when
  it is set to anything but `native`. This ends the silent jiti fallback on Node 26. To roll
  back, install the previous version. `jiti` stays in the server package's dependencies only
  so a pre-upgrade server's first `/api/restart` still works.
- **BREAKING (plugin authors): plugin server TypeScript must be erasable.** No `enum`, runtime
  `namespace` or constructor parameter properties, and type-only imports use `import type`.
  A plugin that breaks this fails to load in isolation and the error names the file. The CI
  plugin install-load gate now checks first-party plugins the same way. pi still loads a
  plugin's `bridge` entry with its own jiti, which is unaffected.
- **Node 26 CLI/npm upgrade note.** The first `/api/restart` after upgrading may bring the
  server up under jiti; it logs a warning. Run `pi-dashboard stop && pi-dashboard start`
  (or restart once more) to switch to the native loader.
- **New dependency `amaro`** (exact pin, `@blackbelt-technology/pi-dashboard-shared`) strips
  types on end-of-life Node 23.0–23.1, which have no built-in stripper. Other Node lines never
  load it.
- **First-party source is erasable-only.** `erasableSyntaxOnly` is on in `tsconfig.base.json`
  (TypeScript `^5.8.0`) and Biome `useImportType` is an error. No behaviour change.
- **Session actions button moved to the card edge.** The session actions menu now opens from a small
  pill on the card's right border instead of the header `⋮` (removed). The pill is always visible,
  including on touch devices, and stronger on hover or focus. Cards are about 10 px narrower to fit
  it. Right-click, Shift+F10 and the hover strip still work.
- **Changed-on-disk banner shows only on a real content change.** The editor compares content
  digests (new `GET /api/file/digest`), so your own saves, `touch` and identical rewrites no longer
  raise it. File watches survive reconnects and atomic replaces. The rich-viewer size limit is now
  configurable (`editor.largeFileLimitMb`, default 10, max 256), and saves over 1 MiB no longer fail
  with 413.
- **Security: local clients prove the local token instead of sending it.** The bridge, CLI, desktop
  app and `reload-all.sh` send an HMAC proof (`X-Pi-Local-Proof`) bound to the dialled address and
  port, so a relayed request no longer counts as local. Bridges started by the dashboard check the
  server's counter-proof before connecting. The raw `X-Pi-Local-Token` header is deprecated: it is
  still accepted and logged until 1.0.0.
- **Credential Vault redesign; vault routes require operate authority (security).** Settings ▸ Vault
  now has Variables / Accounts / Import tabs, a project picker, grant-from-session, a confirmation
  before delivering keys to a checkout, and two-step delete/revoke that lists the impact first. Every
  vault route now requires `operate` authority. An observe-only login, for example on a trusted
  network, can no longer change the vault.
- **Accessible model picker and connectivity screens.** The model selector, role settings, users,
  server selector and known-servers surfaces were redesigned for contrast, keyboard reach and labels
  that do not rely on colour alone. Every role-bound setting uses one display (role, resolved model,
  level), and one-shot picks read "from @role".
- **Security: server resource and path limits.** At most 32 terminals can run at once (16 per
  directory), and terminals with no viewer and no output for 6 h are closed. Folder browsing and "new
  folder" are limited to your home directory and pinned folders (403 outside them). The recovery page
  binds the configured host (loopback by default), never all interfaces, and its actions require
  loopback or the local token.

### Fixed

- **Hermes memory settings no longer delete settings they don't know.** Saving from the
  hermes-memory settings page used to rewrite `~/.pi/agent/hermes-memory-config.json` with only the
  fields the dashboard knew, silently removing anything newer `pi-hermes-memory` versions added. Saves
  now keep those keys, store only values that differ from the defaults (so upstream default changes
  apply), and the page covers all `pi-hermes-memory` 0.9.10 settings — including the `max` thinking
  level and the new 180 s consolidation timeout default. A malformed config file is backed up to
  `hermes-memory-config.json.corrupt-<timestamp>` before a save replaces it.
- **The desktop app's server and the `pi-dashboard` CLI cooperate (#924).**
  - Quitting the app stops the server it started again. `/api/health` stopped publishing `starter` on 2026-05-26, so the app never saw its own server as owned on quit; it now reads `launchSource` (legacy `starter` as a fallback) and waits up to 5 s for the server to exit. Behaviour change: since 2026-05-26 quit left the server and its sessions running.
  - `pi-dashboard stop` of a server this HOME provably owns goes through the announced `/api/shutdown`, with the SIGTERM fallback kept. Bridges suppress auto-start, so a terminal pi session no longer races a replacement server in. The exit intent is `shutdown` instead of `signal` (no recovery offer on the next boot). For a server the open desktop app started it prints a note: the app stays open and shows its reconnect page.
  - `pi-dashboard status` says when the desktop app started the running server; bare `pi-dashboard` on a served port prints "already running (pid N)" and exits 1 instead of a bind-failure stack.
  - The Electron update checker and Doctor see the real starter: Bridge servers skip the managed check, Standalone servers get the npm recommendation.

- **Packaged apps no longer carry build-host symlinks.** Electron Forge 8 (packager 20) copies
  bundled resources without preserving relative symlinks, which left 53 absolute, dangling
  `server/node_modules/.bin/*` links and failed `codesign --verify --strict`. A packaging hook now
  rewrites them to relative links, and every electron CI leg scans the result.
- **`!cmd` no longer loses its output on a busy session.** A single-bang command sent while the agent was starting or streaming made pi reject the follow-up, so the output never reached the model; it is now queued with `deliverAs: followUp` and delivered before the run settles.
- **Discord invite points at the community server.** The invite link (README, site, sidebar
  button, release docs) pointed at a personal server with an expiring invite; it now uses the
  permanent Pi Dashboard invite `discord.gg/DrNebZ3pF5`.
- **Same-named automations in different workspaces are now scheduled independently.** Two repos that each defined an automation with the same name (for example `deploy`) shared one scheduler and concurrency slot: one could leak a timer that could never be disposed, and one could be silently dropped while the other was running. Each automation is now identified by its scope and its own directory. An automation that was previously suppressed by an unrelated same-named one may now start running on its schedule — that is the fix taking effect, not a new automation appearing.
- **Global automations no longer run twice per occurrence.** While a session (including the automation's own run) is open in the home directory, `~/.pi/automation` was also armed as a folder scope. It is now scanned, armed and listed once, under `global`.
- **kb index no longer silently empties, erodes or conflates.** The docs index is installed with a
  no-clobber hard link, or copied into an existing file through SQLite's online backup, instead of a
  rename that replayed another process's WAL onto the finished build (an index that reported thousands
  of files could read 0). Every writer builds an absent database through that atomic first-index path and
  backs off while another process builds one ("index is still being built"). Re-chunking a file now
  replaces only its own graph rows (inbound `references` survive) and heading nodes are qualified
  `<file>#<heading>`, so the graph equals a first index after any sequence of edits. The schema /
  options gate is per source and shared by the CLI, session extension and dashboard reindex job (custom
  frontmatter facets are no longer dropped by the latter two); per-file deletes are rowid-addressed, so a
  forced pass costs about a first index. **BREAKING (standalone `pi-dashboard-kb` consumers):**
  `engines.node` is now `>=22.19.0` (SQLite `backup()`).
- **Empty `STATUS` panel on session cards.** The STATUS subcard no longer renders as an empty,
  titled frame when the browser relay has no tabs. The browser badge is now gated, and the relay
  status feed moved to an always-mounted `shell-headless` claim that re-seeds on reconnect. The
  composer's STATUS group follows the same gate.
- **The dashboard default model now reaches pi.** Saving a Default model or thinking level
  also writes pi's own `defaultProvider`/`defaultModel`/`defaultThinkingLevel`, so sessions
  pi builds itself (including subagents) no longer disagree with the dashboard. A drift
  action in the pi settings section repairs an existing mismatch.
- **Electron shell no longer exposes local bridges to remote dashboards.** The main
  window now uses a minimal preload (`piDashboard` only); `remoteConnect` and `doctor`
  stay on their local wizard windows. Launch / log / probe / doctor IPC rejects calls
  that do not come from the local loading page or the local dashboard, external links
  open only for `http` / `https` / `mailto`, and the reachability probe refuses
  link-local (cloud-metadata) and unspecified targets. LAN and localhost remotes
  still connect.
- **Remote server selection reaches plugins.** After switching the client to a remote dashboard, un-prefixed `/api/` fetches (plugin clients such as Quota, plus a few core hooks) went to the local server. A host fetch wrapper now rewrites them to the selected server and never sends the local device bearer or grant header to it.
- **kb search: queries with accented letters (Hungarian, German, French, …) no longer
  split into ASCII fragments; Greek and Vietnamese accents are preserved like the index.**
  `közzétételek` now finds its own document instead of one about a *telek*. No reindex.
- **No more "N steps hidden" in subagent timelines.** The head+tail truncation is
  gone; finished streamed reasoning pieces are dropped from the store instead.
- **Healed subagent cards show the real result** instead of "result unavailable".
- **Read and other tool output in the inspector** shows the text, not raw JSON.
- **Disabled plugins no longer register their bridge** at server start.
- **Ended sessions without a transcript can be archived.** Archiving an ended session that has no
  session file used to fail silently. It now removes the card, and any archive failure appears as a
  toast. A new session that takes over an ended session's file replaces the old card instead of
  leaving an orphan.
- **Browser pane input.** Typing in the browser pane now sends text, including Enter and AltGr
  characters. Clicks outside the live image are ignored, and the idle strip waits 5 s before showing.
  Connecting no longer times out during the 60 s handshake.
- **Automation runs no longer stay "running".** The automation engine no longer stops starting when
  a hook registers after the server begins listening. Parent runs left unfinished by a previous
  server process are now marked finished.
- **Setup banner clears when setup finishes.** The "set up this project" banner checks again when a
  session in the folder goes idle or ends, and when you return to the tab. Project init now repairs a
  project that has `openspec/` but no pi OpenSpec skills, and lists what it will overwrite.
- **Session names keep their origin across restarts.** Names set by the dashboard (attach / detach
  renames, plugins) no longer count as your own rename, so auto-naming keeps working. Name provenance
  now survives a restart or resume.
- **Copy buttons work over plain-http LAN.** Plugin copy and ID generation (Gmail, KB and others) no
  longer fail on plain-http LAN addresses, where the browser hides the clipboard and crypto APIs.
- **KB folder pill explains why it is empty.** A folder the server will not index shows "not allowed"
  with a Pin folder action instead of an error. A deleted folder shows "folder missing", and a folder
  with no sources shows "no sources" with Configure sources. Reading stats no longer creates an index
  folder, and reindex refuses missing folders and empty source lists.
- **Additional fixes.**
  - The View popover's "changed" count, dots and Reset now agree.
  - YouTube previews embed only real YouTube hosts.
  - `pi-obs stop` stops streaming, recording and the virtual camera before quitting OBS, and presets
    scale to the real canvas size.

## [0.9.0] - 2026-10-06

### Security

- **Trust and credential boundaries hardened** (B5/B14/B15/B25/B4).
  - Login OAuth: signed `pi_dash_oauth_state` cookie is verified before the code
    exchange (CSRF / code-injection); `returnUrl` is constrained to same-origin paths
    (open redirect).
  - New opt-in `requireLocalProof` (default `false`, unchanged behaviour): bare
    loopback then admits only `observe`-tier REST reads; control/operate routes and
    WebSockets need the `pi_dash_local` cookie (`pi-dashboard open` / Electron), the
    local token, or a login. Only header-injecting tunnels (zrok) are safe without it;
    `ssh -R` / `socat` relays are not. `/v1/*` keeps its admission.
  - **Behaviour change:** pairing approval (`/api/pair/approve`, `/approve-pending`)
    no longer honors bare loopback in any mode; hand-typed `http://localhost:8000` on an
    auth-off install must use `pi-dashboard open` (or the desktop app) to approve.
  - Plugin event emission: automation `buildEvent` actions must declare `emits`;
    reserved host namespaces (`roles:`, `role:`, `model:`, `prompt:`, `dashboard:`,
    `ui:`) and the raw `plugin_emit_event` lane are refused.
  - `config.json` (holds the auth secret) is written and tightened to `0600`.
  - Same-origin browsers exchange the paired-device bearer for an httpOnly
    `pi_dash_device` cookie; `localStorage` keeps only a non-secret marker.

- **Untrusted-content ingestion hardened** (B11/B12/B13/B26).
  - `document-converter`: every absolute request path must lie under a configured
    root (`stagingDir`, `mounts`, or the new optional `workspaceRoot`, default
    `cwd`), outside a sensitive-directory denylist (`/etc`, `/root`, `~/.ssh`,
    `~/.pi`, …); violations reject with the new `PATH_NOT_ALLOWED` code before
    docker runs. Read-only inputs mount `:ro`. **Compatibility:** callers
    converting files outside `cwd` must pass `mounts: [dir]` or `workspaceRoot`.
  - KB remote sources: https fetches are https-only with a connect-time
    non-public-address check (incl. IPv6-embedded IPv4, rebinding, per-hop
    redirect re-validation), size/time caps and 2xx-only; git sources allow only
    https/ssh/`git@` URLs with transport, redirect and submodule hardening.
    **Compatibility:** `http://`/`ssh://` refs in the https resolver now fail;
    git sources relying on redirects (renamed repos) fail with a clear error.
    A cached git clone whose configured `origin` differs from the source URL is
    refused on refresh (remove the cache entry and retry) instead of being fetched.
  - KB archive extraction lists and validates entries first (no `..`, absolute or
    link entries), extracts into a stage dir and swaps atomically, so a failed
    refresh keeps the previous cache. Also fixes `.tar.bz2` extraction.
  - Spreadsheet preview: `xlsx` moves from npm `0.18.5` (prototype pollution,
    ReDoS) to the official SheetJS build `0.20.3`. **The server package now
    depends on a `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` tarball —
    air-gapped or mirror-only installs must allowlist `cdn.sheetjs.com`.**
- Oversized office previews (docx/pptx/xlsx, HTTP 413) now show the real size
  limit with an "Open raw" link instead of the generic "can't preview" fallback.
- **BREAKING: the host-admission gate now defaults to `enforce`.** With no
  `PI_DASHBOARD_HOST_GATE` and no `hostGate.mode`, a request whose `Host` is not
  loopback, an IP literal, `*.local`, a `publicBaseUrls` / `cors.allowedOrigins` /
  live-tunnel host, or an `allowedHosts` entry now gets the self-describing `403`
  page instead of a log line. Opt out with `hostGate.mode: "report"` in
  `config.json` or `PI_DASHBOARD_HOST_GATE=report`. An unrecognised `mode` still
  loads as `report`. The boot log names the resolved mode and its source.
- `openspec_refresh` now applies the same gates as `openspec_get` (enabled,
  per-folder opt-out, tracked folder, `openspec/` present); an untracked folder
  no longer spawns the CLI.
- Revoking a paired device (`DELETE /api/paired-devices/:id`) is operator-only,
  and the operator guard now refuses a paired-device bearer even over loopback
  (also tightens `POST /api/paired-devices`). The `POST /api/pair/approve` label
  is bounded to 1..64 UTF-8 bytes like the mint label.
- `git-operations` no longer builds shell strings: every git/gh call carrying a
  branch, ref, path or PR title runs as an argv array with no shell. A missing
  `git` / `gh` binary reports `git_not_found` / `gh_not_found`.

- **BREAKING (behavioral): a loopback trusted-network entry no longer admits
  tunnel traffic.** zrok, ngrok and `tailscale serve` relay visitors from a
  `127.0.0.1` socket and inject `X-Forwarded-*`; with `trustedNetworks` (or
  `auth.bypassHosts`) containing `127.0.0.1`, `127.0.0.0/8`, `127.*` or
  `0.0.0.0/0`, a public tunnel URL reached sessions, terminals and git routes
  without signing in. One predicate, `isTrustedSource`, now refuses a trusted
  match to any loopback-range peer carrying a forwarding header, at all five
  trust sites (HTTP network guard, OAuth bypass-host skip, both WS upgrade
  branches, device-tier exemption). Relayed-loopback denials no longer raise a
  "trust 127.0.0.1?" grant prompt. A loopback entry logs a one-time
  `[trusted-networks] … covers loopback` warning, and `/api/health` gains an
  additive, disclosure-gated `trustPosture: { trustedHasLoopback } | null`.
  Genuine same-host use is unaffected. Affected: tailnet devices via `tailscale
  serve` and same-host nginx/Caddy/Traefik fronts that set `X-Forwarded-*` —
  now 403 `network_not_allowed` / login redirect; pair the device or sign in.
  See change: fix-trusted-network-tunnel-bypass.

- **Universal network guard — the per-route opt-in `networkGuard` is now a single
  root `onRequest` hook, so no route can be forgotten.** Enforcement used to be
  exactly as strong as a registrar's memory: `networkGuard` was created once and
  attached as a `preHandler` to ~20 core route registrars, and three surfaces
  never got it — the plugin routes (`POST /api/plugins/automation/create` +
  `/run`, i.e. *write a prompt to an attacker-chosen path and spawn a pi agent to
  execute it*), `PUT /api/provider-auth/api-key`, and `GET /api/provider-auth/status`.
  With OAuth off (the default) the only other rejecting hook is not even
  registered, so over a tunnel those surfaces were **unguarded** — the
  security-boundary audit's VD2 remote-code-execution finding.

  The guard is now installed **once, last, and unconditionally**, with
  jurisdiction over the sensitive namespaces `/api/*`, `/v1/*`, `/editor/*`,
  `/live/*`: inside them it is deny-by-default, outside them it does nothing.
  **Outside jurisdiction is deliberate** — static assets, the SPA shell (`/` and
  the deep-link fallback), `/manifest.json`, `/auth/*`, favicon and PWA icons
  keep loading, so an *auth-off, over-a-tunnel* deployment still reaches its own
  app shell. In-namespace public exceptions are `GET`/`HEAD /api/health`, the
  device-pairing bootstrap paths, and configured `auth.bypassUrls`. `/mcp` is
  deliberately **out** of jurisdiction and enumerated as independently
  authenticated: it verifies the paired-device token in-handler and does not
  trust `isAuthenticated`, so guarding it would 403 every legitimate remote MCP
  client. Pass conditions (loopback / genuine-local, local-IPC token, trusted
  network, authenticated) are unchanged; the `/v1/*` model proxy now marks the
  request authenticated on a valid `pi-proxy-*` key so proxy traffic is admitted
  through the same pass condition rather than a public allowlist entry.

  **Behavior change to be aware of:** a deployment that tunnels with auth OFF
  and relied on the plugin UIs (kb / flows / automation) will now get `403` on
  those **API** routes. Enable auth, or add the caller's network to
  `trustedNetworks` (Settings ▸ Servers) — the same `403 network_not_allowed` body
  and "Trust this network?" prompt as every other guarded route. Denials are now
  logged (`[network-guard] denied reason=… path=… ip=…`) and a namespace-coverage
  test fails if a future dangerous route is registered outside the guarded
  namespaces.

- **DNS-rebinding defence for the dashboard's own origin (issue #637), report-only
  by default.** Admission previously trusted any request whose `Origin` host
  equalled its `Host` header; a page at a name that re-resolves to `127.0.0.1`
  forges exactly that, and because it is same-origin with the dashboard its
  plain GETs carry no `Origin` at all. A new `Host`-header gate on the dashboard
  listener now checks every HTTP request and every WebSocket upgrade — including
  `Origin`-less ones — against the hostnames the dashboard can justify answering
  on: loopback, any IP literal, the bind address, `*.local`, `publicBaseUrls`
  hosts (legacy `pairing.publicBaseUrls` included), `cors.allowedOrigins` hosts,
  live tunnel hosts, and a new top-level `allowedHosts` list. Matching is on the
  hostname only (port ignored). 
  **Report-only first:** the gate ships in `report` mode — a refused `Host` logs
  `[host-gate] would-refuse host=…` and the request proceeds — so nothing breaks
  on day one. Switch it to `enforce` from **Settings ▸ Security ▸ Allowed
  hostnames**, or with `PI_DASHBOARD_HOST_GATE=enforce` (env overrides config).
  Before flipping, review the new section's **Recent refusals** list (or `grep
  -F '[host-gate] would-refuse' server.log`) and add any legitimate name to
  `allowedHosts` — typically an internal reverse-proxy name that was never
  registered as a public base URL. In `enforce`, a refused browser navigation
  gets a static HTML page (no JS) and a refused `fetch` gets
  `403 {error:"host_not_allowed"}`.
- **Cross-site requests can no longer reach the dashboard (issue #625).** Any
  web page you visited could open `ws://127.0.0.1:8000/ws`, receive the session
  snapshot broadcast and spawn a terminal, and could blind-POST every
  `/api/*` route with your ambient trust (CORS hid the *response*, never the
  *request*). Three gates now close that: the WebSocket upgrade handler refuses
  an untrusted `Origin` before any other admission branch (so a refused dial
  cannot even consume a ticket), a `onRequest` hook refuses untrusted-`Origin`
  mutations on `/api/*` and `POST /auth/logout` with `403 {"error":"untrusted
  origin"}`, and the pi gateway refuses any TCP upgrade that carries an
  `Origin` at all (bridges never send one). Refusals log one line each:
  `[ws-gate]`, `[csrf-gate]`, `[pi-gateway]`.
  **Unaffected:** header-less local clients (the `pi-dashboard` CLI, `curl`, the
  bridge, the skill), loopback and tunnel browser origins, pages served at a
  hostname/LAN address the dashboard itself answers on, `pi-dashboard.dev`
  pairing, and live-preview HMR (the sandboxed `Origin: null` iframe keeps its
  `/live/:id` carve-out).
  **Action required in one case:** a zrok share you started BY HAND (`zrok share
  public`, not the dashboard's own tunnel) is no longer covered by the
  `*.share.zrok.io` wildcard for admission — zrok shares are free and
  self-service, so a stranger's share would otherwise be same-site to yours.
  Add that share's origin to `cors.allowedOrigins` in
  `~/.pi/dashboard/config.json`; it applies without a restart.
  See change: fix-ws-origin-cswsh.

- **Untrusted content can no longer steer the agent silently** (#742). A
  deterministic guard scans tool output and fetched content for hidden
  payloads (invisible characters, smuggled instructions), spotlights what it
  found in the transcript, and marks the session tainted so sensitive tools
  stay gated until you decide. See change: add-untrusted-content-guard.

- **`auth.json` locking now matches pi's, and an OAuth refresh can no longer
  lose a credential** (#741). The dashboard and pi take the same lock on
  `~/.pi/agent/auth.json`, a refreshed token is written compare-and-swap so a
  concurrent refresh cannot clobber it, and a compromised provider entry is
  contained to that provider. See change:
  harden-auth-json-lock-coordination.

### Added

- **Per-process bridge opt-out** (#818). `PI_DASHBOARD_BRIDGE=off` (also `0`/`false`/`no`)
  or `bridge.enabled: false` in `~/.pi/dashboard/config.json` makes the bridge inert in a
  user-launched pi: no tools, commands, MCP server, prompt fragment, connection or auto-start.
  Env wins over config; `on`/`1`/`true`/`yes` force-enables. Dashboard-spawned sessions are
  unaffected: the server stamps `PI_DASHBOARD_BRIDGE=on` (spawn env + per-window tmux `-e`).
  Proposed by @mcowger.

- **`@blackbelt-technology/pi-dashboard-app-kit`** — new library for a standalone SPA
  served from its own origin that talks to a dashboard host. It reads the
  dashboard URL at runtime (`/config.json`), sets the identity mode from the login
  descriptor (`oidc` / `none`, fail-closed otherwise), builds the OIDC PKCE client
  config, attaches the bearer only to the dashboard origin, never sends cookies, and
  opens reconnecting sockets with a fresh single-use ticket on every attempt. The
  `.` entry is framework-free; `./react` adds the identity bridge. No host changes.

- **One Discord thread per conversation.** A new message in a Chat Gateway
  channel now opens a thread on it and runs that conversation in its own
  session; reply inside the thread to continue it. The channel stays a clean
  list of conversations. Turn it off in Settings \ Chat Gateway ("One thread per
  conversation", `threadPerConversation: false`) to go back to one shared
  session per channel. If the bot cannot open a thread (missing Create Public
  Threads), it answers in the channel instead.

- **Close a Discord conversation with `!close`.** Send `!close` inside a
  thread to end it. A conversation the bot started is shut down like the
  dashboard's Shutdown button; a thread you attached to a dashboard session
  is only detached, and the session keeps running. Either way the thread is
  archived. Requires control access. Plugins get a matching
  `ctx.shutdownSession(id)` hook (trusted plugins only).

- **Reach your dashboard sessions from Discord.** In a workspace channel,
  `!sessions` lists the live sessions in that workspace and `!attach <number>`
  opens a thread for one: its activity shows there, and your messages in the
  thread go to it. The new "Show dashboard sessions on Discord" setting (off
  by default) gives every session in a bound workspace its own thread
  automatically, existing ones and new ones as they start. It sends their
  activity to Discord at the channel's mirror level.

- **Discord chat sessions stay off the board.** Sessions the Chat Gateway
  starts or resumes are now hidden by default, like automation runs; turn on
  "show hidden" to see them. Settings \ Chat Gateway "Chat sessions on the
  board" (`sessionVisibility: "shown"`) brings them back. Sessions it attaches
  to are yours and are never hidden. For plugin authors: `spawnSession` accepts
  `lifecycle: { hidden: true }` to hide the session on its first register.

- **Discord release announcements.** The Release workflow (`publish.yml`)
  gains a best-effort `discord-announce` job that posts each production
  release's notes to the community Discord through the
  `DISCORD_RELEASE_WEBHOOK` repo secret. Prereleases are skipped, an unset
  secret skips cleanly, mentions are suppressed, and a webhook failure never
  fails the release. The community invite link moves to
  `discord.gg/DrNebZ3pF5` (README, site, sidebar button).

- **Radius sign-in.** Radius (Earendil's AI gateway) is now listed on the
  providers page (Account badge) and signs in through the usual
  browser/device-code choice. It stays hidden while `models.json` points
  `radius` at a custom gateway. After signing in, the dashboard offers to add
  the Radius MCP server to the global `mcp.json` (as pi's `/login` does) and
  reloads sessions. `RADIUS_API_KEY` keeps working as "Radius (API Key)".

- **nano-banana: opt-in pi image backend.** `pi-nano-banana --backend pi` (or
  `NANO_BANANA_BACKEND=pi`; library `backend: "pi"`) generates and edits images
  through pi 1.0.0's model runtime with the OpenRouter credential pi already
  holds (`/login openrouter` or `OPENROUTER_API_KEY`) — no `GEMINI_API_KEY`.
  Default stays Gemini; a missing Gemini key never falls back to pi. The CLI
  prints the model and an estimated cost.

- **pi 1.0.0 surfaces.** Sign in with ChatGPT (`openai` OAuth) from the
  providers page; OAuth rows show **Subscription** or **Account**
  (OpenRouter); an Environment row names pi's mechanism (e.g. "workload
  identity federation") instead of the generic text; a session running a pi
  below the supported floor shows a warning naming both versions on its card
  and in the chat header.

- **Spec-collateral scan for planning.** `scripts/spec-collateral.mjs` lists
  main-spec requirements an OpenSpec change may contradict after archive
  (advisory, never gates); `plan-proposal` feeds it into every doubt-review
  CONTRACT. The `doubt-driven-review` adversarial template
  (`@blackbelt-technology/pi-dashboard-eng-disciplines`) now asks the reviewer
  to verify claims against the repository, label unverifiable ones
  `unverified`, and check every listed candidate requirement.

- **`review-code` sweeps named defect classes.** The published
  `@blackbelt-technology/pi-dashboard-eng-disciplines` `review-code` rubric
  names eight defect classes (spec/task conformance, canonicalize before check,
  degenerate input, stale state, error-path cleanup, shared-helper blast radius,
  concurrency, test fidelity) with sweep guidance, a four-step fix protocol
  (reproducing test, smallest fix, sibling sweep, re-read), and a per-class
  sweep summary in Verification.

- **Session list Group by.** Each folder's actions menu gains a "Group sessions
  by" choice: `None` (today's list), `Status` (lanes Needs you · Failed · Working
  · To review · Idle) or `Location` (Main checkout · Worktrees), plus `Use
  default`. A global Default grouping lives in Settings ▸ Sessions ▸ Session
  list. Lanes keep the stored session order, are collapsible, hide when empty
  or when only one lane has sessions, and flatten under search/tag filters.
  Drag-reorder works within a lane; a cross-lane drop is rejected with an
  explanatory toast. In Status mode a card leaving Working is held there ~3 s
  (countdown underline in the destination lane colour) so cards do not jump
  between turns; moves animate unless reduced motion is preferred. Modes,
  default and lane collapse are stored server-side in `preferences.json`
  (`folderGroupBy`, `defaultGroupBy`, `collapsedLanes`) and shared live across
  browsers. New theme token `--status-unread`. See change:
  session-list-group-by.

- **Browser WebSocket diagnostics.** Every browser socket close now logs one
  line with its close code, JSON-quoted reason, lifetime, inbound frame count and
  cause (`peer` / `keepalive` / `stalled`). The server pings browser sockets every
  30 s and terminates one that leaves two consecutive pings unanswered
  (`cause=keepalive`). WS upgrades rejected by the previously silent branches
  (bridge-scope 400, auth 401, no-auth 403) log a rate-limited
  `[ws-upgrade] rejected …` line naming forwarding-header *names* and ticket
  presence — never header values, cookies or ticket strings. See change:
  harden-ios-safari-memory-and-ws-diagnostics (#712).

- **Extension slash commands sent from the dashboard now dispatch in-process, so
  they work in every session kind — including tmux and terminal-hosted pi.** The
  bridge calls `pi.sendUserMessage(text, { expandPromptTemplates: true,
  deliverAs })` (pi >= 0.84.2) and pi's own `prompt()` runs the extension handler
  before its compaction guard, so `/ctx-stats`, `/dashboard-where` and every
  other `source:"extension"` command that passes `isExtensionSlashCommand`
  executes immediately instead of being refused outside dashboard-spawned
  headless sessions. (`/roles` — in `DASHBOARD_NATIVE_COMMANDS` — and
  `__`-prefixed bridge-native names stay excluded, unchanged.) Retires the
  three-way
  `pi.dispatchCommand` / `dispatch_extension_command`-via-keeper-UDS / tmux-error
  decision, along with `hasDispatchCommand` and the keeper RPC write client.
  Below pi 0.84.2 the bridge refuses with an explicit "Extension slash commands
  from the dashboard require pi 0.84.2+" error rather than silently sending the
  raw slash to the model. See change:
  retire-slash-dispatch-via-expand-prompt-templates.

- **`composer-context-group` plugin slot** (react-only, `many`) renders labelled context groups inside the chat composer's session-action strip, after the Git group and before the Status group. Contributions are read-only and stay fully visible while a session streams (unlike the gated Status group). The runtime exports a `ComposerContextGroup({ label, children, testId? })` primitive. The quota plugin is the first claimant: its meter moved out of the composer's `content-inline-footer` into the strip, showing one chip per enabled provider with every window inline and the session's model provider ringed. See change: move-quota-to-context-strip.

- **Video-transcription: AssemblyAI backend.** `pi-transcribe` now supports an
  opt-in second backend (`TRANSCRIBE_BACKEND=assemblyai`, key `ASSEMBLY_AI_KEY`,
  EU endpoint) alongside the Soniox default — or both at once
  (`TRANSCRIBE_BACKEND=both`). AssemblyAI output lands as `<name>.diarize.srt`,
  so the same source can carry both transcripts side by side.

- **A blocking `ctx.ui` prompt now shows as input-requested, not as busy work.**
  The bridge forwards pi 0.84.4's `ui_prompt_start` / `ui_prompt_end`, and the
  server maps them to `currentTool: "ask_user"` / `null` — which also raises the
  unread stripe. `status` is untouched: a UI prompt is not a run boundary.

- **AI Team (Phase 1).** A new team plugin lets you define personas, group
  them into project teams and run conversations between them, each in its own
  isolated session. Team sessions are owner-scoped and guarded: a persona
  cannot reach another team's files or host actions, and per-run caps bound
  how much a conversation may spawn. The team app is served from the
  dashboard as its own SPA. (#819)

- **Multi-user identity plane.** The dashboard now resolves a principal for
  every request, scopes sessions, terminals and live previews to their owner,
  and binds WebSocket tickets to that principal, so two signed-in people no
  longer share one another's terminals. Policy-gated roads decide which
  upgrades a principal may take; `pi-dashboard login --local` is the
  break-glass path when policy locks you out. Plugins read the caller through
  `ctx.identity`. (#811, #697)

- **The agent asks before touching files outside its workspace** (#803). A
  read, write or edit whose path falls outside the session's roots now raises
  an operator prompt — in the dashboard and in the TUI — showing the exact
  path; the session waits (and the card shows it needs you) until you Allow
  once, Always allow, or deny. "Always allow" persists as a grant; a prompt
  that times out fails closed. Turn the gate off in Settings.

- **Ask at denial: the access grant dialog** (#727, #714, #738). When the
  dashboard refuses a path, network, CORS or cwd access, it no longer just
  logs a 403 — the denial raises a dialog that explains the refusal and
  offers the narrowest grant that would fix it, including from a blocked file
  preview. Grants are recorded with the real resolved path, capped per scope,
  and reviewable (and revocable) under Settings ▸ Access. A YOLO mode and an
  Access prompts page cover operators who want fewer interruptions.

- **Gmail plugin.** Connect one or more Gmail accounts and give each its own
  permission level (read, draft, send); the bridge exposes matching tools to
  the agent while tokens stay on the server behind a short-lived lease and
  never reach the session. A setup wizard walks through consent, and sign-in
  problems and Gmail 403s are reported with the action that fixes them.
  (#756, #813)

- **Browser relay plugin.** Drive a real browser from a session through a
  Playwright relay, with a live view of the page in the dashboard. A session
  that hits an anti-bot challenge pauses and asks you to solve it instead of
  failing the run, and the live view can be re-opened from the session badge.
  (#658, #656, #733)

- **Chat Gateway: drive the dashboard from a chat app, Discord first** (#698,
  #711). Bind a Discord channel to a workspace and talk to pi from there —
  the gateway spawns and resumes sessions, mirrors their activity back at a
  per-channel level, and enforces an allowlist, admin list and folder scope so
  only the people you name can start work.

- **Push notifications for sessions that need you** (#757). The server can
  now fan out Web Push, FCM and plain webhook notifications when a session
  goes unread or blocks on a prompt: devices are notified on the unread edge,
  webhooks per trigger with coalescing. Configure it in Settings; `/api/push/*`
  stays 404 while the feature is off. Webhook delivery is SSRF-hardened and
  tokens are stored `0600`.

- **Approve a pairing request from anywhere in the app** (#755). A device
  asking to pair now raises an app-wide approval dialog with Approve and
  Deny, backed by a pending-request feed, instead of requiring you to be on
  the pairing page at the right moment.

- **Electron: update the pi runtime from the app** (#759). The desktop app can
  switch its bundled runtime to an npm version, a GitHub build or a local
  checkout. A candidate is compatibility-checked before launch, activation is
  health-gated, and a runtime that fails to come up is rolled back to the
  previous one automatically.

- **Gateway: connect several tunnel providers, each with its own status.** The
  Gateway page now manages multiple providers side by side and reports their
  state separately, and a tailnet MagicDNS name is offered in the QR code and
  the "Accessible at" list.

- **KB: remote sources, a folder picker, trust verdicts and AsciiDoc.** A KB
  folder can index https and git sources (with an explicit trust consent step),
  the settings page gains a folder picker and a "test search" box, search
  results carry freshness/trust verdicts and record-type marks, per-folder
  stats are shared with the card placement control, and AsciiDoc is a
  first-class source with a styled preview. (#812, #613, #612, #593, #560)

- **Diagram rendering in previews** (#614). A server-side diagram proxy
  renders PlantUML and Kroki diagrams, AsciiDoc previews hydrate their
  diagrams, and a diagram opens in an overlay at full size.

- **Archive sessions you are done with** (#653). Archived sessions leave the
  main list and load lazily behind an archive fold, so a long-lived folder
  stays readable without losing history.

- **Remote sessions keep their transcript on reconnect** (#663). Transcripts
  the server already retains for remote sessions are now served back on
  subscribe, so a session that was running while you were away opens with its
  history instead of an empty chat.

- **Nested tool calls render inside their root card** (#786). A tool that
  calls other tools (subagents, flows) now shows its children nested in the
  parent card instead of as a flat run of sibling cards.

- **Inline reasoning and plugin-owned custom entries** (#563, #707). Reasoning
  is rendered inline in the message flow, unknown extension entries pass
  through instead of being dropped, and a plugin can register its own renderer
  for the entry types it owns, including a transparent view of bursts.

- **Session cards say what they are doing while history loads, and you choose
  what they show** (#753, #736). A card carries a history ring while its
  transcript loads and reports waiting / slow / failed instead of looking
  idle, and each section of the card can be turned off per folder or globally.

- **Favorite models, everywhere a model is picked** (#644). The model picker
  defaults to your favorites and is now also available when configuring an
  automation.

- **The MCP surface is tiered, paged and reachable by more clients** (#675,
  #674, #666, #667). Tools are grouped into tiers with a matching REST tier
  gate and generated manifest, `list_sessions` takes filters and a cursor with
  strict validation instead of returning everything, `/mcp` serves both
  protocol eras, and each session receives its own `/mcp` credential.

- **Pick one Node installation and the whole family follows** (#589, #587).
  Choosing a Node runtime now drives `node`, `npm` and `npx` together,
  including a managed-runtime slot for `npx`, and an override the dashboard
  had to reject is shown as such instead of silently ignored.

- **Skills can declare the tools they need** (#585). A skill ships a
  `pi.tools` manifest with probe kinds (including static npm installs); the
  dashboard resolves what is missing and `ensureTools` (plus its CLI) installs
  it, so a skill no longer fails halfway through for a missing binary.

- **System-1 decision registry** (#740). A shared registry for fast, cheap
  model decisions: a settings section to pick the decision models, a managed
  Von/Laya pair the dashboard can run for you, an eval runner, and a decision
  log. Egress and capabilities are explicit per adapter.

- **OpenSpec: initialise a folder from the dashboard, and follow an archived
  change** (#570, #797). A folder without `openspec/` offers a server-derived
  readiness check and an init button, and a session attached to a change that
  was archived (or removed) now says so, deep-links into the archive, and
  links back from the archived change.

- **Attach a flow to a session before it runs** (#763). The flow slot accepts
  a flow ahead of the run, so the next turn uses it.

- **Automations: folder scope and work-source fan-out** (#598, #592, #680). An
  automation can be scoped to specific folders, and a scheduled run can fan
  out over a work source — items registered by any plugin — and target a
  single item with `runWorkItem`.

- **Read the configured roles without a session** (#594). New
  `GET /api/roles` serves the role definitions to any client, no session
  required.

- **deck3d: turn markdown into a 3D presentation** (#703, #762). A
  deterministic package builds a navigable 3D deck from a markdown source,
  with cinematic worlds: a video layer, effect slots and corrected
  floor/shadow handling.

- **Media production skills: video, music and transcripts** (#734, #731).
  `pi-video-gen` exports a rendered video with sidecars and an ffmpeg mux, new
  music and showreel production skills ship alongside it, and a `youtube-srt`
  skill pulls subtitles for a video.

- **`pi-voiceid`: enroll a speaker locally** (#624). A CLI that builds a local
  speaker profile, so transcripts can attribute who said what without sending
  audio anywhere.

- **Context budget meter.** The `context-budget` package reports the payload
  each turn actually sends, with an expect-removed diff so a regression in
  what the bridge ships is visible instead of silent.

- **Quota: a Go-subscription fetcher and a manual refresh** (#664, #596). The
  quota widget adds an `opencode-go` provider fetcher, a refresh button, and
  retries a transient failure with backoff instead of showing an error.

- **Plugin seams: credentials, OAuth, spawn scope and request lanes** (#746,
  #556). Plugins get a credential store, an OAuth flow they can drive, a
  bridge request lane, and a declared spawn scope governed by a host cwd
  capability policy — so a plugin can own an integration without the host
  shipping it.

- **Add the folder you are already in** (#597). The add-folder flow offers the
  current working directory as its first row.

- **The pi runtime is visible on Settings ▸ General** (#562). A read-only row
  names the resolved pi, its version and where it came from.

### Changed

- **BREAKING (pi peers): pi 1.0.0 is the single supported pi.** Every
  `@earendil-works/pi-coding-agent`, `pi-ai` and `pi-tui` peer range in the
  published packages is now `>=1.0.0` (still optional, no upper bound; the
  `pi-ai <0.87.0` cap is gone). Standalone npm consumers on an older pi get an
  install-time peer warning and must upgrade pi. The pi 0.84.2 dispatch/reload
  gate and the legacy (global-registry) pi-ai generation are removed.
- **BREAKING (pi fork): `@mariozechner/pi-coding-agent` is no longer a recognised pi.**
  The legacy fork (and `@mariozechner/pi-ai` / `pi-tui`) drops out of the
  Packages UI, version and update checks (`POST /api/pi-core/update` rejects
  it with 400), module resolution and the published peer ranges. A fork `pi`
  on PATH may still spawn, but its sessions only get the below-floor warning.
  Fix: `npm i -g @earendil-works/pi-coding-agent`. The pi.dev latest-version
  check is removed too; the npm registry is the only latest-version source.
- **BREAKING: `pi-mcp-adapter` is dropped; the dashboard uses pi's built-in
  MCP.** The bridge now registers the dashboard server per session with
  `pi.registerMcpServer("pi-dashboard", …)` once the session token arrives (the
  server sends the `/mcp` URL with the mint reply) and unregisters it on
  `session_shutdown`; the token lives only in that in-memory registration, so it
  no longer reaches `process.env` and every subprocess. No `mcp.json` write, no
  header command. On server start the previously provisioned `pi-dashboard`
  entry is removed from `~/.pi/agent/mcp.json` (an operator-authored entry under
  that key is kept and warned about — it shadows the registration). **Migration,
  in order:** (1) remove `pi-mcp-adapter` from `~/.pi/agent/settings.json`
  `packages[]` — while it is installed it takes `/mcp` and disables the
  built-in, so the dashboard's MCP tools stop until it is gone; (2) convert
  servers turned off with the adapter's `disabled: true` to `enabled: false` —
  pi ignores the unknown key, so such a server becomes ACTIVE (one-click
  **Convert** in Settings → MCP); (3) fix any `mcp.json` with comments or
  trailing commas — pi parses strict JSON and skips the whole file (the doctor
  names it); (4) reload sessions. Adapter users lose adapter-only features
  (host-config discovery, rmux, lifecycle modes, `approveTools`, output guard,
  trace, sampling, elicitation, MCP Prompts, MCP Apps UI). Requires pi ≥ 1.0.0.
  pi sessions reach `/mcp` in the legacy protocol era, so request/response tools
  work but `subscriptions/listen` streaming does not. **BREAKING (`mcp-client`
  plugin):** rebuilt on pi's two `mcp.json` layers (global + trusted folder;
  project entry replaces global whole); the adapter worker, version floor,
  global-settings form, `adapterLoadTimeoutMs` and the shared/import layers are
  removed. `strip-json-comments` and `pi-mcp-adapter` are dropped. **BREAKING
  (`apple-tools`):** writes the `iMCP` entry with `exposure`/`toolExposure`
  instead of `directTools` and no longer adds `pi-mcp-adapter` to
  `settings.json#packages` (it writes only `mcp.json`). See change:
  migrate-mcp-to-pi-builtin.

- **Composer strip redesign.** Every strip group (OpenSpec, Git, plugin groups
  such as Quota, Status) is now one labelled `role="group"` container, spaced
  wider apart than its items; a group wider than the strip wraps inside itself.
  The OpenSpec group adopts the session card's model: the 5-segment lifecycle
  bar (letters mode), one primary action and a `⋯` overflow, plus a change chip
  for attach / detach. The Git group shows the worktree's branch, base and
  drift, and a PR status segment (number, draft/open/merged/closed, CI checks)
  replacing "View PR #N"; actions follow the PR state. Merge becomes the one
  filled primary only for an open, non-draft PR with green (or no) checks,
  fresh status, and no attached change or a COMPLETE one; the merge dialog
  warns on failing / pending / stale checks. Composer card: terminal and
  send/stop move into the text-field row, stop-after-turn joins Stop as one
  split control, and the textarea's inner focus ring is gone. An empty STATUS
  group no longer renders.
  **Plugin note:** `ComposerContextGroup` keeps its signature but now renders a
  dashed, named `role="group"` container (new runtime primitive `ToolbarGroup`);
  contributions should drop their own chip borders.
  **Protocol:** optional `gitPrState` / `gitPrDraft` / `gitPrChecks` /
  `gitPrCheckedAt` on `git_info_update` and `DashboardSession`, plus a
  server → bridge `git_info_refresh`. The bridge now probes PR status
  asynchronously (`gh pr view`, ≥ 120 s cadence with back-off, forced after
  Push / Open PR) instead of a blocking lookup on every 30 s tick. Older bridges
  keep number-only behaviour. See change: redesign-composer-session-strip.

- **BREAKING (UI): the per-folder "Float blocked sessions to top" toggle is
  removed** — Group by ▸ Status's "Needs you" lane supersedes it. On first load
  after upgrade, every folder that had the toggle on in that browser (and no
  explicit grouping) is switched to `Status` once; the browser-local
  `dashboard:folder-urgency-sort` key is then cleared. See change:
  session-list-group-by.

- **The root `@blackbelt-technology/pi-agent-dashboard` tarball no longer ships
  tests, fixtures or DOX sidecars.** Its `files` list now excludes
  `__tests__`, `__fixtures__`, `__mocks__`, `*.test.*`, `*.spec.*`,
  `AGENTS.md` and `*.AGENTS.md` under `packages/` (the root `AGENTS.md` still
  ships, now as the anchored `/AGENTS.md`: on npm <=11 a bare `AGENTS.md`
  include matched at any depth and defeated the exclusion). With npm 11, the
  publishing npm, this removes 1259 files and 8.4 MB unpacked (1831 → 572
  files, 14.6 → 6.2 MB). The publish check (`scripts/verify-published-imports.mjs`)
  now applies its full rules to the root package. Root-shipped copies of
  workspace sources are credited with the runtime dependencies of workspaces
  the root reaches at runtime; this is an explicit, counted exception for
  npm hoisting. CI also re-runs the check after the build. (change:
  check-root-package-imports)

- **Provider OAuth sign-in is delegated to pi-ai, so every provider pi bundles is
  sign-in-able — and remote dashboards can finally complete a sign-in.** The
  dashboard carried a hand-copied fork of pi-ai's OAuth flows
  (`provider-auth-handlers.ts` + `oauth-callback-server.ts`), so it lagged by
  construction: of pi 0.86.1's eight OAuth providers it offered three, and its
  auth-code flows had **no way to submit a pasted code** — the provider's
  registered `redirect_uri` is `http://localhost:<port>/…`, so a dashboard
  reached through zrok/docker/LAN could never finish an Anthropic or Codex
  sign-in at all. The three handlers and the bespoke callback server are gone;
  the server now builds one registry from `ModelRuntime` (pi-coding-agent's
  public surface) and drives `provider.auth.oauth.login()` through a single
  `AuthInteraction` adapter. `openrouter` (permanent API key, `expires: null`),
  `kimi-coding`, `meta` and `xai` join `anthropic` / `openai-codex` /
  `github-copilot`; Codex gains its browser-vs-device choice and GitHub Copilot
  its enterprise-domain prompt. New routes: `POST /api/provider-auth/start`,
  `GET|DELETE /api/provider-auth/flow/:flowId`, `POST
  /api/provider-auth/flow/:flowId/input` (the pasted redirect URL — never
  logged, never echoed). The sign-in pane renders whatever step the flow
  reports (`manual_code` / `text` / `select` / `device_code`), shows the
  authorization link and the paste field **together**, and offers Cancel +
  Try Again; `POST /authorize`, `POST /device-code` and `GET
  /device-status/:id` are removed. The `@earendil-works/pi-coding-agent` pin
  moves `^0.85.1` → `^0.86.1` across all six governed surfaces. On a registry
  build failure sign-in is simply unavailable: `/handlers` answers `{ ids: [] }`,
  `/api/health` carries `providerAuth.error` naming the resolved version, and
  every other route keeps serving. See change: delegate-provider-oauth-to-pi-ai.

- **Retained remote-transcript hydration no longer blocks the server.** Reading, splitting, parsing and replaying a retained `.jsonl` ran synchronously on the main event loop, so a cold subscribe to a session whose retained transcript is at the observed maximum (44.1 MB) stalled every session's HTTP and WebSocket traffic — including the hydration heartbeat that exists to cover exactly that window. The read now uses `fs.promises`, and the split + parse + replay go through the same `worker_threads` pool the local path uses, with the same cancellation, metrics and in-process fallback. Measured on 46 MB: longest main-thread block **2838 ms → 201 ms** with identical events. Concurrent cold subscribes to one retained session now coalesce onto a single hydration. `RemoteTranscriptStore.read()` is async and gains `readRaw()` / `completenessOf()`. See change: offload-retained-transcript-replay.

- **dashboard-plugin-runtime**: `ServerContextDeps` gains five REQUIRED members (`mintSpawnToken`, `renameSession`, `assignSessionRef`, `networkGuard`, `onShutdown`) and `PluginSpawnOptions` gains `spawnToken`/`resume`/`initialPrompt` — implementors of `createServerPluginContext` (custom hosts, injected test contexts) must add them. See change: relocate-goal-product-to-plugin.

- **`dispatch_extension_command` is a deprecated tombstone.** No current bridge
  sends it; a one-release server arm answers an un-reloaded bridge with a
  persisted + broadcast `command_feedback { status: "error", message: "bridge
  outdated — reload the session" }` so the chat pill converges instead of hanging
  on "in progress". `DispatchExtensionCommandMessage` stays `@deprecated` until
  the tombstone is removed. See change:
  retire-slash-dispatch-via-expand-prompt-templates.

- **pi is now pinned at `0.85.1`, and `piCompatibility.minimum` moved with it —
  a HARD BREAK for pi < 0.85.1.** Every user on pi 0.78.x–0.84.x flips from
  working to hard-blocked: the dashboard shows the red "below minimum" advisory
  and a below-floor install becomes unselectable in the runtime picker.
  **Upgrade action:** `npm install -g @earendil-works/pi-coding-agent@0.85.1`.
  Why: 0.85.1 raises pi's Anthropic client `user-agent` to `claude-cli/2.1.251`,
  which unblocks `claude-fable-5-1` on Claude Pro/Max OAuth subscriptions (the
  older UA returned HTTP 400 `claude_code_version_too_old`); the 0.85 line
  carries zero upstream breaking changes and does not move the Node floor.
  Because exactly one pi runtime is now supported, the bridge drops its dead
  floor-pi `agent_settled` synthesis path and the now-unreachable client
  fallback. See change: update-pi-core-0-85-adopt-apis.
- **Custom chat entries are now gated per group, not by one switch.** The
  single "Custom entries in chat" toggle is replaced by `customEventGroups`:
  one toggle per group in Settings ▸ Chat display and the session View popover,
  driven by a new user-editable config file
  `~/.pi/dashboard/custom-event-groups.json` (shipped defaults on first boot;
  restart-to-apply; patterns matched server-side in a worker with a kill
  timeout, so a pathological regex can never freeze the chat).
  **`om.*` memory telemetry now ships hidden by default** (~74% of gated rows
  in a real-session scan); `web-search-results`, subagents, flows help, and
  goal entries ship visible. Unmatched extension types follow the catch-all
  "Other extension entries" group. The old `customEntryFallback` pref is
  removed and one-shot-migrated on load — a user who had hidden custom entries
  keeps the same rows hidden. See change: add-custom-event-group-filters.

- **Dependency refresh.** `@biomejs/biome` 2.5.1 → 2.5.11, `@playwright/test`
  1.61.1 → 1.62.1, `@fastify/compress` 8 → 9, `@fastify/static` 8 → 10
  (`setHeaders` now receives a `FastifyReply`, so the no-cache header for
  `.html` goes through `reply.header()`), `@testing-library/jest-dom` 6 → 7,
  `@tanstack/react-virtual` 3.13 → 3.14, `@fission-ai/openspec` 1.6.0 → 1.11.0
  (regenerated the vendored `.pi/skills/openspec-*`, now `generatedBy: 1.11.0`).
  openspec is pinned EXACTLY (was `^1.6.0`) because CLI and generated skills
  have to move together — a caret let a routine install drift the CLI out from
  under them unreviewed.

- **Pinned pi runtime moved to `@earendil-works/pi-coding-agent@0.84.4`.** All five
  governed surfaces move together: the server dependency (`^0.84.4`),
  `piCompatibility.recommended`, the `pnpm-workspace.yaml` single-copy override,
  the Docker image pin, and `scripts/verify-release-deps.mjs`'s `minVersion`. The
  broad-support floor (`piCompatibility.minimum`) stays at `0.78.0`. The only
  upstream breaking change in the range (0.84.3 renamed the pi-ai-internal
  `GoogleThinkingLevel` type) has no consumer in this repo.

- **Accent text now meets AA contrast on every surface** (#799). The
  accent-on-surface ramp was re-derived for contrast, and a guard rail fails
  the build when accent is used as text colour where it would not pass.

- **The UI follows theme tokens throughout** (#747). Identity tints, action
  surfaces and the new-session copy were realigned onto the token set, so a
  custom theme no longer leaves unreadable patches behind.

- **Polling got out of the hot path** (#796). The session scan is async and
  adaptive, git probes run on events instead of a fixed tick, and pi resource
  data is fetched on demand — a large folder set no longer spends the event
  loop on polling.

- **Memory is bounded end to end** (#780, #693, #686, #679). The server
  guards its own heap against the configured store budget, the event store is
  bounded by bytes rather than by count, bridge-side subagent fan-out is
  admitted under host pressure, and heap + GC telemetry is reported (the
  Electron build stamps its budget and re-stamps it on restart).

- **The cold landing no longer loads the terminal and diff viewers** (#694).
  Both bootstrap lazily, so first paint ships less JavaScript.

- **Streaming text costs fewer frames** (#706). The bridge coalesces
  `message_update` snapshots instead of sending one per token burst.

- **Notification rows replay in order and collapse when identical** (#761).
  Replayed notifications now appear chronologically, and adjacent identical
  rows fold into one.

- **Flow agent cards are uniform and re-openable** (#766). Every agent in a
  flow renders the same card, the cards stay reachable in a short pane, and
  the button that opened one re-opens it.

- **Pairing lives on the Gateway page** (#567). The separate pairing surface
  is gone; Settings ▸ Security links to Gateway instead.

- **Settings has a Models group** (#750). Model roles is promoted to its own
  page under a new Models navigation group.

- **Folder collapse is remembered server-side** (#687). Which folders are
  collapsed now follows your account across browsers instead of living in one
  browser's storage.

- **Session totals count non-message usage** (#783). Tokens spent outside
  assistant messages (tool and system traffic) are included in a session's
  totals, so the number matches the provider's.

- **MCP client configuration moved into its own plugin** (#654). The MCP
  settings surface is now the `mcp-client` plugin rather than core settings.

- **Faster cold boot for packaged builds** (#815). The Node-native TypeScript
  loader is now the default and jiti is opt-in
  (`PI_DASHBOARD_TS_LOADER=jiti`), cutting AppImage cold-start time.

- **Bridge cold-start readiness is configurable.** `readinessTimeoutMs` in
  `~/.pi/dashboard/config.json` sets how long the bridge waits for a
  cold-starting server, and the auto-start lock budget is derived from it
  instead of being a second, independent number.

- **Keeper logs stop growing without bound** (#574). They rotate, a stale set
  is swept at startup, and their size is reported in health.

### Removed

- **The dashboard stops recommending the upstream
  `@blackbelt-technology/pi-model-proxy` extension.** It is gone from the
  recommended-extensions manifest, the pi-core package list (Update All /
  `GET /api/pi-core/status`), and the Settings ▸ Model Proxy coexistence
  banner; the `docs/migration/from-pi-model-proxy.md` guide is deleted.
  **Breaking for plugin manifests:** the closed service-probe name
  `pi-model-proxy` is renamed to `model-proxy` and now reports whether the
  dashboard's own `/v1/*` routes were mounted at boot (no HTTP), instead of
  probing the upstream's `:9876`. A manifest still declaring
  `pi-model-proxy` reports `error: "unknown service name"`. The
  `dashboard-plugin-runtime` server barrel drops `detectPiModelProxy`,
  `ProxyDetection`, `PROXY_MODEL_PREFERENCE`, `pickProxyDefaultModel`,
  `PROXY_MODELS_URL`, and `RequirementProbeDeps.fetchImpl` — none had
  callers. See change: remove-pi-model-proxy-upstream-references.

### Fixed

- **pi-image-fit no longer writes into the TUI prompt line** (#784, thanks
  @axelbaumlisto). Resize telemetry now updates a `pi-image-fit` footer status
  (`ctx.ui.setStatus`), so the dashboard gets no transcript row per screenshot.
  Warnings use `ctx.ui.notify`. Print/JSON modes keep console output. Load-time
  messages wait for `session_start`. The output follows the live session after
  `/reload`, a new session or a fork. New `PI_IMAGE_FIT_QUIET=1` silences all
  output.

- **Worktree setup no longer runs out of memory** (#820, #823). The
  worktree-init hook inherited the dashboard server's own heap cap, so heavy
  setup work (e.g. `pnpm install` building the client) aborted with a V8
  out-of-memory error on hosts with plenty of RAM. The hook now drops the
  dashboard's heap flag; heap flags you set yourself are kept.

- **The dashboard server boots on Node 26 again.** Node 26 dropped the
  type-transform mode the native TypeScript loader relies on, so the
  server exited at startup. On such a Node it now boots with the jiti
  loader automatically; Node 22/24 keep the faster native loader.

- **Saving one plugin setting no longer resets the others.** Writing part
  of a plugin's config through `POST /api/config/plugins/:id` reset every
  setting left out of the request to its default (e.g. the Chat Gateway's
  allowed folders, allowlist and admins). Settings you don't send now keep
  their saved values.

- **Hidden Discord sessions stay hidden after a dashboard restart.** A
  restart can bring a Chat Gateway session back as a fresh registration, which
  re-decided its visibility and put it back on the board. The "hidden by its
  plugin" choice is now saved with the session and honoured on every restart.
  Sessions hidden before this fix are not migrated: they reappear once, and new
  ones stay hidden.

- **Chat Gateway runs your Discord message and keeps the session.** A message
  in a bound channel started a session but never ran, and every later message
  started yet another session. The gateway matched spawns on a key the
  dashboard reserves for itself (`spawnToken`), which the host strips, so no
  spawn was ever bound. It now uses its own key, and the message that starts
  (or resumes) a session runs as that session's first prompt instead of asking
  you to repeat it.

- **Chat Gateway can see the Discord channels it creates.** A provisioned
  workspace channel denied View to `@everyone`, and that deny applied to the
  bot too, so on a real server the bot was locked out of its own channel
  (403 Missing Access) and never received messages. Channel creation and every
  access reconcile now add an allow overwrite for the bot itself (view, send,
  embed, read history, threads). Channels provisioned before this fix need the
  bot added to their permissions once (or a one-off access change).

- **`/mcp` answers complete, standard tool results.** Large `/mcp` responses
  (e.g. `tools/list`) were sent gzip-encoded with an empty body to clients
  that accept compression (undici `fetch`, pi's built-in MCP client), so
  `tools/list` failed with "Unexpected end of JSON input". And `list_sessions`,
  `send_prompt`, `spawn_session`, `abort` and session-bound tools returned
  their raw object instead of an MCP `CallToolResult`, which strict clients
  read as empty content; the value now rides as JSON text. See change:
  migrate-mcp-to-pi-builtin.

- **Plugin config updates reach the plugin UI live.** A plugin server entry's
  `ctx.updatePluginConfig` broadcast omitted the plugin `id`, so the client
  stored the new config under `"undefined"` and the plugin's settings UI kept
  the stale value until reload. The broadcast now carries `id`; the `as any`
  that hid the omission is gone.

- **Model proxy (`/v1/*`) forwards system prompts, stops abandoned streams,
  and ends failed streams.** Client system prompts were silently dropped: the
  adapter passed pi-ai `system` instead of `Context.systemPrompt` (new
  `callPiAiStreamSimple` in `model-proxy/streamer.ts`). A client disconnect never
  aborted the upstream call, because Node 24 fires `request.raw` "close" as soon
  as the body is read; it now keys off `reply.raw` "close", so an abandoned
  stream stops using tokens. An upstream error thrown mid-stream threw
  `ERR_HTTP_HEADERS_SENT` and left the client hanging; the SSE stream now ends
  like an upstream `error` event. Parallel-conversation isolation is covered by
  `model-proxy-parallel-isolation.test.ts`.

- **`pi-dashboard start` / `restart` no longer crash on a fresh npm install.**
  The 0.8.0 tarball shipped `packages/{server,shared,extension}/tsconfig.json`,
  which extend `../../tsconfig.base.json`, but not `tsconfig.base.json` itself,
  so jiti died with `File '../../tsconfig.base.json' not found`. The root `files`
  list now ships it. `scripts/verify-published-imports.mjs` now fails CI on any
  packed tsconfig whose relative `extends` is not in the tarball
  (`dangling-tsconfig-extends`), checks the root package's tsconfigs, and reads
  the keyed `npm pack --json` payload npm emits at a workspace root (previously
  read as zero files). See change: fix-ship-tsconfig-base.

- **The browser relay plugin now loads in npm, managed and Electron installs.** The vendored playwright-core relay imported playwright-internal bare specifiers (`@isomorphic/manualPromise`, `@isomorphic/time`, `@isomorphic/timeoutRunner`, `@utils/wsServer`) that only resolved through `tsconfig.base.json` `paths`, a vitest `resolve.alias`, and the `JITI_TSCONFIG_PATHS` environment variable. None of the three exists in an npm global / managed `~/.pi-dashboard` / Electron bundled-server install, so plugin discovery reported `Failed to load plugin "browser": Cannot find module '@isomorphic/manualPromise'` and the whole relay was dead there. A committed idempotent script (`scripts/patch-vendor-specifiers.mjs`) rewrites the 5 import lines to package-relative `shims/*.js` paths, so resolution depends only on files inside the published package. All three alias layers are deleted (the tsconfig `paths`, the vitest aliases, the `verify-published-imports.mjs` waiver, and the `JITI_TSCONFIG_PATHS` stamp in `bin/pi-dashboard.mjs`), and the integrity manifest is restructured around provenance kinds (`upstream-verbatim` vs `authored`) with `shims/**` now covered. New gates that no alias layer can satisfy: a specifier guard, a `refresh-vendor.mjs` upstream-fidelity check, and an out-of-repo pack → install → import check (`scripts/verify-plugin-install-load.mjs`, run per-PR for changed plugins and nightly for all).

  **Ship the server and the plugin together.** Once the server stops stamping `JITI_TSCONFIG_PATHS`, an older plugin copy still on disk (`~/.pi/dashboard/plugins/`, or `resources/plugins/` inside an already-installed Electron bundle) can no longer resolve its specifiers. The patched plugin resolves regardless of the flag, so a reverted server is safe; the unsafe pairing is new server + old plugin. See change: fix-browser-plugin-vendor-specifier-resolution.

- **Cold page load no longer ships the full MDI icon set.** The landing
  document used to `modulepreload` the entire `@mdi/js` set (~2.78 MB raw);
  icon-by-key lookup (extension-UI icons, `ActionList`, `StatusPill`) now loads
  it on demand, the first time a key is resolved. Landing JS drops from 6.74 MB
  to 4.02 MB raw, easing memory pressure on iOS Safari. On mobile viewports a
  running tool group no longer auto-expands (tap to open), capping DOM growth
  while a turn streams. See change: harden-ios-safari-memory-and-ws-diagnostics
  (#712).

- **Windows: tools on the system PATH no longer resolve as missing; the
  bridge-launched server keeps the dashboard PATH prepends (#720).** Windows
  stores the variable as `Path`; a copied env kept that literal key, the spawn
  env builder wrote a second prepend-only `PATH`, and Node's win32 spawn kept
  `PATH` over `Path`, dropping the inherited PATH (so `git`, `gh`, `npx`,
  `tailscale` read as not found). A new `normalizeEnvPathKey` collapses every
  PATH-key variant into one `PATH` at each raw-env boundary, and the bridge now
  passes only narrow env overrides to the shared launcher. The
  Electron-launched server needs the next Electron build. See change:
  fix-windows-path-env-key-casing.

- **OpenSpec data no longer comes up empty on a fresh `HOME`.** `openspec`
  prints a one-off telemetry notice ahead of its JSON on the first run under a
  given `HOME`; the recipes' strict `JSON.parse(stdout)` threw on it and the
  poller read the failure as "no changes" (new container, new user, CI). Parsing
  now recovers from a leading preamble. This also un-hid
  `openspec-poller-parity.test.ts`, which had been silently taking its
  CLI-absent skip branch under the test harness's ephemeral `HOME` instead of
  asserting anything; it now runs its CLI spawns through a bounded pool, so the
  spawns are batched instead of fully sequential (85 changes: 59s sequential,
  against a 60s timeout — a cliff for any growing repo).

- **A failed or aborted compaction no longer wedges reloads.** `compacting` was
  latched by `session_before_compact` and only cleared by a SUCCESSFUL
  `session_compact`, so a failure left the session permanently
  reload-refusing. pi 0.84.3's `session_compact_failed` now clears it.

- **`npm test` starts again, and three suites stopped depending on run order.**
  `packages/context-budget` declared no `maxWorkers`, which made vitest 4 refuse
  to group the projects and abort the entire run before any test executed. On
  top of that, the suite shares ONE `--localstorage-file` across worker
  processes: `useTheme.test.ts` called `localStorage.clear()` (wiping
  `useFolderUrgencySort`'s keys) and left `light` / `github` behind (deciding
  `editor-pane/theme-follow`'s expected theme), while the i18n switch suite left
  `hu` behind (turning English copy assertions in `CwdGonePill`, `DiffViewer`
  and `PlaceholderSessionCard` red). Each suite now touches only its own keys
  and hands them back clean.

- **`context-budget` is registered with the release + dead-code gates.** It was
  missing from `knip.json` and from `publish.yml`'s `PACKAGES` allowlist.

- **Reindex is reachable again from the KB settings page.** The `→` pill's
  fallback path was a dead end: the footer only offered `Save + Reindex`, which
  is disabled on a clean form, so a folder with a correct-but-stale config had
  no way to rebuild without editing it — and `origin=global` folders had no
  reindex control at all. A standalone **`Reindex now`** now sits in both
  footer branches, gated on the folder's server-resolved sources — the same
  list the reindex job walks — never on unsaved form edits or config origin,
  and it is disabled with a visible reason when there is nothing to index.
  The page also stops contradicting itself: the bootstrap banner and the
  sources notice no longer predict "indexes nothing" while a live chunk count
  is displayed, and the error region now surfaces rebuild-trigger and poll
  failures with a fixed user-initiated-first precedence.

- **Corrupt `auth.json` no longer breaks the dashboard or loses credentials.**
  An empty or truncated `~/.pi/agent/auth.json` (interrupted write, crashed pi)
  used to make `GET /api/provider-auth/status` return
  `500 {"message":"Unexpected end of JSON input"}` and white-screen the
  Settings panel on `TypeError: t.filter is not a function` — the one surface
  that could repair the file was the one that died. Now: reads never fail on
  bad *content* — unparseable bytes are copy-quarantined (never renamed) to
  `auth.json.corrupt-<timestamp>`, mode `0600`, never overwritten, and the
  status endpoint answers `200` with every provider signed out. Writes refuse
  to destroy bytes that were not first backed up. The Settings provider
  section degrades to an inline error with a Retry on any failed/malformed
  status, and the OAuth login poll tolerates transient failures (a mid-login
  server restart no longer kills an in-flight login; three consecutive
  failures end it with a message). The lock helper's placeholder create is now
  mode `0600` instead of world-readable, and `DELETE /api/provider-auth/:provider`
  reports refusals in the same `{ error }` shape as `PUT`. See change:
  `fix-corrupt-auth-json-500`.

- **Electron's bundled server loads its plugins again** (#806). The bundle now
  carries the first-party workspace dependencies plugins import and strips
  devDependencies, and the app dumps `server.log` on a failed start so the
  cause is visible instead of a silent empty dashboard.

- **The terminal starts a login shell on macOS and Linux.** Tools installed by
  your shell profile (nvm, Homebrew, asdf) are on `PATH` in the dashboard
  terminal like they are in a normal one.

- **`pi-dashboard stop` only stops your own servers** (#814). The port sweep
  was not ownership-scoped, so it could kill a dashboard belonging to another
  user or `HOME` on the same machine. It now matches on ownership, with
  `--force` to opt out.

- **`/reload` works in terminal-hosted sessions** (#735). The dashboard
  reload now runs in-process, so a session started in your own terminal
  reloads like a dashboard-spawned one.

- **Session state stops drifting from reality** (#669, #670, #623, #671,
  #657, #650, #631, #685, #633). Known state is no longer discarded on a
  shed frame: delivery is honest, a dead session is attributed a cause, the
  unresponsive badge is derived on the server (no more false positives), a
  latched streaming status is reconciled against bridge liveness, orphaned
  tool cards and subagents are healed when a session ends, a pending prompt
  survives replay, the connect snapshot cannot lose frames, and a persisted
  compaction replays as a real boundary.

- **Long sessions stay usable** (#699). Rendering a very long transcript no
  longer degrades over time, and idle visual effects pause instead of burning
  frames in the background.

- **The served build and its plugin registry always match** (#696). A
  deploy could serve a client built against a different plugin set; one
  registry set now feeds every hash and the server refuses an incoherent
  pairing instead of shipping it.

- **Markdown and Mermaid no longer remount in a loop** (#795). A rendered
  Mermaid diagram is fitted to its viewport and zoom/pan starts at the right
  scale, ending the remount storm that froze the pane.

- **Document previews render and save correctly** (3672cf9, 48d7db4). docx
  previews scroll, AsciiDoc shows its title and latexmath, PlantUML output is
  no longer cropped, the canvas is gated on mobile, and AsciiDoc Preview/Edit
  plus csv/adoc saves work (the sanitizer now loads under jiti).

- **Split-editor saves no longer always 409** (#729). `/api/file` returns a
  full-precision mtime token, so the save's optimistic-concurrency check
  compares like with like.

- **Session diffs are correct and bounded** (#722, #676). Local session diffs
  are sourced from the durable transcript, and diff retention no longer pins
  heap for the life of the session.

- **Worktrees keep their parentage and their anchor** (#655, #630, #629).
  Removing a worktree no longer detaches its siblings from the group, worktree
  operations run against the resolved main checkout, and file-read containment
  is anchored on the bound checkout roots.

- **The bridge stops forwarding payloads the client cannot use** (#717). pi
  0.86's system-role and compaction payloads were sent through and rendered as
  junk rows; they are filtered at the bridge.

- **Auto-start finds the right server** (#583, #565, #569). A resolved port
  outranks discovery, the shared port resolver gates a pinned endpoint,
  ephemeral servers get a real lifecycle, and bridge migration over mDNS is
  guarded, reversible and honestly advertised instead of silently hijacking a
  session.

- **History backfill on an incomplete store is truthful** (#584). Backfill is
  capped, reports where each range was actually served from, and classifies
  why it stopped, instead of reporting a hole as complete history.

- **One pi runtime identity per native tree** (#575). The spawn-runtime ladder
  resolves a single ABI for a shared native tree and a guard rail refuses a
  mismatch, so a session no longer dies on a native module built for another
  Node.

- **An explicit `--model` is never overwritten** (#601). Spawning with a model
  argument kept the dashboard's default model instead.

- **zrok v2 tunnels start reliably, and pairing explains itself in a remote
  browser** (#748). The spawn timeout was raised to match zrok v2's startup,
  and the pairing screens tell a remote browser what to do next.

- **Provider sign-in no longer blocks on the auth lock** (#704). The
  `auth.json` lock is taken asynchronously with bounded, non-blocking retries,
  so a slow writer stalls neither the request nor the event loop.

- **Additional fixes.** Composer, model, thinking-level, attach/overflow and
  file-tree popovers are portalled so a scrolling rail cannot clip them (#660,
  #635, #728); nested overlays stop flipping dismiss forever (#764) and a
  frozen underlay is contained to the content region (#661); the quota widget
  and the chat pane no longer clip their bottom rows (#627, #639); a selected
  session card keeps its light-mode colours; a burst of running tools shares
  one stop control (#758); a failed lazy chunk fetch is contained to its pane
  instead of blanking the app (#702); the Terminals quick action opens a
  terminal (#684); the OpenSpec board's worktree button is gated on folder
  availability rather than liveness (#619); artifact and change status
  derivation report `blocked` without `proposal.md` and treat skipped
  artifacts as done (#804); the pi gateway reclaims a stale socket by owner
  start time and falls back to authenticated loopback (#794); the multi-ask
  panel matches its shipped placement (#564); an automation run's identity is
  persisted and restored (#710); BPMN form links resolve absolute artifact
  paths for relative package directories (#816); and the extension no longer
  force-closes a peer it merely failed to read from.

## [0.8.0] - 2026-08-26

### Added

- **Settings → Developer → "Pi runtime"**: pick which discovered pi install each
  of the two consumers uses — the binary sessions spawn (`pi`) and the module the
  server imports (`pi-coding-agent`). One candidate list, two selection columns,
  and a "Keep both in sync" checkbox that is checked by default and DERIVED from
  the install both consumers resolve to, never stored. Unchecking is the
  deliberate act that permits a mismatch. `Automatic` is itself a row showing
  what the resolution chain currently lands on, so it is never a black box and
  reverting is one click. Installs below `piCompatibility.minimum` are disabled
  with the required version named; installs whose version cannot be read stay
  selectable with an explicit "not floor-checked" warning. Applying writes both
  consumers in ONE transaction, so a crash cannot leave the runtime split in half.
- `GET /api/pi/installs` and `POST /api/pi/runtime`, both behind the same network
  guard as `/api/tools`. `/api/health` gains `piRuntime`, reporting CONSUMER
  divergence (the two consumers on different installs) and INSTALL-SET divergence
  (more than one pi version present) under distinct labels — versions only, no
  filesystem paths, since `/api/health` is unauthenticated.
- Skill cards in the Resources view now carry provenance. The server joins pi's
  resolved skills against what an attached session actually loaded (from the
  `commands_list` it already sends) on canonicalized real paths, so a card reads
  `active`, `not loaded`, or `loaded elsewhere` — the last of which finally makes
  runtime-registered skills (`~/.pi/agent/pi-hermes-memory/skills/`, an ancestor
  `.agents/skills` chain, `--skill`, `skillPaths`) visible, with the path the
  session reported. Provenance is a per-card badge plus a grid filter value: no
  new sections, groups, or nesting. When no single session has reported (none, or
  more than one), or when pi's resolver was unavailable, the grid says so
  explicitly instead of implying a loaded set.
- Themes discovered by pi's resolver now appear on the existing Themes page.
- `scripts/check-skill-frontmatter.mjs`, a skill frontmatter guard wired into CI.
  It fails only on what pi treats as fatal (missing, empty, or unparseable
  `description` — pi drops such a skill), and warns on pi's 1024/64/charset/hyphen
  limits plus a 400-character repository description budget. Every finding is
  labelled `pi` or `repository` so a house rule is never mistaken for pi's.
- **Apple Tools (iMCP) plugin** (`@blackbelt-technology/pi-dashboard-apple-tools`):
  one-command provisioning of iMCP (Apple Calendar, Contacts, Reminders,
  Messages, Location, Maps, Weather) for pi via `pi-mcp-adapter`. Ships a
  `pi-apple-tools-install [--check]` CLI (a pure, macOS-only, nine-state
  provisioning machine), a dashboard provisioning panel (status readout,
  run-installer, path override, directTools, server enable/disable), an
  agent skill, and a `doctor` probe. macOS-only; Apple Mail is out of scope
  (use `apple-mail-fast-export`).
- **`paths` plugin-requirement category**: `PluginRequirements.paths` declares
  absolute filesystem paths (e.g. `.app`-bundled binaries) that must exist,
  with optional `${configKey}` interpolation from the plugin's validated
  config. Surfaced as a non-actionable warning pill in the Plugins tab.

- OAuth redirect URIs can now be pinned to a fixed public origin with the new
  `auth.redirectBaseUrl` field in `~/.pi/dashboard/config.json`. Dashboards
  behind a reverse proxy on a stable custom domain (`https://pi.example.com` →
  nginx → `:8000`) previously had no supported way to state their public origin:
  the redirect URI was always derived from the active tunnel URL, falling back
  to `http://localhost:<port>`, which every provider rejects with
  `redirect_uri_mismatch`. The configured base now takes precedence over the
  tunnel, applies to the authorize redirect and the token exchange alike, and
  changes take effect through `PUT /api/config` without a restart. A base that
  is not an absolute `http(s)` origin is still used but logs a warning naming
  the field, so a typo surfaces in the log instead of as an unexplained login
  loop. The field affects OAuth only — pairing QR codes and
  `GET /api/tunnel/endpoints` still advertise the tunnel URL. The field is now
  editable in Settings ▸ Security instead of by hand-editing the config file.

- One **"add gateway URL"** action states a public origin once and writes every
  key that origin needs — `publicBaseUrls`, `cors.allowedOrigins`,
  `auth.redirectBaseUrl` (when OAuth is selected) and `trustedNetworks` (when a
  trusted network is) — in a single `PUT /api/config`, recording exactly what it
  wrote so removal reverses that and nothing the operator authored themselves.
  The dialog states the scheme rules inline rather than applying them silently:
  a `http://` gateway cannot ride a pairing QR or an OAuth callback and is
  reachable only through a trusted network, whose CIDR is pre-filled as an exact
  `/32`. Each gateway row carries a computed status (OK / Incomplete /
  Conflicting / Ineligible) and a **Fix** that restores only the missing values.
  The same component is used by the first-run setup guide and the Gateway page.

- An OAuth provider can now be removed with
  `DELETE /api/config/auth/providers/:id`, behind the same guard as
  `PUT /api/config`. Deleting the last remaining provider is refused without an
  explicit `?force=true`, because at runtime it produces auth *enforced with no
  login path* — not auth disabled — and can lock out a remote operator until
  the server is restarted.

- `GET /api/auth/diagnostics` reports which redirect base actually won and which
  tier produced it, and the same line is written to `server.log` at every auth
  registration and reload. A new `oauth-redirect-base` doctor module reads it
  over loopback, so an operator whose OAuth is broken — and who therefore
  cannot obtain a token — can still find out why.

- **Folder action banner with a per-artifact setup checklist.** A folder that is not yet a pi project — or whose setup is incomplete — now shows a banner and a permanent `Project setup n/N` item in the folder actions menu, with a per-artifact checklist and a broken-session cleanup action (#551)
- **Default Thinking Level setting.** Settings pairs a thinking-level control with the Default Model; new sessions start at that level. The control is filtered to the levels the chosen model supports and stays inert until a default model is picked (#516)
- **Fork branch-collision warning.** Forking into a branch name that already exists now warns before you submit and points you at the action that works — reuse the branch as a checkout when nothing holds it, or spawn into the existing worktree when one does
- **Replay-in-flight indicator.** While an older session is still streaming its history back, the chat shows a "replaying" label above the scroll controls, so a partially loaded transcript is no longer mistaken for the whole conversation. It never covers the scroll-to-bottom button, meets the 3:1 non-text contrast floor, and drops its spinner under `prefers-reduced-motion` (#458, #501)
- **Notification level filter.** Extension `ctx.ui.notify` rows can be muted by level (all / success / warnings / errors); errors are always shown. Notification rows were re-toned onto the shared severity tokens so their level is readable in light themes and no longer carried by colour alone (#453)
- **Drag folders across workspaces.** Folders can be dragged into, out of, and between workspaces, and the collapse chevron doubles as a drag handle so a collapsed folder can still be reordered (#411)
- **Discord community link** next to the settings gear in the sidebar app bar

- **Bounded session replay.** Reopening a long session no longer replays its entire event stream: the server serves a head/tail window and the client backfills the middle on demand as you scroll up. The window size is configurable under Settings → Memory Limits (`maxReplayEvents`, now defaulting to `2000`; `0` restores unlimited replay), and a new tail-only window mode drops the head segment entirely so a session opens straight at its most recent activity (#523, #535, #555).
- **Automations can fan out into several concurrent sessions.** One trigger fire now expands into N child sessions via a multi-action editor (with a per-action count), bounded by `maxConcurrentSpawns`. The board discloses the parent run with its child rows and warns when the list is truncated; stopping the parent cascades to the children, and the parent aggregates their outcomes and findings (#517).
- **A thinking level can be picked wherever a model is picked.** The Roles panel and the Create Automation dialog now pair a thinking level with the model selector, matching the composer and the OpenSpec run-config row. The level rides the model reference as a `:<level>` suffix, so a `/roles`-written value and the dashboard cannot drift apart. Picking a model that does not support the current level drops it and says so; an `@role` automation shows only a hint naming the role that owns the level.
- **A dedicated `@naming` role** for automatic session naming, selectable in the Roles panel and falling back to `@fast`. The auto-name toggle points at it, and Diagnostics now shows why naming stopped for a session (truncated output vs. no topic yet), served from `GET /api/auto-name-outcomes` so an outcome reported before the browser connected is still visible.

- **Pick your own zrok reserved name** in Gateway Setup, validated at set time against your zrok account, with `taken` / `invalid` / `write-failed` reported as distinct reasons instead of one silent failure. Release and replace are confirm-gated and name the exact URL being destroyed, the old name is released only after the new reservation succeeds, and a banner reports a tunnel serving a different name than the one stored. The Setup tab also gains a live provider-readiness board (installed / enrolled / connected per provider, refreshed while the tab is open) that replaces the previous hardcoded chip list, plus a confirm-gated "Make primary" action and an offer to register a connected provider's URL. Multiple tunnel providers can now run at once via per-provider `tunnel.<id>.enabled` / `.mode`, with `tunnel.provider` as the primary that OAuth and QR pairing resolve against; CORS accepts every connected tunnel origin.
- **Manage worktrees**: a filterable worktree list with a cleanup surface that works even when no session is attached — remove worktrees individually or in a batch, delete the branch, and prune stale entries, with per-entry existence checks, retry on force-retryable failures (including `branch_not_merged`), and an escalation to the close dialog when a worktree still has active sessions (#512).
- **Trusted-network reachability advisory**: binding the dashboard to loopback or a single NIC silently voids any trusted network outside that range — the peer is refused at the TCP layer, so nothing is logged and the Trusted Networks panel stays blank forever. The server now emits a `[bind-reachability]` startup warning, reports a `reachability` object on the guarded `GET /api/config`, and the UI shows an advisory with an inline `0.0.0.0` remediation, a Server-page link and a pending-restart hint. When `--host` or `PI_DASHBOARD_HOST` outranks the setting the advisory names the deciding source instead of offering a control that cannot clear it (#483).

- **Provider quota plugin** (`@blackbelt-technology/pi-dashboard-quota-plugin`, #540): a bundled, disabled-by-default plugin that surfaces your provider subscription usage in the dashboard footer. Quotas are fetched server-side — the tokens never leave the server — and each provider is opted in individually behind a terms-of-service acknowledgement. Supports Anthropic, OpenAI Codex, GitHub Copilot, OpenRouter, Z.ai, Kimi Coding and Synthetic with no peer extensions to install: the plugin owns each provider's usage contract itself. Anthropic OAuth tokens (`sk-ant-oat01-…`) are now recognised instead of being dismissed as plain API keys, a failed refresh keeps the last reading marked "not live" instead of making the provider disappear, and a ticked provider that returns nothing now states why (no credential / no data / unsupported). `opencode-go`, DeepSeek and MiniMax are deliberately not supported — they expose no resetting usage window.
- **Cost estimator** (`@blackbelt-technology/pi-dashboard-cost-estimator`): a new package and dashboard plugin that estimates developer cost and effort for a set of use cases, requirements and a tech stack — Use Case Points sizing, effort split across 11 roles, four delivery modes compared, Monte Carlo ranges and an NPV/ROI business case. Reached from the `cost` command; the report also folds in measured delivery cost read from your own session history via `GET /api/cost-estimator/telemetry`. Cost basis defaults to subscription seats rather than metered API pricing. Replaces the former global `software-cost-estimator` skill install.
- **Per-plugin settings pages** (#413): every plugin that contributes settings now gets its own page at `/settings/plugins/<id>` under host-owned chrome, listed in the settings nav rail. Deep links to a plugin settings page now resolve instead of falling through to the dashboard root, the Save Bar names every page with unsaved changes, and a plugin you just enabled or disabled shows a restart-required banner rather than an unexplained empty page.
- **Blackhole plugin settings** (#448): a new `blackhole` dashboard plugin that reads and writes the `pi-blackhole` extension's on-disk config from Settings — scalar fields plus keyboard-operable ordered fallback-chain editors. It shows a distinct state when the extension is not installed, and refuses to write at all when the config file cannot be parsed, so a malformed file is never silently overwritten with defaults. Keys it does not manage keep their value and position, and it reports when another process changed the file.
- **Seven more recommended extensions**: `cost-estimator`, `code-review-toolkit`, `openspec-workflow`, `distill-session-knowledge`, `frontend-patterns`, `video-production` and `nano-banana` now appear in the dashboard Packages tab for one-click install.
- **Resizable BPMN explorer layout**: the diagram canvas and form panel are separated by a drag handle (mouse, touch and arrow keys) with a minimum panel width, and render roots are served by a bundled CORS-enabled static server so the canvas iframe no longer shows a blank diagram with "Failed to fetch".

- **Grammar and spell check in the chat composer** — an opt-in, LLM-backed grammar checker for message drafts, shipped as the `grammar` plugin. Offers an inline redline view or a before→after list of corrections, one-click apply, a ⌘/Ctrl+G shortcut, a Settings → Grammar section (model picker with recommended models, correction view, accordion-grouped options), and the same panel inside the OpenSpec Explore and New Change dialogs. Existing `config.grammar` settings migrate automatically to `plugins.grammar`. See `docs/grammar-checker.md` and `docs/grammar-model-guidance.md`. (#401)
- **Stateless MCP endpoint at `POST /mcp`** — the dashboard can now be driven as an MCP server (protocol revision `2026-07-28`) with a curated tool surface, per-session bearer tokens minted over the bridge, a self-targeting guard so a session cannot drive itself, and rate limiting. (#470)
- **Per-provider health in Settings → Providers** — each provider card shows a health pill (connected with model count / HTTP status / unreachable / not tested) plus the verbatim provider error on a monospace line. Health is probed when you save a provider and when you press Test. (#484)

### Changed

- **`GET /api/git/worktree/init-status` payload.** `configured?: boolean` is
  superseded by a per-artifact `checklist` (`settings`, `agents`, `prompts`,
  `openspec`, `kb`; exactly one required: `settings`), computed on every
  response at the config root and uncached. `configured` is still emitted but
  **deprecated** — consumers must read the checklist first. A new
  `setupOutdated?: boolean` is declared (nothing emits it yet). Client and server
  ship together; a client that cannot interpret the payload degrades to no
  banner, never a false one.

- **BREAKING (dashboard plugins): `SlotPill.actions?: ReactNode` is removed.**
  A plugin can no longer render arbitrary markup into a directory-card slot pill;
  the pill is state-only. Passing `actions` is now a compile-time error, with no
  runtime shim that accepts or converts it.

  Plugins instead contribute declarative items to the folder actions menu:
  `useFolderMenuItem(scope, { id, group, label, icon, onSelect, badge?, disabled? })`,
  plus `useFolderMenuRefresher(scope, refresh)` for a callback with no item of
  its own. `group` is one of the host-owned verb taxonomy
  `workspace · directory · create · open · maintenance`. Migration guide:
  [`docs/migration/slot-pill-actions-to-folder-menu.md`](docs/migration/slot-pill-actions-to-folder-menu.md).

- **The directory card's ten slot-pill action buttons became menu items.** The
  per-slot Automations/Goals/OpenSpec refreshes collapse into one "Refresh
  folder" item, the KB `Reindex` / `Index now` / `Retry` controls collapse into
  one state-varying item that keeps its stale badge, `+ Automation` / `+ Goal`
  move to `CREATE`, and the OpenSpec Archive/Specs shortcuts move to `OPEN` with
  slot-qualified labels. Every pill is now a single click target that reads a
  number; the menu is what changes something.

- **BREAKING (macOS): the desktop app now requires macOS 12 (Monterey) or newer.**
  macOS 10.15 (Catalina) and 11 (Big Sur) are no longer supported.

  The Electron runtime moved from `32.3.3` to `43.4.1`. The 32.x line is
  end-of-life and receives **no security backports**, and the desktop app ships a
  full Chromium to end users and auto-updates it into every install — so staying
  on it meant shipping ~22 Chromium majors of known renderer CVEs in a released
  artifact. Every currently-supported Electron line requires macOS 12, so the
  floor move is not optional: Electron dropped 10.15 at v33 and 11 at v38. Both
  are also past Apple's own security window (Catalina EOL 2022-09, Big Sur EOL
  2023-09).

  **If you are on macOS 10.15 or 11:** you keep the version you have installed
  today and will **not** be offered this or any later update. The update stream
  is gated on the minimum supported OS (`minimumSystemVersion` in the published
  `latest-mac.yml`), specifically so your client does not download a build macOS
  would then refuse to launch and retry it forever. There is no action to take,
  and nothing breaks — your current install keeps working. To move forward you
  need macOS 12 or newer.

  Intel Macs are **not** dropped: the `darwin/x64` build is retained, and Apple
  supports Intel hardware on macOS 12+. Windows and Linux are unaffected.

- **tmux sessions now launch the pi the dashboard resolved, not the first `pi` on
  the shell's `PATH`.** `buildTmuxCommand` returns an argv array and the tmux CLI
  is invoked without a dashboard-side shell. This aligns tmux with the headless
  and Windows Terminal mechanisms, which already resolved through the tool
  registry — but it is a real change on the DEFAULT interactive path for macOS and
  Linux, and it applies whether or not you ever open the new picker. If your shell
  `pi` differs from the dashboard's, those sessions change which binary they run.
  WSL-tmux is unaffected: it still resolves `pi` inside the WSL namespace.
- **A pre-existing `pi`-only override now surfaces as divergence.** Setting a `pi`
  path override through Settings → Tools without also setting `pi-coding-agent`
  has always split the runtime in half; nothing reported it before. After this
  release that state opens the new section unchecked with a banner naming both
  versions. This is a disclosure of an existing condition, not a regression, and
  the banner offers one-click re-linking. Your existing pin is never overwritten
  just by opening the section.
- `PUT /api/tools/pi` and `PUT /api/tools/pi-coding-agent` now validate the path
  before persisting it: it must exist and must not be a directory (a directory is
  illegal for both consumers). The 400 names the check that failed. An executable
  with no adjacent `package.json` (a Windows `.cmd` shim) is still accepted, with
  an unknown version. No other tool's override behaviour changes.
- Upgraded the pinned pi runtime to `@earendil-works/pi-coding-agent@0.84.1`.
  `piCompatibility.recommended` moves to `0.84.1`, the server dependency to
  `^0.84.1`, and the Docker image pin to `@0.84.1`. The broad-support floor
  `piCompatibility.minimum` deliberately stays at `0.78.0`, so pi 0.78–0.84.0
  users see a soft upgrade hint and never a blocking error.
- Custom models in `models.json` may now declare arbitrary OpenAI-compatible
  `samplingParams` (including opt-in vLLM `thinking_token_budget`). The field is
  forwarded opaquely to pi and omitted entirely when absent; it was previously
  dropped by both metadata consumers.
- `AGENTS.override.md` (pi 0.84.0's per-directory context override) is now
  recognised by the kb tooling: it shadows a sibling `AGENTS.md`/`CLAUDE.md`
  within the same directory when walking the agents chain, and is indexed as a
  context file rather than ordinary markdown. Ancestor inheritance is unchanged.

- The Resources view now sources skills, prompts, and themes from pi's own
  resolver (`PackageManager.resolve()`) instead of a parallel filesystem walk,
  and applies pi's load gate on top. Scope and package origin come from the
  resolver's metadata as per-card attributes. `extensions` and `agents` remain
  scanner-discovered (pi has no `agents` resource type).
- Skill descriptions across the repository were trimmed to the new 400-character
  budget, preserving their trigger phrasing. `ship-change`,
  `frontend-mockup-loop`, and `anti-slop-frontend` are exempt: an existing
  requirement locks their wording.
- Package resources excluded by a package's own manifest patterns are now absent
  from the Resources view rather than shown as disabled, matching pi, which does
  not load them either. There is consequently no activation toggle for them.

- `pairing.publicBaseUrls` is promoted to a top-level `publicBaseUrls`, read by
  the pairing payload and the endpoint surfaces alike. Existing configurations
  keep working untouched: the legacy key is still read when the top-level one is
  absent, and no config file is rewritten on read. The publicly-trusted-TLS gate
  is unchanged — it stays authoritative at read time, so promoting the key
  cannot leak a plain-http address into a QR code. A legacy-sourced value never
  feeds OAuth: that value was chosen to answer a different question, and an
  OAuth redirect URI must be one origin the operator states explicitly.

- **Settings, folder settings and file previews now open as overlay dialogs** over the surface you launched them from, instead of replacing the page. The URL still points at the overlay, so the view is linkable and reloadable (#536)
- **Directory rail for session cards.** The per-card status gutter is replaced by a folder-level directory rail; session status now rides the inline status chip alone, and each card gains ~16px of content width. Dragging a session uses a hover-revealed bead in the rail
- **One folder status capsule.** The folder header's session count, "needs you" pill and collapsed-only status rollup are replaced by a single severity-ordered capsule (needs-you › error › working › idle) that renders in both collapsed and expanded states, with each segment navigating to its first matching session (#446)
- **Model selector stays openable when it has no models.** Opening it triggers a provider refresh and, if still empty, offers an "Open provider settings" link, so a provider configured after session start can be recovered in place. Provider refresh failures are surfaced as a count with a link to Settings › Providers (#466, #485)
- **Settings pages reorganised, and every field now carries a description** rendered under its control and wired up for screen readers; labels are properly associated with their controls (#430)
- **Retry banner is observe-only.** It shows the retry status while pi retries (attempt number plus countdown) and disappears on a clean resume. The redundant "Stop retrying" control and the collapse pill are gone; dismiss, Copy and the settled-error status line remain
- **Provider errors read as `type: message`.** A raw provider JSON envelope is now rendered as e.g. `overloaded_error: Overloaded` instead of the raw blob; non-JSON messages pass through unchanged
- **Add-to-workspace affordance is a labelled pill.** The cryptic `+ws` label on top-level folder cards becomes an icon-plus-"Workspace" pill, rendered inline in the header action row so it no longer overlaps the open-home and pin icons

- **Warm replay no longer ships superseded snapshots.** Reopening a large in-memory session replayed every intermediate assistant `message_update` (each carrying a full content snapshot); those are now compacted away before send, and replay batches are larger, so a big session reopens dramatically faster with an identical transcript (#399, #402).
- **Subagent progress updates got much cheaper.** Intermediate ticks no longer carry the whole cumulative subagent timeline — the full detail is fetched on demand when you open the subagent inspector, and the bridge can throttle tick frames (`subagentTickThrottleMs`). The server additionally collapses superseded `tool_execution_update` events at retention, so a long subagent run stops crowding out real history in a session's buffer (#460, #502, #511).
- **Reload has one honest entry point.** An out-of-band reload of a session now routes through a single server-side path that kills and respawns the session process, forwards to the bridge when there is one, refuses while the session is busy, and reports the real outcome instead of always claiming success (#524).
- **`POST /api/session/:id/prompt` reports `transmitted` plus a `promptId`** instead of asserting a `delivered: true` it could not actually prove; the id rides out with the prompt and comes back on acknowledgement so a caller can confirm delivery (#522).
- **OpenSpec auto-attach is scoped to the session's own working directory.** A command that relocates outside the session cwd (`cd`, `pushd`) no longer triggers auto-attach, and a refused attach now says so instead of failing silently (#461).
- **Retry is a first-class protocol message.** The Retry button sends a typed `retry_session` message end-to-end instead of a `/__dashboard_retry` sentinel prompt, and a failed retry returns an explicit error instead of nothing. Manual retry is guarded while an automatic retry chain is already armed (#539).

- **The bridge between `pi` and the dashboard now talks over a per-instance unix socket by default** (`gateway-<port>.sock`, mode 0600), with no bridge TCP port bound at all on macOS and Linux; TCP is opt-in via `PI_GATEWAY_TCP=1` and remains the default inside the container. Sessions find their dashboard through a `$HOME`-rooted rendezvous record with a fixed precedence order (explicit setting > pinned endpoint > record > paired remote; mDNS discovery may only suggest, never override a pin), and verify the dashboard's instance id and Ed25519 identity before registering — a mismatch disconnects and names both ids instead of quietly adopting a substitute. Two dashboards sharing one `$HOME` no longer collide, and a dashboard that cannot claim the default attaches instead, taking over automatically if the owner dies. A `/api/restart` that briefly takes `/api/health` down no longer tears healthy bridges down.
- **Sessions can be moved between dashboard instances**: `/dashboard-connect` hands a running session to another dashboard with an overlap-then-commit handover that completes only once routing has actually transferred, `/dashboard-where` reports the current one, instances can be named and listed, and the origin renders the move rather than a disconnect. A moved session's transcript is retained server-side, so history stays readable from the new dashboard.

- **The automation plugin reconciles its config file watchers incrementally** instead of closing and reopening every recursive watch handle on a timer, and rescans on a 15s (was 2s) debounce — measured 7× fewer re-arm cycles on a large workspace.

### Security

- **Fixed a command-injection vector in tmux session spawning.** `buildTmuxCommand`
  interpolated `cd <cwd> &&` into a double-quoted, shell-executed string, so a
  workspace path containing `$(…)` or backticks executed its contents when a
  session was spawned into it. The tmux invocation is now an argv array with the
  cwd as a literal `-c` element, and the redundant `cd` prefix is gone. Values
  interpolated into the pane command are still shell-escaped, because tmux runs
  that argument through a shell of its own. Tracked as `fix-tmux-cwd-command-injection`.

- **Two live bridges could register the same session id.** The gateway's connection map was last-writer-wins, so a newcomer silently displaced the incumbent and every server→extension message — prompts included — went to the loser of that race while diagnostics still reported the session healthy. Ownership is now decided at first-message identity, before any registration side effect; messages from a socket that does not own an id are dropped, contention is resolved by a bounded 5s liveness probe (a busy bridge is never sacrificed), the loser receives `register_rejected` and stops retrying, and resume is refused when a live bridge already serves that transcript. `/api/health` reports `bridgeContentionCount` and `contendedSessionIds` (#469).
- **The bridge TCP listener accepted any peer that could reach it and let it register an arbitrary session id** — harmless while it was loopback-only, exposed by the container's `0.0.0.0:9999` default. Remote TCP upgrades now require a single-use bridge-scoped ticket, checked before the socket exists; unix-socket connections stay uncredentialed (the kernel already enforces same-user) and loopback TCP keeps a bounded deprecation grace. That grace previously trusted `req.socket.remoteAddress` alone, so any locally-terminating relay (zrok, `ssh -L`, socat, an nginx or Docker userland proxy) let an internet peer present as `127.0.0.1` and open an uncredentialed bridge; it now also requires the absence of proxy-forwarding headers. Bridge tickets can no longer be minted by any trusted-network or cookie-session caller — only a paired-device bearer or a genuinely local caller.
- **Session move could be used to hijack another session's routing.** The commit frame carried both a session id and a token, and the handler honoured the wire id — so a mover could open a provisional registration for a throwaway id, commit naming a victim, and take over the victim's routing; a mismatch is now refused outright. A move also granted more than a plain registration did: it could take a session out of a live socket's hands, bypassing the contention and liveness checks. Both paths are closed, and remote-origin sessions are now genuinely attributed — the origin gate that guards local transcript reads and resume was implemented but never wired, so every session read back as local. Origin is derived at registration from transport, peer and credential, never from what the bridge claims about itself, and an unattributable remote peer is treated as remote rather than local. The same gate is applied to `/api/session-file` and to the browser-bus `resume_session` path, which previously relied only on the client hiding the Resume button.
- **Retained remote transcripts were an unbounded, symlink-following write.** Content driven by a possibly-remote bridge was appended without a cap (a disk-fill path reachable by a paired device) and written with `writeFileSync`, so a same-uid process could pre-plant `<sessionId>.jsonl` and redirect that content to an arbitrary file. Retention is now capped at 64 MB per session and the file is created exclusively; credential, lock and metadata files are likewise created exclusively at mode `0600` instead of following symlinks and inheriting the umask.
- **OAuth redirect-base handling leaked secrets and mis-set the session cookie.** A `redirectBaseUrl` carrying userinfo (`https://user:pw@host`) was accepted silently and travelled in the provider's `redirect_uri`, landing credentials in provider request logs and browser history — it is now warned about by name. The invalid-value warning logged the configured URL verbatim, so a value carrying both userinfo and a query printed the password and the query token; redaction now covers every warning path and preserves scheme, host, path and query keys so the warning is still actionable, and it can never reach the minted URI. A bare `?` or `#` passed validation while still corrupting the built redirect URI, and is now rejected. The session cookie's `Secure` flag derived from `request.protocol`, which is always `http` behind a reverse proxy — exactly the deployment `redirectBaseUrl` exists for — and now derives from the resolved redirect base. Fastify's `trustProxy` was deliberately not enabled: it would rewrite `request.ip` from `X-Forwarded-For`, which both the auth bypass-host check and the trusted-network guard read, letting anyone who can reach the port forge a trusted address and pass the gate on `PUT /api/config`. A test now fails if `trustProxy` is ever turned on.
- Worktree operations (`git worktree remove`, `prune`, branch deletion and porcelain reads) are executed in argv form instead of through a shell, so a branch or worktree name can no longer be interpreted as shell/`cmd.exe` syntax (#512).
- `/api/tunnel-status` is unauthenticated and was exposing `degraded.configuredName` — a reserved name the operator owns that is by definition not in the served URL, and therefore not already public. The ungated route redacts it and the dialog reads a gated `/api/tunnel-status-detail` instead.

### Fixed

- Live flow and subagent events never reached the dashboard, and every automation
  whose action is `flows.run` hung until the stale-run reaper wrote
  `run exceeded max age` — a failure that never happened. The bridge forwarded
  EventBus traffic by monkey-patching `pi.events.emit`, but pi gives every
  extension its OWN `events` facade over the shared bus, so the patch only ever
  observed the bridge's own emissions: pi-flows' `flow:complete` (and every
  `flow_*`/`subagent_*` channel) was silently dropped, and flow cards were being
  rebuilt from persisted transcript replay rather than live events. Forwarding is
  now one `pi.events.on` subscription per declared channel, which observes every
  emitter. A `flows.run` run now finalizes in seconds from the forwarded
  completion event; the reaper is a backstop again. Each finalize now logs the
  path it took (`completion-event` / `agent_end` / `session-death` / `reaper`) so
  a delivery outage can no longer masquerade as many independent timeouts.
- `/api/health` could report the wrong running pi version and raise a spurious
  "upgrade recommended" hint. Several workspaces declare a broad `>=0.80.10` pi
  range while the server pins an exact one, which under pnpm's hoisted linker
  resolved two copies — and the version probe read the hoisted one rather than
  the version actually in use. Resolution is now pinned to a single version via
  a workspace override; no declared floor changed.
- The session auto-namer no longer mistakes a header-deletion marker for a
  credential. pi 0.84.0 returns provider headers whose values may be `null` to
  suppress a header (used to stop a placeholder OpenAI key reaching Cloudflare
  AI Gateway); the namer counted those keys as usable credentials and issued a
  request with none, and now forwards the markers unchanged instead.
- Model-catalogue refreshes no longer report success when they failed. pi
  0.84.0 made `ModelRegistry.refresh()` asynchronous and result-bearing, so the
  dashboard was reading the catalogue *before* the refresh resolved and
  discarding per-provider errors in a bare `catch`. Failures are now surfaced
  with the provider named, a credentials reload refreshes only the providers it
  touched, and cancellation is distinguishable from success.
- OAuth token refreshes are now cancellable. pi 0.84.0 requires a concrete
  `AbortSignal` on the refresh callback; the dashboard passed none, so a
  provider that never answered would hang every request routed through that
  credential. Refreshes are now bounded, and a late answer after the deadline
  can no longer persist a credential the caller discarded.

- `pi install git:github.com/BlackBeltTechnology/pi-agent-dashboard` works again
  (issue #357). It was failing at two independent points. First, the Node engines cap
  refused Node 26: pi installs with engine-strict, so the install aborted with
  `EBADENGINE` before anything ran. The cap is raised one major, `>=22.19.0 <26`
  → `>=22.19.0 <27`, and Node 26 is now a CI-validated target — the new
  `_smoke.yml` Node 26 install legs deliberately run *without* the
  `--config.engine-strict=false` override the other legs carry, so the
  `EBADENGINE` regression is tested rather than assumed. Node 27+ stays refused
  until separately validated. Second, the git-clone path runs
  `npm install --omit=dev`, which drops `devDependencies`; the web client's
  `prepare` Vite build then died with `Cannot find module 'vite/package.json'`.
  Its direct build-time requirements — `vite`, `@vitejs/plugin-react`,
  `@tailwindcss/vite`, `tailwindcss`, and `tsx` — are now runtime
  `dependencies`, with `tsx` declared explicitly instead of resolving by accident
  through a hoist of the server's copy. A release gate plus repo-lints keep both
  fixes from silently regressing. The published npm install path was never
  affected (it ships a prebuilt client and runs no `prepare`).
  (change: `fix-pi-install-node26-and-omit-dev-build`)
- Phantom skills are gone from the Resources view. `UPSTREAM.md`,
  `dox-doctrine.md`, `AGENTS.md`, and `*.AGENTS.md` were being listed as skills
  the dashboard's own walk had invented; pi never loaded them. Files beneath
  `.worktrees/` and inside a built Electron bundle are likewise no longer
  reported.
- `resolveActivation()` is now bounded by a 5-second timeout and falls back to
  the filesystem walk when pi is unavailable, resolution throws, or the resolver
  returns an empty result the walk contradicts. The payload is flagged as a
  degraded fallback rather than presented as pi's answer.

- Origins and trusted networks written while the server is running now take
  effect immediately instead of at the next restart. The CORS decision and the
  network guard read the configuration at request time (mtime-gated, so an
  unchanged file is parsed once), which is what makes the gateway action's own
  claim true — previously a newly added origin stayed denied and the browser
  aborted every module script loaded from it.

- The runtime auth reload no longer drops top-level `trustedNetworks`. Any
  `PUT /api/config` carrying an `auth` block silently disabled them until the
  next restart; the reload now merges them exactly as boot does.

- **Pasted images are no longer silently dropped.** Large image attachments used to blow the event size ceiling and collapse the whole message to nothing. Inline images are now fitted to a bounded display copy, rendered in two phases (row first, image after), and clicking one opens the full-resolution original (#419)
- **Inline terminal cards keep their transcript after the shell exits.** A terminal whose shell ended before you closed the card used to freeze empty; the transcript is now preserved, closing is idempotent across two browsers, and a terminal you never typed into no longer leaves a blank tombstone card behind (#407)
- **A session no longer renders as a single row after reload.** The replay cursor is only persisted when it actually descends from a replay, gaps in the live stream stop the cache being reused, and cached entries are scoped to the server they came from and purged on reset. Already-affected browsers self-heal on upgrade without clearing site data (#445, #482)
- **Concurrent `ask_user` prompts both appear.** Two prompts sharing a title no longer drop the second one and hang the tool until its 5-minute timeout; concurrently pending prompts are grouped into one panel with independently answerable cards (#538)
- **Folder headers no longer show a worktree child's branch as the parent folder's branch**, and a browser connecting after the folder was cached now receives the authoritative folder branch instead of a stale one (#525)
- **The Default Model picker works with no live sessions.** It now reads the machine-wide model catalogue rather than a union over per-session model pushes, so a fresh dashboard can set the default at all; the last good catalogue is kept when a refresh fails (#518)
- **Back from an overlay returns to the folder you opened it from**, not the top-level card list. Adds an explicit `presentation: "page" | "dialog"` contract for plugin claims
- **Overlay stacking and clipping.** A named z-index layer scale plus portalling fixes the folder actions menu being drawn under neighbouring overlays, and the folder header card no longer clips the open menu to its own bounds (#515)
- **Flush dialogs scroll and their close button no longer collides** with the dialog's own header controls — five of six overlay surfaces previously clipped their content with no working scrollbar at all (#541)
- **Worktree pill no longer repeats the branch name.** It renders a bare `worktree` label, so a long branch can't wrap inside the pill and overlap the GIT label above it (#546)
- **Compaction markers fit the compact context bar.** They render as a muted collapse glyph with the detail in the tooltip instead of a text pill that squeezed the bar to a stub; the full view keeps the amber text pill
- **Thinking-level chip matches the model chip's font size** in the composer toolbar

- **A session that crashed while streaming can be reopened again.** A dashboard-spawned session whose process died (crash, OOM, kill) stayed stuck at "active" with no way back — sending dropped the prompt with "no bridge connection" and resume refused with "already active". Sending or resuming such a session now detects the dead process and reopens it.
- **Images attached to a queued follow-up prompt now reach the model.** A prompt sent mid-turn with an attachment silently lost its images between send and delivery: the chip rendered the text, the model never saw the picture. The follow-up queue now carries attachments, shows an image indicator on the queued chip, and every refusal (queue full, size ceiling) reports itself instead of failing quietly (#543).
- **A prompt no longer hangs at "sending" with the composer locked.** The bridge's inbound message pump could wedge on a model-catalogue refresh that never settled, stranding every later prompt; the pump is now serialized with a bounded queue and a timeout, control messages bypass the queue, and an unacknowledged prompt after 30s is marked failed with its text preserved instead of silently dropped. This also closes the `set_model` → `send_prompt` race (#412, #467).
- **"Needs you" survives a bridge reconnect.** A session blocked on `ask_user` lost that state on every re-register and rendered "Thinking…" forever while actually waiting on you; it could even be reaped as idle. Also fixes a restarted server rebinding the bridge gateway on the wrong port, which made sessions vanish after a restart (#423).
- **A `ctx.ui.notify` toast is no longer treated as an unanswered question.** Notifications travel on their own protocol message, so they stop producing a permanent "Needs you", a false unread dot and a sidebar reorder — and they are now retained per session (cap 50), survive a bridge reattach, and replay when you reopen the session (#429).
- **Tool-result error cards are readable in light mode and render their output properly.** Seven error surfaces shipped dark-tuned red literals that failed the 3:1 contrast floor on light themes; they now derive from severity tokens, with severity on the card chrome rather than a flat red wash over the body. A runtime error body renders as a real command block with an `exit <n>` badge and labelled stdout/stderr sections instead of raw markdown, bounded to the last 200 lines like the success path, with links using the theme-aware link colour (#465, #530).
- **Raising `spawnRegisterTimeoutMs` no longer breaks spawn auto-select.** The follow-up timeouts were hardcoded at 60s, so raising the register timeout guaranteed the correlation expired first: the spawn banner cleared but no card appeared until a refresh. Every downstream window is now derived from the timeout that actually armed the watchdog. Also fixes a dashboard-spawned session being filtered out of its own sidebar, and two concurrent spawns in the same directory clobbering each other (#522).
- **Shutting down or reaping a session actually kills its process.** Shutdown only reached headless-specific kill paths, so a tmux-spawned session was unregistered and removed from the dashboard while its `pi` process kept running; every spawn strategy is now terminated by the PID the server already stores, and the idle reaper uses the same path. Spawns that never register are reclaimed (#462).
- **Every ended session carries an end time.** `endedAt` is derived from evidence — last activity, then transcript mtime, then start time — instead of being left empty or stamped with the moment the server happened to reconstruct the session from disk (#463).
- **Custom providers keep the model metadata their endpoint advertises.** Discovery reduced `/v1/models` to bare ids and then re-guessed capabilities from API-type floors, so a 1M-context reasoning model behind a proxy showed as 200k with reasoning disabled. Advertised values are now preserved and merged as their own tier (native `models.json` > endpoint-advertised > API floor), keyed on the response shape so an OpenAI-shaped body from an `anthropic-messages` provider still maps (#537).
- **Clearing a session's display overrides takes effect immediately** in every open browser, and the "modified" pill turns off without a page reload (#554).
- **Backfilled history lands in the right place.** Scrolling into a history gap could loop on "out of range", double-shrink the gap, splice older events below the tail, or jump the scroll position; tool rows whose result was never loaded now show an explicit "result not loaded" state instead of spinning forever. Editing one Memory Limits field no longer pins a default you never chose (#535).
- **A standalone `pi-dashboard` start now gets the same 8GB heap ceiling** the bridge-launched server uses, instead of running at Node's ~4GB default where a large event store could hit a fatal out-of-memory crash with no restart.
- **A dashboard started with a temporary HOME can no longer shadow the real one.** An isolated/test/worktree server binding `127.0.0.1:8000` silently took over `localhost:8000` on macOS, making the live dashboard appear to lose all its sessions; such a server is now remapped to an ephemeral port with a warning, even when `--port 8000` was passed explicitly.
- **The dashboard extension loads under Bun-based hosts again.** A TypeScript cast defeated jiti's `import.meta` erasure, so the module was re-imported through a `data:` URL that Bun rejected with `NameTooLong` before the agent could start. A repo gate now fails the build if `import.meta` survives transpilation in any jiti-loaded first-party source, and `docs/faq.md` documents the `JITI_ESM_EVAL_TEMP_FILE=1` escape hatch (#408, #478).

- The project's `.pi/settings.json` pinned the `kb-extension` package to an absolute path from one machine, so on every other checkout the extension silently never loaded. Sources are now relative to the settings file, and a CI guard (`scripts/check-pi-settings-paths.mjs`) rejects absolute or `~`-rooted local sources while leaving `npm:`, `git:`, `https:` and `ssh:` specifiers alone (#371, #550).
- A `pi` session started inside a git worktree could leave a zombie server holding the shared pi-gateway port (observed: nearly six hours, dashboard port never bound). Server startup now runs under a deadline and tears its listeners down if a later step throws or hangs, auto-start is single-flighted per user and port with an advisory lock, and a worktree-resolved server refuses to auto-start on the shared default ports `8000`/`9999`, logging the refusal (#480).
- A keeper-backed session could permanently lose the `pi` process id it was tracking, degrading every later reattach to a positional match that could terminate the wrong `pi`. The keeper now writes a PID sidecar next to its socket (removed on shutdown) and the registry refills a missing id from it, only ever surfacing a pid that names a live process (#500).

- **The cost report no longer hijacks every chat.** The cost-estimator plugin claimed the whole content area unconditionally, replacing the chat view in every session on every desktop client with no header, tabs or way to dismiss it. The report is now reached only through its `cost` command, which renders the same view.
- **`convert-pdf` accepts an output path again** (#507): the documented `convert-pdf in.docx out.pdf` form never worked — both paths were read as inputs, so every PDF render failed with `File not found: <output>.pdf`. Output is now an explicit `-o/--output` flag, with the positional form still recognised where it cannot be confused with a batch conversion.
- **Documents with a copied template cover page open in Word again** (#506): the cover page carried relationship ids from the template that meant something different (or nothing) in the generated file, so Word and LibreOffice refused the file with "source file could not be loaded". Relationships are now remapped by target rather than by number — which also stops a "first page header" silently pointing at a footer — headers or footers the output cannot satisfy are dropped, and a file with a dangling reference is never written at all.
- **Disabling a global skill for one project now actually disables it.** The dashboard previously reported success while pi kept loading the resource, because the exclusion was written in a form that matched nothing for a resource resolved from `~/.pi/agent`. The correct form is now written for each origin, re-enabling removes the exclusion cleanly without touching entries you authored yourself, an untrusted folder returns a trust prompt instead of a false success, and an unparseable settings file fails loudly instead of being skipped. (#422)
- **`pi-forms-bpmn` downloads are ~660 KB instead of 164 MB**: a nested `node_modules` tree and a demo build were being packed into the published tarball.

- **Scheduled automations with long gaps no longer fire in a loop** — cron delays past the 32-bit `setTimeout` ceiling (~24.9 days, i.e. monthly/quarterly/yearly schedules) were clamped to ~1ms and fired immediately and repeatedly. Long waits are now split into bounded hops that recompute against the absolute target. (#552)
- **`npm:` packages installed into pi's managed directory** (`~/.pi/agent/npm/node_modules`) now resolve correctly — previously only the legacy global npm root was checked, leaving modern installs unresolvable.
- **Dragging a card on the OpenSpec board drops it where you aimed** — drop placement now uses one direction-independent midpoint rule, with a clearer drop indicator. (#438)
- **Text selection in the chat no longer runs backwards** when a tool card above the selection grows mid-drag; the drag-origin row is pinned for the duration of the selection. (#439)
- **Crash recovery reinstalls with the repository's own package manager** — the recovery server ran `npm install` on every monorepo, which corrupts a pnpm hoisted workspace and could leave `pi` unable to boot (sessions dying with `REGISTER_TIMEOUT`). It now detects pnpm and uses it.
- **Tunnel startup can no longer hang silently** — a failure during tunnel setup was swallowed and the operation never settled; errors are now reported. Unhandled promise rejections in the web client and the Electron main process are also logged instead of disappearing. (#432)
## [0.7.0] - 2026-07-24

### Added

- Custom-provider models now honor the native capability metadata authored in
  `~/.pi/agent/models.json` (the standard Pi nested `providers.<name>.models[]`
  format). Both registry paths — the bridge extension that feeds pi sessions +
  the web thinking-level selector, and the dashboard server behind
  `GET /api/models` + proxy routing — read the native file via one shared reader
  and merge it with live `/v1/models` discovery: native `contextWindow`,
  `maxTokens`, `reasoning`, `thinkingLevelMap`, `compat`, `input`, and `cost`
  win over the api-typed fallback floors; routing stays from discovery. A
  user-authored model absent from `/v1/models` (or when discovery is down) still
  surfaces. `GET /api/models` gains the raw `thinkingLevelMap` (additive) and
  never emits `compat` or credentials. The web selector gains an opt-in,
  runtime-gated `max` thinking level (shown only when the session's pi advertises
  `max` AND the model's `thinkingLevelMap.max` is declared).

- **Knowledge-base search can now filter, facet, and sort on frontmatter.** YAML frontmatter in indexed markdown is parsed into a searchable structure, so kb queries can constrain and group results by declared frontmatter fields (with type-aware eq/in/gte/lte filters and distinct-file facet counts) instead of full-text matching alone. (change: `add-kb-frontmatter-structural-indexing`)

- **Settings surface for pi-hermes-memory.** When the pi-hermes-memory extension is installed, a new dashboard settings section lets you view and edit its configuration through a grouped form — per-field defaults with reset, inline validation, and a raw-JSON view — instead of hand-editing the on-disk config file. Changes apply to new sessions. (change: `add-hermes-memory-settings-plugin`)

- **Collapsible sidebar tags with global tag delete.** The sidebar tag/phase area is now a single collapsible section (collapsed by default, remembered across reloads) with a count, active-filter indicator, and a `+N more` / `show less` expander once you have many tags. Each tag also gains a guarded delete that removes it from every session that carries it. (change: `sidebar-tag-collapse-and-delete`)

- **Turns and spend on goal surfaces.** The goal detail and board views now show the real turn count for completed or reloaded goals (falling back to the last persisted value when there's no live status), and display each goal's actual USD spend summed from its linked sessions. (change: `fix-goal-detail-turns-and-spend`)

- **OpenSpec CLI available inside sessions.** The `openspec` command is now shimmed onto the session PATH, so agent sessions can run it directly without a separate install. (change: `provision-openspec-cli-in-sessions`)

- **Reuse and lifecycle management for embedded sessions (off by default).** Ephemeral/embedded sessions can now be reused per visitor, idle-reaped, and bounded by per-visitor and global caps, with lifecycle counters exposed on `/api/health`. All behavior is inert unless explicitly enabled. (change: `add-embed-session-lifecycle`)

### Changed

- **Native `models.json` capability metadata now wins over a top-level duplicate.**
  Installs that previously set custom-model capabilities via a top-level
  `models.json` array/`{models:[]}` entry duplicating a discovered `provider/id`
  will now see the native nested `providers.<name>.models[]` entry take
  precedence on overlap (nested wins). `models.json` remains read-only; editing
  it needs a refresh trigger (server) or session restart (extension) to take
  effect — no live hot-reload. A custom `models.json` entry authored under a
  built-in provider name does NOT override the built-in model.

- Bumped pinned pi (`@earendil-works/pi-coding-agent`) 0.80.10 → 0.81.1 across the server dependency, Dockerfile global install, and `verify-release-deps` floor. Lifted `piCompatibility.recommended` 0.78.0 → 0.81.1 to track the upstream line (soft upgrade hint); `piCompatibility.minimum` stays 0.78.0 (broad support floor — no blocking error for 0.78.x–0.80.x). 0.81.0 added full provider extensions + Qwen Token Plan providers (auto-surface via the derived provider catalogue — no bridge change); 0.81.1 restored the default stream fallback for extensions on the pre-0.81 agent-core API. No breaking-change entries in the range.

- **Directory cards redesigned as folder-style cards.** Each directory card now reads as a folder that encloses its Create tray and session list under one continuous border, with a small folder-tab nub in place of the old 3D watermark and top-level (non-workspace) folders getting a subtle accent tint so their boundary stays legible across themes. The four folder facets render as single-concern slot pills in a responsive two-column grid. (change: `redesign-directory-card`, `folder-card-enclosure`, `folder-card-tab-nub`)

- **Slot-pill labels no longer truncate.** Slot pill labels (e.g. AUTOMATIONS, Knowledge base) now render as a capsule overhanging the top edge instead of an inline label, so long names display in full; create actions became compact icon-only "+" buttons. (change: `slot-pill`)

- **Folder card actions consolidated.** OpenSpec Archive/Specs actions moved into the slot pill as icon-only buttons, the redundant Terminals and Editor buttons were dropped (the pane is still reachable elsewhere) with Initialize and Directory Settings merged onto the git row, and the automation unit label was renamed from "flows" to "tasks" to avoid confusion with pi-flows. (change: `folder-card`, `compact-folder-header-actions`)

- **Knowledge-base row on session cards matches its neighbours.** The KNOWLEDGE BASE row on worktree session cards now uses the same flat, translucent panel style as the adjacent OpenSpec/Git/Process rows instead of standing out as a raised, opaque pill. (change: `align-session-card-kb-slot-surface`)

- **Continuous-scroll PDF viewer.** PDF previews now scroll continuously with a selectable text layer and Ctrl-F find, replacing the old paged single-canvas viewer with Prev/Next controls. (change: `pdf-preview-continuous-scroll`)

- **Faster initial page load.** The large Material Design icon set (~2.6 MB) was split out of the eager entry bundle into its own cacheable chunk, cutting the gzipped index chunk from ~1388 KB to ~580 KB. (change: `shrink-client-index-chunk`)

- **Faster bulk video transcription.** Multiple files now transcribe in parallel (up to 8 by default, configurable via `TRANSCRIBE_CONCURRENCY`), overlapping the per-file poll wait; set the concurrency to 1 to restore serial behavior. (change: `parallel-transcription-file-pool`)

### Fixed

- Subagent live timeline no longer freezes after ~3 steps. An oversized subagent
  event (its payload embeds the full running timeline) used to trip the per-event
  size ceiling and get dropped wholesale, so the client stopped updating the
  subagent detail. Such events are now reduced head+tail — keeping the opening
  steps, a "⋯ N steps hidden ⋯" marker, and the final steps/result — instead of
  being replaced by a truncation placeholder. Server-only (the marker is a plain
  text entry that renders on any client). Event-size accounting is now
  byte-accurate (UTF-8 width + JSON escape expansion, real base64-image size),
  which also fixes a latent image-bearing broadcast OOM where an oversized image
  message previously escaped the ceiling.

- **Bridge no longer permanently disconnects after an in-TUI resume/switch/fork.** Resuming, switching, or forking a session inside the TUI used to silently drop the dashboard connection for the rest of the session; the connection now survives session replacement. (change: `fix-bridge-resume-disconnect`)

- **Session tags survive a bridge reattach.** Tags applied to a session are no longer wiped when the bridge reattaches (for example after a reboot); they now carry over in memory and stay in the saved session metadata. (change: `fix-tags-lost-on-bridge-reattach`)

- **Cold-start recovery no longer offers to reopen sessions that are still alive.** Recovery now checks whether a session's process is actually running before offering to reopen it, preventing a double-spawn that broke message routing after a plain server restart. (change: `recovery`)

- **Running subagents show their live timeline.** A running subagent's card no longer displays "Subagent not found in this session." for the whole run — its timeline now hydrates from the durable message channel instead of only the lossy ephemeral event stream. (change: `subagents`)

- **Oversized images no longer break sessions on reload.** Large tool-result, pasted, or historical images are now automatically resized before each model call, rescuing already-saved sessions whose oversized images previously caused failures on reload. The on-disk transcript is left untouched. (change: `image-fit-tool-result-images`)

- **Local images now render in on-disk markdown previews.** Relative image references in previewed markdown files (file preview overlay, editor viewer, and markdown preview) now resolve to the actual local files, with a neutral placeholder shown if an image fails to load. (change: `fix-markdown-preview-relative-images`)

- **PDF previews no longer fail to load intermittently.** A load-order race that could throw while opening a PDF (viewer chunk evaluating before the pdfjs library was ready) is fixed by sequencing the loads. (change: `fix-pdf-viewer-load-order`)

- **Popovers stay within view.** Popovers are now positioned against their actual clipping container rather than the full viewport, so they no longer get cut off inside scrollable or clipped panes. (change: `fix-popover-container-clip`)

- **Directory Initialize no longer hangs.** The "Initialize" action's setup hook used to abort when `corepack` was unavailable under the bundled Node, leaving the prompt to re-fire indefinitely; it now falls through to the on-PATH package manager and completes. (change: `harden-worktree-init-corepack`)

- **Build & CI / internal.** Assorted developer-facing fixes: CPU-only Torch install for the document converter (avoids a ~3.4 GB CUDA download), a nightly Verdaccio full-fidelity build, removal of mechanical Vite build warnings, a flaky goal-supervisor test made deterministic, and refreshed knowledge-base index rows. (changes: `document-converter`, `add-nightly-verdaccio-build`, `fix-vite-build-warnings`, `goal-supervisor`, `kb`)

## [0.6.1] - 2026-07-20

Completes the partial `0.6.0` release. `0.6.0` published 31 of 32 npm packages but
could not publish `@blackbelt-technology/pi-dashboard-eng-disciplines` — its `0.6.0`
version string was burned by an earlier independent publish + unpublish — which
blocked the Electron installers and the GitHub Release. `0.6.1` re-cuts every
workspace at a fresh, unburned version so all packages ship consistently and the
installers + GitHub Release are produced. No functional changes beyond the
release-pipeline fixes below; see `[0.6.0]` for the full feature set.

### Fixed
- **Release pipeline hardening (publish.yml).** Pinned the publish job's npm to
  `11.12.1`: `npm@latest` now refuses the transitive `@electron/node-gyp` git
  dependency (`EALLOWGIT`, via `@electron/rebuild` ← `@electron-forge/core`),
  breaking `npm ci`; `npm@11.5.1` is too old and drops the `lightningcss-linux-x64-gnu`
  optional native dep (client vite build fails). `11.12.1` resolves both while keeping
  OIDC trusted publishing. Added a `repository` field to `pi-dashboard-bus-client`
  and `pi-dashboard-kb` so their OIDC provenance bundles validate (was `E422`).
  Wrapped the per-package publish loop in `set +e`/`set -e` so a single failure no
  longer aborts before the Trusted-Publisher gap report enumerates.
- **Windows introspection smoke.** Dropped an orphaned `defaultGetCmdline` probe
  left behind when `editor-pid-registry.ts` was removed (kept the still-valid
  `isVirtualMachine` + no-`wmic`-leak checks).

## [0.6.0] - 2026-07-20

### Added
- **Stable PROCESS subcard — one summary line, no grid reflow.** The session card's PROCESS subcard folds its two independently-fluctuating surfaces (in-flight `bash` `SessionActivityBar` + background-process `ProcessList` drawer) into ONE fixed-height collapsible summary line, so tool start/stop no longer reflows the card grid (neighbour cards stop jumping). Collapsed shows the newest running command, a stable-width counts pill (`[N running · ⚠M]`), and elapsed; or `⚠ M background process(es)`; or `⏵ idle`. Expanding reveals every abortable activity row (`⏹` → session abort) then the bg-process rows (`✕` → PGID kill); expand state persists per session via the existing `processDrawerCollapsed`. A new global `DisplayPrefs.reserveProcessLineAtIdle` (per-session-overridable, off for `simple`/`standard`, on for `everything`) decides whether the line stays reserved at idle (zero jump ever) or the subcard mounts on the first tool of a run (one jump, then stable). A shared `collapse-summary` helper (`splitOverflow` + `CollapseSummary`) removes the duplicated summary/overflow logic. Client-only + core; no bridge/server/wire change beyond the additive pref field. (change: `stable-process-line`)
- **Agent-facing role/model tools + server custom-provider registry.** Three decoupled tools registered via `pi.registerTool` in the dashboard bridge: `list_models` (read — assignable model catalogue from the in-process session registry, the exact ModelSelector source `cachedModelRegistry.getAvailable()`, roles-independent, each row a ready-to-assign `ref`; `annotated:true` surfaces uncredentialed models with an `excludedReason`), `list_roles` (read — `{roles(bound-only), presets, activePreset}`, no models slice, tolerant of a malformed role slice), and `update_roles` (write — discriminated `action` schema `set_role`/`remove_role`/`create_preset`/`load_preset`/`delete_preset`, every mutation gated behind an `ask_user` confirmation because it edits the global `~/.pi/agent/providers.json`). The role-name set became user-editable (`roleNames` + `removedRoles` markers; `set_role` on a new name implicitly creates it as an empty slot across every preset; `remove_role` purges it everywhere). All role reads/writes route through a single `lookupRole()` accessor. The dashboard SERVER's `InternalRegistry` custom-provider loop (previously a no-op) now discovers `/v1/models` for each `providers.json#providers` entry and registers them, so `GET /api/models` matches every pi session; the server provider write is now atomic (tmp+rename). NO `models.json` write, no migration. **BREAKING (dashboard-internal events, zero external emitters):** the five `flow:role-*` events were renamed `roles:*` with no alias, and the deprecated `flow:resolve-model` listener was deleted. `role:resolve-model` remains a one-release deprecated alias (delegates to the shared `lookupRole()`); it and `flow:resolve-model`'s replacement `model:resolve` are scheduled for removal at the next major. The dead `pi.modelRegistry` fallback in `getModelRegistry()` was removed (the property never existed on `ExtensionAPI` 0.80; `model:resolve` now sources the registry solely from the `ctx.modelRegistry`-captured ref). (change: `add-agent-role-model-tools`)
- **Per-agent USD cost in flow cards + detail.** The flows-plugin now surfaces the per-agent spend that pi-flows already emits on `flow:agent-complete` (`result.cost`). `FlowAgentState` gains an optional `cost?: number`; the `flow_agent_complete` reducer stores `result.cost` verbatim (undefined when a connected session predates cost surfacing). `FlowAgentCard`'s complete-state stats line appends a `$` segment between tokens and duration (`↑12k ↓3k · $0.0142 · 4.2s`), and `FlowAgentDetail`'s header shows the same value — both suppressed when cost is `0` or absent, with no dangling separator. A shared `formatCost` helper matches the pi-flows TUI precision (two decimals at ≥ $1, four decimals sub-dollar) so TUI and web read identically. No transport change: the bridge already forwards `result.cost`. (change: `surface-flow-agent-cost`)
- **Caught up with pi 0.71/0.72/0.73 UX features.** Four additions: (1) the Provider Authentication settings card detects catalogue OAuth rows with no matching server handler (e.g. an extension-registered provider) and renders their login button disabled with an explanatory tooltip instead of producing 400 errors, via a new `GET /api/provider-auth/handlers` endpoint; (2) per-model thinking levels — `ModelInfo` now carries `supportedThinkingLevels` derived from pi 0.72+'s per-model `thinkingLevelMap`, and `ThinkingLevelSelector` renders only the levels the active model supports (falls back to all six pre-0.72); (3) graceful stop-after-turn — a new "Stop after turn" button (next to Abort / Force Kill) lets the agent finish the current turn then shut the session down cleanly, via a new `stop_after_turn` browser→server→bridge message; (4) streaming bash output — large tool results now keep the LAST 200 lines with a `«N earlier lines hidden»` marker (was first 30), plus an on-demand "Show full output" affordance backed by `GET /api/sessions/:sessionId/tool-result/:toolCallId`. (change: `adopt-pi-071-072-073-features`)
- **pi-version skew advisory restored + per-session pi version.** Two complementary surfaces re-attach the dormant `pi-version-skew.ts` primitives. (1) Global advisory: `GET /api/health` gains a `compatibility` field (30s-cached `readCurrentPiVersion` + `computeCompatibility`, `null` when pi unresolvable), and Settings → General renders a non-blocking advisory — amber soft pill below `recommended`, red panel with a copy-paste `npm install -g @earendil-works/pi-coding-agent@<recommended>` disclosure below `minimum` (`computeCompatibility` now emits a populated `error` string naming both versions). (2) Per-session version: the bridge reports the pi version its session actually runs (read via `createRequire` from inside pi's own tree) through a new additive `pi_version_update` message pushed at register and on change via the existing 30s git/model poll tick; the server stores it as `DashboardSession.piVersion` and re-broadcasts, and the session header shows a `pi <version>` label. Out-of-band upgrades (`pi update --self`, `npm i -g`) reflect within ~30s without a restart. Folds in the one surviving idea from the retired `modernize-pi-version-handling`. (change: `restore-pi-version-skew-surface`)
- **Recommended extensions can declare + live-probe external requirements.** `RecommendedExtension` gains an optional `requires` (`piExtensions` / `binaries` / `services`), reusing the dashboard-plugin schema and probe (`runRequirementProbesFor`); `GET /api/packages/recommended` returns a structured `requirements` report + `missingRequirements`, and the Recommended Extensions card renders per-requirement satisfied (✓) / missing (⚠) badges. Populated for `pi-agent-browser` (`agent-browser` binary). Deliberately NOT declared for native npm deps (hermes→better-sqlite3) or unknown services to avoid always-red requirements. (change: `align-pi-080-and-publish-baseline-packages`)
- **Five extensions promoted to the recommended manifest.** `RECOMMENDED_EXTENSIONS` (`packages/shared/src/recommended-extensions.ts`) grows from 7 to 12 entries: `context-mode` (`strongly-suggested` — sandboxed code execution over large outputs + FTS5 knowledge base, `ctx_*` tools), plus `pi-hermes-memory`, `@ricoyudog/pi-goal-hermes`, `@blackbelt-technology/pi-model-proxy`, and `pi-simplify` (all `optional`). All are npm-sourced. The Recommended Extensions card renders the new rows via the existing server-side enrichment (no client change). (change: `align-pi-080-and-publish-baseline-packages`)
- **Baseline npm publishes at 0.5.4.** Four previously-unpublished public workspaces now exist on the `@blackbelt-technology` scope at `0.5.4` so the next coordinated `release-cut` bumps them in lockstep: `pi-image-fit-extension` (renamed from `pi-image-fit`), `pi-dashboard-kb`, `pi-dashboard-kb-extension`, `frontend-mockup-loop`. `packages/kb` gains a real tsc build (`tsconfig.json` → `dist/`, `build` + `prepublishOnly` scripts) so its `bin.kb` ships a runnable `dist/cli.js`; `publishConfig.access:"public"` added (was missing, the reason the first scoped publish never landed); `files` excludes `src/__tests__`. (change: `align-pi-080-and-publish-baseline-packages`)
- **Bundled Git & Bash on Windows (fresh-laptop support).** Windows installers now embed a pinned `desktop/dugite-native` build (git 2.53.0 + a POSIX shell) so the agent works on a clean Windows machine without Git for Windows installed. A new tri-state `windowsGitSource` config key (`"auto"` default / `"host"` / `"bundled"`) selects the source: `auto` prefers host git+bash when both are on PATH, else falls back to the bundle atomically. The bundled tree is downloaded + SHA-256-verified at build time (`download-git-windows.mjs`, GO/NO-GO in `bundle-server.mjs`), PATH-augmented for every spawned session and terminal PTY (`ensureBundledGitOnPath`, hooked into `ToolResolver.buildSpawnEnv` + terminal-manager), surfaced in Settings (Windows-only "Git & Bash source" selector + live readout), Diagnostics (`git source` / `bash source` rows + Switch-to-host/bundled buttons), `/api/health` (`gitSource` block), and the Electron About dialog (GPLv2 license link). No-op on macOS/Linux (both ship git + `/bin/sh`); installers there are unchanged. dugite-native ships `usr/bin/sh.exe` (GNU bash) rather than `bash.exe`, which matches pi's `pi.exec("sh")` bang-command path; git libdir is arch-specific (`mingw64` on x64, `clangarm64` on arm64). R1 risk verified on real `windows-latest` + `windows-11-arm` CI runners. (change: `embed-git-bash-on-windows`)
- **Mid-stream message badges.** When a user message arrives while the agent is streaming (pi 0.77+ `InputEvent.streamingBehavior`), the transcript now stamps an inline badge on the user bubble: "steered" (interrupted the current turn) or "queued" (delivered after the current turn). Idle inputs and non-interactive sources (`rpc` / `extension`) show no badge. The reducer correlates the interactive `input` event with the next user `message_start` to attach the delivery mode. (change: `surface-input-streaming-behavior`)
- **Linkified tool output.** Bash, generic-tool, and other plain-text tool result blocks now detect URLs and file references (`path:line[:col]` and bare paths with recognised code/document extensions). URLs open in a new tab with `target="_blank" rel="noopener noreferrer"`. File references open in the detected editor on localhost (reuses existing `/api/open-editor` plumbing) or in a read-only in-dashboard preview overlay on remote / mobile / no-editor-detected. Conservative tier-1 detection avoids false positives on prose like `version 1.0.0` / `and/or` / `math.PI`. Selection and copy are preserved verbatim across link boundaries. Tokenisation is memoised per result string with a 5000-link overflow cap. (change: `linkify-tool-output`)
- **Adopt `providers.json#roles` ownership from pi-flows.** The dashboard extension now owns the `roles`, `rolePresets`, and `activePreset` sections of `~/.pi/agent/providers.json` and registers the `flow:role-set` / `flow:role-get-all` / `flow:role-preset-*` event handlers that back Settings → Roles. The `model:resolve` event listener (formalized here) handles `@role`, `provider/model[:thinking]`, and bare `model-id` refs with a cooperative early-return idiom shared across the pi extension ecosystem. The legacy `flow:resolve-model` listener remains as a deprecated one-release alias. Requires pi-flows ≥ the version shipping companion change `consume-model-resolve-event` for full standalone behavior; until then both packages register the same listeners safely (atomic tmp+rename writes, last writer wins). (change: `adopt-model-resolve-handler-and-roles-ownership`)
- **Release-time test + smoke gate.** `publish.yml` gains a `release-gate` aggregate (`ci-checks` + `smoke` fanned out in parallel after `resolve`) that MUST pass before `tag-and-push` writes a commit/tag and before `publish` uploads to npm. On `workflow_dispatch` a failing gate aborts cleanly — no commit, no tag, no artifact. The smoke matrix moved out of `ci.yml` (no longer runs on PRs) into the reusable `_smoke.yml`, with a new `ci-smoke.yml` workflow_dispatch entry for on-demand per-branch validation. Repo-lint `publish-workflow-contract.test.ts` extended with 5-clause gate contract. (change: `gate-publish-on-smoke-and-tests`)
- **Internal editor workspace with a tri-state Chat / Split / Editor layout.** The dashboard gained a built-in read-only Monaco editor pane and a chat+editor split view with dual-mode search, replacing the old external code-server integration. A single split-layout selector with always-visible seams and captions controls the panes, the Files rail defaults to collapsed, and rows expose a copy-path popup. File opens are non-disruptive (sticky mode, silent background agent opens), the `/view` command routes into the editor pane with rich viewers, system-open, and a four-mode diff, and a model-driven canvas preview surface plus a typed WebSocket bus client (LLM scripting layer) round out the workspace.
- **Terminals hosted as editor-pane tabs, plus an inline interactive terminal card.** Terminals now live as tabs in the editor pane, an interactive terminal card can be embedded directly in the chat stream, and the editor keeper sidecar keeps editor state alive across a dashboard restart.
- **Office and document file previews.** On-demand PPTX slide-deck previews, inline DOCX / XLSX / CSV rendering, EML (email) previews, and YAML frontmatter rendered as a Properties panel. Agent-captured screenshots are inlined at capture time and served from an artifact-root anchor.
- **Pinned directory home page.** A per-directory home page (`/folder/:encodedCwd`) is reachable from workspace folders and by clicking a directory header, giving each project a landing surface. Workspaces and intra-workspace folders can be drag-reordered.
- **Directory-based markdown knowledge base (KB).** A new FTS5 + graph knowledge base with per-folder KB slots, settings, and server-owned reindex. Indexing is non-blocking with an observable spinner and surfaced errors, is atomic (no leftover "husk" on failure), pre-warms during worktree init, and the Index-now button shows optimistic pending state.
- **User-owned session tags.** Sessions can be tagged with colorized chips and filtered from the sidebar.
- **Automatic session topic naming.** New sessions are named automatically from their topic.
- **Uncommitted-file indicator with commit-from-card.** Session cards surface uncommitted files and let you commit directly from the card.
- **Redesigned composer and unified dialogs.** The prompt input is unified into a single card with a morphing action button. `ask_user` gained multiline input and image-paste for `method:"input"`, redesigned question cards, and a batch wizard, all built on a shared Dialog/Confirm primitive set.
- **Universal tool-call grouping in the transcript.** Tool calls are grouped across narration, heterogeneous bursts collapse into a single group, reasoning folds per turn and auto-collapses after a live hold, and `ctx_*` MCP tool calls render through a dedicated renderer with an args-derived chip and running preview.
- **Virtualized transcript with faithful copy and selection.** The chat transcript is virtualized via TanStack Virtual for lower render CPU, while copy fidelity is preserved through container-level copy interception, and text selection survives message churn and the streaming tail.
- **Per-turn change summary table and richer diff surfaces.** A deterministic per-turn change table integrates the Changed Files list with mime icons and auto-fold past a file-count threshold. Diffs merge changed files into the workspace tree with a Preview mode, surface tool-created files, and can render out-of-cwd session diffs directly from the payload.
- **Goals.** Folder-scoped goal records with board and detail pages, session linking, richer goal authoring/control, a shared modal create dialog, a progress-gated supervisor that auto-respawns the goal driver, and durable persistence of live goal status/progress.
- **Automation and flows.** A redesigned automation editor and board with a two-level trigger taxonomy and full edit/delete/update path, plugin-registered actions with a grouped picker, schedule-triggered background runs, flow inputs with file-trigger support, and run finalization on session death. The flows plugin renders a structure-aware graph with fit-to-window summaries and replays persisted flow runs on cold load.
- **OpenSpec kanban board.** A full-page kanban board replaces the inline accordion, with session-card-style status stripes, auto-scroll, drag feedback, and a desktop artifact dialog.
- **Remote access: tunnel providers, device pairing, and zrok v2.** A tunnel-provider abstraction with a Gateway UI (ngrok / tailscale / zerotier), zrok v2 support (dual binary, named shares, api-v2, headless enroll), a single-QR network selector for "Connect a device", camera-scannable HTTPS pairing QR with a browser `/pair` view, an operator-side pairing view with typed-approve, and optional public-key device pairing with bearer auth. The bind host is configurable (`--host` / `PI_DASHBOARD_HOST`, loopback by default) and LAN remote-connect is unblocked on both Electron and web.
- **First-class "needs you" attention routing.** Sessions that need operator input are elevated into a dedicated attention state for faster routing.
- **Model selector, custom roles, and agent model introspection.** The model selector gained capability icons, favorites, persistent filters, and a user-initiated refresh; custom roles can be added/removed from the dashboard UI; custom-provider keys register natively with fixed save/auth; and in-session agents can read an ungated `GET /api/models`. The catalogue is filtered by pi's `enabledModels` setting.
- **Settings reorganized into left-nav pages.** Settings moved to left-nav pages with a unified Save contract and a dirty-gated save bar, added a directory settings page with a folder tree and resizable picker (mobile master/detail), per-type resource card pages, and a per-folder/global pi-resource enable/disable toggle.
- **Worktree spawning.** Project-declared `worktree-init` hooks (including non-git dirs), spawning a worktree from a pull request, per-change spawn buttons, opt-in trusted auto-init on spawn, session-scoped init trust, and friendlier cwd-keyed init feedback with boot rehydration.
- **Full UI internationalization with a Hungarian locale.** All UI text is now i18n-covered, shipping an initial Hungarian translation.
- **Dashboard slash commands and session-context injection.** New `/dashboard:*` slash commands with executable-mode templates, and injection of dashboard session context into the agent.
- **Adopted pi 0.74–0.80 features.** Picked up the accrued pi 0.74–0.80 bridge, spawn, and UI surface.
- **Expanded bundled skills and extensions.** New/ported packages include the document-converter (TS facade + Dockerized Python engine), video-transcription, nano-banana image generation and video-production skills, the frontend-mockup-loop with selectable design systems, the eng-disciplines and authoring-toolkit skill packages, a Biome-based code-quality skill, a modular self-updating doctor skill, session-knowledge distillation, and React/TS/Node/Tailwind plus Audit/DocScribe apply-loop subagents. The Recommended Extensions cards now derive and render each package's skills.
- **Optimistic prompt progress.** Prompts show idle-scoped optimistic progress states immediately on submit.
- **What's-New surfaced for any installed package.** The What's-New view now covers any installed package, not just the dashboard.

### Changed
- **`kb_search` tool output is now condensed text by default (was pretty JSON).** Each hit renders as `<rank>  <path>  ::  <headingPath>` with an optional `(+N dup)` marker, an optional `⤷ <parentHeading>` continuation, and a one-line snippet — positional, no repeated field-name keys, `rank` (1-based ordinal) in place of the raw negative BM25 `score`. Opt back into machine-readable output with the new `format:"json"` parameter (compact JSON that retains `score` and adds `rank`); any unknown/malformed `format` value falls back to condensed and never errors. Empty/whitespace queries return an explicit `(no query)` / `[]` marker. No consumer parses the tool's text output (verified), so the default flip is non-breaking at runtime. **BREAKING (public type):** `KbHit.parent` in `@blackbelt-technology/pi-dashboard-kb` narrows from `KbHit | null` to `{ headingPath: string } | null` — the attached parent now carries `headingPath` only (dropped `root`/`path`/`docType`/`chunkId`/`score`/`snippet`, all same-file duplicates or constants) and is non-recursive (`hit.parent.parent` is now a type error). `parent.headingPath` is display/context only, not a refetch key. (change: `slim-kb-search-output`)
- **pi bumped to `0.80.10` (latest) across all install targets.** (1) **npm/electron**: `packages/server/package.json` dep `@earendil-works/pi-coding-agent` `^0.80.6` → `^0.80.10`; lockfile refreshed + `npm dedupe` so `pi-coding-agent`/`pi-agent-core`/`pi-ai`/`pi-tui` all resolve to `0.80.10` (top-level hoisted `pi-tui` deduped from a stale `0.80.6`). Electron bundle materializes pi from the same server dep. (2) **docker**: `docker/Dockerfile` global pin `@earendil-works/pi-coding-agent@0.80.6` → `@0.80.10`. Verified no source migration needed: the 0.80.8 SDK breaking changes (`AuthStorage`/`ModelRegistry` → `ModelRuntime`, async `ModelRegistry.refresh()`) touch pi's SDK classes the dashboard never imports — the model-proxy defines its own `InternalAuthStorage`/`InternalRegistry` and only consumes pi-ai `streamSimple` + the path-resolved `dist/oauth.js` subpath (both still present at 0.80.10, runtime-probed). Non-server peer deps stay `*`; `piCompatibility` floor untouched. NOTE: this bump does NOT adopt the pi 0.74→0.80.10 feature surface accrued since the last real adaptation (`adopt-pi-071-072-073-features`) — see gap analysis; candidate adoptions (`agent_settled`, `session_info_changed`, RPC `get_entries`/`get_tree`, `--name` at spawn, compaction `reason`/`willRetry`, `streamingBehavior`) are deferred to their own changes. (change: `align-pi-080.10`)
- **pi bumped to `0.80.6` across all three install targets.** (1) **npm/electron**: `packages/server/package.json` dep `@earendil-works/pi-coding-agent` `^0.80.2` → `^0.80.6`; lockfile refreshed so `pi-coding-agent`/`pi-agent-core`/`pi-ai`/`pi-tui` all resolve to `0.80.6` (top-level hoisted `pi-tui` deduped from the stale `0.80.2`). The electron bundle materializes pi from this same server dep via `npm install --omit=dev`, so no separate pin. (2) **docker**: `docker/Dockerfile` global install switched scope and pinned — `@mariozechner/pi-coding-agent` (frozen old scope, unpinned `@latest`, never published `0.80.6`) → `@earendil-works/pi-coding-agent@0.80.6`; `pi` bin unchanged so the `pi --version` probe still passes. Non-server peer deps stay `*`; `piCompatibility` untouched. (change: `align-pi-080.6`)
- **Bridge subscribes to pi 0.71+ `thinking_level_select`** so the dashboard reflects thinking-level changes immediately rather than waiting for the next model change (the level-only change previously piggybacked on `model_select`). (change: `adopt-pi-071-072-073-features`)
- **pi dependency bumped to `^0.80.2`** (was `^0.78.0`) in `packages/server/package.json` + bundled copy + lockfile. Picks up the pi 0.79.x/0.80.x line; the 0.80.0 pi-ai root→`/compat` entrypoint move is runtime-aliased by pi's extension loader and the dashboard's only pi-ai use is a dynamic `any`-typed import, so no source migration was required. Does NOT touch `piCompatibility` (the floor series owns that). (change: `align-pi-080-and-publish-baseline-packages`)
- **pi-hermes-memory is now the default memory backend.** `pi-flows` manifest `source` switched from the license-blocked git URL to `npm:@blackbelt-technology/pi-flows` (still absent from `BUNDLED_EXTENSION_IDS` until upstream declares a license; git-installed pi-flows still satisfies the entry via `sourcesMatch` git↔npm). **Migration**: image-fit's recommended id is now `@blackbelt-technology/pi-image-fit-extension`; existing installs of the old `@blackbelt-technology/pi-image-fit` are not auto-migrated by `sourcesMatch` (npm renames are not spanned) — swap the `packages[]` entry in `~/.pi/agent/settings.json` or reinstall via the Recommended Extensions card. (change: `align-pi-080-and-publish-baseline-packages`)
- **Windows: restored Setup.exe installer; dropped portable.exe.** Windows ships a per-user NSIS `Setup.exe` (`PI-Dashboard-Setup-<version>-<arch>.exe`, x64 + arm64) built on the CI `windows-latest` legs via `electron-builder --win nsis`. The wizard lets the user choose the install directory (default `%LOCALAPPDATA%\Programs\PI Dashboard\`), creates a Start Menu shortcut, registers an Add/Remove Programs entry under HKCU, and installs an uninstaller that removes the app but preserves `~/.pi/` and `~/.pi-dashboard/`. The installer is per-user only (no admin, no per-machine mode). The broken 7-Zip SFX `portable.exe` target is removed — use Setup.exe (installer) or the `.zip` (extract-and-run). The `.zip` artifacts are unchanged. (change: `restore-windows-nsis-installer`)
- **Pi compatibility floor lifted to 0.78.0 (recommended 0.78.0).** Supersedes the unshipped `bump-pi-compat-to-0-76` proposal. Tracks the latest upstream `pi-coding-agent` release; no Node engines change (floor stays `>=22.19.0`). Inherits SIGTERM/SIGHUP `session_shutdown` cleanup and bounded RPC stdin behavior from pi 0.77. Server `package.json::piCompatibility` and the `@earendil-works/pi-coding-agent` dependency both bumped from `^0.75.x` → `^0.78.0`. `bundled-node-meets-pi-floor.test.ts` lookup table extended with `0.76.0`, `0.77.0`, `0.78.0` rows (all → Node 22.19). Three Electron Docker tests (`test-electron-install.sh`, `test-deb-install.sh`, `test-desktop-launch.sh` + inner scripts) rewritten for the bundle-only flow — pre-R3 managed-dir extract, offline-cacache install, and wizard runtime-install stages removed; each now includes a pi-version-meets-`piCompatibility.minimum` check that fails fast on floor drift. (change: `bump-pi-compat-to-0-78`)
- **Pi compatibility floor lifted to 0.75.0 (recommended 0.75.5).** Users on pi 0.74.x now see the red "below minimum" bootstrap banner with an upgrade hint at 0.75.5. The dashboard's declared Node engines floor rose to `>=22.19.0` (root + server) to mirror pi 0.75.0's own breaking-change Node bump. `node-guard.ts::isAffectedNode` now refuses to start on Node `v22.18.x` (previously accepted). Bundled-extension peer-deps (`pi-anthropic-messages`, `pi-flows`) bumped to `>=0.75.0` / `^0.75.0` in lockstep — they replace the deleted `offline-packages.json` as the dashboard's pin surface. A new repo-lint `bundled-node-meets-pi-floor.test.ts` asserts the bundled Node version (`BUNDLED_NODE_VERSION` in `_node-version.sh`) meets the Node floor required by `piCompatibility.minimum`. (change: `bump-pi-compat-to-0-75`)
- **RPC keeper sidecar is now the default and only spawn path for headless RPC sessions.** Slash commands (`/ctx-stats`, `/curator`, `/agents`, `/flows:*`) now work in every dashboard-spawned headless session without configuration — typing them in the chat input dispatches through the per-session keeper UDS / named pipe and the command output renders inline. The legacy `tail -f /dev/null | pi` shell wrapper (Unix) and direct-stdin pipe (Windows) headless spawn paths are removed; the keeper is now the uniform mechanism across both platforms, bringing the "pi survives dashboard server restart" durability invariant to Windows for free. The `useRpcKeeper` config field is removed and silently ignored if present in `~/.pi/dashboard/config.json`. **BREAKING (config only)**: users who explicitly set `useRpcKeeper: false` to opt out of the keeper now get the keeper anyway — there is no opt-out flag, since the legacy spawn paths no longer exist. (change: `enable-rpc-keeper-by-default`)
- **Default runtime bumped to Node 24 (22 floor retained).** New installs default to Node 24 while the supported floor stays at Node 22.
- **Panel and card visual system.** A neutral panel bevel/elevation system with heavier session titles, a horizontal sweep gradient for card state, zebra-striped framed GFM tables, theme-accent-tinted default Mermaid nodes, and message severity colors unified behind `--severity-*` tokens.
- **Windows process enumeration switched from `wmic` to PowerShell `Get-CimInstance`.**
- **Server hydration and OpenSpec polling offloaded to worker threads.** Session-event hydration and OpenSpec status derivation run on worker-thread pools, the OpenSpec poll is scoped to active cwds with serialize-once broadcast, artifact status is derived locally to kill the per-change CLI spawn storm, and session-replay traffic is reduced via a persisted replay cursor with lazy-expanded heavy tool output.

### Removed
- **Dashboard OAuth handlers for `google-gemini-cli` and `google-antigravity`** — pi 0.71 removed both as built-in providers, so their hand-written server handlers (and the Google PKCE/project-discovery helpers they used) are deleted. The handler registry now exposes only `anthropic`, `openai-codex`, and `github-copilot`. (change: `adopt-pi-071-072-073-features`)
- **External code-server editor integration removed** in favor of the internal Monaco editor pane.
- **First-run wizard removed; the app auto-launches** on first run instead.
- **Per-folder "View README.md" button removed** along with its supporting chain.

### Fixed
- **Model proxy `/v1/models` no longer advertises OAuth-unreachable models.** When a provider's only credential is an OAuth token (Claude Pro/Max, Codex), the upstream endpoint accepts just the current allowlist — yet the proxy still listed legacy dated snapshots (`claude-3-5-haiku-20241022`, `claude-3-5-sonnet-20241022`, the `claude-3.x` family, …), so callers that auto-picked them hit a confusing upstream `404 not_found_error` mid-stream. `InternalRegistry.getAvailable()`/`find()` now filter by credential kind × model id (`canRouteModel`): an `api_key` routes every model; an `oauth` credential routes a model only when it is not flagged in the hand-maintained `packages/server/src/model-proxy/oauth-compat.ts` override table (`oauthCompatible !== false`). Legacy ids over OAuth are now omitted from the `/v1/models` list; a completion request that names one fails fast with a clean proxy `404` (registry `find()` miss) instead of a confusing upstream error mid-stream. Custom models (`~/.pi/agent/models.json`) may set `"oauthCompatible": false` to opt out. A new JWT-gated `GET /api/model-proxy/diagnostics` returns every model with its `excludedReason` (`null` / `"no-credential"` / `"oauth-incompatible"`). Fully additive: no client/protocol/config changes, no migration. (change: `filter-oauth-incompatible-models`)
- **Assistant message text now honors pi 0.71+ extension `message_end` content replacement** (e.g. footers, redactions). Previously the live render kept delta-derived text while `/reload` showed the replacement, producing a visible drift; the reducer's `message_end` arm now derives the effective text uniformly (new `deriveEffectiveAssistantText` helper) across the already-flushed, streaming-row, and replay branches. (change: `adopt-pi-071-072-073-features`)
- **Node-version predicates unified in one place; the Electron doctor now agrees with the server about which system Node is usable.** The nodejs/node#58515 affected range and the `engines.node` cap were encoded in three drifting copies; the Electron `dependency-detector.ts` copy still used the old `v22.x < 18` cutoff, so the doctor reported a system Node v22.18 (and v21.x, and v26+) as usable even though the server refuses to start on them. The two predicates now live once in `packages/shared/src/node-version.ts` (`isAffectedNode`, `isOutOfEnginesRange`, plus the combined `isUsableNodeVersion`); `node-guard.ts` re-exports them and the doctor's `detectSystemNode` / on-disk scan gate on the shared `isUsableNodeVersion`. Net: the doctor reports a system Node usable iff the server accepts it — Node 22.19+, 24, and 25 are usable; 22.0–22.18, 24.1–24.2, 21.x, and 26+ are not. (change: `unify-node-version-gate`)
- **`npm install -g @blackbelt-technology/pi-agent-dashboard` no longer fails postinstall with `Cannot find module .../packages/server/scripts/fix-pty-permissions.cjs`.** The root `postinstall` hook now invokes the root-level `scripts/fix-pty-permissions.cjs` (the inline-twin sister of the server copy that already existed and is unit-equivalent) instead of reaching into the `packages/server/` workspace tree, and `package.json#files` now ships that root script. Some npm releases (observed on Node 26 / npm 11.17) appear to omit nested `packages/<workspace>/scripts/` directories when installing a workspace-root package globally, leaving the postinstall pointing at a missing path. Root `scripts/maybe-patch-package.cjs` already used this pattern successfully, so the fix is to mirror it. (issue: #97)
- **File references are openable everywhere they appear, and absolute references resolve to themselves.** The tool-output tokenizer now recognises absolute POSIX paths (`/Users/me/app.ts`), `file://`/`file:///` URIs (percent-decoded to a native path), and Windows drive paths (`C:\src\app.ts`) as first-class file links with their root preserved — previously the leading `/` or `file://` scheme was stripped and the path was wrongly re-rooted under the session cwd. Read/Edit/Write tool headers (`OpenFileButton`) now fall back to the in-dashboard preview overlay when no editor is detected instead of rendering nothing. Assistant prose and inline-`code` spans are now linkified (fenced code blocks are not). The preview overlay now syntax-highlights code files (matching the Read renderer) with the line-number gutter and scroll-to-line preserved. Absolute paths still pass the `/api/file` known-session-cwd containment check — an absolute path outside every session cwd is rejected. (change: `unify-file-link-openability`)
- **Sessions stuck after Stop/Shutdown now reliably terminate.** `headlessPidRegistry.killBySessionId` escalates pi from SIGTERM to SIGKILL within a 2-second grace window via the shared `killProcess` ladder (uniform with `handleForceKill`); the RPC keeper sidecar additionally SIGKILLs its `piChild` on its own `shutdown()` (defence-in-depth) so a hung pi cannot be orphaned by the keeper's exit. The legacy non-keeper branch and `cleanupOrphans` startup hygiene use the same ladder. Previously a hung pi (CPU loop, non-cancellable native call) could survive the entire kill ladder and only a dashboard server restart cleared it. (change: `fix-keeper-kill-escalation`)
- **OpenSpec task counter and stepper actions refresh within ≤ 1 s of editing `tasks.md`** (was up to ~30 s + jitter). Server now attaches a per-cwd `fs.watch` on `<cwd>/openspec/changes/` (recursive) for every known directory. Watcher fires on `tasks.md`, `proposal.md`, `design.md`, or `specs/**/*.md` events with a 300 ms debounce, then runs the existing mtime-gated poll — no bypass of dedup, concurrency cap, or broadcast suppression. Periodic 30 s poll remains as fallback for missed events (network FS, EMFILE, etc). No new config knobs. (change: `fix-openspec-taskcheck-delay`)
- **Extension slash commands (`/ctx-stats`, `/ctx-doctor`) now render their output in dashboard-spawned RPC sessions.** Previously these only showed a green "completed" pill — context-mode and similar extensions branch on `ctx.hasUI` to decide whether to call `ctx.ui.notify` or return data, and `pi --mode rpc` initialized `ctx.hasUI = false`, so the return-data branch was taken and the output was silently dropped. The bridge already proxies `ctx.ui.notify` through PromptBus to the dashboard; this change adds `ctx.hasUI = true` immediately after the proxy block in `session_start`. **Behavior change for `pi-web-access` users**: web searches in dashboard RPC sessions now default to the `"summary-review"` curator workflow (curator browser window opens). Pin `"workflow": "none"` in pi-web-access config to restore prior behavior. (change: `fix-bridge-hasui-for-headless-rpc`)
- **Electron attach-mode ownership hardened.** Tray handling, zombie/orphan cleanup, version-skew detection, and orphan labeling are corrected so an attached Electron instance no longer leaks state or mislabels processes.
- **Doctor diagnostics corrected.** The API-key check now recognizes OAuth credentials in `auth.json`, pi/openspec split into separate "(library)" and "(CLI on PATH)" rows, the stale Managed-install check was retired into the legacy advisory, and the Server launch probe uses a `file://` URL to avoid a Windows `ERR_UNSUPPORTED_ESM_URL_SCHEME`.
- **Session diff robustness.** Diffs open on absolute paths with a non-git fallback and first-class preview, git enrichment runs off the event loop, and the aggregate diff tab renders non-empty by preferring a renderable change.
- **Unified error/retry lifecycle.** The error, retry, and recovery surfaces collapse into a single composed card with observe-based retry and durable, clear-only dismiss that consumes a liveness sentinel to stop.
- **Model proxy resolution.** First-slash model-id parsing with preferred models and aliases, dead `-latest` aliases pruned (`claude-3-5-haiku-latest` kept OAuth-denied), and custom-provider auth pre-registered before discovery.
- **Empty-actionable (thinking-only) turns guarded** so a silent Gemini turn no longer breaks the transcript, and stuck/superseded tool cards self-heal on dropped terminal events.
- **Additional fixes.** Stacked-Escape now peels only the topmost layer; TUI confirm context is preserved; the proposal dialog uses a standard close control; popovers flip to stay within the viewport (including the ChatViewMenu in slim panels); the composer toolbar is container-queried to stop split-pane overflow; button pointer cursors are restored app-wide under Tailwind v4; Mermaid render flicker during streaming is fixed; recovery-offer cards render with defined theme tokens; back-navigation uses a data-driven, depth-aware back-target table with raw `pushState`/`replaceState` tracking; the git poll loop is deduped into a shared tick; the live-server proxy self-registers `@fastify/reply-from`; an undefined `toolName` no longer black-screens the reducer; hidden sessions are excluded from the "Clean up broken" count; the EML sanitizer is lazy-loaded so a broken jsdom can't block boot; and overflow menus render in a body portal to escape card clipping.

### Build
- Electron: rebundle dashboard server when sources change; fail loudly when client materialization is missing (fix-stale-bundled-server-cache).
- Electron darwin: self-heal `macos-alias` native module; fail loudly with actionable message when Xcode CLT is missing (`fix-darwin-dmg-maker-macos-alias`). A `packages/electron` `postinstall` hook (`scripts/ensure-macos-alias.mjs`) auto-rebuilds `build/Release/volume.node` when absent (non-fatal, darwin-only); `build-installer.sh` gates `electron-forge make` on the same module and exits non-zero with an `xcode-select --install` hint when the rebuild fails; a darwin-only Doctor row (`macos-alias native module`) surfaces the state.
- **Docker packaging and a disposable test harness.** Docker packaging with an Electron remote mode plus a disposable, isolated Docker test harness, with parallel E2E runs isolated by managed ports and a per-worktree image.
- **Playwright browser-E2E suite** against the Docker test harness, including a faux-backed model round-trip scenario and a CodeRabbit review gate with E2E spawn scenarios.
- **In-CI macOS Electron launch smoke** validates the built Electron app on macOS.
- **Content-freshness gate for the bundled server** rebuilds the bundled dashboard server when sources change and fails loudly on a stale cache.
- **Release/publish hardening.** The pi floor in the `verify-release-deps` gate tracks 0.80.10, and five plugin packages were added to the `publish.yml` allowlist with a contract test.

## [0.5.4] - 2026-05-26

### Added
- **Dynamic PWA manifest naming.** `/manifest.json` now varies by origin. Default label derives from `Host` header → `os.hostname()` → `"Pi-Dash"` fallback, formatted as `Pi-Dash · <source>`. Optional `dashboardName` config field + Settings → General → "PWA Display Name" input for user override. Distinguishes home-screen icons across multi-machine / tunnel installs. iOS Safari requires uninstall + re-add to pick up new name; Chrome/Edge/Android refresh within ~24h. (change: `add-dynamic-pwa-manifest-naming`)
- **Runtime bootstrap-install eliminated in all arms (Electron, standalone, bridge).** pi/openspec/tsx are now regular dependencies of `@blackbelt-technology/pi-dashboard-server`. Standalone `npm install -g @blackbelt-technology/pi-agent-dashboard` brings them in via npm itself — no first-run install delay, no `~/.pi-dashboard/` writes, no `installable.json`, no `bootstrap_status_update` WS events. Electron ships them inside the immutable app bundle at `<resourcesPath>/server/node_modules/`; updates land via electron-updater whole-app replacement. `jiti` remains a direct dep of pi-dashboard-server; the bin wrapper resolves it from own `node_modules`. Server `cli.ts` logs `[bootstrap] ready (pi resolved via <source>)` on success and throws hard on failure. Pre-R3 modules removed: `bootstrap-state`, `bootstrap-queue`, `bootstrap-install`, `bootstrap-install-from-list`, `installable-list`, `managed-workspace-materialize`, `managed-package-whitelist`, `BootstrapBanner`, `useBootstrapStatus`, `/api/bootstrap/*`. Legacy `~/.pi-dashboard/` left untouched; `detectLegacyManagedDir()` surfaces a Doctor advisory only. The `/api/pi-core/update` path is retained for the standalone + bridge arms (where it has a writable target) and hidden under Electron via `/api/health.launchSource === "electron"`. (change: `eliminate-electron-runtime-install`)
- **Mid-turn prompt queue.** Typed-during-streaming messages now visibly queue above the input as chips (one per send), with a single "Clear all" affordance and a count badge on each session card. The bridge owns the queue per-session and drains it via `pi.sendUserMessage` on `agent_end`. The 30-second `pendingPrompt` safety timer is now queue-aware: it pauses while the prompt is observed in the queue, eliminating the false-positive *"the prompt may not have been received"* error that fired during long streaming turns. The input stays enabled while the agent is streaming so further sends accumulate naturally. Cancel actually cancels: clicking "Clear all" drops the bridge queue before pi ever sees the messages. (change: `surface-mid-turn-prompt-queue`)
- **Roles UI in Settings.** Built-in plugin `@blackbelt-technology/pi-dashboard-builtins-plugin` contributes a `settings-section` claim under Settings → General → Roles. Edit per-session role-to-model maps, save/load/delete presets. Replaces the inline roles dropdown inside ModelSelector. Existing protocol untouched (`role_set` / `role_preset_*`). Third-party plugins can contribute additional roles UI via the same slot. (change: `fix-pi-flows-end-to-end`)
- **Plugin staleness banner.** `/api/health` now returns `bundleHash` (sha256 of discovered plugin set). Client compares to embedded `PLUGIN_REGISTRY_HASH`. Amber banner with Refresh button surfaces when hashes differ — remote browsers / zrok clients learn when their cached bundle is out of sync. Dismiss persists in sessionStorage. No new REST route or WS message. (change: `fix-pi-flows-end-to-end`)
- **`/api/health.plugins[]` diagnostic fields.** Each plugin entry gains `bridgeLoadedFrom: "packages[]" | "dashboardPluginBridges" | "none"` (computed by re-reading `~/.pi/agent/settings.json`) and optional `lastProbe: { status, peers, at }` (from forwarded `flows-anthropic-bridge:status` events). One `curl /api/health` now diagnoses bridge load failures end-to-end. (change: `fix-pi-flows-end-to-end`)

### Changed
- **Subagent inspector now ships with `pi-dashboard-subagents` as the recommended producer.** The dashboard drops specialized support for `@tintinweb/pi-subagents` — its `Agent` tool calls now render via the generic tool renderer, and the `get_subagent_result` / `steer_subagent` specialized renderers have been removed. `pi-dashboard-subagents` is foreground-only, streams a full per-step timeline (tool calls, reasoning, assistant text), and is now bundled in the Electron installer for first-run availability. The companion `subagents-plugin` provides inline-expand and popout views for inspecting subagent runs. (change: `add-subagent-inspector`)
- **Plugin bridge registration dual-writes `packages[]`.** `registerPluginBridge` / `deregisterPluginBridge` now manage both `dashboardPluginBridges[dashboard-<id>]` (forward-compat) AND `packages[]` + a `_dashboardManagedPackages` ownership map. pi-coding-agent 0.74 ignores `dashboardPluginBridges` and only loads extensions from `packages[]`; previously this meant every bundled bridge plugin (notably `flows-anthropic-bridge`) was effectively dead. One-shot reconciliation at server start heals pre-existing installs. Env escape hatch: `PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE=1`. **BREAKING** for plugin authors who relied on the old write being a no-op. (change: `fix-pi-flows-end-to-end`)
- **Dashboard no longer claims `/flows*` slash commands.** Flow operations surface through buttons only (`SessionFlowActions` Run/New/Edit/Delete, `FlowDashboard` Abort). pi-flows continues to register the slash commands for TUI users — no behavioral change for TUI hosts. (change: `fix-pi-flows-end-to-end`)
- **`useSelectedSessionId` plugin context hook.** Plugins rendering in global surfaces (e.g. `settings-section`) can now reactively scope to the currently viewed session. (change: `fix-pi-flows-end-to-end`)

### Fixed
- **Electron cold-launch probe cascade.** Four bugs broke packaged-Electron first-launch on machines without a system pi install, producing a silent splash-hang with no on-disk trace. (change: `fix-electron-cold-launch-probe-cascade`)
  - **piExtension probe always returned null.** `probePiExtension` in `packages/electron/src/lib/launch-source.ts` read `settings.extensions` — a non-existent field in pi's settings schema. Fixed: probe now walks `settings.packages[]` via new `listPiPackages(opts)` export in `@blackbelt-technology/pi-dashboard-shared/pi-package-resolver.js`, returning `ResolvedPiPackage[]` deduped by `packageDir` across user + project scopes.
  - **`pi-dashboard --version` required jiti.** `packages/server/bin/pi-dashboard.mjs` previously resolved jiti even for `--version`, breaking version probes when managed dir was empty. Fixed: `--version` / `-v` / `version` short-circuit reads sibling `package.json` and exits 0 without resolving jiti.
  - **Launch-source diagnostics lost on `.desktop` launch.** `console.warn` / `console.error` from probes went to stderr, which packaged-Electron `.desktop` launches discard, leaving no post-mortem trail. Fixed: new `logLaunchSource()` + `appendDashboardLog()` helpers dual-write to `~/.pi/dashboard/server.log` with `[<ts>] [launch-source] ...` prefix; all 8 console-write sites routed through the helper.
  - **`extractBundle` selective-wipe silently disabled.** `buildExtractedSource` passed an `extractFs` with no-op overrides for `mkdirSync` / `readdirSync` / `rmSync` / `statSync`, so the selective-wipe step inside `extractBundle` never ran. Stale absolute symlinks under `~/.pi-dashboard/node_modules/.../node_modules/.bin/X` pointing back at a vanished `<resourcesPath>/server/` produced `ERR_FS_CP_EINVAL` on every cold launch. Fixed: `extractFs` shape narrowed to `Partial<ExtractFs>`, no-op overrides dropped; `buildFs` now fills real-fs defaults for destructive operations. Self-healing for any user's corrupt managed dir.
- **`@pi/anthropic-messages` 0.3.0 widens the gate.** Activation no longer requires the model id to match `/claude/i`. Any `model.api === "anthropic-messages"` session opens the gate — covers OAuth + API-key + proxy providers (9Router, custom OpenAI-compatible bases) that route to Anthropic but report non-Claude model ids. `PI_ANTHROPIC_MESSAGES_FORCE_CANONICAL` now overrides `model.api` too. `isClaudeAnthropicMessages` kept as deprecated alias for one minor. (change: `fix-pi-flows-end-to-end` Group 4)
- **pi-flows 0.2.0 abort race.** `flow-execution.ts` parallel agent batch now wraps `Promise.all` with `raceWithAbort`. Parent flow unwinds within ~10 ms of AbortSignal firing instead of waiting for every in-flight child to observe the signal at its own iteration boundary. Pending children still call `session.abort()` on themselves; cancelled results synthesized so observers (TUI, dashboard) render accurate per-agent state. Repo-lint forbids new `spawnAgent` calls without explicit `signal:`. (change: `fix-pi-flows-end-to-end` Group 3)
- **Linux x64 AppImage maker fixed.** Three bugs blocked every linux-x64 Electron release. `@pengx17/electron-forge-maker-appimage@1.2.1` called `execSync` without `stdio: 'inherit'` — `patch-apprun.sh`'s stdout (every file from `--appimage-extract` plus `wget` + `appimagetool`) overflowed Node's 1 MB default stdio buffer, throwing `spawnSync /bin/sh ENOBUFS`. Patched via `patch-package` to stream child output instead of buffering. Newer `appimagetool` builds also require `ARCH=<uname-m>` explicitly; `packages/electron/scripts/patch-appimage-fix.sh` now passes `ARCH="$SYSTEM_ARCH"` alongside `APPIMAGE_EXTRACT_AND_RUN=1`. Linux-x64 AppImage and DEB artifacts now publish reliably from the Release workflow.
- **Standalone `npm install` postinstall guard.** `patch-package` is wired into the root `postinstall` but it's a devDep — end-users running `npm install --omit=dev` against the published tarball had neither `patch-package` nor a `patches/` directory, producing `sh: 1: patch-package: not found` (exit 127). Fix: tiny CJS wrapper `scripts/maybe-patch-package.cjs` no-ops unless both `patches/` and a resolvable `patch-package` package.json exist; included in the published root tarball via `files[]`. Cross-platform (Linux / Windows / macOS) via `require.resolve` + `spawnSync`, no shell tooling.
- **Windows standalone-install spawn bugs (3).** `jiti` URL handling, `.cmd` `EFTYPE` on shell-less spawn, and missing `node` prefix in spawn argv all broke `npm install -g @blackbelt-technology/pi-agent-dashboard` on Windows. CI gained a `standalone-install-smoke-windows` matrix leg covering Node 22/24/25 to keep regressions from hiding again. (change: `fix-windows-standalone-install-spawn-bugs`)
- **Windows System32 PATH ensurance + bundled-Node dir resolution.** Electron child-process spawns on Windows sometimes saw a `PATH` missing System32 / Wbem / WindowsApps when launched from File Explorer (`launchctl`-equivalent context), breaking `where`, `cmd /c`, and bundled-Node resolution. New shared helper `ensureWindowsSystemPath` prepends the canonical Windows system dirs when missing; resolved bundled-Node directory is now stable across launch contexts. POSIX is a no-op. (change: `fix-windows-path-system32-missing`)
- **Wizard occluded by splash on Windows first-run.** On Windows, the Electron splash window covered the welcome wizard on first launch, freezing the user behind an undismissible splash. Splash now closes before the wizard is shown; wizard receives focus and is brought to front. (change: `fix-wizard-occluded-by-splash`)
- **`node-pty` bumped to 1.2.0-beta.13.** Adds Linux prebuilds (x64 + arm64) so `@blackbelt-technology/pi-dashboard-server` no longer falls back to source-compile on Linux installs that lack a C++ toolchain. Companion jiti hygiene fixes for the bin wrapper.
- **Recovery HTTP server on missing top-level deps.** When the bundled server can't resolve a critical top-level dependency at startup, the launcher now degrades to a minimal HTTP server that serves a diagnostic page + `/api/doctor` instead of silently failing. Pi sessions are unavailable but the user can see what's wrong and reinstall. (change: `add-startup-recovery-server`)
- **CI Electron on-demand build workflow.** New `CI Electron (on-demand)` workflow (`.github/workflows/ci-electron.yml`) builds the full 6-leg Electron installer matrix (darwin arm64/x64, linux arm64/x64, win32 arm64/x64) without publishing to npm or creating a GitHub Release. Use to smoke-test packaging changes on feature branches without burning a SemVer slot. Version slug shape: `<base>-ci.<UTC-stamp>.<branch-slug>.<sha7>`, ranked below the base stable so accidental releases don't reach electron-updater clients with default `allowPrerelease: false`. (change: `add-ci-electron-on-demand-build`)

## [0.5.3] - 2026-05-11

> **Note**: 0.5.3 republishes all 0.5.2 user-visible content with working Electron installers. 0.5.2 npm packages shipped but the Electron build matrix failed across all 6 platforms because a missing root `tsx` devDependency broke the `bundle-recommended-extensions` step, so no GitHub Release / installers were produced for 0.5.2. The first `### Fixed` bullet (the tsx fix) is what made 0.5.3 possible; all other bullets originally landed under 0.5.2.

### Added
- **Tunnel watchdog with live-tunable settings.** Background watchdog probes the public zrok tunnel URL (`GET /api/health` through the edge) and auto-recycles the tunnel after consecutive 5xx / network / timeout failures — fixes long-lived `zrok share` subprocesses that silently stale on the edge while the local server stays healthy. Defaults: 60 s interval, 2 consecutive failures, 10 s probe timeout. Tweakable live (no restart) under Settings → General → Tunnel; status surfaced on `GET /api/tunnel-status.watchdog`.
- **Legacy `@mariozechner/pi-coding-agent` detection + one-click cleanup.** Pi was renamed to `@earendil-works/pi-coding-agent` at v0.74; the old scope tops out at 0.73.x and its `bin/pi` symlink collides with the new scope (EEXIST → "no new session spawning"). The dashboard now scans three locations on startup (npm-global, `~/.npm/_npx/*`, `~/.pi-dashboard/node_modules`) and surfaces an amber banner offering one-click removal via `POST /api/bootstrap/legacy-pi/cleanup`. Banner takes precedence over the upgrade-recommended hint.
- **Session card + folder header redesign.** Stacked translucent **SessionSubcards** (OpenSpec / Workspace / Process / Memory / Flows) with capsule legend titles overhanging the top border; round status dot replaced by the **source MDI icon** (TUI / Headless / tmux / Zed) colored by lifecycle state; **status-tinted capsule rail** in the left gutter with an icon chip overlay; gutter itself is the drag zone (no separate handle). Folder headers (sidebar pinned groups) follow the same gutter-plus-content pattern.
- **Linked-session pills surface lifecycle + actions in folder OpenSpec view.** Each session attached to a proposal in the sidebar now shows its source icon colored by status (with a `resuming` / `streaming` pulse), a selection border that doesn't change row height, and hide / unhide / resume / fork icons inline. Clicking the name still jumps to the session.
- **Auto-hide empty session subcards (OPENSPEC / MEMORY / FLOWS).** Subcards no longer render as empty translucent panels when their content isn't applicable — cwd not an OpenSpec project, or session has no flows + no `flows:new` command. Implemented via a new optional `shouldRender?` field on `PluginClaim` (resolved at the wrapper-gate layer so absent claims don't count toward `useSlotHasClaimsForSession`) plus call-site gating for FLOWS. Side effect: `predicate` strings declared in plugin manifests now correctly filter contributions.
- **Slash-command punctuation aliases (`:` ↔ `-`).** The prompt expander now probes both `:`-form and `-`-form variants of a typed slash command against local prompts/skills and the `pi.getCommands()` registry, with original-form-first precedence. Skill resolutions reached through the alias path are correctly wrapped in the `<skill>` envelope, so e.g. `/opsx-archive` renders as a SkillInvocationCard even when the registered name is `opsx:archive`.
- **Dashboard model proxy: OpenAI- and Anthropic-compatible LLM proxy built into the dashboard server.** Routes `GET /v1/models`, `POST /v1/chat/completions`, and `POST /v1/messages` are now served directly by the dashboard. The proxy uses the same provider configuration (`~/.pi/agent/{auth,providers,models}.json`) as connected pi sessions, but runs server-resident — no pi session needs to be open. Authentication is via dedicated proxy API keys (`pi-proxy-*`) managed in Settings → API Proxy; dashboard JWT is never accepted on `/v1/*`. Concurrency limits are configurable (`maxConcurrentStreams`, `perKeyConcurrentStreams`). An optional `secondPort` binds a second listener for clients that hardcode path-prefix-less base URLs. A recursion guard rejects custom provider `baseUrl` values that point back at the dashboard itself. Optional JSONL request logging (`modelProxy.logRequests`). Runtime-resolves `@mariozechner/pi-ai` via the existing `ToolRegistry` — no new hard dep in `package.json`. Degrades gracefully to `proxy.status: "degraded"` on `/api/health` when pi-ai is unavailable. (change: `add-dashboard-model-proxy`)
- **Plugin UI primitive registry.** Dashboard plugins now access shared React primitives (markdown rendering, agent cards, dialogs, zoom controls, format helpers) via a runtime registry instead of direct npm imports. The dashboard registers eight primitives at startup under stable string keys (`UI_PRIMITIVE_KEYS.markdownContent`, `agentCard`, `confirmDialog`, `dialogPortal`, `searchableSelectDialog`, `zoomControls`, `formatTokens`, `formatDuration`); plugins look them up via `useUiPrimitive(key)` from `@blackbelt-technology/dashboard-plugin-runtime`. Plugins ship zero React for the registered primitives — only intent (which key + what props). The slot system (plugin→shell, claims) and the registry (shell→plugin, primitives) are orthogonal mechanisms; both stay. Hooks (`useMobile`, `useZoomPan`) and Phase-2 extension-ui slot consumers (`AgentMetricSlot`, `BreadcrumbSlot`, `GateSlot`) remain direct imports — hooks can't go through a registry (Rules of Hooks) and slot consumers are a different layer. flows-plugin migrated as the first consumer; future extractions (openspec, git, subagents) will use the registry uniformly. A repo-lint test (`no-primitive-direct-import`) blocks regression. New test helper `withUiPrimitiveProvider({...})` simplifies plugin-side tests. See `docs/plugin-ui-primitives.md`. (change: `add-plugin-ui-primitive-registry`)

### Changed
- **`tsx` fully extruded from runtime and bootstrap.** The `pi-dashboard` bin entry is now `packages/server/bin/pi-dashboard.mjs` — a tiny ESM wrapper that resolves jiti from pi's tree and re-execs `node --import <jiti-url> cli.ts <args>`. No tsx fallback: when jiti is unresolvable, the wrapper exits 1 with `pi-dashboard: cannot find jiti. Install pi: 'npm install -g @earendil-works/pi-coding-agent'` on stderr. The `cli.ts` shebang dropped `--import tsx` (now plain `#!/usr/bin/env node`); the in-body tsx fallback in `cmdStart` and the tsx-first branch in legacy electron `launchServer` were already removed by `unify-server-launch-ts-loader`. **Bootstrap install lists** at `cli.ts`, `server.ts`, `dependency-installer.ts`, `power-user-install.ts`, and `bootstrap-install.ts` no longer include `"tsx"` — fresh installs do not write `~/.pi-dashboard/node_modules/tsx`. **Doctor's Server-launch-test** rewritten: drops the `where/which tsx` probe and runs `node --import <jiti-url> -e "import <cli>..."` via `ToolResolver.resolveJiti({ anchor })`. **Devdep removed**: `tsx@^4.21.0` gone from root `package.json`; `npm ls tsx` only shows it as a transitive of `vite` (build-only, runtime-irrelevant). The zombie `packages/electron/src/lib/ts-loader-resolver.ts` was deleted by the sister change. **Net effect**: jiti is the single TS loader on every code path — runtime, bootstrap, diagnostics, packaging. (change: `replace-tsx-with-jiti`; coordinated with: `unify-server-launch-ts-loader`)
- **Single shared spawn primitive for the dashboard server (`launchDashboardServer`).** Every starter (Bridge auto-spawn, Standalone CLI `pi-dashboard start`, Electron `spawnFromSource`, legacy V1 `launchServer`) now routes through `packages/shared/src/server-launcher.ts`, which owns jiti loader resolution, `--import` argv URL-wrapping, env merge, log-file header, and the readiness poll (health-ok / port-conflict / early-exit / timeout). Loader resolution is unified into `ToolResolver.resolveJiti({ anchor?, anchorOnly? })` (managed pi → system pi → caller anchor → `process.argv[1]`; upstream `jiti` first, legacy `@mariozechner/jiti` fallback). The `restart-helper.ts` orchestrator script calls a new `buildNodeImportArgvParts` helper from `node-spawn.ts` so the `--import` argv shape lives in exactly one place. **Removed exports**: `resolveJitiImport`, `resolveJitiFromAnchor`, `pickJitiRegisterUrl`, `pickJitiFromAnchor`, `buildJitiRegisterUrl`, the `./resolve-jiti.js` package subpath, `resolveJitiFromPi` (now an internal shim), and `packages/electron/src/lib/ts-loader-resolver.ts`. **New exports**: `launchDashboardServer`, `JitiNotFoundError`, `PortConflictError`, `EarlyExitError` (from `@blackbelt-technology/pi-dashboard-shared/server-launcher.js`). The legacy in-body tsx fallback in `cli.ts cmdStart` and the tsx branch in electron's `launchServer` are dropped — jiti is the only TS loader. Repo-lint `no-raw-node-import` allow-list tightened to exactly two files (`node-spawn.ts`, `server-launcher.ts`); zero `ban:raw-node-import-ok` markers remain. **Migration note**: downstream packagers importing from `@blackbelt-technology/pi-dashboard-shared/resolve-jiti.js` must switch to `@blackbelt-technology/pi-dashboard-shared/platform/binary-lookup.js` (`new ToolResolver().resolveJiti(...)`) or `@blackbelt-technology/pi-dashboard-shared/server-launcher.js`. Per-starter end-to-end smoke coverage (Bridge / Standalone cold+warm / Electron-V2 per LaunchSource / Electron-V1 / restart) is captured separately in proposal `server-launch-smoke-suite` so it can ship on its own cadence with CI gating on `release/*` branches. (change: `unify-server-launch-ts-loader`; followup: `server-launch-smoke-suite`)
- **First-run unblocking docs corrected for macOS.** Both `README.md` (Quickstart) and the marketing site's Install tab (`site/src/components/InstallTabs.tsx`) now recommend `xattr -cr /Applications/PI-Dashboard.app` instead of `xattr -d com.apple.quarantine "/Applications/PI Dashboard.app"`. The previous instructions had two issues: (1) the bundle is named `PI-Dashboard.app` (hyphen, matches `packagerConfig.name` in `packages/electron/forge.config.ts`), not `PI Dashboard.app` with a space; (2) `xattr -d com.apple.quarantine` errors with `No such xattr: com.apple.quarantine` when the attribute is absent (e.g. locally built apps, or a previously cleared install), confusing first-time users. `xattr -cr` is idempotent — clears all extended attributes recursively, no error when nothing is set. A note now explicitly calls out the `No such xattr` message as harmless for users following older instructions.

### Fixed
- **Publish workflow: declared missing `tsx` devDependency so the bundle-recommended-extensions step resolves on CI.** Root cause of the 0.5.2 Electron build matrix failure; this fix is what makes 0.5.3 ship working installers. (change: `fix-publish-tsx-missing`)
- **Process-level crash safety net.** `cli.ts` now installs top-level `unhandledRejection` + `uncaughtException` handlers (logged with a stable `[crash-safety]` prefix, never `process.exit()`) so a misbehaving plugin cannot kill the dashboard under Node 25's fatal-by-default async-fault policy. The daemon harness still covers real signal/exit crashes.
- **Spawning a new Electron session no longer blanks the entire window.** A dangling `mdiConsoleLine` reference in `SessionCard.tsx` (post-commit `26cc9ee7`) threw `ReferenceError` on first render when a freshly spawned session's source was missing from `sourceIcons`, unmounting the whole React tree because no ErrorBoundary sat above the inner ChatView one. Fix restores the import and adds a top-level chrome `<ErrorBoundary>` around the apiProvider's children — any future render-time throw in the shell (sidebar, session list, content header, MobileShell) now degrades to a recoverable "Shell encountered an error" panel with a Reload button.
- **Light-mode pill contrast.** SessionSubcard title pills (OPENSPEC / WORKSPACE / MEMORY / FLOWS) and StatePill backgrounds were unreadable in light mode (`#aaa on #f0f0f0`). Title pills switched to `--text-tertiary` + `font-semibold`; per-state overrides added under `[data-theme="light"]` for StatePill states (PLANNING / READY / IMPLEMENTING / COMPLETE).
- **Extension slash commands now work in headless dashboard sessions via the new RPC keeper sidecar.** `/ctx-stats`, `/curator`, `/agents`, `/flows:*`, etc. typed in the chat input of a dashboard-spawned headless session now dispatch correctly: the server spawns a per-session `keeper.cjs` (CJS-pure, ~120 LOC) that owns pi's stdin pipe and exposes a per-session UDS (`~/.pi/dashboard/sessions/<sessionId>.rpc.sock` on Unix) or named pipe (`\\.\pipe\pi-rpc-<sessionId>` on Windows). When a slash command is typed, the bridge sends `dispatch_extension_command` to the server, which writes `{type:"prompt", message:..., id:requestId}` to the keeper UDS; pi's RPC mode runs the dispatch via `session.prompt()`. Keepers outlive dashboard server restarts (Unix already had this via the legacy `tail -f` wrapper; Windows now gains it for free as a side-effect). **Experimental — default off.** Flip in `~/.pi/dashboard/config.json` with `useRpcKeeper: true`. Tmux / Windows Terminal sessions retain the existing `command_feedback {error}` stopgap — they cannot be reached this way because the user's terminal owns pi's stdin. Activates the full Path B behavior automatically once upstream `pi.dispatchCommand` ships. (change: `add-rpc-stdin-dispatch-with-keeper-sidecar`)
- **Extension slash commands no longer silently send to the LLM.** Pi extensions registering slash commands via `pi.registerCommand` (e.g. context-mode's `/ctx-stats`, `/ctx-doctor`; pi-web-access's `/curator`, `/websearch`; pi-subagents's `/agents`; pi-flows's `/flows:new`, `/flows:edit`, `/flows:delete`, etc.) typed in the dashboard chat used to fall through to `pi.sendUserMessage`, where pi's own dispatcher is bypassed — the LLM saw the literal `/foo` text and improvised. The bridge now feature-detects `pi.dispatchCommand` (pi 0.71+) and dispatches extension commands through it, emitting `command_feedback {started, completed|error}` for visible lifecycle. On pi 0.70 (no `dispatchCommand`), a stopgap surfaces `command_feedback {status: "error"}` with a clear pi-version message instead of corrupting the conversation. Skill commands (`/skill:foo`), prompt templates, and unrecognized slashes are unaffected and continue to fall through to `sendUserMessage`. Full dispatch will activate automatically once pi 0.71+ propagates. (change: `fix-extension-slash-commands-in-dashboard`)

## [0.5.2] - 2026-05-11 [yanked-electron]

> npm packages were published successfully but **no GitHub Release or Electron installers were produced** — the Electron build matrix failed across all 6 platforms because a missing root `tsx` devDependency broke the `bundle-recommended-extensions` step. All user-visible changes from this version are republished under [0.5.3](#053---2026-05-11) with working installers; see that section for full notes. The 0.5.2 npm packages remain on the registry for reference but should not be installed.

## [0.5.1] - 2026-05-08

### Added
- **Spawn correlation token: kill-fork-doesn't-kill-parent + auto-select after fork.** Server now mints a UUIDv4 `spawnToken` per `spawnPiSession()` invocation, injects it as `PI_DASHBOARD_SPAWN_TOKEN` into the spawned pi's environment, and the bridge echoes it back in the first `session_register`. The `headlessPidRegistry` exposes a three-tier link — `linkByToken` (strong identity) → `linkByPid` (works for any bridge that sends `pid`) → `linkSession` (legacy cwd-FIFO fallback) — used by `event-wiring.ts` to resolve `sessionId↔pid` mappings deterministically. The `pendingForkRegistry` is keyed by token, eliminating the race where two same-cwd forks would mis-attribute parents. `spawn-register-watchdog` adds a third `byToken` index alongside `byCwd` and `byPid`. The browser protocol gains optional `requestId` (`spawn_session`, `resume_session`) echoed in `spawn_result` / `resume_result`, plus optional `spawnRequestId` on `session_added` so the client auto-selects the new session for both spawn AND fork — closing the long-standing UX gap where forks did not auto-navigate. All new fields are optional; old bridges, old clients, and old servers continue to work via the lower-tier matching fallbacks. (change: `spawn-correlation-token`)

### Changed

### Fixed
- **Killing a forked session no longer occasionally kills its parent.** Pre-fix, `headlessPidRegistry.linkSession(sessionId, cwd)` resolved by first-unsessioned-in-cwd FIFO order, which could swap parent and fork sessionIds when the bridge connect order didn't match the dashboard's spawn order. The new three-tier link (token → pid → cwd-FIFO) makes the mapping race-free for any bridge that sends a `pid` in `session_register` (all current bridges do). (change: `spawn-correlation-token`)
- **Forking an empty session no longer hangs for 30 seconds with a generic timeout.** Previously, forking a session whose `.jsonl` had not been written yet (e.g., a freshly spawned session before any message) caused `pi --fork <missing-path>` to crash silently — the wrapper `sh -c "tail -f /dev/null | pi …"` kept the parent process alive, so spawn-detached's 300ms crash check passed and the dashboard reported `success: true`. The bridge inside the dead pi never registered, so the spawn-register watchdog took 30 seconds to fire a generic "Pi started but never connected" banner. The dashboard now performs an `existsSync` preflight before fork. When the source has no persisted JSONL, the server silently degrades to a fresh spawn in the same cwd (inheriting the parent's `attachedProposal` if any) and surfaces the substitution via `code: "FORK_DEGRADED_TO_NEW"` plus a non-blocking toast ("Started a fresh session — the source had no persisted history to fork from."). For empty sources, fork's user-meaningful semantic is identical to a new session, so honoring intent beats refusing. Both the WS handler and the `/api/session/:id/resume` REST handler share the same logic. (change: `fix-fork-empty-session-silent-timeout`)

## [0.5.0] - 2026-05-06

### Added
- **Skill invocations in chat now render as collapsible cards; ↑ recalls the slash form, not the expanded body.** When a user types `/skill:openspec-explore continue with X` (or any other skill), the dashboard's bridge now wraps the expanded skill body in pi's own `<skill name="..." location="...">body</skill>\n\nargs` envelope (byte-identical to pi's `_expandSkillCommand` output). The chat view detects this envelope and renders a distinct purple-tinted card with a wrench icon, the full slash form (`/skill:openspec-explore continue with X`) always visible in the header, and a body that's collapsed by default — click the chevron to expand the skill body and args. Four copy buttons: copy as Markdown (raw wrapper), copy as plain text (rendered body), **copy as `/skill:` command** (slash form to invoke again), and **copy as message** (just the user's typed args, hidden when the skill was invoked without args). Only the chevron icon is the expand/collapse toggle so the slash text remains mouse-selectable for native drag-copy. The chat-input ↑ history-recall now returns the slash form too, so users can re-invoke a skill without deleting thousands of characters first. The session sidebar's display name and search also see the condensed form because `firstMessage` is now condensed server-side before truncation. As a side effect, this aligns dashboard-typed skill invocations with pi-TUI's persisted format — single source of truth across both ingress paths. (change: `render-skill-invocations-collapsibly`)
- **Chat markdown now renders local-file images and LaTeX math.** Agents can reference local screenshots inline as `![alt](/abs/path.png)` or `![alt](./relative.png)`; the bridge inlines the bytes via a new streaming-safe `pi-asset:<hash>` token + side-channel `asset_register` WebSocket event so each unique image's bytes ride exactly once per session regardless of how many `message_update` chunks repeat the token. Math expressions — inline `$x = \beta$` and display `$$\sum_i^n i$$` (block-level) — are typeset via `remark-math` + `rehype-katex` with `throwOnError:false` so half-formed mid-stream expressions render as a fallback rather than crashing the markdown view. SVG, PNG, JPEG, GIF, WebP, AVIF, and BMP are supported with caps of 5 MB per image and 20 MB of new bytes per message; oversized / unreadable / unsupported-type tokens render as a visible placeholder rather than a broken-image glyph. The dashboard server adds zero new HTTP routes — image bytes flow through the existing event stream pattern that Read-tool images already use. (change: `chat-markdown-local-images-and-math`)

### Changed
- **Provider Authentication settings now mirror the full provider list pi knows about, instead of an 8-item curated subset.** The dashboard server's hardcoded `OAUTH_PROVIDERS` and `API_KEY_PROVIDERS` arrays have been replaced by a bridge-pushed catalogue: the bridge introspects `modelRegistry.authStorage` + `modelRegistry.getProviderDisplayName` and sends a new `providers_list` message alongside the existing `models_list`. The server caches the catalogue per pi process and uses it as the source for `GET /api/provider-auth/status`. Providers like `deepseek`, `fireworks`, `cerebras`, `mistral`, `kimi-coding`, `huggingface`, `google-vertex`, `amazon-bedrock`, etc. are now manageable from Settings → Provider Authentication. The status response also surfaces `envVar` (the env var pi-ai checks, e.g. `OPENAI_API_KEY`) and `ambient: true` for AWS profile / GCP ADC ambient credentials, with `maskedKey: "(ambient)"`. Extension-registered OAuth providers (added via `pi.registerProvider({oauth: ...})` from another extension) become visible automatically. No `package.json` changes; no new dependencies. (change: `replace-hardcoded-provider-lists`)

- **Windows: NSIS installer removed.** The NSIS setup wizard (`@felixrieseberg/electron-forge-maker-nsis`) is dropped. Windows distribution is now **ZIP** (`.zip`) and **portable `.exe`** (7-Zip SFX via `electron-builder --win portable` — no NSIS dependency). Users previously using the NSIS installer should extract the `.zip` to any directory and run `PI Dashboard.exe` directly. No system-level installation is required. (change: `simplify-electron-bootstrap-derived-state`)

- **Electron Bootstrap via Derived State (Phase C — `simplify-electron-bootstrap-derived-state`).**
  - Replaced `~/.pi-dashboard/mode.json` startup-flag with per-launch capability probes and `DASHBOARD_STARTER` env var.
  - Added `selectLaunchSource()` resolver — five precedence-ordered sources: `attach > devMonorepo > piExtension > npmGlobal > extracted`.
  - `DASHBOARD_STARTER` env var now stamped on every server spawn (`"Electron"` | `"Bridge"` | `"Standalone"`); exposed via `/api/health.starter`.
  - Added `pid` field to `/api/health` for lifecycle ownership; Electron stops the server only when `starter=Electron AND pid matches`.
  - Server reads `~/.pi/dashboard/installable.json` before binding; installs missing packages in bootstrap phase (no-op when file absent).
  - Added `bundle-extract.ts` — version-marker-driven `~/.pi-dashboard/` extraction with survive-extract whitelist (`node/`, `node-pending/`, `node-old/`).
  - Added `POST /api/electron/reextract` endpoint (Electron-only; 403 for other starters; 202 triggers Electron-side restart).
  - Config files (`*config*`, `mode.json`, `recommended-wizard.json`, `api-key.json`) auto-migrated to `~/.pi/dashboard/migrate/<timestamp>/` on upgrade.
  - `LAUNCH_SOURCE_V2` flag now defaults to `true`; set `LAUNCH_SOURCE_V2=false` to revert to the legacy mode.json-based flow (escape hatch only).
  - **Note**: `LAUNCH_SOURCE_V2` flag will be removed in a follow-up change after Phase C ships without regressions.

#### Migration Notes (for users upgrading from v0.4.x)

- `~/.pi-dashboard/mode.json` is no longer used; existing installs are auto-migrated on first launch.
- Config files (`*config*`, `mode.json`, `recommended-wizard.json`, `api-key.json`) are archived to `~/.pi/dashboard/migrate/<timestamp>/` on first V2 launch.
- `~/.pi-dashboard/` is now managed exclusively by the Electron app; do not manually edit files there.
- `installable.json` lives at `~/.pi/dashboard/installable.json` and controls which packages are installed.
- API key may need re-entry if it was stored in `api-key.json` (check `~/.pi/dashboard/migrate/` for recovery).
- `node/`, `node-pending/`, `node-old/` under `~/.pi-dashboard/` are preserved across Electron version upgrades.

### Fixed
- **Newly-spawned sessions no longer get their session name overwritten with a UUID-shaped string when the agent reads/writes/CLI-references a UUID-named OpenSpec change directory.** The activity detector (`packages/shared/src/openspec-activity-detector.ts`) used a permissive `[^\s"']+` capture group for change-name extraction that accepted UUIDs, mixed-case slugs, underscored slugs, and pathologically-long tokens. The previous fix (`fix-openspec-flag-rename-bug`) only rejected `-`-prefixed tokens (CLI flags) on the explicit premise that the detector is a stable single source — that premise didn't hold. Two layers of defense now: (a) the detector validates every captured token through the new `isValidOpenSpecChangeSlug` helper enforcing OpenSpec's own slug shape `^[a-z][a-z0-9-]{0,63}$` (lowercase, leading-letter, kebab-case, max 64 chars — mirrors `openspec new change` validation) on all three branches (Read, Write, Bash), and (b) the auto-attach branch in `packages/server/src/event-wiring.ts` re-validates `detected.changeName` against the same predicate before stamping `openspecChange`/`attachedProposal`/`name` or sending `rename_session`, so a future detector regression cannot propagate junk to disk. Manual attach paths (browser `attach_proposal`, REST `/api/session/:id/attach-proposal`) intentionally bypass the slug check and accept any user-supplied name from the server-curated change list. (change: `fix-uuid-rename-bug`)
- **Browser-rendered terminals no longer render at half-height on the folder-terminals page.** App.tsx kept a legacy keep-alive `<TerminalView>` list mounted unconditionally for the long-removed `/terminal/:id` route. Whenever the user opened `/folder/<cwd>/terminals`, that legacy list mounted a hidden `<TerminalView>` for every terminal in the global Map alongside the visible `<TerminalView>` rendered inside `<TerminalsView>` — two WebSockets per terminal id, two `AttachAddon`s writing to the same PTY, and two `FitAddon` instances racing to send `resize` messages. The hidden one (measuring a `display:none` 0×0 container) won often enough to shrink the PTY to a near-zero geometry, while the visible xterm rendered the PTY's tiny output into the top half of its viewport. The fix removes the legacy keep-alive list, the `/terminal/:id` route matcher, and the redirect effects (~50 LOC out of `App.tsx`); `<TerminalsView>` becomes the single owner of `<TerminalView>` mounting. As defense-in-depth, `terminal-manager.ts` now ignores any inbound `{type:"resize"}` control message with `cols < 2` or `rows < 2` — a PTY at those dimensions is non-functional for every supported shell and no legitimate user intent maps there. As a bundled bonus, the auto-shutdown idle timer now factors in active terminals: a long-running `cargo build` or `tail -f` in a terminal with no agent attached keeps the server alive, instead of being killed by idle-shutdown after `shutdownIdleSeconds`. **BREAKING** (theoretical): direct navigation to `/terminal/:id` now lands on the SPA catch-all (`/`); no in-tree code path used the route, no docs reference it, and folder-scoped `/folder/:encodedCwd/terminals` is the canonical entry. (change: `fix-terminal-half-height-dual-mount`)
- **Sidebar no longer leaves a running session below the “Show N ended” divider after the dashboard server restarts.** The browser used to merge incremental on-connect `session_added` + `sessions_reordered` messages into stale state from the previous server lifetime; depending on bridge-reattach timing, an actually-running session could end up rendered under the ended divider until a manual page refresh. The server now emits a single atomic `sessions_snapshot` message on every browser WebSocket connect, and the client REPLACES (does not merge) its `sessions` Map and `sessionOrderMap` from that payload, so stale ids are dropped atomically. **BREAKING** (browser protocol): older browser tabs from before this release that reconnect to a server with this change will see no sessions until refreshed; the legacy per-session bootstrap loop has been removed. Live updates after the snapshot continue to use the existing incremental messages. (change: `fix-stale-sessions-on-reconnect`)

## [0.4.6] - 2026-05-02
### Added
- **Electron Intel Mac DMG** (`darwin-x64`) is now published alongside the Apple Silicon DMG on every release. The CI matrix gained a `macos-13` row that produces `PI-Dashboard-darwin-x64-<ver>.dmg`. Fixes the long-standing "cannot be opened" error on Intel Macs trying to run an arm64-only artifact (Rosetta cannot translate arm64 → x86_64). The site's Download section now renders Apple Silicon and Intel as two equally prominent buttons. Local-builder helper `packages/electron/scripts/build-installer.sh` gained a `--mac-both` flag, sentinel-driven per-arch cache invalidation, and a Rosetta 2 preflight so maintainers can validate both DMGs on an Apple Silicon mac before cutting a release. (change: `add-darwin-x64-build`)

### Changed
- **Breaking (direct download links)**: the macOS Apple Silicon DMG is renamed from `PI-Dashboard-<ver>.dmg` to `PI-Dashboard-darwin-arm64-<ver>.dmg` for symmetry with the new Intel build (`PI-Dashboard-darwin-x64-<ver>.dmg`). External deep links pointing at the old unsuffixed filename will 404 - update them to the new naming or link to the [Releases page](https://github.com/BlackBeltTechnology/pi-agent-dashboard/releases) instead. (change: `add-darwin-x64-build`)

### Fixed
- **macOS DMG release-asset collision** - both macOS matrix legs (`darwin/arm64` on `macos-14`, `darwin/x64` on `macos-15-intel`) used to emit a static `PI Dashboard.dmg` basename, causing `softprops/action-gh-release@v2` to silently overwrite one arch with the other on release-asset upload (it dedups by basename). Even though the CI matrix correctly built two DMGs per release, only one ever survived in the published GitHub Release - whichever job finished last won. Intel users were hit hardest because their DMG was usually overwritten by the arm64 one and Rosetta cannot translate arm64 → x86_64. The DMG maker's `name` field is now composed at config-evaluation time as `` `PI-Dashboard-darwin-${process.arch}-${pkgVersion}` `` so each leg lands a distinct asset. **One-time release-asset URL change**: anyone scripting downloads against the unsuffixed legacy URL (`releases/download/<tag>/PI%20Dashboard.dmg`) will see a 404 starting from the next release - link to the [Releases page](https://github.com/BlackBeltTechnology/pi-agent-dashboard/releases) or the new `PI-Dashboard-darwin-${arch}-${version}.dmg` pattern. Locked by `forge-config-dmg-naming.test.ts`. (change: `fix-darwin-dmg-arch-collision`)
- **Tasks popover** now renders rows for every change, not just those whose `tasks.md` uses `1.1`-style numeric ids. Previously, changes authored without numeric id prefixes (e.g. `- [ ] Verify runner image`) showed `Tasks 24/36` on the button but `No tasks.` in the popover - a silent disagreement between the openspec CLI's count and the dashboard's stricter parser. The parser now accepts top-level checkboxes with or without ids, synthesizing a stable `L<line>` identifier for id-less rows that round-trips through the toggle endpoint without ever leaking into the file. The button count and popover row count are now contractually identical, locked by a new spec scenario. (change: `relax-tasks-parser-id-optional`)

## [0.4.5] - 2026-05-01
### Added
- Resume / Fork pills in the desktop session content header when the viewed session is `ended` and has a `sessionFile` - no more bouncing back to the sidebar after a server reload or pi crash. Mirrors the sidebar SessionCard's visual language and reuses the same `handleResumeSession` plumbing. (change: `resume-button-in-session-header`)
- New `reattachPlacement` config field (`"preserve" | "streaming-only" | "always"`) and a Settings → Sessions dropdown that controls how the dashboard places re-registering bridges in `sessionOrder` after a restart. (change: `reattach-move-to-front`)
- New `registerReason: "spawn" | "reattach"` field on the `session_register` extension protocol message; bridges set it automatically. Legacy bridges that omit the field are treated as `"spawn"` for backwards compatibility.
- New `server_restarting { reason, quiesceMs }` extension protocol message broadcast by `/api/restart` and `/api/shutdown` before exit. Bridges that receive it suppress the auto-start spawn step in `server-auto-start.ts` for the quiesce window so they don't race the orchestrator. Discovery + reconnection still run during the window. (change: `fix-restart-bridge-auto-start-race`)

### Changed
- **Windows electron CI no longer uses MSYS/bash.** Every step in `.github/workflows/publish.yml` that can run on a Windows runner now executes via `node`, `cmd.exe` (default), or `pwsh` - zero `shell: bash` invocations on Windows. `bundle-server.sh` ported to `bundle-server.mjs` (`cp -R` → `fs.cpSync`, `find` → recursive `readdir`, `chmod` → `fs.chmodSync`); produces bit-identical output (verified parity: 2251 files). Pins `electron: "32.3.3"` (drop the caret) so `app-builder-lib`'s `getElectronVersionFromInstalled` fallback finds a regex-valid version on Windows NSIS builds (workspace hoisting puts electron at the root `node_modules/`, where electron-builder doesn't look). New repo-lint `no-bash-on-windows.test.ts` parses every workflow YAML, computes per-step Windows reachability from each step's `if:` filter, and fails when any `shell: bash` step is reachable on a Windows runner - prevents future regressions at PR-review time. (eliminate-bash-on-windows-runners)
- **Prereleases now publish safely.** Versions with a SemVer prerelease segment (e.g. `0.4.5-rc.1`) are detected by the `prepare` job's new `is_prerelease` output and routed appropriately: npm publish uses `--tag next` instead of the default `latest` (so consumers running `npm install <pkg>` keep getting the last stable release; rc consumers opt in via `npm install <pkg>@next` or `@<exact-version>`), and the GitHub Release is created with `prerelease: true` so it surfaces as such on the Releases page. Stable versions are unchanged (default `latest` dist-tag, regular Release). Pre-fix, an rc tag would have polluted the `latest` dist-tag and surfaced as a regular Release - an `npm install` of any sub-package would have grabbed the rc, breaking every consumer. Locked by three new assertions in `packages/shared/src/__tests__/publish-workflow-contract.test.ts`. (eliminate-bash-on-windows-runners)
- **BREAKING (default behavior)**: when the dashboard restarts, still-alive pi sessions now float to the **top** of their folder lists by default, instead of being preserved at their pre-restart drag-order positions. This eliminates the case where a session you were actively running before a restart ended up buried mid-list. To restore the old behavior, set `reattachPlacement: "preserve"` in `~/.pi/dashboard/config.json` and run `pi-dashboard restart`. (change: `reattach-move-to-front`)

### Fixed
- Long-lived sessions no longer accumulate massive `messages[]` duplication across reconnects. A 5-day-old session with 50 unique `toolCall` ids in `events.jsonl` was rendering as 14-16 copies of every tool card in the DOM (~700+ rows), producing a never-ending-scroll feeling because the chat container's `scrollHeight` was enormous and packed with duplicate tool runs. Three orthogonal idempotency fixes in the client reducer/handler close this: (A) `useMessageHandler::case "event_replay"` resets state on every full replay sweep, not only when `firstSeq === 1` - it also fires when `firstSeq <= maxSeq` so paginated reconnect re-replays whose first batch starts mid-stream are correctly recognised as overlapping replays. (B) `tool_execution_start` updates an existing row keyed by `toolCallId` in place instead of pushing a duplicate React key. (C) `flushStreamingTextAsAssistantRow` derives its row id from `toolCallId` (`flush-${toolCallId}`) rather than `messages.length`, so re-running the same start event finds the existing row and skips the push. Property-style tests pin `reduceEvent` idempotency for both `toolResult` and flushed-assistant rows; an integration test pins the WS handler's reset trigger across paginated, repeated, and tail-extension batch shapes. (change: `fix-replay-duplicates-tool-and-flushed-rows`)
- **Windows electron installer is usable for the first time since v0.3.0.** End-to-end smoke testing on a fresh Windows machine surfaced a chain of 3 latent runtime defects + the install-layer naming chaos. Every prior CI run was masked by either fail-fast cancelling Windows or the build itself failing earlier (path-translation bug from PR #10). All four issues land together because each fix is small and the defect chain only fully breaks when they ship together. **Naming chaos**: `productName` was `pi-dashboard-electron`, npm `name` was `@blackbelt-technology/pi-dashboard-electron`, and electron-builder's NSIS install-dir fallback strips slashes - producing `%LOCALAPPDATA%\Programs\@blackbelt-technologypi-dashboard-electron\` install dirs and Start Menu shortcuts that targeted the non-existent `pi-dashboard-electron.exe`. The Forge NSIS maker's `getAppBuilderConfig` callback now explicitly pins `productName`, `appId`, and every `nsis.*` field to `pi-dashboard`. Pinned by `forge-config-naming.test.ts`. **Defect 1 - wizard auto-skip skipped the install**: when first-launch detected `pi.found && bridge.found`, the wizard auto-skipped its UI AND `installStandalone()`. Result: `~/.pi-dashboard/node_modules/` stayed empty, the bundled server's TS-loader resolution fell through to the user's system pi (which on machines with `pi-coding-agent@0.71.x` ships `jiti@2.6.5` - a version that misnormalizes `file:///` URL entries on Windows), and the server child crashed with `MODULE_NOT_FOUND` before binding. The fix decouples "show wizard UI?" from "run managed install?": the auto-skip removes the UI but ALWAYS runs `installStandalone()` (idempotent on populated dirs, fast on second launches). Decision logic extracted into the pure `decideStartupAction(state)` helper for test surface. **Defect 2 - jiti version contract**: `shouldUrlWrapEntry()`'s Windows-non-tsx arm assumes the jiti loader is from `pi-coding-agent@0.70.x` (jiti 2.x). The contract is now documented in the function's header comment (`!! JITI VERSION CONTRACT !!`) and regression-pinned by `node-spawn-jiti-contract.test.ts` which asserts `offline-packages.json` keeps the pin in `0.70.x`. Defended in practice by Defect 1's fix - once the managed dir has the pinned pi, the system-pi fallback is never reached. **Defect 3 - orphan shim ENOENT**: `detectPiDashboardCli()` picked `lines[0]` from `where pi-dashboard` output, which on Windows is the extensionless POSIX shim that npm-global ships next to the `.cmd`. `spawn()` without `shell: true` cannot invoke an extensionless shim. The new `pickSpawnableShim()` helper filters for `.cmd`/`.exe`/`.bat`/`.ps1` on `win32` and falls back to `lines[0]` only when no executable extension is found. POSIX behaviour unchanged. **Server-startup deadline + error wording**: `waitForReady` deadline bumped from 15s to 60s (gives `installStandalone()` + cold-start headroom on first launch). Error message split into cause-aware variants - "Server child process exited prematurely (...)" when `ready.error` mentions an exit, vs. "Server did not respond within 60 seconds (...)" when the deadline elapsed. Pre-fix wording said "Server failed to start within 15 seconds (child exited with code N)" even when the elapsed time was milliseconds. Pure helper `buildServerStartupError(...)` shared by both `launchViaCli` and `launchServer`. (fix-electron-windows-installer-and-server-bootstrap)

### Migration

For users with v0.4.4 installed (the broken-naming + broken-server version):

1. Open **Apps & Features** in Windows Settings.
2. Find `pi-dashboard-electron` and click **Uninstall**.
3. Manually delete `C:\Users\<you>\.pi-dashboard\node_modules\` so the v0.4.5 first-run install starts from a clean target.
4. Download the v0.4.5 `pi-dashboard-Setup-<version>.exe`.
5. Run Setup. The installer will install to `%LOCALAPPDATA%\Programs\pi-dashboard\`.
6. On first launch the splash will show "Setting up dependencies..." for ~5-15s while the offline cacache extracts into the managed dir. After that the dashboard opens normally.

No tooling required; no auto-migration from the broken install path.
- Assistant text now appears above its own tool card / `ask_user` dialog during the entire tool runtime, not just after `message_end`. Previously the streaming text bubble was rendered after `messages.map()` in ChatView, so any `toolResult` or `interactiveUi` row pushed mid-stream sat visually above the prose introducing it - invisible for fast tools but glaring for `npm test` (4-min) and `ask_user` (blocking on user response). The reducer now flushes `streamingText` into a permanent assistant row at `tool_execution_start`, with the flushed row's `entryId` stamped in place at `message_end` (preserves the `fork-entryid-accuracy` contract). Hard turn-boundary clamp on the stamp scan prevents cross-message `entryId` pollution if a prior message's `message_end` was dropped by a bridge disconnect. (change: `fix-streaming-text-vs-interactive-ui-order`)
- Dashboard restart no longer races bridge auto-start. `pi-dashboard restart` now delegates to `/api/restart` when the dashboard is up (mirroring the `cmdUpgradePi` pattern), and the `restart-helper.ts` orchestrator explicitly SIGTERM/SIGKILLs the previous PID before spawning the replacement. Symptoms fixed: agents running `pi-dashboard restart` from a chat would silently leave the server offline; clicking restart inside Electron could orphan the new server outside Electron's lifecycle supervision. (change: `fix-restart-bridge-auto-start-race`)

## [0.4.4] - 2026-04-30
### Added

### Changed

### Fixed

## [0.4.3] - 2026-04-30
### Added

### Changed

### Fixed

## [0.4.3-rc.1] - 2026-04-30
### Added

### Changed

### Fixed

## [0.4.2] - 2026-04-30
### Added
- **Folder OpenSpec section: clickable task counter.** The `N/M tasks` indicator on each change row in `FolderOpenSpecSection` is now a button that opens the existing `TasksPopover` with the row's cwd + change name - the same component used by session cards. No new server endpoint, no parallel toggle logic; one popover at a time, opening another row swaps the popover. Read-only progress glance becomes interactive without first attaching a session. (add-folder-task-checker-and-spawn-attach)
- **Folder OpenSpec section: spawn-with-attach.** Each change row gains a green play-icon button to spawn a new pi session in the folder's cwd with the change pre-attached, atomically. Implemented as an optional `attachProposal?: string` on `SpawnSessionBrowserMessage` (backward-compatible - old servers ignore the field, old clients omit it); the dashboard server queues the intent in `pendingAttachByCwd` (FIFO per cwd, cap 8, 60 s TTL) and consumes it on the next `session_register` for that cwd, applying the same idempotent attach + auto-rename logic as the explicit attach UI. The bare folder `+Session` button keeps the unattached semantics. (add-folder-task-checker-and-spawn-attach)

### Changed
- **Workspace package management now mirrors the global treatment.** The workspace card's Pi Resources view splits cleanly into two single-purpose tabs: **Resources** (browse-only - loose `<cwd>/.pi/{skills,extensions,prompts}` files plus per-package nested resource trees) and **Packages** (the only workspace-scope install/uninstall surface). The Packages tab renders a new "Installed Packages" section above search using the same `PackageRow` machinery as Settings → Pi Ecosystem, so npm, local-path, and git sources all get working `Update`/`Uninstall` actions - closing a long-standing gap where local-path packages had no uninstall affordance in the workspace UI. The legacy "Installed" filter pill in the search results is removed (the dedicated section replaces it), and the `MergedScopeSection` no longer renders standalone manage rows for installed packages alongside loose workspace files. The first tab is renamed from "Installed" to "Resources" to make the browse-vs-manage split self-evident. (unify-workspace-package-management)

### Fixed
- **Release CI: electron matrix no longer races `publish`.** Release run #34 (v0.4.2) failed with macOS hitting `npm error code ETARGET / No matching version found for @blackbelt-technology/dashboard-plugin-runtime@^0.4.2` while `bundle-server.sh` ran its `npm install --omit=dev` - because the `electron` matrix job declared `needs: prepare` only and started in parallel with `publish`. The bundled server's dependency on `@blackbelt-technology/dashboard-plugin-runtime` (added in commit b9fcea9 to fix `MODULE_NOT_FOUND` on clean installs) is resolved from the public npm registry, so electron MUST run after publish finishes uploading. The fix gates `electron` on `needs: [prepare, publish]` and adds `strategy.fail-fast: false` so a single-OS failure no longer cancels the other four matrix variants. A new repo-lint test (`packages/shared/src/__tests__/publish-workflow-contract.test.ts`) parses `publish.yml` and asserts both invariants so a future workflow refactor cannot silently regress the contract. Wallclock cost: ~+3 min on the electron matrix per release (acceptable - alternative is half-shipped releases that need manual recovery). (publish-fix-macos)
- **Dashboard OIDC login (Google / GitHub / generic OIDC) now completes successfully in the Electron build.** The `harden-external-link-handling` change (#13) added a `will-navigate` guard that intercepts every non-same-origin top-level navigation and routes it through `shell.openExternal`. That guard's predicate was target-only - it never asked which page initiated the navigation - so once the user was redirected to the OAuth provider's login (e.g. `accounts.google.com`), every multi-step navigation Google performs internally during sign-in (form → password challenge → 2FA → consent) was preempted and bounced to the OS default browser, mid-flow. The OAuth flow could never complete in Electron under any provider that uses multi-step authentication. Fix: a new pure helper `decideWillNavigate(serverOrigin, currentUrl, targetUrl)` in `packages/electron/src/lib/link-handling.ts` reads `webContents.getURL()` at the moment `will-navigate` fires and only intercepts when the user is currently on the dashboard. Mid-flight provider-internal navigation is allowed; the eventual callback redirect back to the dashboard origin lands as a same-origin navigation and the SPA reloads the authenticated state normally. The trap-guard for the primary failure mode (external link clicked from chat content) is preserved bit-for-bit. `setWindowOpenHandler` is unchanged. (fix-oauth-blocked-by-external-link-guard)
- **Multiselect dialogs no longer auto-cancel on the dashboard.** The bridge now patches `ctx.ui.multiselect` into the same PromptBus path as select/input/confirm/editor, and the browser response encoder preserves `{values: string[]}` as a JSON answer so empty selection (`[]`) remains distinct from cancellation. The `ask_user` schema keeps its OpenAI-compatible `type: object` root while restoring Anthropic-friendly per-method `oneOf` constraints. (fix-multiselect-auto-cancel-on-dashboard) Follow-up `fix-multiselect-tui-arm-self-cancel` removed an erroneous TUI adapter arm that was auto-dismissing the dashboard dialog within 1 second because pi 0.70's RPC mode `ctx.ui.custom` is a no-op.
- **Tool cards no longer render above their own assistant text.** When an Anthropic-style assistant message ships content `[text, toolCall]` in a single message (~22% of Opus assistant messages, measured across 20 recent sessions), the chat panel previously rendered the running tool card *before* the assistant text bubble that introduces it - because `tool_execution_start` pushes the running spinner to `messages[]` immediately while the streaming text only lands at `message_end`. The reducer's `case "message_end"` arm now runs a pure suffix-reorder helper (`reorderToolCardsForAssistantMessage`) that walks the assistant message's `content[]` in order and relocates the trailing rows to match: `text` → the just-pushed assistant bubble, `toolCall` → the `toolResult` row matched by `toolCallId`, `thinking` → the corresponding thinking bubble. The fix is API-agnostic (works for anthropic-messages, google-generative-ai, openai-completions, openai-responses; reads only the normalized content array) and order-faithful (a hypothetical `[toolCall, text]` model would render tool-then-text rather than being silently flipped). The reducer continues to push the running tool spinner immediately on `tool_execution_start` so the live UX is unchanged; the reorder happens a few hundred ms later when `message_end` lands, with React keyed reconciliation preserving the spinner DOM node. Replay path inherits the fix for free since it routes through the same reducer. (fix-text-tool-render-order)
- **Interactive UI dialogs (e.g. `ask_user`) now render below their own assistant text.** Extends the previous fix: when a `[text, toolCall:ask_user]` assistant message landed both a `toolResult` row and an `interactiveUi` row before `message_end`, the suffix-reorder helper sized its window to `relevant.length` (text + toolCall + thinking only), so the `interactiveUi` row pinned the assistant text below the dialog. ChatView's `findActiveInteractiveToolResultIds` then hid the running tool card, leaving the visible order `[ui-X, assistant-text]` - dialog above its own intro. The reducer now uses a turn-boundary anchored window (stops at `user`/`turnSeparator`/`commandFeedback`/`rawEvent` rows) and pairs each `interactiveUi` row with its parent `toolResult` via a new `metadata.toolCallId` carried on the `prompt_request` envelope. Bridge wrappers (`ctx.ui.{select, input, confirm, editor}`) now thread `toolCallId` through `opts` for tool-bound prompts; free-floating prompts (architect mode, slash commands) leave the field undefined and the reducer treats them as trailing-unclaimed, exactly where they sit today. Forward/backward compatible at the protocol level - old bridges keep today's ordering until upgraded. (fix-interactive-ui-reorder)
- **Just-killed sessions now land at the top of the ended tier.** When a user clicks ✕ (or pi exits naturally / is force-killed) on an alive session whose `startedAt` is older than other ended sessions in the same folder, the resulting card used to drop into the ended bucket sorted by `startedAt` desc - which placed it mid-bucket among other 14 h-old ended sessions, invisible to the user who just acted on it. The client now sorts the ended bucket by `(endedAt ?? startedAt)` descending so the most-recently-ended card surfaces at the top regardless of cause. Symmetrically, the server's user-intent resume branch now calls `sessionOrderManager.moveToFront(cwd, id)` instead of `insert-if-absent`, so repeated `end → resume → end → resume` cycles always land the just-resumed card at index 0 of the alive tier. Bridge auto-reattach on dashboard reboot is unchanged - it remains gated by `pendingResumeIntents` and never mutates the order. No protocol changes; the existing `sessions_reordered` broadcast carries the new order. (top-of-tier-on-status-change)
- **Desktop session-header back arrow now always lands somewhere visible.** Three closely related bugs are fixed: (1) cold loads / hard refreshes / deep links / post-server-switch state where browser history has only one entry no longer turn the back click into a silent `window.history.back()` no-op; (2) clicking a sidebar OpenSpec artifact letter, README link, or pi resource link while on `/settings` or `/tunnel-setup` no longer opens the overlay invisibly behind the JSX gate - the URL-route view auto-closes (navigate to `/`) before the overlay is set; (3) when multiple content-area overlays are simultaneously set, each back click peels exactly one in priority order until reaching the landing page. The desktop back-arrow now dispatches through a new `useDesktopBack` hook backed by a pure `selectDesktopBackTarget` helper that mirrors the priority chain mobile's inline `onBack` switch already uses, pinned by a 256-combination parity test. Mobile is untouched. (fix-desktop-back-navigation)
- **Local-path package installs no longer orphan their spinner.** The client package queue (`packages/client/src/lib/package-queue.ts`) was matching `package_operation_complete` strictly by `operationId`, but the WebSocket frame can arrive before `fetch()` resolves the HTTP response that carries the id (consistently for fast local-path installs that have no network round-trip; intermittently for small/cached npm packages). The completion was silently dropped, the spinner stuck on "Installing...", and the single-flight queue jammed for every subsequent operation until page reload. The new `matchesRunning(opId, source)` predicate falls back to `source` matching while `running.operationId` is still `null`, then prefers `operationId` once the HTTP response sets it. The same fix applies to `package_progress`. Three new tests in `package-queue.test.ts` lock down the reverse arrival order. (fix-local-path-install-spinner)
- ChatView: fixed a race during multi-batch `event_replay` that caused uncached session switches to land mid-conversation with the floating scroll-to-bottom button visible. `handleScroll` now ignores onScroll measurements that follow our own programmatic `scrollTo` for a ~150 ms window, so growing `scrollHeight` between batches no longer flips `isNearBottom` to false. (fix-chat-scroll-race-during-replay)
- Mobile session header and session card now show a read-only `📎 <change>` chip when an OpenSpec proposal is attached - previously the attached state was hidden behind the paperclip popover. The auto-rename rule on attach/detach is now idempotent across all three code paths (browser WS handler, REST endpoint, and the auto-detect activity branch in `event-wiring.ts`): detach reverts the name only when it was auto-set, and re-attach to a different change re-tracks the new name without overwriting user customisations. **Release-test reminder**: run the 6-step manual mobile QA matrix from `openspec/changes/fix-mobile-attach-proposal-display/tasks.md §6` before next release. (fix-mobile-attach-proposal-display)
- **External links in chat content no longer strand the dashboard view.** Clicking a URL emitted by the agent (or any other markdown-rendered link) used to navigate the dashboard's only window to the external page in Electron and installed PWAs - neither shell has a URL bar or a back button, so users had to force-quit or reload to recover (reported as #13). External links now open in your real system browser (Electron) or a new tab (browser / PWA). Same-origin navigation (e.g. the `/auth/login?return=...` redirect) is untouched. Two defense-in-depth layers: `MarkdownContent` renders external `<a>` with `target="_blank" rel="noopener noreferrer"`, and the Electron shell registers `setWindowOpenHandler` + `will-navigate` guards that route any remaining external URL through `shell.openExternal`. A repo-level lint prevents future client code from slipping bare external anchors in. See change: `harden-external-link-handling`.

## [0.4.1] - 2026-04-27
### Added
- **Build-time tool registry coverage for `electron` and `node-pty`.** Both packages are now registered in the dashboard's `ToolRegistry` (`override` → `bare-import` → optional `managed` strategy chain), and a new shell-callable resolver wrapper at `packages/shared/bin/pi-dashboard-resolve-tool.cjs` exposes registry resolution to CI workflows and Dockerfiles without requiring the shared package's TS build. CI's linux/arm64 electron rebuild step (`publish.yml`) and the cross-platform Docker electron rebuild step (`Dockerfile.build`) both now go through the wrapper, so npm workspace hoisting changes can no longer break releases (this was the root cause of the v0.4.0 release crisis). See change: `register-build-time-tools`.

### Changed
- **Root postinstall (`scripts/fix-pty-permissions.cjs`) is now hoist-aware.** Replaces the hardcoded `node_modules/node-pty/prebuilds` path with `require.resolve("node-pty/package.json")`, mirroring the registry's `bare-import` strategy. Previously failed silently on every fresh install of the root workspace, leaving `node-pty`'s `spawn-helper` without execute permission and producing `posix_spawnp failed` at terminal-spawn time. See change: `register-build-time-tools`.

### Fixed
- **Per-message Fork (⤘) now includes the clicked message in the new session.** Previously, clicking the per-message Fork button on either a user or assistant chat bubble produced a forked session whose history ended one entry BEFORE the bubble that was clicked. Root cause: pi 0.69+ awaits extension handlers BEFORE running `sessionManager.appendMessage`, so the bridge's `queueMicrotask`-based deferral resolved inside the awaited dispatcher and read the *previous* leaf via `getLeafId()`. The dashboard pins `pi >= 0.70.0`, so this affected every supported pi version. Fix: bridge now (1) stamps a `nonce` on `message_start`/`message_end` events instead of relying on `getLeafId()` for live emissions, (2) defers the `message_end` send via `setTimeout(0)` (macrotask) so pi has time to mutate `event.message.id` in place and the wrapped `appendMessage` to record the id, (3) emits a new `entry_persisted { entryId, nonce }` event after each successful append so the client reducer can back-fill the user-message bubble's `entryId`. The fork pipeline (`createBranchedSessionFile` + `pi --fork`) is unchanged - once the entry id is correct, it works. Tests: `packages/extension/src/__tests__/bridge-entry-id-pi-070.test.ts`, `packages/server/src/__tests__/fork-jsonl-roundtrip.test.ts`, `packages/shared/src/__tests__/state-replay-entry-id.test.ts`. See change: `fix-per-message-fork`.
- **New repo-level lint test prevents reintroduction of hardcoded `node_modules/<dep>` paths.** `packages/shared/src/__tests__/no-hardcoded-node-modules-paths.test.ts` scans the migrated build-time files for `node_modules/electron` and `node_modules/node-pty` substrings and fails `npm test` with a `file:line:col` citation. Mirrors the existing `no-direct-process-kill.test.ts` / `no-raw-node-import.test.ts` lint pattern. See change: `register-build-time-tools`.

## [0.4.0] - 2026-04-24

### Added
- **Per-session chat input drafts + bash-style history recall.** In-progress chat text is now preserved per session when you navigate away from the chat view (Settings, OpenSpec previews, file diffs, pi-resources) and survives across dashboard reloads via `localStorage`. Switching sessions cleanly isolates drafts so text no longer leaks from one session into another. Within a session, `ArrowUp` / `ArrowDown` walks your previously sent prompts (newest first, consecutive duplicates collapsed) - press `Escape` mid-history to restore your in-progress draft. See change: `chat-input-draft-and-history`.
- **Hot-reload for custom LLM providers + "Test" button.** Adding, editing, or removing a provider in **Settings → Providers** now takes effect immediately across every running pi session - no reload needed. The new **Test** button sends a probe request to the configured endpoint and surfaces HTTP status + response preview so misconfigured keys / URLs are obvious before you try to chat. Previously the bridge only read `providers.json` once at startup, so new providers stayed invisible until a full session restart. See change: `hot-reload-custom-providers`.
- **Single-dashboard-per-HOME advisory lock.** Two `pi-dashboard` processes sharing the same `HOME` directory would race on `~/.pi/agent/settings.json`, `.meta.json` files, PID registries, and Zrok tunnel reservations - occasionally corrupting state or SIGTERM-ing each other's child processes. A new per-HOME advisory lock detects a running sibling and hands off cleanly (via discovery + attach) instead of starting a second conflicting instance. See change: `single-dashboard-per-home`.

### Changed
- **Dashboard `/reload` now works for headless pi sessions.** Previously the bridge extension could only trigger `session.reload()` after a human had invoked `/__dashboard_reload` once in pi's TUI - making it unreachable on headless-spawned sessions. The dashboard now kills the old process and respawns it with `pi --session <file>`, producing the same observable effect (same `sessionId`, same entries) without requiring TUI interaction. `npm run reload` and the dashboard reload button now work uniformly across TUI and headless sessions. See change: `headless-reload-via-respawn`.

### Fixed
- **Trusted-network dashboard access works again without OAuth configured.** After the earlier `consolidate-trusted-networks` change repointed the Settings UI from `config.trustedNetworks` to `config.auth.bypassHosts`, users without an OAuth provider lost remote LAN access: entries added via the UI were silently dropped on save, hand-written entries were ignored at load, and the WebSocket upgrade guard kept blocking even after a save succeeded. Three bugs fixed together (UI-save persistence, config-load gate, runtime guard refresh) so adding a trusted network via the Settings UI now takes effect immediately without a server restart or an OAuth provider. See change: `fix-trusted-networks-no-oauth`.

### Performance
- **OpenSpec polling no longer pegs every CPU core every 30 seconds.** Polling across many pinned directories previously spawned dozens of `openspec` child processes simultaneously (one per change, per directory, per tick) - producing ~10-second 100% CPU bursts on workstations with many active changes. Polling now uses per-directory `mtime`-gated change detection (skips unchanged trees entirely), a shared concurrency semaphore (max N parallel spawns across all directories), and deterministic per-directory jitter to spread the work. Configurable via new `openspec.*` keys in `~/.pi/dashboard/config.json` (`pollIntervalSeconds`, `maxConcurrentSpawns`, `changeDetection`, `jitterSeconds`). Zero functional change; same poll results, orders-of-magnitude less CPU. See change: `optimize-openspec-poll-burst`.

### Fixed
- **`pi-dashboard start` and auto-start no longer crash with `ERR_UNSUPPORTED_ESM_URL_SCHEME` when the dashboard source lives on a non-C: Windows drive** (e.g. `B:\Dev\pi-agent-dashboard`). Previously the `fix-windows-server-parity` change wrapped only the `--import <loader>` argument as a `file://` URL; the entry-script argument (`<cli.ts>` position) was still passed as a raw Windows path. Node's ESM loader parses both positions as URLs, and its drive-letter heuristic has gaps on `A:`, `B:`, and other less-common drive letters, causing Node to interpret the drive letter as a URL scheme (e.g. `b:`) and reject it. All four server-spawn call sites (`packages/server/src/cli.ts`, `packages/extension/src/server-launcher.ts`, `packages/electron/src/lib/server-lifecycle.ts`, `packages/server/src/restart-helper.ts`) now route through a new `spawnNodeScript` helper / `toFileUrl` wrapper in `packages/shared/src/platform/node-spawn.ts` that URL-wraps both the loader and entry positions unconditionally. A repo-level lint test (`no-raw-node-import.test.ts`) prevents future spawn sites from regressing. See change: `fix-windows-entry-script-url`.
- **Custom-provider models now register with accurate `contextWindow`, `maxTokens`, `reasoning`, and `cost`** sourced from pi's model registry via `modelRegistry.find()` (captured from `ctx.modelRegistry` at the first `session_start` event). Previously every discovered model was hardcoded to 200k context / 16k maxTokens / no reasoning / `$0` cost - silently wrong for every proxied frontier model. E.g., `proxy/cc/claude-opus-4-7` now correctly reports its 1M context window instead of 200k, surfaces the thinking-level UI (reasoning capable), and tracks cost against Anthropic's Opus 4.7 pricing. Common proxy prefixes (`cc/`, `anthropic/`, `openrouter/openai/...`) are stripped before lookup so prefixed ids resolve to the same registry entry as the bare id. When the registry is unreachable or has no match, api-appropriate fallbacks apply (`anthropic-messages` → 200k/64k, `google-generative-ai` → 1M/65k, `openai-completions` → 128k/16k) - all keeping `input: ["text","image"]` so the image-capable-by-default behavior is preserved. The `session_start` handler also re-invokes `pi.setModel(refreshed)` for the currently-selected model after re-registration, so pi's internal `supportsThinking()` check sees `reasoning: true` instead of the pre-enrichment snapshot. Zero new dependencies; zero `providers.json` schema changes; zero impact on built-in / OAuth providers. See change: `enrich-custom-provider-model-metadata`.
- **Thinking level selector stays in sync across UI surfaces.** Previously clicking a thinking level in the bottom StatusBar updated the session card but not the StatusBar itself (which snapped back to `off`), because the server's `session_updated` broadcast only patched the `sessions` Map while the StatusBar reads `sessionStates[id].thinkingLevel` first. The client-side `session_updated` handler now mirrors `thinkingLevel` / `model` fields into `sessionStates` as well, so both surfaces update together. See change: `enrich-custom-provider-model-metadata`.

### Changed
- **Custom-provider models discovered via `~/.pi/agent/providers.json` now advertise image input capability by default**, so pasted images reach the upstream model instead of being stripped client-side by pi-ai's `downgradeUnsupportedImages`. Vision-capable models (Claude Opus 4.x, GPT-4o, Gemini 2+, OpenRouter multimodals) handle images correctly out of the box. Modern text-only models (GLM, MiniMax, etc.) return a polite "no image visible" reply; legacy text-only models (gpt-3.5-turbo, vanilla gpt-4) surface the upstream 400 error. Built-in / OAuth providers are unchanged - their capabilities still come from pi-ai's `models.generated.js`. See change: `enable-image-input-custom-providers`.

### Added
- **Auto-install pi on first `pi-dashboard` run** (degraded-mode first-run).
  When the server starts and `ToolRegistry.resolve("pi")` fails, it now flips
  `bootstrapState` to `installing`, runs a background `bootstrapInstall` into
  `~/.pi-dashboard/` (extracted from the Electron installer into the shared
  `@blackbelt-technology/pi-dashboard-shared/bootstrap-install.js` module),
  auto-registers the bridge extension on completion, and flips state back to
  `ready`. The UI renders a new `BootstrapBanner` above the main layout
  (`Installing pi...` while in progress, `pi install failed - [Retry]` on error,
  upgrade hints when the resolved pi version is below the compatibility
  range declared in `packages/server/package.json` `piCompatibility`). New
  `pi-dashboard upgrade-pi` subcommand upgrades `@mariozechner/pi-coding-agent`
  via the same shared installer, delegating to a running dashboard when
  present. Session spawn is queued during installs via the new
  `bootstrap-queue` (runs once status flips to `ready`); `/api/pi-core/*`,
  `/api/pi-resources`, and `POST /api/bootstrap/upgrade-pi` all 503/202 as
  appropriate. Extension is shipped as a runtime dep of
  `pi-dashboard-server` so `findBundledExtension` resolves it via
  `require.resolve` when installed via `npm i -g pi-dashboard`. See change:
  `unified-bootstrap-install`.

- **Bootstrap resolution harness** - in-memory (memfs-backed) test harness
  for the dashboard's bootstrap resolution: `ToolRegistry` strategy chains
  + bridge-extension registration across install mechanics, platforms, and
  HOME/path drift. Fail-closed scenario cube (3 platforms × 5 dash-locations
  × 6 pi-states × 4 settings-states × 3 env-states = 1080 cells) enforces
  that every new combination is either tested or explicitly skipped with a
  reason. Captures the current Windows `npm i -g pi-dashboard` bug (B1) as a
  trail snapshot so the fix in `unified-bootstrap-install` will flip visibly.
  Run via `npm run test:bootstrap`. No runtime behavior change; purely a
  regression-prevention layer. Prerequisites: `StrategyDeps` gains
  `resolveModule(id, from)` injector, `managed-paths.ts` exports
  `getManagedDir`/`getManagedBin` getters alongside existing constants,
  `ToolRegistry` accepts an optional `PlatformEnv` context,
  `registerBridgeExtension` accepts `{ homedir }` override - all
  backwards-compatible. See change: `bootstrap-resolution-harness`.

- **Offline first-run install for the Electron app** (opt-in). Release Electron builds now bundle a per-platform npm cacache containing pinned versions of `pi-coding-agent`, `openspec`, and `tsx` (plus all transitive dependencies) inside `resources/offline-packages/` - ~50 MB gzipped per installer. On first launch, the wizard extracts the tarball to `~/.pi-dashboard/.offline-cache/`, verifies its SHA-256 against the embedded manifest, runs ONE `npm install --offline`, then deletes the cache to reclaim ~140 MB. No network access is required. On SHA-256 mismatch or any cache-install failure the wizard aborts - there is **no silent fallback to `registry.npmjs.org`** (deterministic offline contract). When the bundle is absent (dev builds, opt-in flag off) the previous per-package registry install flow runs unchanged. New Doctor row "Offline packages bundle" shows target platform, pinned versions, and SHA-256 prefix. Gated on `BUNDLE_OFFLINE_PACKAGES=1` in CI; pins live in `packages/electron/offline-packages.json`. See change: `electron-offline-bundled-packages`.
- **Bundled first-party extensions in the Electron installer** (opt-in). A new `BUNDLED_EXTENSION_IDS` manifest in `@blackbelt-technology/pi-dashboard-shared` drives a build-time bundler (`packages/electron/scripts/bundle-recommended-extensions.sh`, gated by `BUNDLE_RECOMMENDED_EXTENSIONS=1`) that clones each listed extension into `packages/electron/resources/bundled-extensions/<id>/` with SPDX-license and 15 MB size-budget enforcement. At first launch, `installBundledExtensions()` copies each bundled tree into pi's git cache (`~/.pi/agent/git/<host>/<path>/`), runs `npm install --omit=dev` if needed, and registers the original git URL in `~/.pi/agent/settings.json` so pi's later `update()` can re-resolve upstream. The wizard renders distinct "Bundled ✓" / "Installed" badges. Release CI (`publish.yml`) runs the bundler before `bundle-server.sh` on macOS, Linux, and Windows runners and emits a per-platform size breakdown to the workflow summary. First-party scope: currently `pi-anthropic-messages` (and `pi-flows` once its repo adds a SPDX-conformant license). See change: `bundle-first-party-extensions`.
- **Windows cross-platform parity** - fresh-install dashboard now
  starts and runs correctly on Windows 10/11. Adds `netstat`/`taskkill`
  equivalents for every Unix-only `lsof`/`kill` path: `cli.ts`,
  `/api/restart`, `pi-dashboard stop`, terminal X button, tunnel
  cleanup, and headless-session tree-kill all route through shared
  `platform/process` helpers that select the correct per-OS strategy.
- **`packages/shared/src/platform/` primitive module** - single source
  for cross-OS behavior. `binary-lookup` (`where`/`which` + `.cmd`
  extension + login-shell fallback), `process` (findPortHolders,
  killProcess, killPidWithGroup, isProcessAlive), `process-scan`
  (pgrep vs tasklist), `shell` (COMSPEC vs SHELL), `commands`
  (openBrowser, isVirtualMachine), `paths` (OS-aware normalization +
  multi-drive invariants), `exec`/`runner` (subprocess execution with
  `windowsHide:true` baked in). Every helper takes optional
  `platform: NodeJS.Platform` injection so tests exercise both branches
  without mutating `process.platform`. Enforced by three lint-style
  tests: `no-direct-child-process`, `no-direct-process-kill`,
  `no-direct-platform-branch`.
- **`ToolRegistry` binary + module resolution** - single-source resolver
  for every external binary/module (pi, pi-coding-agent, openspec, npm,
  node, tsx, git, zrok, pi-dashboard). Ordered strategy chain per tool
  (override → bare-import → managed → npm-global → where), per-resolution
  diagnostic trail, in-memory cache, override-aware. REST API at
  `/api/tools*` with a new **Settings → Tools** section for inspecting
  resolution trails, setting overrides, and exporting diagnostics.
- **Node version preflight (`node-guard`)** - server refuses to start
  on Node versions affected by nodejs/node#58515
  (v22.0-v22.17 + v24.1-v24.2) with a clear upgrade message. Bumps
  `engines.node` to `>=22.18.0`.
- **Bridge extension polish** - server-readiness wait now blocks
  indefinitely with child-exit detection (no arbitrary timeout); launch
  progress renders via `pi-tui` Loader widget; spawn failures surface
  as `spawn_error` browser messages with the log path.
- **WSL-tmux probe cache** - per-server-lifetime cache eliminates the
  per-spawn cost of detecting the WSL tmux wrapper.

### Changed
- **Electron doctor/dependency-detector** migrated to `ToolRegistry`
  (drops direct `where`/`which` shelling out). `loadPiPackageManager()`
  now delegates module resolution to `ToolRegistry.resolveModule`.
- **PathPicker** uses OS-aware separator (`withTrailingSep`) and
  `parsePathInput` so Windows drive-letters (`B:`) are handled as
  drive roots, not cwd-relative paths.
- **`spawnDetached`** gained an explicit `detach?: boolean` option
  (default `true`). pi-session spawns now pass `detach:false` so the
  child is tied to the parent's libuv Job Object - no cmd.exe console
  flash on Windows and the child terminates when the parent exits.
- **`useWindowsRedirect` gate** tightened to require
  `stdinMode === "ignore"`; libuv only honors `CREATE_NO_WINDOW` when
  every stdio handle is ignored, and a piped stdin would otherwise
  allocate a visible console.

### Fixed
- **`npm install @blackbelt-technology/pi-agent-dashboard` now works in a
  fresh environment.** The 0.3.0 release on npm was unresolvable: the root
  tarball declared three workspace sub-packages as `dependencies`
  (`pi-dashboard-extension`, `pi-dashboard-server`, `pi-dashboard-web`), but
  those packages were never published to the registry because
  `.github/workflows/publish.yml` ran `npm publish` without `--workspaces`.
  Any clean-environment `npm install` - including `pi install
  npm:@blackbelt-technology/pi-agent-dashboard` - failed with E404 on the
  sub-dependencies. This release publishes the complete runtime package set
  (`root`, `-shared`, `-extension`, `-server`, `-web`) in lockstep, with
  inter-package dependency specifiers synchronised to the current version
  by a new `scripts/sync-versions.js` helper that runs between the version
  bump and the publish step. `packages/electron` remains `"private": true`
  and continues to ship as native installers (DMG/DEB/AppImage/EXE)
  attached to the GitHub Release, not via npm.
- **Bridge auto-registration path math** was off by one - fresh
  installs silently failed to register the dashboard bridge in pi's
  `~/.pi/agent/settings.json` because `baseDir` resolved to
  `<repo>/packages/` instead of `<repo>/`. Fix uses three `..` instead
  of two; adds success/failure log lines so future regressions surface
  loudly.
- **Extension server CLI resolution** in installed npm layouts -
  `resolveServerCliPath()` used sibling-path arithmetic that produced
  `@blackbelt-technology/server/src/cli.ts` (missing the
  `-dashboard-server` suffix) in the installed tree. Now uses
  `require.resolve('@blackbelt-technology/pi-dashboard-server/...')`
  which works in both monorepo and installed layouts.
- **Client directory resolution** in installed layouts - the server
  returned "No client build found" on installed packages because
  `clientSearchPaths[0]` used nested-`node_modules` arithmetic.
  Prepended a `require.resolve` path that works regardless of hoist.
- **Terminal X button on Windows** - now routes kill through
  `taskkill /F /T` with fallback cleanup so the whole process tree
  terminates.
- **Zrok scavenge on Unix** - `scavengeOrphanZrokProcesses` now kills
  the full process group (negative PID) so zrok's worker children
  die with it; Windows path unchanged (taskkill `/T` already tree-kills).
- **node-pty permissions in bundles** - hoist-aware permissions fix
  lands on all packaged Electron bundles (DMG / AppImage / NSIS).

### Deprecated
- **Direct `node:child_process` imports and `process.kill` calls**
  outside the `platform/` module are now architecturally forbidden
  (enforced by lint-style tests). Migrate to
  `@blackbelt-technology/pi-dashboard-shared/platform/exec` and
  `.../platform/process` respectively, or mark legitimate opt-outs
  with `// ban:child_process-ok` / `// platform-branch-ok`.

## [0.3.0] - 2026-04-20

### Added
- **LandingPage onboarding** - empty-state main pane renders three
  guided steps (1 Setup credentials → 2 Add folder → 3 Start session)
  with live state; each step collapses to a compact ✔ row once
  satisfied so returning users see a status strip rather than a wall
  of onboarding. Credentials detection consults both `/api/providers`
  (baseUrl + apiKey config) and `/api/provider-auth/status` (pi OAuth
  / auth.json), so OAuth-only setups count.
- **OpenSpec session-card lifecycle UI** - the attached-change row
  now shows an explicit `ChangeState` pill (PLANNING / READY /
  IMPLEMENTING / COMPLETE), a `Tasks N/M` button that opens a popover
  for toggling individual `tasks.md` checkboxes (with
  optimistic-concurrency line tokens), and an overflow `⋯` menu with
  **Archive anyway** for when artifacts are authored but
  manual-verification tasks remain unchecked. Bulk Archive moved to
  unattached sessions only.
- **Recommended extensions** - new *Packages* tab surfaces a curated
  set of pi extensions (`pi-anthropic-messages`, `pi-subagents`,
  `pi-flows`, `pi-web-access`, `pi-agent-browser`) with
  install/uninstall actions and live npm/GitHub enrichment. Missing
  *required* extensions trigger a top-of-page banner. The first-run
  wizard gained a matching step with already-installed entries greyed
  out.
- **Pi core version checker + updater** - header badge counts
  available updates for pi ecosystem core packages (pi, pi-dashboard,
  pi-model-proxy, ...). A *Packages* settings section lists current →
  latest with per-package and "Update All" actions, live progress,
  and automatic session reload on success.
- **`ask_user` batch method** - new `{method: "batch", title,
  questions: [...]}` shape asks multiple related questions in one
  dialog; sequential execution via existing `ctx.ui.*` primitives,
  mid-batch cancellation returns partial results with
  `cancelled: true`. Forgiving argument coercion handles common LLM
  drift shapes (stringified `questions`, `input_type` wrapper
  flattening, `{label, value}` options, `header` / `question` →
  `title`). Backward compatible - existing single-method shapes
  unchanged.
- **Image paste in the OpenSpec explore dialog** - drop or paste
  screenshots directly into the explore prompt, matching the main
  command input (shared `useImagePaste` hook and `ImagePreviewStrip`
  component).
- **Error banner** - long LLM errors collapse to a summary line with
  *Retry* and *Copy* buttons; full detail expands on demand.
- **Model selector** - provider filter and multi-token typeahead
  search in the model picker; the same `ModelSelector` component now
  drives the default-model setting in *Settings*.
- **Anthropic payload transform extension** for the main session,
  delegating the transform to the shared `@pi/anthropic-messages`
  package.
- **Persistent editor PID registry** - spawned `code-server`
  processes are recorded to `~/.pi/dashboard/editor-pids.json`. On
  server boot, orphans from prior non-graceful exits (SIGKILL, crash,
  OOM, force-quit) are detected via cmdline ownership check and
  terminated (SIGTERM → 1 s grace → SIGKILL), freeing their bound
  port and `--user-data-dir` lockfile so next-click editor spawns
  don't collide.
- **Public marketing site** at `/site` (Astro + Tailwind + MDX +
  Preact), deployed to GitHub Pages via
  `.github/workflows/deploy-site.yml` with a 50 KB gzipped JS budget
  enforced in CI.
- **Cross-platform QA VMs** - new `qa/` Packer-based harness for
  Ubuntu / Windows / macOS base images plus clone → boot → test →
  destroy lifecycle scripts (`make build-*`, `make test-*`,
  `make manual-*`) to verify clean-state installation and runtime
  across platforms from a single command.

### Changed
- **Provider auth flow** - saving credentials now broadcasts
  `credentials_updated` to all sessions, refreshes the model
  registry, and pushes updated models to every connected client; the
  model selector updates in place with no manual reload. The OAuth
  device flow replaced its auto-popup with an explicit button so the
  browser no longer blocks it.
- **Path picker** - directory filtering moved server-side via a new
  `q` query param on `GET /api/browse` with 4-tier ranking
  (exact > prefix > word-boundary > substring), applied *before* the
  200-entry cap so best matches always survive. Client input is
  debounced with in-flight cancellation. Enter follows a strict state
  machine (exact > unique prefix > highlighted row), and a new
  `POST /api/browse/mkdir` endpoint creates folders inline.
- **Bundle size + HTTP compression** - web client is manually split
  into vendor chunks (React, markdown, syntax-highlighter,
  git-diff-view, xterm, dnd-kit, utilities), dropping the main chunk
  from 3.1 MB to ~570 KB (~150 KB gzipped). Fastify now compresses
  responses through `@fastify/compress` (gzip + deflate, 1 KB
  threshold); Brotli is intentionally disabled because the zrok free
  proxy stream-resets `content-encoding: br` responses under parallel
  browser load.
- **Sidebar brand mark** - the literal `π` glyph is replaced by an
  inline-SVG `PiLogo` component (`fill="currentColor"`, transparent
  background) that inherits theme colors. Applied to both
  `SessionList` (desktop) and `SessionSidebar` (alternate).
- **"Working" session indicator** - cards in the working state now
  render an animated diagonal barber-pole stripe alongside the
  existing opacity pulse, making working vs. waiting-on-user
  unambiguous at a glance. `prefers-reduced-motion` disables the
  animation but keeps the static stripes as a state cue.
- **Pin-folder button** - now reads `📌 Add folder` (tooltip: "Pin a
  folder to the sidebar") instead of the icon-only `📌+`.
- **Folder action bar** - removed the deprecated *+Terminal*
  quick-create button; use the *Terminals* tab instead.
- **File search** - replaced the `fd` binary dependency with a
  native Node.js directory walk, removing a platform-specific binary
  and simplifying Windows / portable packaging.

### Fixed
- **Test suite green baseline + jsdom unhandled errors** - restored a zero-failure `npm test` baseline (38 failing tests → 0; 2143 passed, 8 documented `.skip`s carrying `TODO(fix-failing-tests-followup)` markers). Fixes span assertion drift (auto-attach, PiResourcesView, SessionList, config, SessionCard), environment drift (git `master` → `main`, `os.homedir()` browse fixtures), component selectors (PinDirectoryDialog), and timing-flake skips in auto-shutdown / ws-ping-pong / session-lifecycle-logging. Also eliminated three vitest unhandled errors caused by jsdom gaps: `CommandInput` now optional-calls `scrollIntoView?.()`, and `QrCodeDialog` wraps `QRCode.toCanvas(...)` in `Promise.resolve(...).catch(...)` so headless-canvas rejections and `vi.fn()` mocks returning `undefined` no longer surface as "Errors 3".
- **Electron terminal spawn on macOS** - `node-pty`'s `spawn-helper` binary was shipped without execute permission in Electron bundles (npm hoisting skipped the postinstall fix), causing silent `posix_spawnp failed` errors. Added three-layer defense: build-time `chmod +x` + quarantine removal in `bundle-server.sh`, and a runtime permission fix in `createTerminalManager()` as fallback.
- **Zrok tunnel reliability** - eliminated stale
  `https://<token>.share.zrok.io` URLs returning 404 or "bad
  gateway!" caused by reservation leaks across restarts.
  `createTunnel()` is now serialized (concurrent calls share one
  in-flight promise), so UI double-clicks and the startup-auto /
  `/api/tunnel-connect` race no longer spawn parallel `zrok share`
  processes. The reserved-share retry is capped at 1 attempt and
  explicitly releases the old token before reserving a new one; the
  timeout path escalates SIGTERM → SIGKILL after a 2 s grace and
  releases just-in-time-reserved tokens; `POST /api/restart` and
  `POST /api/shutdown` now call `deleteTunnel(config.port)` before
  exit instead of bypassing the graceful-shutdown path; and an
  orphan-process scavenger sweeps any stray
  `zrok share ... --override-endpoint http://localhost:<port>` agents
  that escaped pid-file tracking (runs on startup whenever the zrok
  binary is present, even in `--no-tunnel` mode).
- **Browser `ERR_ABORTED 500` on every asset over a zrok tunnel URL**
  - Vite emits `<script type="module" crossorigin>`, which forces
  browsers to request assets in CORS mode even same-origin; the
  server's CORS callback threw on unknown origins and
  `@fastify/cors` surfaced that as HTTP 500. The active tunnel URL
  and any `*.share.zrok.io` host are now auto-allowed, and unknown
  origins return `cb(null, false)` (no CORS headers, no 500) instead
  of throwing. Pre-compressed (`.gz`) sibling files are also now
  generated at build time and served by `@fastify/static` with
  stable `Content-Length` headers, avoiding streaming-compression
  edge cases in intermediate HTTP/2 proxies. (curl kept working
  throughout because it never sent an `Origin` header.)
- **Portable Windows + packaging** - `pi-coding-agent` is now
  resolved from the managed install under
  `~/.pi-dashboard/node_modules/` instead of expecting a system
  install, so portable zips work out of the box. The `node-pty`
  permissions fix is now hoist-aware (works regardless of which
  workspace triggered `npm install`).
- **Prompt templates** - resolved from global skills and installed
  packages in addition to the local project; template names are
  split on any whitespace so multi-line arguments work.
- **Packages UI freshness** - installed-packages list auto-refreshes
  after install / remove / update operations (no more stale counts);
  server now broadcasts `pi_core_update_complete` so the header
  badge refetches and clears.
- **Session fork + replay rendering** - leaf registry fix so forked
  sessions resolve their parent `entryId` correctly; assistant text
  in replay / fork messages now renders instead of showing an empty
  separator.
- **Terminal UX** - new terminal tabs auto-focus when created and
  the UI navigates to the folder view.
- **Miscellaneous** - Roles edit from the dashboard works again;
  `ask_user` argument validation rejects malformed payloads instead
  of silently misbehaving; the browser gateway logs handler errors
  instead of swallowing them.

### Docs
- README updated with Electron standalone install instructions,
  monorepo paths, and new feature callouts.
- OpenSpec proposals added for the dashboard-ux-fixes batch and the
  explore-dialog image-paste change.

## [0.2.0 - 0.2.9] - 2026-04-13 - 2026-04-16

*Initial public releases - installer and cross-platform CI hardening.*

These versions were primarily focused on getting CI to reliably produce
installers across macOS, Linux, and Windows (including arm64). The only
user-visible items worth calling out:

- npm package renamed to `@blackbelt-technology/pi-agent-dashboard` to match
  the GitHub repository (v0.2.1).
- Windows release artifacts now include a ZIP and a portable `.exe` in
  addition to the NSIS installer (v0.2.3).
- arm64 release artifacts added for Linux and Windows (v0.2.6).
- AppImage builds now work on Linux thanks to `libfuse2` in the CI image
  (v0.2.0).
- Docker cross-platform build pipeline added for producing Linux + Windows
  installers from macOS (v0.2.5).

For per-commit detail, see the Git history
(`git log v0.2.0..v0.2.9`).
