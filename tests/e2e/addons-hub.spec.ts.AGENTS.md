# addons-hub.spec.ts — index

Playwright E2E for the Add-ons hub (no dir row: tests/e2e/AGENTS.md sits at the byte cap, so this sidecar is the record). F5: `/settings/packages` replace-redirects to `/settings/add-ons`; rail `ADD-ONS › Add-ons` active; heading `Add-ons`; no `index.ts` bridge row. F4: 375px viewport, `nav-plugins-toggle` collapsed with count, expands in place (URL unchanged), persists across reload. See change: addons-hub-declutter.

## fix-addons-browse-schema-drift

`#10`: Browse → expand `rec-show-all` → `rec-bulk-install` menu → `rec-bulk-install-suggested` queues every idle Required/Suggested row (`data-state` queued|running|done); collected ids must equal the menu count; then cancels the still-queued ones and waits for idle|done (shared harness stays clean). Skips when the seed has no missing suggested entry. `SEEDED` selector simplified to `[data-testid^='rec-install-']` (bulk menu ids sit outside the prefix). See change: fix-addons-browse-schema-drift.

Adds F6 (Save Bar / strip / docked line stack, no overlap), F12 (× closes the run question in both browsers), F13 (strip on Installed + Browse, absent on /settings/chat), E17 (phone 375 wraps), E18 (dark search-pin surface, 3 hosts). X15 now asserts NO auto reload until Reload is pressed. Authored; NOT run until the docker harness is up. See change: addons-queue-strip-and-result-banners.
