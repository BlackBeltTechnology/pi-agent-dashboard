# Settings UX, folder settings, first-run setup

Change: redesign-settings-ux-and-onboarding. UI/UX only. No new server route, config key or persisted state.

## Settings shell (global)

Settings is global only. No scope switch, no picker. Opens on last page used. Shell renders before data (skeletons).

Rail group order:

1. Models
2. Extend
3. Workspace
4. Security & access
5. System
6. Add-on settings (collapsible, A–Z, from `/api/plugins`)

Sources:

- Page registry: `packages/client/src/components/settings/pages/registry.ts`.
  - `SETTINGS_GROUPS`, `ADDON_GROUP_LABEL`, `SETTINGS_PAGE_ALIASES`.
- Folder registry: `packages/client/src/components/settings/pages/folder-registry.ts`.
- Pages: `packages/client/src/components/settings/pages/`.
- Shell: `packages/client/src/components/settings/shell/` (`SettingsRail.tsx`).

Legacy page ids:

- Every old id stays valid through `SETTINGS_PAGE_ALIASES`. Redirect, never dropped.
- Examples: `general`→`appearance`, `security`→`security-overview`, `gateway`→`remote-access`, `pairing`/`network`→`devices`, `advanced`→`developer`, `plugins`/`packages`/`extensions`→`add-ons`, `plugins/roles`→`default-model`, `pi-settings`→`pi`, `instructions`→`agent-instructions`, `skills`/`agents`/`prompts`→`library/*`.
- Composite ids resolve first (`resolveSettingsPage`, `registry.ts:149`).

Restart: lives in System › Server. Keeps `settings-restart-button`, `settings-restart-pending-dot`, `data-restart-pending` (asserted by `tests/e2e/bind-reachability-advisory.spec.ts`).

### Save contract

- One draft store for the whole shell: `settings-controller.ts`.
- Rows write to draft. Save bar shows dirty / saved / needs-restart.
- Each rail item shows dirty dot. Dirty attribution: `CONFIG_FIELD_PAGE` (`SettingsPanel.tsx`), `auth` resolved per field.
- Editors (pi JSON, Agent instructions, service JSON) register as draft sources. Invalid JSON blocks Save.
- Pi page: one request per Save. Dirty JSON tab → raw write. Else typed PATCH.
- Immediate, no draft: entity actions (provider add/remove, pair, uninstall). Remove / Unpair / Uninstall confirm.
- Session cards (global) = draft. `SessionCardsDraftProvider` mounted by `SettingsPanel`, alive while Settings open.
- Provider registers sources `session-cards-normal` + `session-cards-focus`, `page: "session-cards"`. Joins Save bar, rail dot, leave prompt.
- Drafts survive tab + page switches. No rail guard needed.
- Folder settings renders same `SessionCardsPage` with no provider. `useSessionCardsDraft()` → `null`. Writes stay instant, no tabs, no Save bar.
- "Differs in N folders" chip navigates via controller guarded nav, not raw `navigate`.
- `SessionCardsPreview` takes `prefs: CardSectionPrefs`. Page builds from live prefs + draft. Normal tab: `focus: undefined`. Focus tab: draft profile.
- Folder preview: `previewPrefsForFolder(real, folderKey)`. Sets `focus: undefined`.
- Exception applied at once: Group sessions by. See change: settings-fixes-r2 (D1, D2).

### Search

- Rail search box = combobox. Path: `packages/client/src/components/settings/search/`.
- One index merged at runtime:
  - static: page titles, row labels, HelpTip text, keywords, config keys, Get started steps, choice options, alt labels, block titles (`settings-search.ts`).
  - runtime: add-on pages from `/api/plugins`.
