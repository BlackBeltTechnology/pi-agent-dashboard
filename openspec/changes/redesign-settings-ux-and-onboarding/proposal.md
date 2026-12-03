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

- **Information architecture**: groups in priority order Models, Extend, Workspace (renamed from General so it can't be confused with the Global scope), Security & access, System, plus a labelled, collapsible **Add-on settings** group. Every current control keeps a home (`mockups/ui-plan.md` §3 feature map). Old page ids redirect.
- **Settings search** across pages, fields, plugin pages and config keys (`/`, ⌘K). It navigates to the matched field and highlights it.
- **One shell for global and folder scope** (scope switch, "Inherited" / "Set in this folder" chips). This replaces the separately styled Directory Settings modal.
- **One save contract**: field edits go through the Save bar (dirty, saved and restart states, a dirty dot per page). Entity actions apply at once; destructive ones ask to confirm (#1216). Editors join the Save bar.
- **Card settings**: the global page adopts the folder pattern (tri-state + live preview) with plain names. The card ⋮ menu deep-links to it.
- **Editors**: the pi settings JSON editor fills the available height and gets validation, an error list and a Save. Agent instructions get "Create AGENTS.md" and list instruction files only.
- **First-run setup** (`/setup`): lockout screen, then usage preset, connect a model with **Test & save**, default model, project folder, optional phone pairing, ready. The checklist ticks only verified steps.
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
- **Mock site player (review tooling, `packages/mockup-loop/site`; planned and built in change `mock-player-play-gate`)**: the many settings mocks loaded too much, so animations no longer start by themselves. Every scripted pane (Locate included) loads nothing until its ▶ Play overlay is clicked, plays ONCE (Replay starts over), and has a video-style step bar: click a step to play just that part. Leaving (scrolled away, another page, tab hidden) stops and unmounts it at once. Locate is ONE animation per mock with a Desktop/Phone switch, never two frames or one pane per step. Recorded in the `frontend-mockup-loop` skill.
- **Model names before the first session**: on first setup, with a provider connected but no pi session ever started, model pickers show bare `provider/id`. Cause: `GET /api/models` (`packages/server/src/routes/models-introspection-routes.ts` `toRow`) drops the registry model's `name`, and `catalogueRowToModelInfo` (`packages/shared/src/model-catalogue.ts`) drops it too; names appear only once a session reports its model list. Fix: pass `name` through both; the closed `ModelSelector` shows the name with `provider/id` as its tooltip. Verify on a fresh install with no session started, not on a working instance.

## Capabilities

### New Capabilities
- `settings-search`: searching settings pages, fields, plugin pages and config keys, with navigation and field highlight.
- `settings-setup-flow`: the verified first-run setup route and its resumable checklist.

### Modified Capabilities
- `settings-panel`: rail IA, scope switch, save contract, page header, phone list → page.
- `directory-settings-page`: folded into the shared shell as folder scope.
- `session-card-section-visibility`: global tri-state + live preview.
- `pi-agent-settings-editor`: JSON editor height, validation, Save bar.
- `landing-page-onboarding`, `first-run-wizard`: setup flow, verified checklist.
- `trust-and-credential-boundaries`: lockout / expired-authorization screen (proof still required).
- `pi-trust-mirror`: default unchecked when adding a folder.
- `access-settings-tab`, `trusted-networks`: moved into Security & access; trust presets.
- `plugin-settings-consistency`: needs-setup pattern, fixtures hidden, renamed rail labels.

## Non-goals

- No protection is removed or weakened: local proof, the `enforce` host gate, `pair` trust mode, the capability nonce, and the path-gate deny memory all stay.
- No change to config file formats or keys. Moves are UI only.
- No new design tokens.
- The overlay flapping bug (F3) is fixed in its own change (`systematic-debugging`). This change only records it.

## Impact

- `packages/client/src/components/settings/` (SettingsPanel.tsx, 4191 lines, is split by page), `DirectorySettings/`, `shell/LandingPage.tsx`, the add-folder and init-hook dialogs, the access-grant and sudo prompts.
- `dashboard-plugin-runtime` field kit (reused, unchanged API).
- `packages/mockup-loop/site/` (`Site.tsx`, `step-gate.ts`, `pane-runtime.ts`, `site.css`) and `tests/e2e/mock-site/`: mock player gate + seek bar (above).
- `packages/server/src/routes/models-introspection-routes.ts`, `packages/shared/src/model-catalogue.ts`, `ModelSelector.tsx`: model `name` pass-through (above).
- Plugin settings pages adopt the needs-setup pattern.
- Mockups: `mockups/2026-12-01-settings-*` (live, real `SettingsPanel` as Current via `mockups/_locate/settings-page.tsx` + `settings.har.json`).

## Discipline Skills

- `doubt-driven-review`: before the IA and security presets stand (public route aliases, trust defaults).
- `security-hardening`: lockout screen, trust presets, prompt batching, default changes.
- `systematic-debugging`: F3 overlay flapping.
- `performance-optimization`: F16, settings opens in 3–10 s (Doherty threshold).
- `code-simplification`: splitting SettingsPanel.tsx.
