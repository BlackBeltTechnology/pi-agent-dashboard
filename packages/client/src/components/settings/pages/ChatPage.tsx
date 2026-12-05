// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { DisplayPrefsSection } from "../DisplayPrefsSection.js";
import { parseEditorLimitMb } from "../settings-config.js";
import { useConfigPage } from "./page-context.js";
import { Section } from "./page-parts.js";

export function ChatPage() {
  const { config, editorLimitInvalid, editorLimitText, setEditorLimitText, update } = useConfigPage();
  return (
    <>
      <Section title="Files">
                  {/* Rich-viewer too-large gate for the editor pane (live, no
                      restart). Bespoke bounded control — the shared NumberField
                      has no bounds; follows the spawn-register timeout precedent.
                      See change: gate-changed-on-disk-by-content. */}
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-sm text-[var(--text-secondary)]" htmlFor="editor-large-file-limit">
                        {i18nT("settings.editorLargeFileLimit", undefined, "Editor large-file limit")}
                        <span className="ml-1.5 px-1 py-0.5 rounded text-[10px] align-middle bg-[var(--bg-tertiary)] text-[var(--text-tertiary)]">MB</span>
                      </label>
                      <input
                        id="editor-large-file-limit"
                        data-testid="editor-large-file-limit-input"
                        type="text"
                        inputMode="numeric"
                        className={`w-28 bg-[var(--bg-secondary)] border rounded px-2 py-1 text-sm text-[var(--text-primary)] text-right ${
                          editorLimitInvalid ? "border-red-500 text-red-400" : "border-[var(--border-secondary)]"
                        }`}
                        value={editorLimitText ?? String(config.editor?.largeFileLimitMb ?? 10)}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setEditorLimitText(raw);
                          const v = parseEditorLimitMb(raw);
                          if (v !== null) update((c) => { c.editor = { ...c.editor, largeFileLimitMb: v }; });
                        }}
                      />
                    </div>
                    {editorLimitInvalid && (
                      <p data-testid="editor-large-file-limit-error" className="mt-1 text-xs text-red-400">
                        {i18nT("settings.editorLargeFileLimitInvalid", undefined, "Must be a whole number between 1 and 256.")}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-[var(--text-tertiary)]">
                      {i18nT("settings.editorLargeFileLimitHint", undefined, "Files above this size open as a download-only notice instead of a rich preview (Markdown, spreadsheets, PDF, images). Larger values let big files render but can freeze the tab while they do. Text files in the code editor are never limited. Default 10, range 1–256. Applies without a restart.")}
                    </p>
                  </div>
      </Section>
                <DisplayPrefsSection />
    </>
  );
}
