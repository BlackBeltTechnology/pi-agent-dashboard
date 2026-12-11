# Proposal

## Why

The client entry chunk `packages/client/dist/assets/index-*.js` is ~2.1 MB raw (~656 KB gzipped). A large share consists of route-only pages and rich file previewers that are never rendered when a user lands on a chat session:

- `packages/client/src/App.tsx` statically imports `OpenSpecBoardView` (~76 KB source plus sibling OpenSpec views/dialogs), `ArchiveBrowserView`, `SpecsBrowserView`, `OpenSpecArtifactDialog`, `FolderEditorView`, and `ZrokInstallGuide`.
- `EditorPane` is statically imported across `SessionSplitView.tsx`, `DirectoryHomeView.tsx`, and `FolderEditorView.tsx`, and its `viewer-registry.tsx` — together with `FilePreviewOverlay.tsx` and `PreviewCard.tsx` (reached from `ChatView.tsx` / `App.tsx`) — statically imports specialized rich previewers (`AsciiDocPreview`, `DocxPreview`, `EmlPreview`, `PptxPreview`, `SpreadsheetPreview`, `EditableSpreadsheetTab`, `DiagramPreview`, `MermaidViewer`).

Because Rollup only moves a module into an async chunk when **every** import site is dynamic, all shared import sites must be converted together behind `React.lazy` (matching `PdfPreview`, `LazySettingsPanel`, and `LazyDirectorySettings`).

## What Changes

- Convert route-only views in `packages/client/src/App.tsx` (`OpenSpecBoardView`, `ArchiveBrowserView`, `SpecsBrowserView`, `OpenSpecArtifactDialog`, `FolderEditorView` at both render sites, and `ZrokInstallGuide`) to `React.lazy` with content-shaped `Skeleton` `Suspense` fallbacks and isolated `ErrorBoundary` retry cards (matching `LazySettingsPanel.tsx`).
- Introduce a single `LazyEditorPane` wrapper (`React.lazy` + `Suspense` + `ErrorBoundary`) and use it at all three `EditorPane` mount sites (`SessionSplitView.tsx` when `split.mode !== "closed"`, `DirectoryHomeView.tsx`, and `FolderEditorView.tsx`) so `EditorPane` has zero mixed static/dynamic imports.
- Convert the specialized rich previewers (`AsciiDocPreview`, `DocxPreview`, `EmlPreview`, `PptxPreview`, `SpreadsheetPreview`, `EditableSpreadsheetTab`, `DiagramPreview`, `MermaidViewer`) to `React.lazy` across **all** shared import sites (`viewer-registry.tsx`, `FilePreviewOverlay.tsx`, and `PreviewCard.tsx`), and wrap the active viewer body in `EditorPane.tsx` in an isolated `ErrorBoundary` with retry (scoped to the active tab body).
- Extend `LAZY_SUBSYSTEMS` (marker-based `landingGraph()` transitive-closure check + emitted-chunk positive backstop) and ratchet down `INDEX_GZ_CAP_BYTES` in `packages/client/src/__tests__/mdi-chunk-size.test.ts` to lock in the entry-chunk reduction.
- Update per-directory `AGENTS.md` rows (`editor-pane/AGENTS.md`, `split/AGENTS.md`, `preview/AGENTS.md`) for the new lazy boundaries.
- Mockup: mockups/2026-12-10-lazy-loading-states (in this change)

## Capabilities

### New Capabilities
_(none)_

### Modified Capabilities
- `client-build-config`: require route-only OpenSpec/folder views, `EditorPane`, and specialized rich previewers to be excluded from the cold-landing transitive static-import closure (`landingGraph`), emitted in separate async chunks with zero Rollup dynamic-import warnings, and protected by an updated `INDEX_GZ_CAP_BYTES` ratchet.

## Impact

- `packages/client/src/App.tsx`
- `packages/client/src/components/split/SessionSplitView.tsx`
- `packages/client/src/components/folder/DirectoryHomeView.tsx`, `FolderEditorView.tsx`
- `packages/client/src/components/editor-pane/EditorPane.tsx`, `viewer-registry.tsx`, `LazyEditorPane.tsx` (new)
- `packages/client/src/components/preview/FilePreviewOverlay.tsx`, `PreviewCard.tsx`
- `packages/client/src/test-support/eager-lazy-dialogs.ts` (as needed for jsdom test determinism)
- `packages/client/src/__tests__/mdi-chunk-size.test.ts` (`LAZY_SUBSYSTEMS` + `INDEX_GZ_CAP_BYTES`)
- `packages/client/src/components/{editor-pane,split,preview}/AGENTS.md`
- Docs: none - internal frontend code-splitting optimization reusing existing loading/retry patterns; no new user-visible features, settings, CLI flags, or workflows.

## Discipline Skills

- `performance-optimization`: measure `index-*.js` raw/gzipped size and async chunk breakdown before and after splitting, then ratchet `INDEX_GZ_CAP_BYTES`.
- `review-code`: verify zero Rollup mixed-import / circular-chunk warnings, tab-scoped ErrorBoundary isolation, and `AGENTS.md` row updates before commit.
