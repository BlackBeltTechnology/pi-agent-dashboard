# Settings UX audit: synthesis

Sources:
- `naive-walkthrough.md`: an agent with no prior context clicked through a fresh isolated dashboard (temp HOME, :8300, 2026-12-01). 62 screenshots in `screens/`.
- Feature inventory (Explore agent, read-only source pass): every settings surface, save model, field-kit adoption and editor. It is condensed in §3 below and is the KEEP-ALL-FEATURES checklist.
- Security-friction map (Explore agent, specs + source + archived changes + closed issues): condensed in §4.

Severity follows Nielsen 0–4 (nngroup.com/articles/how-to-rate-the-severity-of-usability-problems). Each finding cites the rule it breaks.

## 1. Findings ranked by severity

| # | Sev | Finding | Evidence | Rule broken |
|---|---|---|---|---|
| F1 | 4 | First load is locked: "This browser is not authorized for local control … `pi-dashboard open`". "Connect a provider" then ends in "Failed to load settings". Security says "Localhost is always open". A lost cookie locks the user out again. | screens 00, 03, 05 | Nielsen #9 (help users recover from errors), #4 (consistency) |
| F2 | 4 | A fake API key counts as "Credentials configured" and the checklist says "3 of 3 done". The first chat returns raw JSON `401 invalid x-api-key` with no link to the fix. | 14, 23 | Nielsen #1 (visibility of system status), #5 (error prevention) |
| F3 | 4 | The overlay flaps between `/settings` and `/settings/general` about every 8 s after keys go to an unfocused JSON editor. Deep links abort. Only closing the tab recovers. This is a bug, not a design issue. Fix it separately. | §3 of walkthrough | Nielsen #3 (user control) |
| F4 | 3 | 46 rail items: 25 core + 21 plugin. There is no search, and the last block has no heading. Synonyms overlap: Add-ons / Plugins / Extensions / Packages / Skills; Gateway vs Chat Gateway; Roles twice; Skill Atlas twice. Test fixtures are visible to users. | 44, 45, 62 | Hick's law, Miller's law, Nielsen #8 (minimalist design) |
| F5 | 3 | The "Also trust this folder in pi" box is pre-checked and re-checks itself after the user unchecks it. Adding a non-repo folder triggers an unprompted "Run worktree-init hook? gate: false / command: true". | 16, 17, 20 | Nielsen #5, #2 (match the real world); secure-by-default |
| F6 | 3 | General is 54 toggles and about 4000 px tall. One sentence repeats 7 times. About 30 ALL-CAPS card-section switches have no preview. The folder version of the same settings has a preview and tri-state choices. | 33, 33b, 72 | Nielsen #8, Gestalt proximity, progressive disclosure (NN/g) |
| F7 | 3 | "Default model" lives in 4 places that disagree (pi settings, Sessions, Providers ▸ API Proxy, Model roles). Remote access is spread over 5 places (Server, Gateway, Security, Access, the header menu). | 31, 34, 35, 37–39 | Nielsen #4, single source of truth |
| F8 | 3 | The theme is not in Settings at all; it is only in the header popover. Resources ▸ Themes lists pi TUI themes, which looks like the dashboard theme. | 51, 75 | Nielsen #2, #6 (recognition over recall) |
| F9 | 3 | Four save models: silent autosave, Save bar, in-body Save, and a JSON editor with no visible Save or validation. Nothing shows "Saved". | 32b, 60, 73 | Nielsen #1, #4 |
| F10 | 3 | Phone: no onboarding checklist. The 46-tab strip has no group labels and does not scroll to the active tab. The folder actions menu is cut off. Restart is always one tap away. | 80–82, 70 | WCAG 2.4.7 / 1.4.10 reflow, Fitts's law |
| F11 | 2 | Jargon wall, verbatim: "No provider catalogue has arrived from a pi session yet", "Second Port … path-prefix-less base URLs", "PROVISIONING REQUESTS", "om.* memory telemetry", "GLOBAL HARNESS PATHS", "mtime", "Jitter", "save it as enforce", raw config keys under every pi setting. | many | Nielsen #2 |
| F12 | 2 | State contradicts itself: the header says "Local Offline" while working; HTTP Port shows 8000 on :8300; "Enable Gateway" is on while the Gateway page says "Not connected"; "No API keys yet" shows under a just-added key. | 04, 34, 37, 14 | Nielsen #1 |
| F13 | 2 | Directory Settings is a separately styled modal that jumps size between sub-pages and has a permanent YOLO bar. The rail double-highlights the previous and current item. Content width varies between pages. | 71–73 | Nielsen #4 |
| F14 | 2 | Editors: the pi JSON editor is fixed at 320 px with a big empty area below, can't be focused reliably, and has no Save or validation feedback. Global Instructions has no "Create AGENTS.md". The folder Instructions tree lists every `.md` under the folder recursively. | 32b, 54, 73 | Nielsen #1, #3 |
| F15 | 2 | "Needs setup" plugins show 20–40 fields for an extension that isn't installed (Hermes, Self-Improvement Memory, Goal). | 60, 61 | progressive disclosure |
| F16 | 2 | Settings takes 3–10 s to open, always opens on General, and doesn't remember the last page. | all | Doherty threshold (<400 ms) |
| F17 | 1 | The provider picker's ↓ key does nothing. Searching "anthropic api" misses the "(API Key)" provider. Advanced is expanded by default in the Add provider dialog. | 11–13 | Nielsen #7 |
| F18 | 1 | The settings search was designed (mockup `settings-search` inside the archived change `2026-11-23-narrow-branch-link-hit-area`) but never shipped. No `SettingsSearch` exists in `packages/client`. | archive | — |

