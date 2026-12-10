# DOX — packages/client/src/components/settings/shell

Files in this directory. One row per source file. See change: redesign-settings-ux-and-onboarding.

| File | Purpose |
|------|---------|
| `PageSkeleton.tsx` | `PageSkeleton` section skeleton while config loads (`settings-page-skeleton`); never a full-panel "Loading settings…". |
| `PhoneSettingsList.tsx` | Phone grouped list (rows ≥ 48 px, group headings) + `PhonePageBar` (back arrow `Back to Settings`, group, title). Add-on settings shows 5 then `Show all <n>` (only above 5). Takes `search` node + `searching` (results replace list). See change: redesign-settings-ux-and-onboarding (tasks 9.1, 9.2). Also shows `phone-settings-row-get-started` (same hook) above the groups. See change: redesign-settings-ux-and-onboarding (19.15). |
| `RailSearchBox.tsx` | `RailSearch`: rail/phone search combobox (`settings-search`, role=combobox) + grouped results listbox "Matching settings" (`search-hit-<id>` options, live count, no-result chips tunnel/theme/heap, `phone` → rows ≥ 44 px). Parent hides page list while query non-blank; `onPick` navigates. ↑↓ move, Enter picks, Esc clears (empty box: bubbles → closes Settings), `/` + ⌘K/Ctrl+K focus. See change: redesign-settings-ux-and-onboarding (tasks 9.1, 9.2). |
| `SaveBar.tsx` | One Save bar: dirty (`<n> unsaved changes · Discard · Save`, chips per page), saving, `Saved` 2 s, restart (`Restart now`), error (`Retry`, draft kept). Invalid field → Save disabled + names it. Keeps `settings-save-bar`, `save-btn`, `discard-btn`, `unsaved-count`, `save-bar-page-<page>`. Invalid reasons that start with "Fix " render without the "Fix to save:" prefix. See change: redesign-settings-ux-and-onboarding. `saveLabel?` replaces the dirty-state "Save" text (lone dirty source's `saveLabel`). See change: redesign-kb-folder-page-and-stale-resolver. |
| `SettingsRail.tsx` | Desktop rail: search box first, groups, collapsible Add-on settings (`nav-plugins-toggle`), `⚠ n` pill (Add-ons) / shape marker (Services), dirty dots `nav-dirty-<key>`. Exactly one `aria-current`. Exports `RAIL_*` recipes. Takes `search` node (`RailSearch`) + `searching`; exports `GROUP_LABEL`. See change: redesign-settings-ux-and-onboarding (tasks 9.1, 9.2). New optional prop `savedDefaultModel`; "Get started k of 3" (`nav-get-started`, via `useGetStarted`) directly below the search box, hidden while searching and once setup is finished. See change: redesign-settings-ux-and-onboarding (19.15). |
| `UnsavedChangesDialog.tsx` | Save / Discard / Cancel dialog for dirty navigation. |
| `rail-model.ts` | Pure rail/list model: `buildRailModel`, `pluginNavHealth`. Five groups + Add-on settings; promoted add-ons after Model proxy. |
| `useIsPhone.ts` | `useIsPhone()` below `md` via `matchMedia`; desktop when absent (jsdom). |

`buildRailModel({ defaultModelMissing })`: Default model & roles item gets pill `nav-default-model-not-set` "Not set" while no Default model is saved. See change: redesign-settings-ux-and-onboarding (10.3).
