# Proposal

## Why

In a folder's actions menu, add-to-workspace is a small bordered button reading "Workspace", while every other item is a full-width row. It kept its old header-button styling when it moved into the menu (`add-folder-actions-menu`), so it looks like a different kind of control and its label repeats the group heading. The specs already require a menu item labelled "Add to workspace…", which the client does not show; the bordered look is still written into `theme-system`, so that rule changes too.

## What Changes

- The add-to-workspace item becomes a normal menu row: full width, no border, same icon size, text size, colour, spacing and height as the other neutral items, in the desktop menu and the phone sheet.
- Its visible label becomes "Add to workspace…" instead of "Workspace". Hungarian and Chinese show their existing translation of that label; today they show the English word "Workspace".
- The accessible name comes from the visible label.
- The workspace list opens aligned to the row's left edge, close to where it opens today. Without this, a full-width row would push it to the right edge, far from the label in a wide sheet.
- The keyboard focus ring stays, drawn inside the row so the menu's edge does not cut it off.
- The contents of the workspace list, the test id, keyboard navigation and when the item appears do not change.

Mockup: openspec/changes/align-add-to-workspace-menu-row/mockups/2026-12-28-workspace-menu-row (in this change; accepted 2026-12-29). The mock runs today's list component, so it shows the list at the row's right edge and does not show the focus ring.

Not in this change:

- A trailing `>` on the row. It was mocked and the user declined it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `add-to-workspace-affordance`: adds that the item looks like the other menu rows, that its accessible name is its visible label, that its focus ring is fully visible, and where the workspace list opens. The existing label requirement stays as written and is now met.
- `theme-system`: "Card pill colour roles" stops requiring an outline and primary text colour on the add-to-workspace item and gives it the neutral menu row colours; "Card pill surfaces paint colour only through tokens" also covers the shared row style.

## Impact

- Client: `packages/client/src/components/folder/FolderActionsMenu.tsx`, `packages/client/src/components/session/SessionList.tsx`, `packages/client/src/components/workspace/AddToWorkspaceMenu.tsx`, `packages/client/src/lib/i18n/i18n-zh-CN.ts`.
- Tests: `packages/client/src/components/__tests__/SessionList.test.tsx`, `packages/client/src/lib/__tests__/card-pill-surfaces-no-literals.test.ts`, `tests/e2e/directory-menu-scroll.spec.ts`.
- Developer docs: the add-to-workspace paragraphs in `docs/architecture.md`.
- Docs site: the walk caption and selectors in `packages/docs-site/src/docs-registry.ts` and `packages/docs-site/src/features/workspace-git.ts`, and six recorded frames.
- No server, protocol or plugin API change.

Docs: packages/docs-site/src/content/docs/git/add-folders-workspaces.mdx
Docs: packages/docs-site/src/content/docs/sessions/folders.mdx
Docs: screens

## Discipline Skills

- `stable-tests`: one browser test is extended.
- `review-code`: before commit.