- Results replace rail page list, grouped by page. Open page stays.
- Enter / click navigates and pulses field.
- `/` and ⌘K focus. Esc: clears text if any, else closes Settings.
- Index hand-written: `SEARCH_ENTRIES` in `packages/client/src/components/settings/search/settings-index-data.ts`. Entry `id` = rendered row `data-testid`.
- Entry extra fields: `options` (choice labels), `altLabels` (label under another config), `block` (collapsible block title; row also matches `advanced`).
- System › pi rows from `piSettingsEntries()` (`PI_SETTINGS_SCHEMA` + `EXTRA_ROWS` + `choiceOptions`). Ids `pi-settings-row-<key>`.
- Drift guard: `search/__tests__/settings-index-drift.test.tsx`. Renders `SettingsPanel` per rail page (`drift-fixture.ts`).
- Drift test expands blocks. Selectors only: `settings-advanced > button[aria-expanded=false]`, `button[aria-expanded=false][data-reveals]`. Cap 50 clicks.
- Drift test collects field rows → `checkIndexDrift` (`index-drift-check.ts`). Fails listing every offender.
- Test markers: `Row` emits `data-field-row` (not when `linkOnly`; not `ItemRow`). `Advanced` emits `data-block-title`.
- Non-`Row` field rows (`HeapMbField`, retry `Field`) carry `data-field-row` + `data-testid` + `aria-label`.
- Drift rules: row w/o test id; row w/o entry; label/option/block mismatch; orphan entry; `RENDERED_ONLY_WHEN` id that renders (stale); rail page w/o field row.
- Exception lists in drift test, reason per id: `RENDERED_ONLY_WHEN`, `NO_STATIC_ROW`, `DYNAMIC_OPTIONS`, `PAGES_WITHOUT_FIELD_ROWS`.
- Not covered: Folder settings scope, add-on manifest entries, help-text accuracy, translated labels (index English only).
- Fuzzy: query word ≥ 5 letters (`FUZZY_MIN`) with no exact hit → one-edit match (`withinOneEdit`: insert/delete/substitute/adjacent swap).
- Fuzzy compares vs entry word or its prefix, length len-1..len+1.
- Fuzzy eligible: label + alt labels (score 4). Section, block, key words, keywords, options (score 2). Never help text, page title, group.
- Key words split camelCase: `memoryLimits.replayWindowMode` → memory, limits, replay, window, mode.
- Fuzzy reason `similar to “<entry word>”`. Option-label hit reason `matches “<option>”`.
- Fuzzy hits = tier 1, after all exact hits. Sort: tier → score → index order. Cap 12 after sort.
- See change: settings-search-coverage (D1, D7).

### Trust presets

Presets write only existing keys on Save: `bindHost`, `network.trustMode`, `tunnel.enabled`, `hostGate.mode`, sign-in auth keys.

- Never `allowedHosts`.
- `PI_DASHBOARD_HOST_GATE` wins. Shows "Set by environment".
- "Anywhere" preset requires sign-in first ("Set up sign-in first").

## Folder settings

Route: `/folder/:cwd/settings/:page?/:sub?`.

- Separate surface. Same page modules. Title = folder full name.
- Lists folder pages only: Add-ons, Library, Session cards, Agent instructions, Folder access.
- Replaces `DirectorySettings` surface (`packages/client/src/components/DirectorySettings/DirectorySettings.tsx`).
- Entry: first item of folder-cog menu (`FolderActionsMenu`), item `directory-settings`, label "Folder settings". "Remove from sidebar" is last.

Folder section (`FolderActionsSection.tsx`, top of first Folder settings page, Add-ons). Option A, approved (16.3):

- In sidebar: "Remove from sidebar" if pinned or workspace-owned, else "Pin". Workspace-owned → Remove only, never Pin/Unpin.
- Remove with live sessions → same confirm as menu item (`RemoveFromSidebarConfirm`). Ends sessions, then removes.
- Project setup… n/N; "● update" badge when `setupOutdated`. Spawns project-init session.
- Refresh folder → WS `openspec_refresh` + `useFolderMenuRefreshRunner(cwd)`. Works with no sidebar section mounted.
- Index now / "Retry index" → folder-menu `maintenance` contributions as buttons. Renders only while KB plugin sidebar section registered it.
- Folder-cog menu: "Folder settings" first, "Remove from sidebar" last, no maintenance group.
- Group sessions by → Folder settings › Session cards.
- Folder Session cards rows = `Switch` showing effective value (folder override, else global). Flip writes override at once (`set_card_section_visibility {path}`).
- Chip: "Inherited" no override, "Overridden" with one. Overridden row adds "Use global" button → `visible: null`.
- Page-level "Reset all to global" → `reset_folder_card_sections {path}` after `ConfirmDialog` ("Reset N rows to global?"). Disabled with no overrides.
- See change: settings-fixes-r2 (D19).
- Builder: `folder-actions.ts` `buildFolderSettingsActions`. See change: redesign-settings-ux-and-onboarding (16.2, 16.3).

## First-run setup

