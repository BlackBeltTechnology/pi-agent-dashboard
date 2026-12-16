

## rework-addons-browse-tab

Rewritten as kit rows. Props `recommended`/`isLoading`/`error` come from `PackageBrowser` (no own fetch); exports `RecommendedRow` (also used for search results: `type` prop, weekly downloads) and `RECOMMENDED_COMPACT_ROWS`. Section "Recommended for this dashboard" with "Install N suggested"; `rec-show-all` toggles >6 rows; "Install all missing" under Show all (or when the list fits). Test ids kept: `rec-install-<id>`, `rec-activate-<id>`, `rec-install-all-missing`, `rec-all-installed`, `recommended-skills-<id>`, `recommended-requires-<id>`; Remove lives in ⋮. See change: rework-addons-browse-tab.
