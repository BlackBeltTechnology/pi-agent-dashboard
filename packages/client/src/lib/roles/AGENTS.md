# DOX — packages/client/src/lib/roles

Files in this directory. One row per source file. See change: add-role-aware-model-refs.

| File | Purpose |
|------|---------|
| `useRolePick.ts` | One-shot `@role` pick for session-model pickers (Kind A/C). `useRolePick({currentModel, models, selectModel, selectLevel})` → `{onSelect, viaRole, notice, clearNotice}`. Fresh `GET /api/roles` at pick time; applies `selectModel(model)` then `selectLevel(level)` (skipped + `level-skipped` notice when the model's `supportedThinkingLevels` lacks it); unassigned / unreachable → no change + notice. `viaRole` hint clears once the session model leaves the resolved value (after first confirmation) or on a direct pick. `rolePickNoticeText(notice, t)`. P4: resolves at pick time via `resolveAlias(@role)` (registry; no fetch): no provider/pending → `unavailable`, unresolved → `unassigned`. See change: extract-roles-from-core (P4). |
| `alias-default-view.ts` | Alias Default model read from the browser alias registry (no `/api/roles`). `aliasDefaultView(value, resolve?, providerGone?, scope?)` → `{alias, suffix?, model?, level?, status: pending|resolved|unresolved, scope?}` (`null` concrete; no provider before plugins loaded = pending; `scope` = provider alias-set name, e.g. active preset); `useAliasDefaultView`; `resolvedMirrorDefaults(d, resolve?)` + `useResolvedMirrorDefaults` (drift baseline). Re-render on registry `subscribe` (#1358). Replaces `useRolesSnapshot.ts` (deleted). See change: extract-roles-from-core (D3, D4, task 5.3). |
