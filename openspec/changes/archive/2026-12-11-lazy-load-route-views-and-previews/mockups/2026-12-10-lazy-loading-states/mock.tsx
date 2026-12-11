// Live-component mock for lazy-load-route-views-and-previews: shows the Suspense loading
// and chunk-load-error retry states for newly code-split route views (OpenSpecBoardView,
// ArchiveBrowserView, SpecsBrowserView, FolderEditorView) and specialized EditorPane
// previewers (AsciiDoc, Docx, Eml, Pptx, Spreadsheet, Diagram, Mermaid).
// Uses real dashboard tokens from packages/client/src/index.css and real Skeleton from
// client-utils, matching the LazySettingsPanel.tsx error/retry pattern.
import { mdiAlertCircleOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Skeleton } from "@blackbelt-technology/pi-dashboard-client-utils/Skeleton";
import { Fix, Issue, type Mock } from "mock-site/kit";

function RouteLoadingFallback({ label }: { label: string }) {
  return (
    <div
      role="status"
      data-testid="lazy-route-loading"
      className="flex h-full flex-col gap-4 bg-[var(--bg-primary)] p-5"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-secondary)] pb-3">
        <Skeleton variant="text" className="w-48" />
        <span className="text-xs text-[var(--text-tertiary)]">{label}</span>
      </div>
      <div className="grid flex-1 grid-cols-3 gap-4">
        {[0, 1, 2].map((col) => (
          <div
            key={col}
            className="flex flex-col gap-3 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3"
          >
            <Skeleton variant="text" className="w-28" />
            <Skeleton variant="card" count={2} />
          </div>
        ))}
      </div>
    </div>
  );
}

function PreviewLoadingFallback({ filename }: { filename: string }) {
  return (
    <div
      role="status"
      data-testid="lazy-preview-loading"
      className="flex h-full flex-col bg-[var(--bg-primary)]"
    >
      <div className="flex items-center gap-2 border-b border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-secondary)]">
        <span className="font-medium text-[var(--text-primary)]">{filename}</span>
        <span className="text-[var(--text-tertiary)]">· Loading previewer…</span>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-5">
        <Skeleton variant="text" className="w-64" />
        <Skeleton variant="row" count={5} />
      </div>
    </div>
  );
}

function ChunkLoadErrorCard({ surface }: { surface: string }) {
  return (
    <div
      role="alert"
      data-testid="lazy-chunk-error"
      className="flex h-full items-center justify-center bg-[var(--bg-primary)] p-6"
    >
      <div className="w-full max-w-[420px] rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-5 text-center">
        <Icon
          path={mdiAlertCircleOutline}
          size={0.9}
          aria-hidden
          className="mx-auto text-[var(--severity-warning-fg)]"
        />
        <p className="mt-2 text-[13px] font-semibold text-[var(--text-primary)]">
          Couldn't load {surface}.
        </p>
        <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
          Its code did not finish downloading. Retry loads it again; your sessions keep running.
        </p>
        <button
          type="button"
          data-testid="lazy-chunk-retry"
          className="focus-ring mt-3 inline-flex min-h-[36px] items-center rounded-md bg-[var(--accent-solid)] px-3 text-[13px] font-semibold text-white hover:opacity-90"
        >
          Retry
        </button>
      </div>
    </div>
  );
}

const mock: Mock = {
  title: "Lazy route & previewer loading states",
  category: "Performance",
  change: "lazy-load-route-views-and-previews",
  frames: [
    {
      title: "Route view loading (OpenSpec board)",
      width: 1024,
      why: "Code-splitting OpenSpecBoardView out of index.js introduces a brief async fetch on first navigation; content-shaped Skeleton columns prevent CLS.",
      current: (
        <Issue n={1} tip="Blank fallback={null} flashes empty canvas while chunk loads" block>
          <div style={{ height: 340 }} className="bg-[var(--bg-primary)]" />
        </Issue>
      ),
      proposed: (
        <Fix n={1} tip="Content-shaped Skeleton columns + role=status label (honors reduced motion)" block>
          <div style={{ height: 340 }}>
            <RouteLoadingFallback label="Loading OpenSpec board…" />
          </div>
        </Fix>
      ),
    },
    {
      title: "Specialized previewer loading in EditorPane",
      width: 720,
      why: "Rare previewers (Docx, Pptx, Eml, AsciiDoc, Spreadsheet, Diagram, Mermaid) load on demand while keeping the tab header intact.",
      proposed: (
        <Fix n={1} tip="Tab bar stays mounted; body renders in-pane Skeleton" block>
          <div style={{ height: 300 }}>
            <PreviewLoadingFallback filename="architecture-review.docx" />
          </div>
        </Fix>
      ),
    },
    {
      title: "Chunk load failure + Retry (matches LazySettingsPanel)",
      width: 720,
      why: "If a dynamic import fails offline or after a deploy, an isolated ErrorBoundary offers Retry without unmounting chat sessions.",
      proposed: (
        <Fix n={1} tip="Shared retry card pattern with fresh React.lazy on click" block>
          <div style={{ height: 280 }}>
            <ChunkLoadErrorCard surface="the OpenSpec board" />
          </div>
        </Fix>
      ),
    },
  ],
};

export default mock;
