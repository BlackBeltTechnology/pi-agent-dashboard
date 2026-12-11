/**
 * Viewer registry — half (a) of the D3 registry split: maps every
 * `OpenPathViewer` (a kind `fileKind()` can return for a real file) to its tab
 * component. Adding a viewer is a registry insertion, not an `if` chain
 * mutation.
 *
 * The four explicitly-opened pseudo-tab kinds (`diff`, `terminal`, `url`,
 * `live-server`) live in `pseudo-tab-registry.tsx`. Keeping `DiffViewer` out of
 * this half is what breaks the cycle `CappedViewer -> viewer-registry ->
 * DiffViewer -> DiffPanel -> DiffFilePreview -> CappedViewer` — do NOT import a
 * pseudo-tab viewer here.
 *
 * See change: cleanup-import-cycles (D3).
 *
 * The rich viewer kinds delegate to the shared `preview/*` renderers (one
 * renderer per kind, no editor-pane duplicate): pdf → `PdfPreview` (pdfjs
 * canvas, fixes the broken `<object>` path), html → `HtmlPreview` (sandboxed
 * iframe, scripts disabled), video → `VideoPreview`, image → `ImagePreview`
 * (full pan/zoom variant), audio → `AudioPreview`, mermaid → `MermaidViewer`
 * (fetch + `MermaidBlock`). `MonacoBuffer` stays the `React.lazy` boundary so
 * the heavy Monaco chunk loads only on first text-file open.
 *
 * See change: add-internal-monaco-editor-pane (design §6).
 * See change: improve-content-editor (adopt preview/* renderers §4.3).
 */

import { fileKind } from "@blackbelt-technology/pi-dashboard-shared/file-kind.js";
import { type ComponentProps, type ComponentType, Suspense } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { AudioPreview } from "../preview/AudioPreview.js";
import { HtmlPreview } from "../preview/HtmlPreview.js";
import { ImagePreview } from "../preview/ImagePreview.js";
import { AsciiDocPreview, DiagramPreview, DocxPreview, EmlPreview, PptxPreview, SpreadsheetPreview } from "../preview/lazy-previewers.js";
import { VideoPreview } from "../preview/VideoPreview.js";
import { lazyWithRetry } from "../primitives/LazyBoundary.js";
import BinaryWarn from "./BinaryWarn.js";
import { EditablePreviewTab } from "./EditablePreviewTab.js";
import { EditableSpreadsheetTab, MermaidViewer } from "./lazy-viewers.js";
import MarkdownViewer from "./MarkdownViewer.js";
import type { ViewerProps } from "./types.js";
import type { OpenPathViewer } from "./viewer-kinds.js";

// `lazyWithRetry`: the EditorPane tab-body boundary's Retry drops a failed chunk's memoized rejection.
const MonacoBuffer = lazyWithRetry<ViewerProps>(() => import("./MonacoBuffer.js"));
// Lazy like the four preview components that dynamically import PdfPreview — a
// static import here would defeat their lazy boundary (dynamic-import warning).
const PdfPreview = lazyWithRetry<ComponentProps<typeof import("../preview/PdfPreview.js").default>>(() => import("../preview/PdfPreview.js"));

/** Adapt the editor-pane `ViewerProps` to a `preview/*` file target. */
const asTarget = ({ cwd, path }: ViewerProps) => ({ kind: "file" as const, cwd, path });

/** Absolute path for `fileKind` (which throws on a relative path). */
const absOf = (cwd: string, rel: string): string => (rel ? `${cwd}/${rel}` : cwd);

const DiagramViewer = (p: ViewerProps) => <DiagramPreview target={asTarget(p)} />;
const PdfViewer = (p: ViewerProps) => (
  <Suspense
    fallback={
      <div className="p-4 text-sm text-[var(--text-tertiary)]">
        {i18nT("status.loadingPdfViewer", undefined, "Loading PDF viewer…")}
      </div>
    }
  >
    <PdfPreview target={asTarget(p)} />
  </Suspense>
);
// Keyed by the mode: choosing "Static" on an already-open tab remounts so the toggle re-seeds (rich-chat-links D10).
const HtmlViewer = (p: ViewerProps) => (
  <HtmlPreview key={p.htmlMode ?? "scripts"} target={asTarget(p)} restrictCsp={p.restrictCsp} htmlMode={p.htmlMode} />
);
const VideoViewer = (p: ViewerProps) => <VideoPreview target={asTarget(p)} />;
const ImageTab = (p: ViewerProps) => <ImagePreview target={asTarget(p)} variant="full" />;
const AudioViewer = (p: ViewerProps) => <AudioPreview target={asTarget(p)} />;
// Rich office / document / email viewers, each delegating to its shared
// `preview/*` renderer. See change: open-view-command-in-editor-pane (D3).
// The editor pane supplies no scroll container (FilePreviewOverlay does), so the
// flow-height docx HTML body gets its own.
const DocxViewer = (p: ViewerProps) => (
  <div className="h-full min-h-0 overflow-auto">
    <DocxPreview target={asTarget(p)} />
  </div>
);
const PptxViewer = (p: ViewerProps) => <PptxPreview target={asTarget(p)} />;
// An `editable` spreadsheet (`.csv`) gets the Preview/Edit toggle tab; binary
// `.xlsx`/`.xls` render the read-only grid directly. See change:
// open-view-command-in-editor-pane (D4).
const SpreadsheetViewer = (p: ViewerProps) =>
  fileKind(absOf(p.cwd, p.path)).editable ? (
    <EditableSpreadsheetTab {...p} />
  ) : (
    <SpreadsheetPreview target={asTarget(p)} />
  );
// Preview/Edit over the raw `.adoc` source. `EditablePreviewTab`'s body is the
// scroll container the editor pane itself does not supply.
const AsciiDocViewer = (p: ViewerProps) => (
  <EditablePreviewTab
    cwd={p.cwd}
    path={p.path}
    testIdPrefix="adoc"
    preview={
      <div className="p-4">
        <AsciiDocPreview target={asTarget(p)} />
      </div>
    }
  />
);
const EmlViewer = (p: ViewerProps) => <EmlPreview target={asTarget(p)} />;

export const viewerRegistry: Record<OpenPathViewer, ComponentType<ViewerProps>> = {
  monaco: MonacoBuffer,
  image: ImageTab,
  pdf: PdfViewer,
  markdown: MarkdownViewer,
  html: HtmlViewer,
  mermaid: MermaidViewer,
  video: VideoViewer,
  audio: AudioViewer,
  docx: DocxViewer,
  pptx: PptxViewer,
  spreadsheet: SpreadsheetViewer,
  asciidoc: AsciiDocViewer,
  email: EmlViewer,
  diagram: DiagramViewer,
  "binary-warn": BinaryWarn,
};
