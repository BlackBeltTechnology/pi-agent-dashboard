# UI plan: redesign Settings, card settings, editors and first-run setup

Evidence: `../audit/audit.md` (F1–F18) and `../audit/naive-walkthrough.md`.
Contract: root `ui-contract.md`. This plan uses its recipes only: settings rail, settings field, `SettingsGroup`, `SettingsItem`, `SettingsNotice`, `SettingsStatusPill`, `SettingsFacts`, disclosure section, header icon button. The field kit is `dashboard-plugin-runtime/src/settings-fields.tsx` (`@rt/settings-fields.tsx` in mocks). It adds no new tokens. Every colour is a `--bg-*` / `--text-*` / `--border-*` / `--severity-*` / `--accent-*` token.

Mode: anti-slop-redesign **preserve**. Protected: every route (`/settings/<page>`, `/folder/:cwd/settings/:page?`), every `data-testid`, every config key, every keyboard shortcut. **Every feature in audit §3 keeps a home** (feature map below). A page id may get an alias (old id redirects); it is never dropped.

## 1. Principles (each cites a public rule)

| # | Principle | Rule |
|---|---|---|
| P1 | ≤ 6 groups, ≤ 6 items per group; plugin pages in their own labelled group | Hick's law, Miller's law (lawsofux.com) |
| P2 | Search finds every page, field, plugin page and pi key; `/` or ⌘K focuses it | Nielsen #7 flexibility; NN/g "search is how users navigate large settings" |
| P3 | One home per concept (one Default model, one Remote access, one Theme) | Nielsen #4 consistency |
| P4 | Simple first, advanced behind a disclosure on the same page (never a separate "expert" page) | NN/g progressive disclosure |
| P5 | One save contract: field edits → Save bar; entity actions (add/remove/connect) act at once, with a confirm on destructive ones; editors join the Save bar | Nielsen #1, #3, #5 |
| P6 | Words answer the user's question; config keys only in a key chip on hover/focus and in search | Nielsen #2 |
| P7 | State is honest: show what is true now (actual port, tunnel up/down, key tested) | Nielsen #1 |
| P8 | Secure by default, explained in place: every prompt has "Why am I seeing this?" | OWASP secure defaults; Nielsen #10 |
| P9 | Same shell for global and folder scope; folder values show "Inherited" vs "Set here" | Nielsen #4; Gestalt common region |
| P10 | Phone: grouped list → page (drill-down), never a 46-tab strip | Apple HIG / Material list-detail; WCAG 1.4.10 |

## 2. Proposed information architecture

```mermaid
flowchart LR
  S[Search settings  /] --- GS[Get started 2/5]
  subgraph MODELS
    M1[Providers] --- M2[Default model & roles] --- M3[Model proxy]
  end
  subgraph EXTEND
    E1[Add-ons ⚠6] --- E2[Library] --- E3[Services] --- E4[OpenSpec]
  end
  subgraph WORKSPACE
    A1[Appearance] --- A2[Chat] --- A3[Session cards] --- A4[Sessions] --- A5[Agent instructions]
  end
  subgraph SECURITY_AND_ACCESS
    X0[Overview] --- X1[Remote access] --- X2[Devices] --- X3[Folder access] --- X4[Secrets] --- X5[Other dashboards]
  end
  subgraph SYSTEM
    Y1[pi] --- Y2[Server] --- Y3[Developer]
  end
  subgraph ADD_ON_SETTINGS
    P[plugin pages A-Z, needs-setup collapsed]
  end
```

Group order = importance (user, 2026-12-02): **Models, Extend (add-ons), Workspace**, then Security & access, System. Warnings show only the sign + count (⚠ 6), never the word "problem"; words go to screen readers.

Rail top: a scope switch `Global ▾ | <folder>` (folder scope shows only the scopable pages: Agent instructions, Session cards, Add-ons, Library, Folder access), then the **search box** (a real input, combobox; typing replaces the page list with grouped results IN the rail, the open page stays open, Enter/click navigates and pulses the field, Esc/clear restores the page list; `/` or ⌘K focuses it; no separate search screen; from the design notes of the never-shipped `settings-search` mockup), then **Get started** while setup is incomplete.
Rail bottom: nothing. **Restart** moves from the header to System ▸ Server, plus the Save bar's "Needs restart" state.
Phone: the rail becomes a grouped list (group headings kept). Tap → page with a back arrow. The active page is in the title bar.

## 3. Feature map (KEEP ALL FEATURES)

