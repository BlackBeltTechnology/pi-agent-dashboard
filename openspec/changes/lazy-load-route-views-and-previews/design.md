# Design

## Context

See `proposal.md` — Why. The client already isolates `SettingsPanel` (`LazySettingsPanel.tsx`), `DirectorySettings` (`LazyDirectorySettings.tsx`), `MonacoBuffer`, and `PdfPreview` behind `React.lazy`, and guards lazy subsystems via marker checks over `landingGraph()` + `INDEX_GZ_CAP_BYTES` in `packages/client/src/__tests__/mdi-chunk-size.test.ts:201-365`.

Key verified import constraints in the current codebase:
- Specialized previewers (`AsciiDocPreview`, `DocxPreview`, `EmlPreview`, `PptxPreview`, `SpreadsheetPreview`, `DiagramPreview`) are statically imported in **three** places: `viewer-registry.tsx`, `FilePreviewOverlay.tsx:15-24`, and `PreviewCard.tsx:36-46` (plus `EditableSpreadsheetTab.tsx:10` → `SpreadsheetPreview`, `AsciiDocPreview.tsx:22` → `DiagramPreview`). Every eager import site must become dynamic or Rollup will keep the module in `index-*.js` and emit a mixed-import warning.
- `EditorPane` is statically imported in **three** places: `SessionSplitView.tsx:16`, `DirectoryHomeView.tsx:36`, and `FolderEditorView.tsx:21`.
- `FolderEditorView` has two render sites in `App.tsx` (lines ~2996 and ~3163); `ZrokInstallGuide` also renders on both desktop and mobile `RouteBackedOverlay` paths (`App.tsx:3477,3802`).
- `EditorPane.tsx:340-375` wraps `<CappedViewer>` in `<Suspense>` but has **no `<ErrorBoundary>`** around the active viewer body (only `TerminalPaneLayer` at line 770 has one).

## Goals / Non-Goals

**Goals:**
- Remove all route-only OpenSpec/folder views, `EditorPane`, and specialized rich previewers from the cold-landing `landingGraph()` closure.
- Add tab-body-scoped `ErrorBoundary` + retry and content-shaped `Skeleton` loading states (see `mockups/2026-12-10-lazy-loading-states/mock.tsx` and `mockups/ui-plan.md`).
- Achieve zero Rollup mixed-import and circular-chunk warnings and ratchet `INDEX_GZ_CAP_BYTES` down to lock in the gain.

**Non-Goals:**
- Changing the `monaco` manualChunk / preload-helper placement (handled by `fix-monaco-eager-preload`).
- Splitting `ChatView`, `CommandInput`, `ImagePreview`, `HtmlPreview`, `AudioPreview`, or `VideoPreview` (lightweight built-ins).

## Decisions

1. **Create a shared `LazyEditorPane` component** (`packages/client/src/components/editor-pane/LazyEditorPane.tsx`)
   - Rationale: Mirrors `LazySettingsPanel.tsx` (`React.lazy` with retryable module-level ref, `<ErrorBoundary>` retry card, `<Suspense>` fallback). Used at `SessionSplitView.tsx` (rendered only when `split.mode !== "closed"` — tab state already lives in `SplitWorkspaceContext` above `SessionSplitView`, so unmounting while closed preserves tabs), `DirectoryHomeView.tsx`, and `FolderEditorView.tsx`. Guarantees zero mixed static/dynamic imports of `EditorPane.tsx`.

2. **Convert all three shared previewer import sites together (`viewer-registry.tsx`, `FilePreviewOverlay.tsx`, `PreviewCard.tsx`)**
   - Rationale: Required by Rollup for the modules to actually move into async chunks without `dynamic import will not move module into another chunk` warnings, and preserves symmetric loading behavior between `EditorPane` and overlay previews (`file-and-url-preview` spec). Use `.then((m) => ({ default: m.X }))` adapters for named exports (`EditableSpreadsheetTab` and `MermaidViewer` are default exports).

3. **Add a tab-body-scoped `<ErrorBoundary>` with retry inside `EditorPane.tsx` around `<CappedViewer>`**
   - Rationale: Keeps a failed previewer chunk load contained to the active tab body so sibling tabs and chat stay interactive (`mockups/ui-plan.md`).

4. **Enforce via `LAZY_SUBSYSTEMS` + `INDEX_GZ_CAP_BYTES` in `packages/client/src/__tests__/mdi-chunk-size.test.ts`**
   - Rationale: Reuses the repo's established transitive-closure marker oracle (`landingGraph()`) and positive emitted-chunk backstop rather than a weak `modulepreload`-only check.

## Risks / Trade-offs

- [Risk] jsdom unit tests asserting synchronous rendering of OpenSpec views, `EditorPane`, or previewers may fail under `React.lazy` → Mitigation: run full client test suite; update tests to `findBy*`/`waitFor` or register preloads in `eager-lazy-dialogs.ts` where consistent with existing lazy dialogs.
- [Risk] `AsciiDocPreview` statically imports `DiagramPreview` and `EditableSpreadsheetTab` statically imports `SpreadsheetPreview` → Mitigation: because `AsciiDocPreview` and `EditableSpreadsheetTab` are themselves only dynamically imported, those inner edges stay inside async chunks and never re-enter `landingGraph()`.

## Migration Plan

Client-only refactor. Rollback is reverting the `React.lazy` wrappers and `INDEX_GZ_CAP_BYTES` ratchet, then running `npm run build`.
