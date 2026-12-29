# Tasks

## 1. Add to workspace is a normal menu row

Blocked by: none

- [ ] 1.1 In `packages/client/src/components/__tests__/SessionList.test.tsx`, replace the "labelled pill" test with a failing one, through the rendered `SessionList` (harness exemplar: the neighbouring add-to-workspace tests in that file). Input: a pinned top-level folder · trigger: the folder menu opens · observable: the item reads "Add to workspace…", has no `aria-label` or `title`, and holds exactly one `svg` (test-plan #E1). Verify: it fails before 1.5 and passes after.
- [ ] 1.2 In `packages/client/src/__tests__/i18n.test.ts`, add a failing test on the catalogs behind the rendered label (harness exemplar: catalog imports in `packages/client/src/components/session/__tests__/SessionCard.failed-i18n.test.tsx`). Input: the Hungarian and Chinese catalogs · trigger: `sessionList.addToWorkspace` is read · observable: "Hozzáadás munkaterülethez…" and "添加到工作区…" (test-plan #E2). Verify: the Chinese case fails before 1.5 and passes after.
- [ ] 1.3 In `packages/client/src/lib/__tests__/card-pill-surfaces-no-literals.test.ts`, extend the source scan to the shared row style (harness exemplar: `sessionListRegions` in that file). Input: the source of `FolderActionsMenu.tsx` · trigger: the literals of the shared neutral row style are scanned · observable: the style is found and holds no raw palette class, hex, `rgba(`, fallback literal or `--text-muted` (test-plan #E3). Verify: it fails before 1.4 because the style is not found, and passes after.
- [ ] 1.4 In `packages/client/src/components/folder/FolderActionsMenu.tsx`, export the neutral row class string, use it for the menu's own neutral rows, and remove the padding of the wrapper around `node` items. Verify: the existing `FolderActionsMenu.*` tests pass unchanged.
- [ ] 1.5 In `packages/client/src/components/session/SessionList.tsx`, render the add-to-workspace button with that class plus `focus-ring focus-visible:-outline-offset-2!` (without the `!` the unlayered `.focus-ring` rule wins), a full-width wrapper, a 0.6 icon and its `label` as visible text ("Add to workspace…" from `sessionList.addToWorkspace`), with the "…" in the English fallback at both call sites; remove `aria-label` and `title`, and correct the comment above the function, which describes a pill. Add the "…" to the Chinese value in `packages/client/src/lib/i18n/i18n-zh-CN.ts`. Verify: `node scripts/i18n-lint.mjs --strict` and `node scripts/i18n-parity.mjs` pass, the computed `outline-offset` of the focused button is -2px, and the desktop and phone menus match the accepted mock in dark and light.
- [ ] 1.6 In `packages/client/src/components/workspace/AddToWorkspaceMenu.tsx`, prefer the left edge when positioning the list. Verify: the list opens at the row's left edge in the dropdown and in the sheet at 1280×599.
- [ ] 1.7 In `tests/e2e/directory-menu-scroll.spec.ts`, add a test through the folder menu in a real browser (harness exemplar: test F2 in the same file). Input: viewport 1280×720 · trigger: the folder menu opens · observable: the item's left edge, width and height equal those of "Folder settings" within 1 px, its border width is 0px, and its text size, text colour and icon width equal those of "Remove from sidebar" (test-plan #F1). Verify: the spec passes against the docker harness.
- [ ] 1.8 In `tests/e2e/directory-menu-scroll.spec.ts`, add a test through the folder menu in a real browser (harness exemplar: test F2 in the same file). Input: viewport 375×812 · trigger: the folder menu opens · observable: the panel is a sheet and the item's left edge, width and height equal those of "Folder settings" within 1 px (test-plan #F2). Verify: the spec passes against the docker harness.
- [ ] 1.9 In `tests/e2e/directory-menu-scroll.spec.ts`, add a test through the folder menu in a real browser (harness exemplar: test F2 in the same file). Input: viewport 1280×599 · trigger: the item is clicked · observable: the workspace list's left edge equals the item's within 1 px (test-plan #F3). Verify: the spec passes against the docker harness.
- [ ] 1.10 In `tests/e2e/directory-menu-scroll.spec.ts`, add a test through the folder menu in a real browser (harness exemplar: test F2 in the same file). Input: viewport 1280×720 · trigger: the item is clicked · observable: the workspace list's left edge equals the item's within 1 px and the list ends inside the viewport (test-plan #F4). Verify: the spec passes against the docker harness.
- [ ] 1.11 In `tests/e2e/directory-menu-scroll.spec.ts`, add a test through the folder menu in a real browser (harness exemplar: the keyboard part of test F1/X6 in the same file). Input: viewport 1280×720, menu open · trigger: arrow keys move focus onto the item · observable: its computed outline is solid, 2px wide, with offset -2px (test-plan #F5). Verify: the spec passes against the docker harness.
- [ ] 1.12 Update the `AGENTS.md` rows for the three components. Verify: `node scripts/dox-byte-gate.mjs` passes.
- [ ] 1.13 Have DocScribe update the add-to-workspace paragraphs in `docs/architecture.md` ("LABELLED PILL", "Node escape hatch"). Verify: neither paragraph describes a pill or a "Workspace" label any more.

## 2. User documentation

Blocked by: 1

- [ ] 2.1 In `packages/docs-site/src/content/docs/git/add-folders-workspaces.mdx`, change the two "choose **Workspace**" folder-menu steps to **Add to workspace…**, and the walk's alt text in `packages/docs-site/src/content/docs/sessions/folders.mdx` to match. Verify: `pnpm --filter ./packages/docs-site build` passes and neither page tells the reader to choose "Workspace" in a folder menu.
- [ ] 2.2 In `packages/docs-site/src/docs-registry.ts`, change the walk caption "Choose Workspace in the menu" and the "Workspace pill" comment, and point the button selectors there and in `packages/docs-site/src/features/workspace-git.ts` at "Add to workspace". Verify: `pnpm --filter ./packages/docs-site check-inventory` passes.
- [ ] 2.3 Re-record the `workspace-group-folders` and `folder-tiles-create-menu` targets with the docs-site `capture` script. Verify: `check-frames` passes, and the six frames that show the open menu (`workspace-group-folders` 2 and 3, `folder-tiles-create-menu` 1, dark and light) contain "Add to workspace…" and no menu button reading only "Workspace".

## 3. Final checks

Blocked by: 1, 2

- [ ] 3.1 Run the full unit suite, `openspec validate align-add-to-workspace-menu-row --strict` and `tests/e2e/directory-menu-scroll.spec.ts` as a whole. Verify: all pass, including the existing viewport and keyboard tests.
