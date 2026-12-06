# DOX — packages/client/src/components/settings/shell

Files in this directory. One row per source file. See change: redesign-settings-ux-and-onboarding.

| File | Purpose |
|------|---------|
| `PageSkeleton.tsx` | `PageSkeleton` section skeleton while config loads (`settings-page-skeleton`); never a full-panel "Loading settings…". |
| `PhoneSettingsList.tsx` | Phone grouped list (rows ≥ 48 px, group headings) + `PhonePageBar` (back arrow `Back to Settings`, group, title). Add-on settings shows 5 then `Show all <n>` (only above 5). |
| `RailSearchBox.tsx` | Rail search input slot (`settings-search`). `/` or ⌘K focuses; Esc clears text, empty Esc falls through to the overlay. Result index owned by the search task. |
| `SaveBar.tsx` | One Save bar: dirty (`<n> unsaved changes · Discard · Save`, chips per page), saving, `Saved` 2 s, restart (`Restart now`), error (`Retry`, draft kept). Invalid field → Save disabled + names it. Keeps `settings-save-bar`, `save-btn`, `discard-btn`, `unsaved-count`, `save-bar-page-<page>`. |
| `SettingsRail.tsx` | Desktop rail: search box first, groups, collapsible Add-on settings (`nav-plugins-toggle`), `⚠ n` pill (Add-ons) / shape marker (Services), dirty dots `nav-dirty-<key>`. Exactly one `aria-current`. Exports `RAIL_*` recipes. |
| `UnsavedChangesDialog.tsx` | Save / Discard / Cancel dialog for dirty navigation. |
| `rail-model.ts` | Pure rail/list model: `buildRailModel`, `matchPages`, `pluginNavHealth`. Five groups + Add-on settings; promoted add-ons after Model proxy. |
| `useIsPhone.ts` | `useIsPhone()` below `md` via `matchMedia`; desktop when absent (jsdom). |

`buildRailModel({ defaultModelMissing })`: Default model & roles item gets pill `nav-default-model-not-set` "Not set" while no Default model is saved. See change: redesign-settings-ux-and-onboarding (10.3).
