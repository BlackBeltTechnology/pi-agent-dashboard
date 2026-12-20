# ModelSelector.tsx — index

Variant C: grouped by provider only (no separate favorites group), per-row star toggle, capability badges (🧠/👁… → see `ModelSelector.tsx.AGENTS.md` Footer refresh button + `refreshing` state REMOVED; `onRefresh` now fires on the dropdown open transition (sole trigger); new `refreshErrors?` prop renders a non-blocking footer notice (`data-testid model-refresh-errors`), never a toast. See change: upgrade-model-selector-primitives. Favorites now the component DEFAULT: no `favorites`/`onToggleFavorite` props → both read from `useModelConfigOptional()`; explicit either prop → caller owns both. No resolvable toggle → ★ buttons + `favs-only-toggle` hidden, persisted `favOnly` ignored. See change: model-picker-everywhere-favorites. Change: `allowRoles` Model|Role tabs (`useRoleRows` fetches `/api/roles` on mount + each open; tab only on 2xx), `RoleList` (unassigned marker), `viaRole` hint, trigger shows `@role → model · level`. RoleTabs ArrowLeft/Right moves focus with selection (WAI-ARIA). See change: add-role-aware-model-refs.

Empty-string `levelPlaceholder` hides the merged level chip (role default with unknown level). See change: settings-hotfix.

Flip: `usePopoverFlip` gets `threshold: MODEL_PANEL_FLIP_THRESHOLD` (= exported `MODEL_PANEL_CHROME_MAX` 282 + `LIST_POPOVER_MIN_HEIGHT`) so panel flips up when below-space holds only chrome. See change: fix-model-selector-flip-threshold.

P4: Role tab rows + closed `@ref` trigger read the browser alias registry (`useAliasList`, `useAliasResolution`, `useAliasTabVisible`; live, no `/api/roles` fetch). Tab = `allowRoles` AND visible (provider, or client plugins still loading); trigger: `resolving` while pending/not loaded, the ref `:suffix` beats the alias level. See change: extract-roles-from-core (P4).

P7: `useRoleRows` → `useAliasRows` (browser alias registry; no `/api/roles`). See change: extract-roles-from-core (P7, D3).
