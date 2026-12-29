# Design

## Context

- `FolderActionsMenu` draws each item as a row button with one inline class string, except items that pass a `node`; those it wraps in a `px-2 py-1` div (`packages/client/src/components/folder/FolderActionsMenu.tsx:331`).
- Add-to-workspace is the only host item that passes a `node`, because it owns a second popover (`packages/client/src/components/session/SessionList.tsx:1948`). Its button brings its own bordered classes, a 0.55 icon and the label "Workspace" (`packages/client/src/components/session/SessionList.tsx:1808`).
- `AddToWorkspaceMenu` positions itself from the button's rectangle through `usePopoverFlip` (`packages/client/src/components/workspace/AddToWorkspaceMenu.tsx`).

## Goals / Non-Goals

**Goals:** one definition of the neutral row style, used by both kinds of item, so they cannot drift apart again.

**Non-Goals:** removing the `node` escape hatch; changing what `AddToWorkspaceMenu` lists.

## Decisions

- `FolderActionsMenu.tsx` exports the neutral row class string and uses it for its own neutral rows; the add-to-workspace button uses the same export plus its existing `focus-ring` class.
- The ring gets an inset offset of -2 px on this button. `.focus-ring` draws it 2 px outside (`packages/client/src/index.css:338`), and the panel clips horizontally (`overflow-x-hidden`), so a full-width button would lose the left and right sides. `.focus-ring` is written outside any cascade layer, so it beats a plain utility class; the button uses the important form, `focus-visible:-outline-offset-2!`.
- `AddToWorkspaceMenu` passes `preferredAnchor: "left"` to `usePopoverFlip`, an existing option (`packages/client/src/hooks/usePopoverFlip.ts:81`). `SessionList` is the only place that renders `AddToWorkspaceMenu`.
- The wrapper around `node` items loses its padding, so a node can fill the menu's width. No other host item passes a `node`.
- The button's wrapper span becomes full width; the icon size becomes 0.6 with `shrink-0`, and the label sits in a `truncate` span, as in the other rows.
- `aria-label` and `title` are removed: the visible text now says the same thing.
- The label uses the existing key `sessionList.addToWorkspace`. English has no catalog entry, so the fallback at both call sites (`packages/client/src/components/session/SessionList.tsx:1782` and `:1945`) becomes "Add to workspace…". The button shows the `label` it already receives, so there is no second lookup. The Chinese value gains the "…"; the Hungarian one has it. `sessionList.workspace` is no longer used.
- `card-pill-surfaces-no-literals.test.ts` scans the literals inside `renderAddToWorkspaceButton`; it does not read `FolderActionsMenu.tsx` today, so it is extended to scan the exported row class; otherwise moving the colours out of that function would take them out of the check.

## Seams under test

- `SessionList` rendered in jsdom: catches the label, the shared classes, the ARIA state and the click behaviour. Misses real geometry.
- The folder menu in a real browser (`tests/e2e/directory-menu-scroll.spec.ts`): catches the row's width, height, left edge and focus ring, and where the list opens. Misses subjective look.
- The source scan in `card-pill-surfaces-no-literals.test.ts`: catches raw colours in the shared row class. Misses computed colours.

## Risks / Trade-offs

- [The workspace list moves, because its anchor is now as wide as the menu] → it prefers the left edge; browser tests cover the dropdown and a wide sheet, and test F2 in `tests/e2e/directory-menu-scroll.spec.ts` checks it stays in the viewport.
- [Recorded docs frames keep showing the old button, and `check-frames` cannot tell because it compares files only] → the docs task re-records the two affected targets and searches the frames for the old label.
- [The longer label is cut off in a narrow menu] → it truncates like every other row; the menu is at least 220 px wide.
