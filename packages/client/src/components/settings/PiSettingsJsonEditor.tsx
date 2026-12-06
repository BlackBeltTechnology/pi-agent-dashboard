/**
 * Monaco JSON editor for the whole global pi `settings.json`. Lazily loaded by
 * `PiSettingsPage` (Monaco is heavy), and replaceable in tests via the
 * page's `JsonEditor` prop. Shares the dashboard Monaco bootstrap + theme.
 * See change: edit-pi-agent-settings (design D8).
 */
import Editor, { type Monaco } from "@monaco-editor/react";
import type { editor as MonacoEditor } from "monaco-editor";
import { useEffect, useMemo, useRef, useState } from "react";
import { buildMonacoTheme } from "../../lib/theme/monaco-theme.js";
// Side-effect import: worker wiring + loader.config (shared with MarkdownEditor).
import "../editor-pane/monaco-setup.js";
import { BTN } from "./kit/index.js";
import { formatJson, parseJsonError } from "./pi-settings-json.js";
import { useThemeContext } from "./ThemeProvider.js";

export interface PiSettingsJsonEditorProps {
  value: string;
  onChange: (value: string) => void;
}

export default function PiSettingsJsonEditor({ value, onChange }: PiSettingsJsonEditorProps) {
  const { resolved, themeName } = useThemeContext();
  const monacoRef = useRef<Monaco | null>(null);
  const editorRef = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [showDefaults, setShowDefaults] = useState(false);
  const err = useMemo(() => parseJsonError(value), [value]);

  useEffect(() => {
    if (!monacoRef.current) return;
    const { name, data } = buildMonacoTheme(themeName, resolved);
    monacoRef.current.editor.defineTheme(name, data);
    monacoRef.current.editor.setTheme(name);
  }, [themeName, resolved]);

  // Gutter marker + squiggle from the same parse error the list shows.
  useEffect(() => {
    const monaco = monacoRef.current;
    const model = editorRef.current?.getModel();
    if (!monaco || !model) return;
    monaco.editor.setModelMarkers(model, "pi-settings", err
      ? [{ severity: monaco.MarkerSeverity.Error, message: err.message, startLineNumber: err.line, startColumn: err.col, endLineNumber: err.line, endColumn: err.col + 1 }]
      : []);
  }, [err]);

  const jump = () => {
    if (!err || !editorRef.current) return;
    editorRef.current.focus();
    editorRef.current.setPosition({ lineNumber: err.line, column: err.col });
    editorRef.current.revealLineInCenter(err.line);
  };

  return (
    <div data-testid="pi-settings-json-editor">
      <div role="toolbar" aria-label="JSON editor" className="mb-2 flex flex-wrap items-center gap-2">
        <button type="button" className={BTN} data-testid="pi-json-format" disabled={!!err} onClick={() => { const f = formatJson(value); if (f !== null) { onChange(f); setNote("Formatted"); } }}>Format</button>
        <button type="button" className={BTN} data-testid="pi-json-validate" onClick={() => setNote(err ? `1 error: line ${err.line}, column ${err.col}` : "Valid JSON")}>Validate</button>
        <label className="flex items-center gap-1.5 text-[12px] text-[var(--text-primary)]">
          <input type="checkbox" checked={showDefaults} onChange={(e) => setShowDefaults(e.target.checked)} />Show defaults
        </label>
        <span className="flex-1" />
        <span role="status" data-testid="pi-json-status" className="text-[12px] text-[var(--text-secondary)]">{note}</span>
        <button type="button" className={BTN} data-testid="pi-json-copy-path" onClick={() => { void navigator.clipboard?.writeText("~/.pi/agent/settings.json"); setNote("Copied ~/.pi/agent/settings.json"); }}>Copy path</button>
      </div>
      {/* Fills the content height (min 480 px); a click anywhere in the frame focuses the editor. */}
      <div
        data-testid="pi-json-frame"
        onClick={() => editorRef.current?.focus()}
        style={{ height: "max(480px, calc(100dvh - 360px))", minHeight: 480 }}
        className={`overflow-hidden rounded-md border ${err ? "border-[var(--severity-error-border)]" : "border-[var(--border-secondary)]"}`}
      >
        <Editor
          height="100%"
          theme={`pi-monaco-${themeName}-${resolved}`}
          language="json"
          value={value}
          beforeMount={(m) => {
            const { name, data } = buildMonacoTheme(themeName, resolved);
            m.editor.defineTheme(name, data);
          }}
          onMount={(ed, m) => {
            monacoRef.current = m;
            editorRef.current = ed;
          }}
          onChange={(v) => onChange(v ?? "")}
          loading={<div className="p-4 text-sm text-[var(--text-tertiary)]">Loading editor…</div>}
          options={{
            minimap: { enabled: false },
            wordWrap: "on",
            scrollBeyondLastLine: false,
            fontSize: 13,
            automaticLayout: true,
            tabSize: 2,
            glyphMargin: true,
          }}
        />
      </div>
      <div data-testid="pi-json-errors" aria-live="polite" className="mt-2">
        {err ? (
          <button type="button" onClick={jump} className="focus-ring flex min-h-[36px] w-full items-center gap-2 rounded-md border border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] px-3 text-left text-[12px] text-[var(--severity-error-fg)]">
            <code className="font-mono font-semibold">{err.line}:{err.col}</code>
            <span className="flex-1">{err.message}</span>
            <span className="underline">Go to line</span>
          </button>
        ) : (
          <p className="text-[12px] text-[var(--text-secondary)]">Valid JSON.</p>
        )}
      </div>
      {showDefaults && (
        <div data-testid="pi-json-defaults" className="mt-2 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-2">
          <div className="mb-1 text-[12px] font-semibold text-[var(--text-primary)]">pi's built-in values (read-only, not saved)</div>
          <pre className="font-mono text-[12px] text-[var(--text-secondary)]">{'"quietStartup": false\n"showCacheMissNotices": false\n"hideThinkingBlock": false'}</pre>
        </div>
      )}
    </div>
  );
}
