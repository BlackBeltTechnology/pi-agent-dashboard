# ResourceCardGrid.tsx — index

Auto-fill grid of `ResourceCard` for one type. Exports `ResourceCardGrid`, `ResourceType`. `countResources` deleted (dead). Flattens loose+package resources across `scopes`; search box + optional `All/Local/Global` scope filter. `themes` now part of `PiResourceScope`. Skills only: an `All/active/not-loaded/loaded-elsewhere` provenance filter (hidden when the payload is `scanOnly` or `degraded`), plus explicit scan-only / degraded notices above the grid. See change: resources-card-tabs, fix-skill-discovery-parity, redesign-settings-ux-and-onboarding.

`layout="list"` (Settings › Library only) renders ONE card of `ResourceRow`s (`resource-list`), full-width search, no scope/provenance chips; `layout="grid"` (default) keeps the card grid and its filters. See change: redesign-settings-ux-and-onboarding.