Location: start page (`LandingPage`, `packages/client/src/components/shell/LandingPage.tsx`), under greeting, inside full dashboard.

Routes:

- `/setup` deep-links to start page setup.
- `?setup=<step>` opens a given step.

Code: `packages/client/src/components/setup/` (`SetupFlow.tsx`, `useGetStarted.ts`, `setup-model.ts`, `setup-env-store.ts`).

Steps. State DERIVED live. Nothing persisted, no config key.

| Step | Done when |
|---|---|
| Welcome | never done, not counted. Continue writes preset only if it differs from current config |
| Connect a model | provider has stored credential and model list loads (re-tested on load) |
| Default model | `defaultModel` set and resolves |
| Project folder | ≥1 folder pinned or in workspace. No access grant created |
| Pair your phone | optional, never counted. Devices › Pair a device view. "From anywhere" pairs via tunnel, else "Pair later" |
| Ready | summary. Ticks Project folder when pinned or in workspace |

Behaviour:

- "Skip setup": hides for current visit only.
- Opens at Welcome when no counted step done. Else at first counted step not done.
- Preset changing `bindHost` offers "Restart now" before Pair your phone.
- "From anywhere" without sign-in leaves tunnel off.
- Finished = Connect a model, Default model, Project folder all done. Not stored.
- Settings rail shows "Get started k of 3" until finished. Opens start page at next step.
- "Other provider" opens same Add provider dialog as Models › Providers.
- `provider-health-cache.ts`: in-memory only.

```mermaid
flowchart LR
  A[Start page] --> B{Counted steps done?}
  B -- none --> W[Welcome]
  B -- some --> N[First undone counted step]
  W --> M[Connect a model] --> D[Default model] --> F[Project folder] --> P[Pair your phone] --> R[Ready]
  N --> M
```

### Setup memory (per device)

- `setup/setup-memory.ts`. One `localStorage` key `pi-dashboard.setup.v1` = `{ dismissed, providerSkipped, phoneSkipped, lastStep }`.
- Corrupt JSON → defaults. Throwing storage → in-memory fallback for the visit. No server key.
- `LandingPage` "Skip setup" writes `dismissed`. Phone `/` → `/setup` redirect stops after skip.
- `/setup` and `?setup=<step>` always show setup.
- `SetupFlow`: "Skip for now" → `providerSkipped`. "Pair later" → `phoneSkipped`. Step change → `lastStep`.
- Opens at first counted step neither done nor skipped, or `lastStep` if later. Done step clears its skip.
- `useGetStarted` returns `skipped: true` while `dismissed`. Rail + phone list show "Run setup again": clears `dismissed`, goes to `/setup?setup=<next>`.
- See change: settings-fixes-r2 (D18).

## Lockout screen (sign-in)

- `/api/health` returns `localProof: "expired"` when local-proof cookie expired. Missing reads `null`.
- Screen polls every 2 s.
- Different-browser case: "Run the command, then paste the one-time link it prints into this browser." UI never shows link or token.

## Model names

`RegistryModel` and `CatalogueModelRow` carry `name`. `ModelSelector` shows name; tooltip = `provider/id`. Works before any session starts.

## Package details (Browse rows)

See change: addons-package-details-dialog

- D1 no in-app README. Link out instead. Relative README assets 404 against dashboard origin and npm CDNs. Rewriting rejected (unreliable).
- Browse row click (or Enter on title button) → `PackageDetailsDialog` (`packages/client/src/components/packages/PackageDetailsDialog.tsx`).
- Data: `GET /api/packages/meta?pkg=<name>` (observe, network-egress). Proxies registry.npmjs.org `/<name>/latest`. 200/404/502.
- Links: npm, repository (monorepo dir), homepage, issues. http/https only via `SafeLink`, `target=_blank`, `rel="noopener noreferrer"`.
- Installed tab ⋮ → "Package details" (was "View README"), read-only.
- `PackageReadmeDialog` deleted. `GET /api/packages/readme` kept, no client caller.
- D2 `ItemRow` optional `onOpen` (`packages/client/src/components/settings/kit/ItemRow.tsx`). Title = real `<button>` with `after:absolute after:inset-0` overlay over `relative` row. Help/action/toggle/menu slots unpositioned-z so stay clickable; z-40 popovers paint above later rows. One extra tab stop. No nested interactive elements. Without `onOpen`: output unchanged.
