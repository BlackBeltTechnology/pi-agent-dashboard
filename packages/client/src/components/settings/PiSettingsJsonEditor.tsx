/**
 * Monaco editor for the whole global pi `settings.json`: only the text area. The toolbar, error list and defaults
 * panel live in `PiSettingsJsonPane` (testable without Monaco). Lazily loaded by `PiSettingsPage` (Monaco is heavy).
 * Draws a gutter marker + squiggle for `error` and honours `cursorRequest` (focus + cursor). Shares the dashboard
 * Monaco bootstrap + theme. See changes: edit-pi-agent-settings (design D8), redesign-settings-ux-and-onboarding (14.2).
 */
import Editor, { type Monaco } from "@monaco-editor/react";
import type { editor as MonacoEditor } from "monaco-editor";
import { useEffect, useRef, useState } from "react";
import { buildMonacoTheme } from "../../lib/theme/monaco-theme.js";
// Side-effect import: worker wiring + loader.config (shared with MarkdownEditor).
import "../editor-pane/monaco-setup.js";
import type { PiSettingsJsonEditorProps } from "./PiSettingsJsonPane.js";
import { useThemeContext } from "./ThemeProvider.js";

/** The shared Monaco theme with line numbers drawn in the secondary text colour (the muted one fails AA on the code background). */
function settingsTheme(themeName: string, resolved: Parameters<typeof buildMonacoTheme>[1]) {
  const { name, data } = buildMonacoTheme(themeName, resolved);
  const colors = { ...data.colors, "editorLineNumber.foreground": data.colors["editorLineNumber.activeForeground"] ?? "#b0b0b0" };
  return { name, data: { ...data, colors } };
}

export default function PiSettingsJsonEditor({ value, onChange, error, cursorRequest }: PiSettingsJsonEditorProps) {
  const { resolved, themeName } = useThemeContext();
  const monacoRef = useRef<Monaco | null>(null);
  const editorRef = useRef<MonacoEditor.IStandaloneCodeEditor | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (!monacoRef.current) return;
    const { name, data } = settingsTheme(themeName, resolved);
    monacoRef.current.editor.defineTheme(name, data);
    monacoRef.current.editor.setTheme(name);
  }, [themeName, resolved]);

  // Gutter marker + squiggle from the same parse error the list shows.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `mounted` re-runs this once the editor exists
  useEffect(() => {
    const monaco = monacoRef.current;
    const model = editorRef.current?.getModel();
    if (!monaco || !model) return;
    monaco.editor.setModelMarkers(model, "pi-settings", error
      ? [{ severity: monaco.MarkerSeverity.Error, message: error.message, startLineNumber: error.line, startColumn: error.col, endLineNumber: error.line, endColumn: error.col + 1 }]
      : []);
  }, [error, mounted]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `mounted` re-runs this once the editor exists
  useEffect(() => {
    const ed = editorRef.current;
    if (!cursorRequest || !ed) return;
    ed.focus();
    ed.setPosition({ lineNumber: cursorRequest.line, column: cursorRequest.col });
    ed.revealLineInCenter(cursorRequest.line);
  }, [cursorRequest, mounted]);

  return (
    // A click anywhere in the frame focuses the editor (keys never leak to the page).
    <div className="h-full" onClick={() => editorRef.current?.focus()}>
      <Editor
        height="100%"
        theme={`pi-monaco-${themeName}-${resolved}`}
        language="json"
        value={value}
        beforeMount={(m) => {
          const { name, data } = settingsTheme(themeName, resolved);
          m.editor.defineTheme(name, data);
        }}
        onMount={(ed, m) => {
          monacoRef.current = m;
          editorRef.current = ed;
          setMounted(true);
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
  );
}
