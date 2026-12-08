# kb-stale-button-probes.spec.ts — index

L3 (NOT run until the docker harness is up). #F14: sidebar pill (`kbPillStates`, 375/768/1440) and worktree-card KB section (12 states incl. resolver starting/running, 768/1440 — the mobile card < 768 has no KB slot) × three themes via `captureStates`; plus the card `kb-stale-resolve` button is ≥ 32 px, 12 px text, count contrast ≥ 4.5. The 44 px-below-`sm` size is an L1 class assertion (FolderKbSection.test.tsx). Exemplar `fix-slot-pill-legend-overflow.spec.ts`. See change: redesign-kb-folder-page-and-stale-resolver.
