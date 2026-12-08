# Proposal: redesign Settings, card settings, editors and first-run setup

## Why

A fresh-install walkthrough by an agent with no prior context (`audit/naive-walkthrough.md`, 62 screenshots) could not reach a working chat without outside help.
- The first load is locked behind a CLI-only proof.
- A fake API key was counted as "done".
- Settings has 46 flat rail items, no search, 4 save models, and "Default model" in 4 places that disagree.
- Security prompts use unsafe defaults and implementer wording, e.g. a pre-checked trust box and "gate: false / command: true".

A settings search was designed but never shipped. Every new feature adds a rail item. The synthesis is in `audit/audit.md` (F1–F18, Nielsen severity; four findings at severity 4).

## What Changes

- **ALWAYS follow the mocks**: the mocks in `mockups/` are the source of truth for every screen, flow, label, order and state. Implementation SHALL match them exactly; when code, spec text and a mock disagree, the mock wins, and any deviation needs the user's explicit approval first. Each task is verified against its mock in the running mock site before it is ticked.

- **Information architecture**: groups in priority order Models, Extend, Workspace (renamed from General), Security & access, System, plus a labelled, collapsible **Add-on settings** group. Every current control keeps a home (`mockups/ui-plan.md` §3 feature map). Old page ids redirect.
- **Settings search** across pages, fields, plugin pages and config keys (`/`, ⌘K). It navigates to the matched field and highlights it.
- **Settings is global only; Folder settings is its own surface** (decided 2026-12-03, mocks `2026-12-03-card-menus`, `2026-12-03-folder-scope-question`). Settings has no scope switch or folder picker; a row some folder overrides says "Differs in N folder(s)". A folder's settings open from the folder card's folder-cog menu, where "Folder settings" (renamed from Directory Settings) is the first item and "Remove from sidebar" the last. Folder settings use the same page look, are titled with the folder's full name, list only the folder pages and mark rows "Inherited" / "Set in this folder". Group sessions by, Unpin, Project setup, Refresh folder and Index now leave the menu for Folder settings; Skill Atlas moves to Library. The session card ⋮ menu is unchanged (deferred).
- **One save contract**: field edits go through the Save bar (dirty, saved and restart states, a dirty dot per page). Entity actions apply at once; destructive ones ask to confirm (#1216). Editors join the Save bar.
- **Card settings**: the global page uses plain names and a live preview of the real folder card; folder overrides live in Folder settings. The card ⋮ menu's "Card sections…" opens the global page (the menu itself is unchanged).
- **Editors**: the pi settings JSON editor fills the available height and gets validation, an error list and a Save. Agent instructions get "Create AGENTS.md" and list instruction files only.
- **First-run setup on the start page** (decided 2026-12-03, mock `2026-12-03-landing-while-setup`): inside the full dashboard, the start page keeps today's greeting and shows the setup steps themselves: usage preset, connect a model with **Test & save**, Default model, project folder, optional phone pairing, ready. "Skip setup" is always visible and hides it for the current visit; coming back opens the same page at the next step. A lockout screen comes first when the browser isn't authorized. Steps tick only when verified. `/setup` deep-links to the same start page.
- **Security easing that keeps every protection**:
  - Trust presets (Only this computer / + phone on this network / From anywhere) that write host gate, trust mode, tunnel and sign-in together.
  - One access prompt per project root.
  - pi trust mirror unchecked by default.
  - The init-hook prompt appears only when a hook exists.
  - Plain "Why am I seeing this?" text on every prompt.
  - A bounded "Remember for 1 h" for sudo.
  - Hardening knobs move under Security & access ▸ Advanced.
- **Honest state and words**: actual serving port, true tunnel state, config keys only as key chips, test fixtures hidden unless Developer ▸ Show test fixtures.
- Theme and Language move into Settings ▸ Appearance; the header popover stays as a shortcut.
- **Mock site player (review tooling, `packages/mockup-loop`, built first)**: the many settings mocks loaded too much, so animations no longer start by themselves. Every scripted pane (Locate included) loads nothing until its ▶ Play overlay is clicked; it plays ONCE (Replay starts over) and has a video-style step bar (click a step to play just that part). Leaving (scrolled away, another page, tab hidden) stops and unmounts it at once. Locate is ONE animation per mock with a Desktop/Phone switch. A pre-rendered thumbnail of the first state, at the final size, sits under the Play overlay so Play never resizes the page; a fullscreen control; and the site derives its import aliases from the project itself so any project can use it. Reference implementation: `spike/spike.patch`. Design Part B.
- **Model names before the first session**: on first setup, with a provider connected but no pi session ever started, model pickers show bare `provider/id`. Cause: `GET /api/models` (`packages/server/src/routes/models-introspection-routes.ts` `toRow`) drops the registry model's `name`, and `catalogueRowToModelInfo` (`packages/shared/src/model-catalogue.ts`) drops it too; names appear only once a session reports its model list. Fix: pass `name` through both; the closed `ModelSelector` shows the name with `provider/id` as its tooltip. Verify on a fresh install with no session started, not on a working instance.

## Capabilities

### New Capabilities
- `settings-search`: searching settings pages, fields, plugin pages and config keys, with navigation and field highlight.
- `settings-setup-flow`: the verified first-run setup route and its resumable checklist.

- `mockup-site-player`: how a reviewer starts, scrubs, stops and enlarges a scripted mock pane (play gate, play once, step bar, stop on leave, thumbnails, fullscreen).

### Modified Capabilities
- `mockup-site-scripted-interaction`: play-once with a seek bar instead of loops and step buttons; no reduced-motion per-step panes; measuring starts on Play, a current thumbnail is the stage.
- `mockup-live-component-site`: animated `steps` frames start stopped and play once; one Locate frame with a Desktop / Phone switch; step-segment and Phone deep links.
- `mockup-site-environment`: import aliases derived from the project; options aliases win.
- `settings-panel`: rail IA, global-only Settings, save contract, page header, phone list → page.
- `directory-settings-page`: becomes Folder settings, opened from the folder-cog menu's first item.
- `session-card-section-visibility`: global page with plain names + live preview of the real folder card; "Differs in N folder(s)" chip; folder overrides only in Folder settings.
- `pi-agent-settings-editor`: JSON editor height, validation, Save bar.
- `landing-page-onboarding`, `first-run-wizard`: setup flow, verified checklist.
- `trust-and-credential-boundaries`: lockout / expired-authorization screen (proof still required).
- `pi-trust-mirror`: "Trust this folder" is off on every dialog open; the `sources.pinned` switch shows its real value as "Trust folders added without a dialog" (no default changes).
- `access-settings-tab`, `trusted-networks`: moved into Security & access; trust presets.
- `plugin-settings-consistency`: needs-setup pattern, fixtures hidden, renamed rail labels.
- `folder-actions-menu`: "Folder settings" first, "Remove from sidebar" last; Group sessions by, Pin/Unpin, Project setup, Skill Atlas and the maintenance group leave the menu.
- `session-list-group-by`, `pinned-directories-ui`, `skill-atlas`: their menu entries move (Group sessions by → Folder settings ▸ Session cards; Unpin → Folder settings; Skill Atlas → Settings ▸ Library ▸ Skills).
- `access-grant-dialog`: project-root default rung; one prompt per project root and action (server grouping).
- `access-grant-yolo`: "Stop asking" from a prompt = a fresh activation with scope + length (≤ 1 h); no add-time control.
- `sudo-credential-prompt`: per-answer "Remember for" (≤ 60 min) with end time (protocol field).
- `worktree-init-hook`: prompt only when a hook exists; script path, Show script, durations in words.
- `credential-vault`, `lan-knock-pairing`, `qr-device-pairing`, `remote-access-wizard`: UI moves into Security & access (Secrets, Devices, Remote access); protections unchanged.
- `url-routing`: old settings ids redirect (replace); `/settings/library/<tab>`; Folder settings `:sub` segment.
- `dashboard-plugin-loader`: the roles plugin's settings section is promoted onto Models ▸ Default model & roles (the one allowlisted exception).
- `custom-provider-model-registry`: `GET /api/models` rows carry the model `name`.

## Non-goals

- No protection is removed or weakened: local proof, the `enforce` host gate, `pair` trust mode, the capability nonce, and the path-gate deny memory all stay.
- No change to config file formats, and no new or re-meant config keys; no config default changes (UI defaults such as "Trust this folder" off on open are UI changes). Server / protocol changes are limited to: `/api/health` reporting an expired local proof, filesystem access-prompt grouping by project root, a per-answer sudo remember window (never above `cacheMinutes`), Folder settings' refresh request reaching the server, and the model `name` pass-through. Everything else is a UI move.
- No new design tokens.
- The overlay flapping bug (F3) is fixed in its own change (`systematic-debugging`). This change only records it.

## Impact

- `packages/client/src/components/settings/` (SettingsPanel.tsx, 4196 lines, is split by page), `DirectorySettings/`, `shell/LandingPage.tsx`, the add-folder and init-hook dialogs, the access-grant and sudo prompts.
- `dashboard-plugin-runtime` field kit and folder-menu contribution API (reused, unchanged); host consumers change (Folder settings renders `maintenance` contributions as buttons).
- `packages/shared`: `SettingsTab` / `VALID_SETTINGS_TABS` (new page ids + aliases), the sudo credential response message (remember window), health `localProof: "expired"`.
- `packages/server`: health local-proof signal, pending-grant registry grouping, sudo cache window, `RegistryModel.name`.
- `packages/extension`: sudo cache honours the per-answer window.
- Plugins: roles (promoted section), kb / goal / automation (folder-menu entries now rendered in Folder settings).
- Instructions picker: the folder tree, resizable column, collapse persistence and phone master/detail are removed in favour of the flat list of instruction files (as the agent-instructions mock shows); their stored prefs are no longer read.
- `packages/mockup-loop/` (`site/Site.tsx`, `step-gate.ts`, `pane-runtime.ts`, `site.css`; `src/mock-site/plugin.mjs`, `headless.mjs`, `env.mjs`, `refs.mjs`, new `thumbs.mjs` + `mock-thumbs` bin; README, `references/live-mock-site.md`, the `frontend-mockup-loop` skill) and `tests/e2e/mock-site/` (`mock-player`, `mock-locate`, `mock-site` specs): mock player (above).
- `packages/server/src/routes/models-introspection-routes.ts`, `packages/shared/src/model-catalogue.ts`, `ModelSelector.tsx`: model `name` pass-through (above).
- Plugin settings pages adopt the needs-setup pattern.
- Mockups: `mockups/2026-12-01-settings-*` (live, real `SettingsPanel` as Current via `mockups/_locate/settings-page.tsx` + `settings.har.json`).

## Discipline Skills

- `doubt-driven-review`: before the IA and security presets stand (public route aliases, trust defaults).
- `security-hardening`: lockout screen, trust presets, prompt batching, sudo remember window.
- `systematic-debugging`: F3 overlay flapping.
- `performance-optimization`: F16, settings opens in 3–10 s (Doherty threshold).
- `code-simplification`: splitting SettingsPanel.tsx.
- `performance-optimization` also covers the mock site: zero scripted pane documents on page open.
- `security-hardening` also covers the new `__mock/thumb` file endpoint (LAN mode).
