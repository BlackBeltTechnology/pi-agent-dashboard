

## rework-addons-browse-tab

Browse layout (accepted variant A) from the settings kit (`Section`, `ItemRow`, `BTN`, `CONTROL`). Pinned search (`package-search-input`) over recommended AND npm (`mergeBrowse`; recommended first; type from `dashboardPlugin`; downloads from the npm hit), type chips All + 5 (`type-chip-*`), no-query view = compact `RecommendedExtensions` + "Popular on npm" (`PackageCard` rows). One-line `queue-summary` ("Installing <name> · N queued") + success-tone `queue-drain-notice` (no info-tone notice; static guard). URL install = folded `<form>` (`url-install-toggle`, `package-url-input`); `onConfirmInstall(source, pkg?, { onConfirmed })`: the field clears only on confirm. Owns `useRecommendedExtensions`. See change: rework-addons-browse-tab.

## fix-addons-browse-schema-drift

Search input uses ui-contract `input` row tokens: `border-[var(--border-secondary)] bg-[var(--bg-tertiary)] focus:border-[var(--accent-primary)]` + `focus-ring`; size kept (`rounded-lg min-h-[40px] text-[14px]`). URL install renders in kit `Advanced` (`toggleTestId="url-install-toggle"`, form `url-install-form`, input plain `CONTROL`); `mdiLink` + own open state removed. See change: fix-addons-browse-schema-drift.

Queue summary line + drain notice REMOVED (queue line lives in `AddonsQueueStrip`). Pin paints `bg-[var(--settings-surface,var(--bg-primary))]`; search field is the shared `AddonsSearchInput`. See change: addons-queue-strip-and-result-banners.

- Browse hides entries installed on the surface (`surfaceRows` + `isInstalledOnSurface`); global surface skips the local installed fetch; queued/running/success rows stay; update/scope-label orphans removed. See change: addons-browse-hide-installed.

- `onViewReadme` removed. Owns the package details form: stores the clicked row's `DetailsInput`, re-resolves the live entry / npm hit and its `DetailsAction` (`recommendedAction` / `npmCardState`) each render, so the form follows queue → Installed and shows Remove while the row does; npm Install closes the form before `onConfirmInstall`; `fallbackFocus` = search input. See change: addons-package-details-dialog.
