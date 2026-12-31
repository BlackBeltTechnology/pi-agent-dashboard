/**
 * Markdown tab — Preview (default) or Edit.
 *
 * Preview renders through the dashboard's canonical `MarkdownContent`
 * (`pi-asset:` resolves via the ambient `SessionAssetsContext`). Edit mounts
 * the controlled `MarkdownEditor`, gated on `fileKind(path).editable` (the
 * writable `.md`/`.mdx` subset — `.markdown` stays read-only). Save posts to
 * `/api/file/write` with the loaded mtime (optimistic concurrency): 200 clears
 * dirty; 409 surfaces the shared changed-on-disk banner.
 *
 * See change: add-internal-monaco-editor-pane.
 * See change: improve-content-editor (markdown edit #4).
 */
import { fileKind } from "@blackbelt-technology/pi-dashboard-shared/file-kind.js";
import { mdiContentSave, mdiEyeOutline, mdiPencilOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { eligibleFetch, usePreviewFetch } from "../../lib/access-grants/preview-provenance.js";
import { getApiBase } from "../../lib/api/api-context.js";
import { useI18n } from "../../lib/i18n/i18n.js";
import { useMermaidSource } from "../../lib/preview/use-mermaid-source.js";
import { DenialNotice } from "../preview/DenialNotice.js";
import { type DenialFailure, denialFetch } from "../preview/denial-fetch.js";
import { MarkdownContent } from "../preview/MarkdownContent.js";
import { dirname } from "../preview/resolve-local-image-src.js";
import { lazyWithRetry } from "../primitives/LazyBoundary.js";
import { useOptionalSplitWorkspace } from "../split/SplitWorkspaceContext.js";
import { useTrackedFileWrite } from "../split/tracked-file-write.js";
import { ChangedOnDiskBanner } from "./ChangedOnDiskBanner.js";
import type { ViewerProps } from "./types.js";
import { useUnsavedBuffer } from "./use-unsaved-buffer.js";

const MarkdownEditor = lazyWithRetry(() =>
  import("./MarkdownEditor.js").then((m) => ({ default: m.MarkdownEditor })),
);

const absOf = (cwd: string, rel: string): string => (rel ? `${cwd}/${rel}` : cwd);
const basename = (p: string): string => p.slice(Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\")) + 1);

export default function MarkdownViewer({ cwd, path }: ViewerProps) {
  const { t } = useI18n();
  const trackedWrite = useTrackedFileWrite();
  const paneSessionId = useOptionalSplitWorkspace()?.sessionId;
  const editable = fileKind(absOf(cwd, path)).editable;
  const [content, setContent] = useState<string | null>(null);
  const [buffer, setBuffer] = useState("");
  const [mtime, setMtime] = useState<number | null>(null);
  const [mode, setMode] = useState<"preview" | "edit">("preview");
  // A LOAD error replaces the view; a SAVE error is a banner above it so the buffer survives
  // a refused save (fix-file-link-editor-routing, tasks 3.36 / 3.44).
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  // A refused / failed LOAD renders `DenialNotice`; save errors keep `error`.
  // Opted out unless operator provenance is declared; Ask for access re-runs the
  // load once, eligibly (surface-denial-remedy-in-previews, D4).
  const [loadFailure, setLoadFailure] = useState<DenialFailure | null>(null);
  const { fetch: previewFetch, optedOut } = usePreviewFetch();
  const url = `${getApiBase()}/api/file?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(path)}`;
  // The ask belongs to ONE target: a new target starts un-asked (fail closed).
  const [askedUrl, setAskedUrl] = useState<string | null>(null);
  const asked = askedUrl === url;

  const load = useCallback(() => {
    let active = true;
    setContent(null);
    setError(null);
    setSaveError(null);
    setLoadFailure(null);
    setConflict(false);
    denialFetch(asked ? eligibleFetch : previewFetch, url, asked ? false : optedOut)
      .then(async (r) => {
        if (!active) return;
        if (r.kind !== "ok") {
          setLoadFailure(r);
          return;
        }
        const body = await r.response.json();
        if (!active) return;
        if (!body.success || body.data?.type !== "file") {
          setError(body.error ?? t("editor.failedToLoadFile", undefined, "Failed to load file"));
          return;
        }
        const text = body.data.content ?? "";
        setContent(text);
        setBuffer(text);
        setMtime(typeof body.data.mtime === "number" ? body.data.mtime : null);
      })
      .catch((err) => active && setError(err?.message ?? t("common.networkError", undefined, "Network error")));
    return () => {
      active = false;
    };
  }, [url, asked, previewFetch, optedOut]);

  useEffect(() => load(), [load]);

  const dirty = content !== null && buffer !== content;

  /** Resolves `true` only when the write succeeded (the leave guard proceeds on it). */
  const onSave = useCallback(async (): Promise<boolean> => {
    if (mtime === null || saving) return false;
    setSaving(true);
    setSaveError(null);
    try {
      const res = await trackedWrite(path, { cwd, path, content: buffer, mtime });
      const body = await res.json().catch(() => ({}));
      if (res.status === 200 && body.success) {
        setContent(buffer);
        setMtime(body.data?.mtime ?? mtime);
        setConflict(false);
        return true;
      }
      if (res.status === 409) setConflict(true);
      else setSaveError(body.error ?? t("editor.saveFailed", { status: res.status }, "Save failed ({status})"));
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : t("common.networkError", undefined, "Network error"));
    } finally {
      setSaving(false);
    }
    return false;
  }, [cwd, path, buffer, mtime, saving, trackedWrite]);
  // Leaving with an unsaved buffer asks first (unsaved-store); Discard resets to the loaded text.
  useUnsavedBuffer(path, dirty, onSave, () => setBuffer(content ?? ""));

  // Hook order: declared before any early return. Stable identity keeps MarkdownContent's React.memo guard effective. See change: fix-markdown-remount-storm (D3).
  const imageBase = useMemo(() => ({ cwd, dir: absOf(cwd, dirname(path)) }), [cwd, path]);
  // "Apply fix to file": reload re-fetches; unsaved edits disable it (design D6).
  const reloadFile = useCallback(() => {
    load();
  }, [load]);
  const mermaidSource = useMermaidSource({ cwd, path, kind: "md", reload: reloadFile, isDirty: dirty });

  if (loadFailure) {
    return <DenialNotice result={loadFailure} url={url} path={path} onAsk={() => setAskedUrl(url)} asked={asked} />;
  }
  if (error) return <div className="p-4 text-sm text-[var(--accent-red)]">{error}</div>;
  if (content === null) return <div className="p-4 text-sm text-[var(--text-tertiary)]">{t("common.loading2", undefined, "Loading…")}</div>;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Toolbar */}
      <div className="flex shrink-0 items-center gap-1 border-b border-[var(--border-primary)] px-2 py-1 text-xs">
        <button
          type="button"
          data-testid="md-preview-toggle"
          onClick={() => setMode("preview")}
          aria-pressed={mode === "preview"}
          className={[
            "flex items-center gap-1 rounded px-2 py-0.5",
            mode === "preview" ? "bg-[var(--bg-selected)] text-[var(--text-primary)]" : "text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)]",
          ].join(" ")}
        >
          <Icon path={mdiEyeOutline} size={0.55} />
          <span>{t("editor.preview", undefined, "Preview")}</span>
        </button>
        {editable && (
          <button
            type="button"
            data-testid="md-edit-toggle"
            onClick={() => setMode("edit")}
            aria-pressed={mode === "edit"}
            className={[
              "flex items-center gap-1 rounded px-2 py-0.5",
              mode === "edit" ? "bg-[var(--bg-selected)] text-[var(--text-primary)]" : "text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)]",
            ].join(" ")}
          >
            <Icon path={mdiPencilOutline} size={0.55} />
            <span>{t("common.edit", undefined, "Edit")}</span>
          </button>
        )}
        {dirty && <span data-testid="md-dirty-dot" className="ml-1 h-1.5 w-1.5 rounded-full bg-[var(--accent-yellow)]" />}
        <span className="flex-1" />
        {mode === "edit" && (
          <button
            type="button"
            data-testid="md-save-btn"
            onClick={() => void onSave()}
            disabled={!dirty || saving || mtime === null}
            className="flex items-center gap-1 rounded bg-[var(--accent-blue)] px-2 py-0.5 text-white disabled:opacity-40"
          >
            <Icon path={mdiContentSave} size={0.55} />
            <span>{saving ? t("editor.saving", undefined, "Saving…") : t("common.save", undefined, "Save")}</span>
          </button>
        )}
      </div>

      {saveError && (
        <div
          data-testid="md-save-error"
          role="alert"
          className="shrink-0 border-b border-[var(--border-primary)] px-3 py-1.5 text-xs text-[var(--accent-red-text)]"
        >
          {saveError}
        </div>
      )}

      {conflict && (
        <ChangedOnDiskBanner
          fileName={basename(path)}
          onRefresh={() => load()}
          onDismiss={() => setConflict(false)}
        />
      )}

      {/* Body */}
      <div className="min-h-0 flex-1 overflow-auto">
        {mode === "edit" && editable ? (
          <Suspense fallback={<div className="p-4 text-sm text-[var(--text-tertiary)]">{t("editor.loadingEditor", undefined, "Loading editor…")}</div>}>
            <MarkdownEditor value={buffer} onChange={setBuffer} />
          </Suspense>
        ) : (
          <div className="p-4">
            <MarkdownContent
              content={content}
              frontmatter="properties"
              imageBase={imageBase}
              mermaidSource={mermaidSource}
              paneSessionId={paneSessionId}
              staticSource
            />
          </div>
        )}
      </div>
    </div>
  );
}
