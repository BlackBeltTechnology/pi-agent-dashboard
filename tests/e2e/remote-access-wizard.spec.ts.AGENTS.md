# remote-access-wizard.spec.ts — index

Remote access page against the docker harness defaults (binds 0.0.0.0 via env, LAN requests off, no tunnel): A15 strip "Opens from:" with only This computer on, three cards in order, "Anyone with the link" expands inline (no dialog) and collapses, Devices section present; F2 On my Wi-Fi Listen on network ✓ "all networks (0.0.0.0)" with Let devices ask current. Restart/resume is L1 only. Waits on `remote-access-card-*` via `helpers/remote-access.ts`. See change: add-remote-access-wizard; settings-hotfix (9.18, test-plan #A15).

Summary (moved from directory AGENTS.md row): L3 Remote access page.
A15 collapses via the header toggle (`-toggle`); footer Collapse button removed. See change: settings-fixes-r2.