## 2. What already works (preserve)

- Folder ▸ Session cards: tri-state (Global / Show / Hide), a live preview and a reset-to-global. **This is the pattern to promote to the global card settings.**
- pi settings ▸ Form: filter box, "Set or changed only", category chips, Form/JSON switch.
- Folder ▸ Instructions editor: file tree with filter, full-height Monaco, Discard/Save, "✓ Saved".
- Appearance popover: mode plus 9 palettes, clear.
- Remote Servers page: "Scan network" / "Add server manually".
- Add-ons glossary (Extension / Skill / Dashboard plugin / Package / bridge).
- Runtime field kit (`dashboard-plugin-runtime`: `FieldShell`, `ToggleField`, `SettingsGroup`, `SettingsItem`, `SettingsNotice`, `SettingsStatusPill`) and the `ui-contract.md` recipes (settings field, notice, group, item, rail).

## 3. Feature inventory (KEEP ALL FEATURES checklist)

Every row below MUST map to a location in the proposed IA (`../mockups/ui-plan.md` §Feature map). Moving a row is allowed; deleting one is not.

### Global rail today (SettingsPanel.tsx L1361–1430, 4191 lines)
- **Models**: Providers (ProviderAuthSection, ProviderAddDialog, ProviderEnvFields, ModelScopeEditor, ProviderHealthPill, API Proxy: Preferred Models / Model Aliases / Second Port / API keys); Model roles (roles plugin, promoted).
- **pi**: pi settings (PiSettingsPage Form + PiSettingsJsonEditor, 71 keys; PiRuntimeSection "Pi runtime" version + Change…; PiLegacyCredentialsWarning).
- **Dashboard ▸ General**: Language; PWA Display Name; Editor large-file limit; Chat display (~17 toggles: token stats, context bar, turn separators, per-turn change summary, reserve process line, reasoning blocks + auto-collapse + keep-open, tool result bodies, debug events, tool calls Read/Bash/Edit-Write/Agent/Other); custom event groups; Session card sections (CardSectionsSection, ~30 rows: Sections, Plugin sections, Directory card, Effects, Card lines); FocusSettingsSection.
- **Dashboard ▸ Server**: HTTP port; Pi Gateway port; Auto shutdown / idle; Enable Gateway + Watchdog; server heap; memory limits; max WS buffer.
- **Dashboard ▸ Sessions**: New session defaults (Default model + thinking level, DefaultGroupingField); +Session strategy (Headless/Tmux); Session list (Reattach placement, completed first, archive after); Lifecycle & recovery; session heap; Worktrees (New Worktree buttons, worktree auto-init); RetrySettingsSection; PushNotificationsSection; auto-name sessions; ask_user prompt timeouts; Windows git path.
- **Network**: Remote Servers (KnownServersSection, NetworkDiscoverySection); Gateway (tunnel providers zrok/ngrok/tailscale/zerotier, reserved name, pairing / devices on this network); Security (OAuth providers GitHub/Google/Keycloak/OIDC, Allowed users, OAuth redirect base, Bypass URL prefixes, Network access trust mode Pair/Trust networks, Trusted networks, Allowed hostnames, Pair a device, Paired devices, Users, Provider authentication, API Proxy auth); Access (AccessSection listen interface local/all/specific, AllowedHostsSection, TrustedTypesSection, AccessPromptsSection, AccessProvisioningSection, YOLO, grants list, PiTrustMirrorSection, AgentPathGateSection, SudoCredentialSection); Vault (accounts, import, variables, project grants, session env).
- **Services**: All services (list, detail, secrets, logs, add JSON, clean up leftovers); Runtimes (NodeRuntimeSection, VMs).
- **Add-ons**: Add-ons hub (UnifiedPackagesSection, issue badge); Plugins (21, enable toggles, nested plugin pages); OpenSpec (profile, background polling, jitter, opsx workflow buttons).
- **Resources**: Skills, Agents, Extensions, Prompts, Themes (pi), Skill Atlas.
- **Advanced**: Developer (Dev build on reload, keeper log, show plugin internals, ~17 toggles); Instructions (global Monaco markdown).
- **Header-only today**: Appearance popover (mode + palette); server menu (identity, remote access, install app); Restart.

