# settings-controller.ts — index

`useSettingsController(props)`: THE draft store of the shell. Config draft + `update`, draft-source registry (`useSettingsDraftSource` sources), field validity (`invalidReasons`, `setFieldInvalid`), route resolution via `pages/registry.ts` (alias → replace, unknown → last page used, `?scroll=` one-shot kept on alias redirect), config load (`loading`/`loadError`/`reloadConfig`), save state machine (`saveOutcome`: idle/saving/saved 2 s/restart/error; failed sources stay dirty), unsaved-nav guards, add-on page data. Exports `SettingsPanelProps`, `SaveOutcome`, `SAVED_VISIBLE_MS`, `BACK_SENTINEL`, `SCROLL_TARGET_RE`. See change: redesign-settings-ux-and-onboarding. `pageChangeCount(page)` / `discardPage(page)` for the search guard. Exposes `lockout` (config GET refused with reason `local_proof_required`). See change: redesign-settings-ux-and-onboarding (13.3, 13.4).

Exposes `saveLabel` (`resolveSaveLabel` of the draft sources, undefined while the config draft is dirty); `SettingsPanel` passes it to `SaveBar`. See change: redesign-kb-folder-page-and-stale-resolver.

settings-fixes-r2: `requestGuardedNavigate(to)` (any unsaved change → pending-nav dialog, used by the Session cards "Differs in N folders" link); the `?scroll=` one-shot keeps other query params (`?view=focus`); `handleSave` on a clean state with an `error` outcome settles to `saved` (Retry after a late confirmation). See change: settings-fixes-r2.

P5: drift baseline `piDashboardDefaults = useResolvedMirrorDefaults(original)` (alias registry, recomputed on `subscribe`); `useRolesSnapshot` + exposed `rolesSnapshot` removed — core makes no `/api/roles` fetch. See change: extract-roles-from-core (D3, D4, task 5.3).
