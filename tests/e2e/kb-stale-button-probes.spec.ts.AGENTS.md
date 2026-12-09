# kb-stale-button-probes.spec.ts — index

L3 (NOT run until the docker harness is up). #F14: sidebar pill (`kbPillStates`, 375/768/1440) and worktree-card KB section (12 states incl. resolver starting/running, 768/1440 — the mobile card < 768 has no KB slot) × three themes via `captureStates`; plus the card `kb-stale-resolve` button is ≥ 32 px, 12 px text, count contrast ≥ 4.5. The 44 px-below-`sm` size is an L1 class assertion (FolderKbSection.test.tsx). Exemplar `fix-slot-pill-legend-overflow.spec.ts`. See change: redesign-kb-folder-page-and-stale-resolver.

Run notes: the sidebar `pinning` state (fixtures/retro-ux/kb-pill.ts) used a cog-menu item that no longer exists, so its unbounded click hung the matrix. It now pins from the KB page of the kb-sample row (dispatched click: below `sm` the setup page covers the sidebar), swallows `pin_directory` so the in-flight window lasts, and probes the pinning pill. Matrix ~45 s; test timeouts 5 min.
