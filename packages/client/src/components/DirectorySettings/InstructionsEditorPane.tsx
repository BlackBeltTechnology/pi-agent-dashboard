/**
 * Presentational editor pane for Agent instructions: file path + scope badge, an Edit | Preview switch
 * and a ⋮ menu (Copy path, Delete file…); the changed-on-disk warning, the read-only Global line with
 * "Edit in Global", the lazy Monaco markdown buffer (or the rendered Preview) and the line count. No
 * Save button: edits feed the Save bar (the page owns the state). See change: redesign-settings-ux-and-onboarding (12.4, 16.4).
 */
import { SettingsNotice, SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { lazy, Suspense, useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { copyText } from "../../lib/util/clipboard.js";
import { BTN, HelpTip, OverflowMenu, Segmented } from "../settings/kit/index.js";
import type { InstructionEntry } from "./InstructionsFileList.js";

// Lazy boundaries: Monaco and the markdown renderer stay out of the eager Folder settings chunk.
const MarkdownEditor = lazy(() => import("../editor-pane/MarkdownEditor.js").then((m) => ({ default: m.MarkdownEditor })));
const MarkdownContent = lazy(() => import("../preview/MarkdownContent.js").then((m) => ({ default: m.MarkdownContent })));

const baseName = (p: string) => p.split("/").pop() ?? p;
const LOADING = <div className="p-4 text-sm text-[var(--text-tertiary)]">{i18nT("common.loading2", undefined, "Loading…")}</div>;

export function InstructionsEditorPane({ entry, value, loading, readError, errorText, readOnly, dirty, stale, preview, onPreview, onChange, onReload, onDelete, onEditInGlobal }: {
  entry: InstructionEntry;
  value: string;
  loading: boolean;
  readError: string | null;
  errorText: string | null;
  readOnly: boolean;
  dirty: boolean;
  /** The file changed on disk after it was loaded. */
  stale: boolean;
  preview: boolean;
  onPreview: (on: boolean) => void;
  onChange: (v: string) => void;
  onReload: () => void;
  onDelete: () => void;
  onEditInGlobal: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const name = baseName(entry.relPath);
  const lines = value.split("\n").length;
  return (
    <div className="min-w-0 flex-1" data-testid="ai-editor">
      <div className="mb-2 flex flex-wrap items-center gap-2" data-testid="ai-toolbar">
        <span className="min-w-0 truncate font-mono text-[12px] font-semibold text-[var(--text-primary)]" title={entry.path}>
          {entry.scope === "global" ? `~/.pi/agent/${entry.relPath}` : entry.relPath}
        </span>
        {entry.scope === "global"
          ? <SettingsStatusPill tone="neutral">{i18nT("instructions.badgeGlobal", undefined, "Global")}</SettingsStatusPill>
          : <SettingsStatusPill tone="info">{i18nT("instructions.badgeFolder", undefined, "This folder")}</SettingsStatusPill>}
        <span className="flex-1" />
        <Segmented
          label={i18nT("instructions.view", undefined, "View")}
          value={preview ? "preview" : "edit"}
          onChange={(v) => onPreview(v === "preview")}
          options={[{ value: "edit", label: i18nT("instructions.edit", undefined, "Edit") }, { value: "preview", label: i18nT("instructions.preview", undefined, "Preview") }]}
        />
        {!readOnly && (
          <OverflowMenu
            label={entry.relPath}
            actions={[
              { label: i18nT("instructions.copyPath", undefined, "Copy path"), onSelect: () => { void copyText(entry.path); } },
              { label: i18nT("instructions.deleteFile", undefined, "Delete file…"), danger: true, onSelect: () => setConfirm(true) },
            ]}
          />
        )}
      </div>
      {stale && (
        <div className="mb-2">
          <SettingsNotice
            tone="warning"
            testId="ai-stale"
            actions={<button type="button" className={BTN} data-testid="ai-reload" onClick={onReload}>{i18nT("common.reloadFromDisk", undefined, "Reload from disk")}</button>}
          >
            {i18nT("instructions.changedOnDisk", undefined, "This file changed on disk after you opened it. Saving would overwrite it.")}
          </SettingsNotice>
        </div>
      )}
      {errorText && <div role="alert" data-testid="ai-error" className="mb-2 text-[12px] text-[var(--severity-error-fg)]">{errorText}</div>}
      {confirm && (
        <div role="alertdialog" aria-label={`Delete ${name}`} data-testid="ai-confirm" className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-[var(--severity-error-border)] bg-[var(--bg-secondary)] px-3 py-2 text-[13px] text-[var(--text-primary)]">
          <span className="flex-1">{i18nT("instructions.deleteAsk", { name }, `Delete ${name}? pi stops reading it.`)}</span>
          <button type="button" className={BTN} onClick={() => setConfirm(false)}>{i18nT("common.cancel", undefined, "Cancel")}</button>
          <button type="button" data-testid="ai-confirm-delete" className={`${BTN} text-[var(--severity-error-fg)]`} onClick={() => { setConfirm(false); onDelete(); }}>{i18nT("common.delete", undefined, "Delete")}</button>
        </div>
      )}
      {readOnly && (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-secondary)]" data-testid="ai-readonly">
          <span className="flex-1">{i18nT("instructions.readOnlyGlobal", undefined, "Comes from Global, so it is read-only here.")}</span>
          <button type="button" className={BTN} data-testid="ai-edit-global" onClick={onEditInGlobal}>{i18nT("instructions.editInGlobal", undefined, "Edit in Global")}</button>
        </div>
      )}
      {loading ? LOADING : readError ? (
        <div className="p-4 text-sm text-[var(--text-tertiary)]">{readError}</div>
      ) : preview ? (
        <div data-testid="ai-preview" className="min-h-[360px] rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-4">
          <Suspense fallback={LOADING}><MarkdownContent content={value} /></Suspense>
        </div>
      ) : (
        <div className="h-[420px] min-h-[360px] overflow-hidden rounded-md border border-[var(--border-secondary)]" data-testid="ai-edit-area">
          <Suspense fallback={<div className="p-4 text-sm text-[var(--text-tertiary)]">{i18nT("editor.loadingEditor", undefined, "Loading editor…")}</div>}>
            <MarkdownEditor value={value} onChange={onChange} readOnly={readOnly} />
          </Suspense>
        </div>
      )}
      <div className="mt-1.5 flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
        <span data-testid="ai-lines">{lines} {i18nT("instructions.lines", undefined, "lines")}</span>
        {dirty && <span data-testid="ai-changed" className="text-[var(--severity-warning-fg)]">· {i18nT("instructions.changedNotSaved", undefined, "changed, not saved")}</span>}
        <HelpTip label={i18nT("instructions.savingHelpLabel", undefined, "Saving instructions")}>
          {i18nT("instructions.savingHelp", undefined, "Running sessions keep the old text. New sessions read the saved file.")}
        </HelpTip>
      </div>
    </div>
  );
}