| Today (page ▸ section/control) | Proposed home |
|---|---|
| Header ◐ Appearance popover (mode, 9 palettes) | Workspace ▸ Appearance (the popover stays as a shortcut) |
| General ▸ Language, PWA Display Name ("App name on home screen"), Editor large-file limit | Workspace ▸ Appearance (Language, App name) · Workspace ▸ Chat ▸ Files (large-file limit) |
| General ▸ Chat display (~17 toggles), custom event groups | Workspace ▸ Chat: groups Message elements / Reasoning (dependency chain nested) / Tool calls; custom event groups under "Advanced" |
| General ▸ Session card sections (~30 toggles), Folder ▸ Session cards, card ⋮ Card sections… | Workspace ▸ Session cards (tri-state + live preview, the folder pattern), scope switch to the folder; card ⋮ deep-links there |
| General ▸ Focus | Workspace ▸ Sessions ▸ Session list |
| General ▸ Pi runtime box | System ▸ pi (top) |
| Sessions ▸ New session defaults: Default model + thinking | Models ▸ Default model & roles (Sessions shows a read-only link row) |
| Sessions ▸ +Session strategy, grouping, list, reattach, completed first, archive, lifecycle, heap, worktrees, auto-init, retry, push, auto-name, ask_user timeouts, Windows git path | Workspace ▸ Sessions (sections: New sessions · Session list · Worktrees · Reliability (retry, lifecycle, timeouts) · Notifications · Advanced (heap, git path)) |
| Providers ▸ connected list, Add, env fields, health, scope editor | Models ▸ Providers (Add → "Test & save") |
| Providers ▸ API Proxy (preferred models, aliases, second port, proxy keys) | Models ▸ Model proxy ("Proxy keys" renamed so it isn't confused with provider keys) |
| Model roles (roles plugin, promoted) + pi settings "Default model" + proxy "Default model" | Models ▸ Default model & roles (one default; roles + presets; proxy default = "follows Default model" unless overridden in Model proxy ▸ Advanced) |
| pi settings Form/JSON (71 keys), legacy credentials warning | System ▸ pi (Form · JSON tabs; full-height editor, Save bar, inline validation) |
| Server ▸ ports, idle shutdown, heap, memory, WS buffer | System ▸ Server (shows the actual serving port; Restart lives here) |
| Server ▸ Enable Gateway + Watchdog, Gateway page (providers, reserved name) | Security & access ▸ Remote access: one status card + **Set up remote access** guided dialog (Only my devices via Tailscale → one click; Anyone with the link → install zrok, token, Sign in with GitHub). Tunnel switch, provider, link name under Advanced |
| Security ▸ OAuth providers, Allowed users, Redirect base, Bypass URL prefixes | Remote access guided dialog asks for sign-in only on the public path (still required there); providers, people, bypass prefixes under Advanced |
| Security ▸ Network access trust mode, Trusted networks, Pair a device, Paired devices, Users | Security & access ▸ Devices |
| Security ▸ Allowed hostnames, Access ▸ listen interface, AllowedHosts, TrustedTypes, CSP | Security & access ▸ Overview ▸ Advanced (written by the preset) |
| Access ▸ grants, prompts log, provisioning requests, YOLO, pi trust mirror, path gate | Security & access ▸ Folder access ("Stop asking" with a timer, scope and expiry) |
| Access ▸ Sudo credential, Vault (accounts, import, variables, project grants, session env) | Security & access ▸ Secrets (Vault tabs + "Remember sudo for" window) |
| Remote Servers (known servers, discovery) | Security & access ▸ Other dashboards |
| Add-ons hub, Plugins (21 toggles), Extensions, Packages (folder) | Extend ▸ Add-ons (Installed · Browse · Problems; kind chips; enable toggle per row) |
| Skills, Agents, Prompts, Themes (pi), Skill Atlas | Extend ▸ Library (tabs Skills · Agents · Prompts · Terminal themes; Skill Atlas = a button on Skills) |
| All services, Runtimes | Extend ▸ Services (tabs) |
| OpenSpec | Extend ▸ OpenSpec (polling knobs under Advanced; a disabled feature collapses its knobs) |
| Plugin settings pages (17 + fixtures) | Add-on settings group A–Z; "Needs setup" pages show a setup card first and their fields collapsed; fixtures hidden unless System ▸ Developer ▸ "Show test fixtures"; Gmail stub → redirect to Google accounts |
| Developer (17 toggles, plugin internals) | System ▸ Developer |
| Instructions (global) + Folder ▸ Instructions | Workspace ▸ Agent instructions (scope switch; "Create AGENTS.md" when none; the folder tree lists only instruction files, not every `.md`) |
| Folder ▸ YOLO bar | Folder scope ▸ Folder access ("Stop asking in this folder") |
| Folder ▸ Add-ons equation UI | Folder scope ▸ Add-ons: "Inherited 4 · Added here 2 · Turned off 0" chips + list |

## 4. Save contract (P5)

- **Save bar** (sticky bottom of the content column): hidden when clean. Dirty: "2 unsaved changes · Discard · Save". Saved: "Saved" + check for 2 s. Restart-needed: "Saved · Restart to apply · Restart now". Rail: a dirty dot per page.
- **Immediate actions**: add/remove/connect/pair/install, with `SettingsActionError` under the row on failure. Remove/Unpair/Uninstall confirm in a dialog (issue #1216).
- **Editors** (pi JSON, Agent instructions, service JSON): register a draft source. Their dirty state shows in the Save bar. Invalid JSON blocks Save and lists errors under the editor (line:col + message), with a jump-to-line.

## 5. Editors (F14)

| Editor | Proposed look |
|---|---|
| pi settings JSON | Fills the content height (min 480 px). Toolbar: Format · Validate · "Show defaults" toggle · Copy path. Gutter error markers. Error list under the editor. Home paths shown as `~/…`. Click anywhere in the frame focuses it (fixes the keys-to-page leak behind F3). |
| Agent instructions | Two panes: a file list (instruction files only: AGENTS.md, CLAUDE.md, .pi/**/*.md, with scope badges) + editor; a Preview toggle; "Create AGENTS.md" empty state. |
| Service add JSON, provider Extra variables, allowed users, bypass prefixes | Key/value or one-per-line editors with a row "+ Add". The raw textarea stays under "Edit as text". |

## 6. First-run setup flow (F1, F2, F5)

```mermaid
flowchart TD
  L{Browser authorized?} -- no --> LK[Open on this computer screen: copy command, auto-unlock poll, Why?]
  LK --> W
  L -- yes --> W[Welcome: how will you use it? Only this computer / Phone on my network / From anywhere]
  W --> P[Connect a model: popular providers, key or sign-in, Test & save]
  P -- test fails --> PE[Inline: key rejected 401, check key link]
  PE --> P
  P -- ok --> D[Default model: pick from tested models]
  D --> F[Project folder: pick, one plain-language access question, pi trust opt-in unchecked]
  F --> Q{preset includes phone?}
  Q -- yes --> PH[Pair your phone: QR + code]
  Q -- no --> DONE
  PH --> DONE[Ready: start first session]
```

- Setup is a focused page (`/setup`, its own route), not the Settings overlay. It is resumable, and Settings shows "Get started 2/5" until done.
- The checklist ticks a step only after its **verified** state (tested key, granted folder).
- The first chat error (401) shows `SettingsNotice` "This key was rejected" + "Fix in Providers".
- Phone gets the same flow (single column).

## 7. Security easing (all protections kept)

| Today | Proposed | Protection kept |
|---|---|---|
| Local-proof banner + dead-end "Failed to load settings" | Full-page "Open on this computer" with Copy command, auto-unlock (polls; unlocks once `pi-dashboard open` sets the cookie in this browser), "Why?" disclosure, distinct "authorization expired" copy | proof still required (no loopback auto-trust) |
| 5 places for remote access | Overview presets write host gate, trust mode, tunnel and sign-in together and show the effective posture | `enforce`, `pair` defaults unchanged; the tunnel requires sign-in |
| Per-path access prompts | One prompt per project root ("Allow pi to work in ~/code/app and below") + per-project defaults from `.pi/access.json` | capability nonce + enforce precondition unchanged |
| Pre-checked pi trust mirror | Unchecked, with plain copy of what it widens | — (stricter) |
| Worktree-init hook prompt on any folder ("gate: false / command: true") | Only when a hook exists; shows the script path + "Show script"; durations in words | trust still required |
| YOLO | "Stop asking (YOLO)" with scope + timer + visible countdown pill | opt-in |
| Sudo / vault | Modal offers "Remember for 1 h" (existing grace hours) | the window is bounded |

## 8. States per surface

Every page mock covers: default · dirty (Save bar) · saved · error (`SettingsActionError` / `SettingsNotice`) · empty · loading (skeleton, not a full-panel "Loading settings…") · phone. Settings opens on the last page used (F16), and the shell renders before data arrives.

## 9. Mock index (live mocks, `mockups/2026-12-01-settings-*`)

| Id | Surface | Covers |
|---|---|---|
| settings-shell | Rail + search + scope switch + Save bar + phone list | F4 F9 F10 F13 F16 |
| settings-search | Search (ported from the never-shipped `settings-search` mockup) | F18 |
| setup-flow | First-run setup, desktop + phone | F1 F2 F5 |
| security-prompts | Lockout, add-folder trust, init hook, access grant, sudo | F1 F5 |
| security-overview | Presets + posture | F7 |
| appearance · chat · session-cards · sessions · agent-instructions | GENERAL pages | F6 F8 F14 |
| providers · default-model · model-proxy | MODELS pages | F2 F7 F11 F17 |
| remote-access · devices · folder-access · secrets · other-dashboards | SECURITY & ACCESS pages | F7 F11 F12 |
| add-ons · library · services · openspec | EXTEND pages | F4 F11 |
| addon-settings-patterns | Plugin page patterns: simple form, needs-setup, entity list, redirect stub | F15 |
| pi · server · developer | SYSTEM pages, incl. the JSON editor | F12 F14 |
| folder-scope | Folder settings in the shared shell | F13 |

Shared helpers: `mockups/_locate/settings-page.tsx` renders the REAL `SettingsPanel` (Current panes, R2) over `mockups/_locate/settings.har.json` (HAR from the isolated :8300 dashboard, HOME rewritten to `/Users/dana`). `mockups/_locate/settings-next.tsx` holds the Proposed shell and parts shared by every page mock.

## 10. Style lock (designer review, 2026-12-01)

Every page mock composes these parts from `mockups/_locate/settings-next.tsx`. No page draws its own variant.

| # | Rule | Part | Why |
|---|---|---|---|
| S1 | A row = label (13 px semibold) + `?` HelpTip + optional status pill on the left, control on the right, min 32 px tall. **No description under the row.** The explanation, the config key ("Setting `x`") and the default go in the HelpTip. | `Row`, `HelpTip` | NN/g tooltip guidance, cognitive load; WCAG 1.4.13 (hover + focus + tap, hoverable, Esc) |
| S2 | `note` under a row only for a live state or a consequence ("Serving on :8300 · 8000 applies after restart", "Locked until sign-in is set up"), one line, tone-coloured. Never a description. | `Row note` | Nielsen #1 |
| S3 | Section = small uppercase title + optional `?` (the old lead sentence) + one bordered card with dividers between rows. No lead paragraph. | `Section` | Gestalt common region |
| S4 | Entity rows (provider, device, add-on, server, skill, role) = icon, title, ONE meta line, ONE status pill, one primary action, then ⋮. Long paths and versions go in the HelpTip or the menu. | `ItemRow` | Nielsen #8 |
| S5 | Destructive and secondary actions (Remove, Unpair, Uninstall, Copy details, Reset) live in the ⋮ menu and confirm. Never a full button on every row. | `OverflowMenu` | Fitts's law, error prevention (#1216) |
| S6 | No double state: a switch already shows on/off, so no "On" pill beside it. A pill only shows what the control cannot (Needs setup, Unreachable, Update available). | `SettingsStatusPill` | Nielsen #8 |
| S7 | Choice cards: title + one summary line. The "what changes" list appears only on the selected card, in plain words, with no config keys. | `OptionCard` | Hick's law, progressive disclosure |
| S8 | Controls: `Switch`, `Select`, `NumberInput` (unit inside the box), `TextInput`, `Segmented`. Buttons: `BTN`, `BTN_PRIMARY` (one per page at most). Links are text buttons, not underlined prose. | kit | Nielsen #4 |
| S9 | Page header: title + ONE sentence of at most 90 characters. A page-level primary action sits right of the title. | `PageHeader` | Nielsen #8 |
| S10 | Copy: the trust presets come from `TRUST_PRESETS` only. Same nouns everywhere: "provider", "add-on", "folder", "Default model". Sentence case. No ALL CAPS except section titles. | `TRUST_PRESETS` | Nielsen #4 |
| S11 | Empty states: one line saying what it is + one action. No paragraph. | — | Nielsen #8 |
| S12 | Advanced knobs: `Advanced` disclosure at the page bottom, collapsed, with a count. | `Advanced` | progressive disclosure |
