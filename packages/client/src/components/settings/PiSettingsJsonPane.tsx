/**
 * pi › JSON tab body: toolbar (Format · Validate · Show defaults · Copy path), the editor frame (fills the content
 * height, min 480 px; a click anywhere focuses it), the error list with jump, and the read-only built-in values.
 * The editor itself is injected (`Editor`): Monaco in the app, a textarea in tests. The pane owns everything
 * testable; the editor only draws the text, the gutter marker for `error`, and honours `cursorRequest`.
 * See change: redesign-settings-ux-and-onboarding (task 14.2, pi-agent-settings-editor).
 */
import { type ComponentType, Suspense, useMemo, useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { copyText } from "../../lib/util/clipboard.js";
import { BTN } from "./kit/index.js";
import { builtinDefaultLines, formatJson, type JsonErrorInfo, parseJsonError } from "./pi-settings-json.js";

export interface PiSettingsJsonEditorProps {
  value: string;
  onChange: (value: string) => void;
  /** The syntax error to mark in the gutter (null when the text parses). */
  error?: JsonErrorInfo | null;
  /** Focus the editor and put the cursor here; a new `nonce` repeats the jump. */
  cursorRequest?: { line: number; col: number; nonce: number } | null;
}

export function PiSettingsJsonPane({ Editor, value, onChange, settingsPath }: {
  Editor: ComponentType<PiSettingsJsonEditorProps>;
  value: string;
  onChange: (v: string) => void;
  /** Where the file lives, as shown (`~/.pi/agent/settings.json`). */
  settingsPath: string;
}) {
  const err = useMemo(() => parseJsonError(value), [value]);
  const [note, setNote] = useState<string | null>(null);
  const [showDefaults, setShowDefaults] = useState(false);
  const [jump, setJump] = useState<{ line: number; col: number; nonce: number } | null>(null);
  const defaults = useMemo(() => (showDefaults ? builtinDefaultLines(value) : []), [showDefaults, value]);

  return (
    <div data-testid="pi-settings-json-editor">
      <div role="toolbar" aria-label={i18nT("piSettings.jsonToolbar", undefined, "JSON editor")} className="mb-2 flex flex-wrap items-center gap-2">
        <button type="button" className={`${BTN} disabled:opacity-50`} data-testid="pi-json-format" disabled={!!err} onClick={() => { const f = formatJson(value); if (f !== null) { onChange(f); setNote(i18nT("piSettings.jsonFormatted", undefined, "Formatted")); } }}>
          {i18nT("piSettings.jsonFormat", undefined, "Format")}
        </button>
        <button type="button" className={BTN} data-testid="pi-json-validate" onClick={() => setNote(err ? i18nT("piSettings.jsonOneError", { line: err.line, col: err.col }, `1 error: line ${err.line}, column ${err.col}`) : i18nT("piSettings.jsonValid", undefined, "Valid JSON"))}>
          {i18nT("piSettings.jsonValidate", undefined, "Validate")}
        </button>
        <label className="flex items-center gap-1.5 text-[12px] text-[var(--text-primary)]">
          <input type="checkbox" data-testid="pi-json-show-defaults" checked={showDefaults} onChange={(e) => setShowDefaults(e.target.checked)} />
          {i18nT("piSettings.jsonShowDefaults", undefined, "Show defaults")}
        </label>
        <span className="flex-1" />
        <span role="status" data-testid="pi-json-status" className="text-[12px] text-[var(--text-secondary)]">{note}</span>
        <button type="button" className={BTN} data-testid="pi-json-copy-path" onClick={() => { void copyText(settingsPath); setNote(i18nT("piSettings.jsonCopied", { path: settingsPath }, `Copied ${settingsPath}`)); }}>
          {i18nT("piSettings.jsonCopyPath", undefined, "Copy path")}
        </button>
      </div>
      <div
        data-testid="pi-json-frame"
        style={{ height: "max(480px, calc(100dvh - 360px))", minHeight: 480 }}
        className={`overflow-hidden rounded-md border ${err ? "border-[var(--severity-error-border)]" : "border-[var(--border-secondary)]"}`}
      >
        <Suspense fallback={<div className="p-4 text-xs text-[var(--text-tertiary)]">{i18nT("piSettings.loadingEditor", undefined, "Loading editor…")}</div>}>
          <Editor value={value} onChange={onChange} error={err} cursorRequest={jump} />
        </Suspense>
      </div>
      <div data-testid="pi-json-errors" aria-live="polite" className="mt-2">
        {err ? (
          <button type="button" data-testid="pi-json-error-item" onClick={() => setJump((j) => ({ line: err.line, col: err.col, nonce: (j?.nonce ?? 0) + 1 }))} className="focus-ring flex min-h-[36px] w-full items-center gap-2 rounded-md border border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] px-3 text-left text-[12px] text-[var(--severity-error-fg)]">
            <code className="font-mono font-semibold">{err.line}:{err.col}</code>
            <span className="flex-1">{err.message}</span>
            <span className="underline">{i18nT("piSettings.jsonGoToLine", undefined, "Go to line")}</span>
          </button>
        ) : (
          <p className="text-[12px] text-[var(--text-secondary)]">{i18nT("piSettings.jsonValidNote", undefined, "Valid JSON. Home folders show as ~/ and are saved as full paths.")}</p>
        )}
      </div>
      {showDefaults && (
        <div data-testid="pi-json-defaults" className="mt-2 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-2">
          <div className="mb-1 text-[12px] font-semibold text-[var(--text-primary)]">{i18nT("piSettings.jsonBuiltIn", undefined, "pi's built-in values (read-only, not saved)")}</div>
          <pre className="max-h-48 overflow-auto font-mono text-[12px] text-[var(--text-secondary)]">{defaults.join("\n")}</pre>
        </div>
      )}
    </div>
  );
}
