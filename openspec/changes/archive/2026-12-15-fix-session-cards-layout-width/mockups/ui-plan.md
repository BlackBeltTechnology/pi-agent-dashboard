# UI plan: fix-session-cards-layout-width

Mock: `2026-12-15-session-cards-width/mock.tsx` (real `SessionCardsPage` + `SessionCardsPreview`; Proposed = mock-scoped CSS emulating container queries).

| Surface | Tokens | States |
|---|---|---|
| Folder settings content column | layout only (`w-full max-w-[1120px]`) | pane < 1120 fills; pane ≥ 1120 capped |
| Session cards layout | layout only | narrow < 780 stacked + collapsible; medium 780–999 rows + 372 px preview at zoom 0.78; wide ≥ 1000 rows + 480 px preview at zoom 1 |
| Sticky preview column | `--bg-primary` background (scroll pane token), z-10 | side-by-side only; max height = scroll area, own scroll |

Frames: 1 Folder settings 1600 px window; 2 Settings 880 column; 3 Settings at 1024 px window (#1326); 4 narrow folder pane.
Verified light + dark (Chromium screenshots 2026-12-15).
