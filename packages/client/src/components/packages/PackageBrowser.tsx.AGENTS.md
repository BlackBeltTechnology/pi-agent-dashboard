

## rework-addons-browse-tab

Browse layout (accepted variant A) from the settings kit (`Section`, `ItemRow`, `BTN`, `CONTROL`). Pinned search (`package-search-input`) over recommended AND npm (`mergeBrowse`; recommended first; type from `dashboardPlugin`; downloads from the npm hit), type chips All + 5 (`type-chip-*`), no-query view = compact `RecommendedExtensions` + "Popular on npm" (`PackageCard` rows). One-line `queue-summary` ("Installing <name> · N queued") + success-tone `queue-drain-notice` (no info-tone notice; static guard). URL install = folded `<form>` (`url-install-toggle`, `package-url-input`); `onConfirmInstall(source, pkg?, { onConfirmed })`: the field clears only on confirm. Owns `useRecommendedExtensions`. See change: rework-addons-browse-tab.