### Plugin settings pages (17 with UI, plus fixtures)
Kit-based: automation, blackhole, grammar, hermes-memory. Partial kit: browser, context-mode, craft-web, flows, quota, system-one. Toggle-only: goal, sim, subagents. Hand-rolled: kb, roles, google, gmail (Gmail is now a redirect stub to Google accounts). Also listed: Apple Tools, Chat Gateway, Cost, Decision models, MCP Client, OBS Studio, Provider Quota, Self-Improvement Memory, Subagent Inspector. Fixtures visible to users: Demo Plugin (fixture), Fixture Trusted Policy (test).

### Folder settings (DirectorySettings, `/folder/:cwd/settings/:page?`)
Instructions (tree + Monaco), Add-ons (equation UI), Session cards (tri-state + live preview), Packages, Skills, Agents, Extensions, Prompts, Themes; YOLO bar "Stop asking in this folder".

### Card settings entry points (3)
General ▸ Session card sections (global); Folder ▸ Session cards; card ⋮ ▸ "Card sections…".

### Editors
pi settings JSON (Monaco, 320 px fixed); Instructions global + folder (Monaco markdown, lazy); service add JSON (textarea mono); Security textareas (allowed users, bypass prefixes); provider Extra variables (textarea); plugin chain editors (Blackhole, System One), Automation editor, Flows YAML preview.

### Save models found (4)
Save bar (`useSettingsDraftSource`); immediate PATCH (plugins toggle, card visibility, vault/services CRUD, chat display `patch`); in-body Save (some plugins, Instructions); none visible (pi JSON).

## 4. Security-hardening friction (mechanism → easing that keeps the protection)

