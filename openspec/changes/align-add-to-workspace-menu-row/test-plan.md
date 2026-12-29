# Test Plan — align-add-to-workspace-menu-row

Stage: design   Generated: 2026-12-29

Unless a row says otherwise: a pinned top-level folder outside any workspace, one existing workspace, English.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| E1 | add-to-workspace-affordance: Add-to-workspace item looks like the other menu rows (label) | equivalence partitioning | L1 | automated | default folder | the folder menu opens | the item's text content is "Add to workspace…"; it has no `aria-label` and no `title`; it holds exactly one `svg` |
| E2 | same (label) | equivalence partitioning | L1 | automated | the Hungarian and Chinese catalogs | `sessionList.addToWorkspace` is read from each | "Hozzáadás munkaterülethez…" and "添加到工作区…" |
| E3 | theme-system: Card pill surfaces paint colour only through tokens | equivalence partitioning | L1 | automated | the source of `FolderActionsMenu.tsx` | the literals of the shared neutral row style are scanned | the style is found, and it holds no raw palette class, hex, `rgba(`, fallback literal or `--text-muted` |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|----|----|----|----|----|----|----|
| F1 | add-to-workspace-affordance: looks like the other menu rows (dropdown); theme-system: Card pill colour roles | equivalence partitioning | L3 | automated | viewport 1280×720 | the folder menu opens | the item's left edge, width and height equal those of "Folder settings" within 1 px; its border width is 0px; its text size, text colour and icon width equal those of "Remove from sidebar" |
| F2 | same (sheet) | equivalence partitioning | L3 | automated | viewport 375×812 | the folder menu opens | the panel is a sheet; the item's left edge, width and height equal those of "Folder settings" within 1 px |
| F3 | add-to-workspace-affordance: Workspace list opens next to the item's label | boundary value | L3 | automated | viewport 1280×599, where the menu is a sheet | the item is clicked | the list's left edge equals the item's left edge within 1 px |
| F4 | same (dropdown) | boundary value | L3 | automated | viewport 1280×720 | the item is clicked | the list's left edge equals the item's left edge within 1 px, and the list ends inside the viewport |
| F5 | add-to-workspace-affordance: looks like the other menu rows (keyboard focus) | state-transition | L3 | automated | viewport 1280×720, folder menu open | arrow keys move focus onto the item | its computed outline is solid, 2px wide, with offset -2px |

## Coverage summary

- Requirements covered: 4/4
- Scenarios by class: edge 3 · perf 0 · frontend 5 · error 0
- Scenarios by level: L1 3 · L2 0 · L3 5
- Scenarios by disposition: automated 8 · manual-only 0

No performance or error-handling rows: the change has no time budget and adds no request, file or process.

Existing tests keep covering what must not change: opening, picking, `aria-expanded`, the test id and when the item appears (`packages/client/src/components/__tests__/SessionList.test.tsx`), and the list staying in the viewport (test F2 in `tests/e2e/directory-menu-scroll.spec.ts`).

## New infra needed

None.
