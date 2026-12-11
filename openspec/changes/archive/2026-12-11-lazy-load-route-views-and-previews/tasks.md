# Tasks

## 1. Baseline measurement
Blocked by: none

- [x] 1.1 Run `npm run build` and record baseline `assets/index-*.js` raw/gzipped sizes and current `INDEX_GZ_CAP_BYTES` in `packages/client/src/__tests__/mdi-chunk-size.test.ts`.

## 2. Lazy-load route-only views in `App.tsx`
Blocked by: 1

- [x] 2.1 Convert `OpenSpecBoardView`, `ArchiveBrowserView`, `SpecsBrowserView`, `OpenSpecArtifactDialog`, `FolderEditorView` (both render sites), and `ZrokInstallGuide` (desktop and mobile overlay sites) in `packages/client/src/App.tsx` to `React.lazy` with content-shaped `Skeleton` `Suspense` fallbacks and isolated `ErrorBoundary` retry cards (per `mockups/2026-12-10-lazy-loading-states/mock.tsx` and `mockups/ui-plan.md`).

## 3. Lazy-load `EditorPane` and specialized previewers across all shared sites
Blocked by: 1

- [x] 3.1 Create `packages/client/src/components/editor-pane/LazyEditorPane.tsx` (modeled on `LazySettingsPanel.tsx`) and replace all three static `EditorPane` imports (`SessionSplitView.tsx` when `split.mode !== "closed"`, `DirectoryHomeView.tsx`, `FolderEditorView.tsx`).
- [x] 3.2 Convert `AsciiDocPreview`, `DocxPreview`, `EmlPreview`, `PptxPreview`, `SpreadsheetPreview`, `EditableSpreadsheetTab`, `DiagramPreview`, and `MermaidViewer` to `React.lazy` across all three shared import sites (`viewer-registry.tsx`, `FilePreviewOverlay.tsx`, `PreviewCard.tsx`), using `.then((m) => ({ default: m.X }))` adapters for named exports.
- [x] 3.3 Wrap `<CappedViewer>` in `packages/client/src/components/editor-pane/EditorPane.tsx` in a tab-body-scoped `ErrorBoundary` with retry card (matching `mockups/ui-plan.md`) and add an L1 unit test verifying chunk-load failure isolation and Retry recovery (exemplar: `packages/client/src/components/settings/__tests__/LazySettingsPanel.test.tsx`; Triple: lazy route / `LazyEditorPane` / viewer boundary with rejecting dynamic import · render error then resolve mock and click Retry · `role="alert"` card renders without unmounting siblings and Retry loads the component) (test-plan #S4).

## 4. Build guards, E2E verification, and docs closeout
Blocked by: 2, 3

- [x] 4.1 Extend `LAZY_SUBSYSTEMS` in `packages/client/src/__tests__/mdi-chunk-size.test.ts` (exemplar: `packages/client/src/__tests__/mdi-chunk-size.test.ts`) to assert route views and `EditorPane` are absent from `landingGraph()` and present in non-landing chunks (Triple: built `dist/` landing graph · run `LAZY_SUBSYSTEMS` marker check for OpenSpec/Folder views and `EditorPane` · zero hits in landing graph, ≥1 hit per marker in non-landing chunks) (test-plan #S1).
- [x] 4.2 Extend `LAZY_SUBSYSTEMS` in `packages/client/src/__tests__/mdi-chunk-size.test.ts` (exemplar: `packages/client/src/__tests__/mdi-chunk-size.test.ts`) to assert all 8 specialized previewers are absent from `landingGraph()` and present in non-landing chunks (Triple: built `dist/` landing graph · run `LAZY_SUBSYSTEMS` marker check for the 8 previewers · zero hits in landing graph, ≥1 hit per marker in non-landing chunks) (test-plan #S2).
- [x] 4.3 Run `npm run build`, verify zero mixed-import / circular-chunk warnings, and ratchet down `INDEX_GZ_CAP_BYTES` in `packages/client/src/__tests__/mdi-chunk-size.test.ts` (exemplar: `packages/client/src/__tests__/mdi-chunk-size.test.ts`; Triple: production `npm run build` · inspect Rollup warnings and `index-*.js.gz` byte size · zero warnings and `index-*.js.gz` strictly below ratcheted cap) (test-plan #S3).
- [x] 4.4 Add a Playwright E2E test in `tests/e2e/` (exemplar: `tests/e2e/access-grant-dialog.spec.ts`) verifying on-demand route and previewer chunk loading (Triple: cold session load in browser · navigate to OpenSpec board and open a specialized preview file in `EditorPane` · async chunks fetched only on navigation/open and render with zero page errors) (test-plan #S5).
- [x] 4.5 Update any affected jsdom tests, update `AGENTS.md` rows in `editor-pane/`, `split/`, and `preview/`, and run `npm test` + `npm run quality:changed`.
