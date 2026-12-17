

## rework-addons-browse-tab

Rewritten as kit rows. Props `recommended`/`isLoading`/`error` come from `PackageBrowser` (no own fetch); exports `RecommendedRow` (also used for search results: `type` prop, weekly downloads) and `RECOMMENDED_COMPACT_ROWS`. Section "Recommended for this dashboard" with "Install N suggested"; `rec-show-all` toggles >6 rows; "Install all missing" under Show all (or when the list fits). Test ids kept: `rec-install-<id>`, `rec-activate-<id>`, `rec-install-all-missing`, `rec-all-installed`, `recommended-skills-<id>`, `recommended-requires-<id>`; Remove lives in ⋮. See change: rework-addons-browse-tab.

## fix-addons-browse-schema-drift

Header text "N suggested missing" + `rec-install-suggested` + `rec-install-all-missing` replaced by one `BulkInstallMenu` (`rec-bulk-install` trigger, `aria-haspopup="menu"`; panel `rec-bulk-install-menu`, ui-contract menu recipe). Two `menuitem`s with counts: `rec-bulk-install-suggested` (required + strongly-suggested missing; `--accent-soft` emphasis) and `rec-bulk-install-all-missing`. Item disabled = `aria-disabled` + `aria-describedby` reason line ("None missing" / "Already queued"). WAI-ARIA menu button: open focuses first item; ArrowUp/ArrowDown cycle items; Esc or a selection closes + refocuses trigger; outside press closes. Items carry `focus-ring`. Trigger hidden when nothing missing. `rec-show-all` = neutral disclosure (`--text-primary`, chevron `--text-secondary`). i18n `packages.installMenu`, `installSuggestedItem`, `installQueuedReason`, `installNoneMissingReason`. See change: fix-addons-browse-schema-drift.


- Takes `installedRows`; rows + bulk-install counts exclude entries `isInstalledOnSurface` reports installed; replaces `hideGlobalInstalled` / `hubOffSources`. See change: addons-browse-hide-installed.