| Mechanism | Triggers | Default | Friction local / phone | Easing (approved directions a–e) | Must NOT do |
|---|---|---|---|---|---|
| Local proof (`requireLocalProof`, `pi_dash_local` cookie) | First load in any browser not opened via `pi-dashboard open` / Electron | on | **5** / 4 | (d) replace the banner with a full-page "Open on this computer" screen: Copy command, a "Why?" link, and an auto-retry poll that unlocks the moment `pi-dashboard open` sets the cookie in another tab. Tell an expired cookie apart from "never authorized" ("Your authorization expired after 1 h idle"). Fix the "Localhost is always open" copy. | Auto-trust loopback with no proof (that reopens container/loopback impersonation, change close-container-loopback-impersonation) |
| Host-admission gate (`hostGate.mode`) | Request with a non-allowed Host (LAN IP, tunnel) | enforce | 2 / 4 | (a) the trust preset writes allowed hosts from detected interfaces / the tunnel host | Auto-allow all RFC1918 hosts (DNS rebinding) |
| Access grants + prompt dialog | Path outside granted roots | prompting on | 3 / 3 | (b) one prompt per project root ("Allow pi to work in ~/proj and below"); (c) per-project defaults from `.pi/access.json`; (d) a "Why am I seeing this?" disclosure | Skip the capability nonce / enforce precondition |
| Agent path gate | read/write/edit outside session cwd | on | 4 / 4 | (b) a batch grant for the project root on first denial; (c) remember per project | Make the 120 s deny memory infinite; batch across unrelated folders |
| YOLO | opt-in | off | 1 / 1 | (d) rename to "Stop asking (YOLO)" with scope + expiry copy; (e) move it to the Security center ▸ Folder access | Default on |
| Pi trust mirror ("Also trust this folder in pi") | Add folder, worktree-init, pin, access-grant "always" | **pre-checked** in Add folder (bug: re-checks itself) | 2 / 2 | Default **unchecked** for Add folder (secure by default); state plainly what it widens to; keep it a one-click opt-in | — |
| Worktree-init hook trust | Folder with a hook (fires for `/tmp`, a non-repo: bug) | prompt | 3 / 3 | Only show it when a hook script exists; plain-language body ("This folder has a setup script `<path>`. Run it when new worktrees are created?"), with the script contents behind "Show script" instead of "gate: false / command: true" | Auto-run hooks |
| Pairing / operator credential | First phone pairing | QR + numeric code | 3 / 4 (#840) | (a) a "Phone on this network" preset leads straight into a QR pairing step; (e) devices live in Security center ▸ Devices | Auto-approve QR scans; drop the numeric code |
| Tunnel / CORS / OAuth | Remote via tunnel | off | 2 / 4 | (a) a "From anywhere" preset: pick a provider, then sign-in (OAuth or pairing) is required before the tunnel goes up | Expose a tunnel without auth |
| Network trust mode | LAN devices | `pair` | 2 / 3 | (a) the preset keeps `pair`; "Trust whole networks · Legacy" goes under Advanced | Default to `legacy` |
| Vault / sudo | Credential request | locked / prompt | 3 / 3 | (c) surface the existing grace hours (`VAULT_GRACE_DEFAULT_HOURS`) as "Remember for 1 h" in the modal; (e) Security center ▸ Secrets | Let observe-tier read the vault |
| CSP / Trusted Types | none (report-only) | report | 1 / 1 | (e) Advanced only | Flip to enforce blindly |

## 5. Root causes

1. **Accretion IA.** Every change adds a rail item. There is no owner for the information architecture and no search.
2. **No setup mode.** First run reuses full Settings pages instead of a guided flow with validation.
3. **Two shells.** Global Settings and Directory Settings are separate components with different chrome and different rails.
4. **No single save contract.** The draft registry exists but core pages, plugins and editors still bypass it.
5. **Security copy is written for implementers** (config keys, gate names) instead of the user's question ("Is my dashboard public? Who can get in?").
