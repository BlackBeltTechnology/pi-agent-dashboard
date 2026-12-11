# Spec Delta

## ADDED Requirements

### Requirement: Route-only views, EditorPane, and specialized file previewers are code-split out of the cold-landing graph
The production client build SHALL emit route-only views (`OpenSpecBoardView`, `ArchiveBrowserView`, `SpecsBrowserView`, `OpenSpecArtifactDialog`, `FolderEditorView`, `ZrokInstallGuide`), `EditorPane`, and specialized rich previewers (`AsciiDocPreview`, `DocxPreview`, `EmlPreview`, `PptxPreview`, `SpreadsheetPreview`, `EditableSpreadsheetTab`, `DiagramPreview`, `MermaidViewer`) into dynamically loaded chunks excluded from the cold-landing transitive static-import closure, with zero Rollup mixed static/dynamic import warnings.

#### Scenario: Route-only views and EditorPane are excluded from the cold-landing graph
- **WHEN** the production client bundle is built into `packages/client/dist/`
- **THEN** no chunk in the cold-landing transitive static-import closure (`dist/index.html` entry script + `modulepreload` chunks + transitive static imports) SHALL contain unique markers for `OpenSpecBoardView`, `ArchiveBrowserView`, `SpecsBrowserView`, `FolderEditorView`, or `EditorPane`
- **AND** at least one separately emitted non-landing chunk in `dist/assets/` SHALL contain each marker (positive backstop)
- **AND** `npm run build` SHALL emit zero `dynamic import will not move module into another chunk` or `Circular chunk` warnings

#### Scenario: Specialized rich previewers load on demand across both EditorPane and Preview overlays
- **WHEN** the production client bundle is built into `packages/client/dist/`
- **THEN** no chunk in the cold-landing transitive static-import closure SHALL contain unique markers for `AsciiDocPreview`, `DocxPreview`, `EmlPreview`, `PptxPreview`, `SpreadsheetPreview`, `EditableSpreadsheetTab`, `DiagramPreview`, or `MermaidViewer`
- **AND** opening each file kind in either `EditorPane` or `FilePreviewOverlay` / `PreviewCard` SHALL display a loading state while fetching the chunk and render identically to eager imports once loaded

#### Scenario: Chunk-load failure stays isolated with a retry action
- **WHEN** a dynamic `import()` for a lazy route view, `EditorPane`, or a specialized previewer rejects
- **THEN** an isolated `ErrorBoundary` scoped to that view or active tab body SHALL render a retry card (`role="alert"`) without unmounting chat sessions or sibling tabs
- **AND** clicking Retry SHALL mint a fresh lazy import and re-attempt loading
