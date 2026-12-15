# Proposal

## Why

Folder settings pins every page to a 768 px column at the left of the pane (`DirectorySettings.tsx:219`, `max-w-3xl`, no centring). At a 1600 px window the pane is 1134 px, so about 366 px stay empty. The Session cards page splits whatever column it gets into rows plus a fixed 372 px preview. The rows column measures 324 px in Folder settings at 1600 px, 306 px in Settings at a 1024 px window, and 420 px in Settings at 1600 px. Labels wrap onto 2–3 lines, and the preview text is shrunk to 78 %.

The page picks its layout from the **viewport** (`useMediaQuery("(min-width: 1024px)")` and Tailwind `lg:`), not from the width it actually gets in either host. GitHub #1326 reports card rows half hidden behind the Live Preview near a 1024 px window. It did not reproduce in Chromium or WebKit at 900–1100 px. This change removes the contributing factors the issue names (a viewport-keyed layout, a sticky preview with no background or z-index, a preview taller than the pane), adds an E2E regression check for the reported widths, and reproduces the report before closing it.

## What Changes

- Folder settings content column: every folder page, including add-on folder pages (`FolderAddonPage.tsx`), widens from `max-w-3xl` (768 px) to one shared column, `FOLDER_PAGE_COLUMN`, that fills the pane up to 1120 px. Agent instructions stays full-bleed as today.
- Session cards page (global and folder): chooses its layout from **its own width** (container queries plus a measured width), not the viewport:
  - wide page (1000 px and up): rows beside a full-size preview (480 px column, zoom 1);
  - medium page (780 px up to 1000 px): rows beside today's compact preview (372 px, zoom 0.78);
  - narrow page (below 780 px): preview stacked above the rows in the collapsible "Live preview" section.
  - In both side-by-side tiers the rows column is at least as wide as the preview.
  - Consequence: Settings › Session cards at a window narrower than about 1100 px now stacks the preview (today it is side-by-side from 1024 px, with 306 px rows).
- The sticky Live Preview gets an opaque background and a stacking layer, and never grows taller than the scroll pane (its own content scrolls).
- The global Settings column (`SettingsPanel.tsx`, 880 px) stays as it is. Only the Session cards page inside it adapts. Other global pages are unchanged.
- UI check: before/after screenshots of every Folder settings page and of Session cards in both hosts at 1024 px and 1600 px.
- Mockup: openspec/changes/fix-session-cards-layout-width/mockups/2026-12-15-session-cards-width (in this change).

## Non-goals

- Re-laying out other global Settings pages, or the global 880 px column (the user confirmed they are fine).
- Changing preview content, row semantics, tabs or draft behaviour on the Session cards page.
- Redesigning individual folder pages (Folder access, Library, Add-ons, Knowledge base) beyond the wider column.

## Discipline Skills

- `systematic-debugging`: the #1326 reproduction task (group 1) runs before any layout change.
- `doubt-driven-review`: already applied to this proposal and design during planning; no further irreversible step.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `session-card-section-visibility`: "Session cards page shows a live preview" changes from wide-screen/narrow-window wording to page-width tiers. It adds the never-covers-rows and height-cap guarantees, and the full-size preview when space allows.
- `directory-settings-page`: adds "Folder settings pages SHALL fill the content pane", one shared column (up to 1120 px) for core and add-on folder pages.

## Impact

- `packages/client/src/components/DirectorySettings/DirectorySettings.tsx` (content wrapper), `FolderAddonPage.tsx` (add-on page column), new `folder-page-column.ts` (the shared constant).
- `packages/client/src/components/settings/pages/SessionCardsPage.tsx` (container-tier layout, sticky preview, `wide` flag from measured width instead of `useMediaQuery`).
- Tests: `packages/client/src/components/settings/pages/__tests__/SessionCardsPage.test.tsx`, `packages/client/src/components/__tests__/DirectorySettings.test.tsx`, `tests/e2e/folder-settings-session-cards.spec.ts`.
- No server, protocol or persistence change.
- GitHub #1326: closed only once its reported configuration is reproduced and passes the new E2E check, or once the reporter confirms the fix.
- Docs: screens - the docs-site captures `pi-resources` (`folder("settings/add-ons")`) and `knowledge-base` (`folder("settings/addon/kb")`) in `packages/docs-site/src/docs-registry.ts` render Folder settings pages whose column widens. They are re-recorded; no page prose changes (no setting, control, label or flow changes).
