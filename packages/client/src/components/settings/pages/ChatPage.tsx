/**
 * Settings › Workspace › Chat: display toggles regrouped (DisplayPrefsSection) + the Files section
 * (editor large-file limit, a plain config-draft field with inline validation).
 * See change: redesign-settings-ux-and-onboarding (task 12.1, mock 2026-12-01-settings-chat);
 * gate-changed-on-disk-by-content (limit semantics).
 */
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { DisplayPrefsSection } from "../DisplayPrefsSection.js";
import { NumberInput, Row, Section } from "../kit/index.js";
import { parseEditorLimitMb } from "../settings-config.js";
import { useConfigPage } from "./page-context.js";

export function ChatPage() {
  const { config, editorLimitInvalid, editorLimitText, setEditorLimitText, update } = useConfigPage();
  const files = (
    <Section title={i18nT("settings.chatFiles", undefined, "Files")}>
      <Row
        label={i18nT("settings.editorLargeFileLimit", undefined, "Large-file limit")}
        testId="chat-large-file"
        keyName="editor.largeFileLimitMb"
        def="10 MB"
        help={i18nT("settings.editorLargeFileLimitHint", undefined, "Above this size a file opens as a download notice instead of a preview (Markdown, spreadsheets, PDF, images). Code files are never limited. 1-256. No restart.")}
        note={editorLimitInvalid ? <span data-testid="editor-large-file-limit-error">{i18nT("settings.editorLargeFileLimitInvalid", undefined, "Enter a whole number from 1 to 256.")}</span> : undefined}
        noteTone="error"
      >
        <NumberInput
          testId="editor-large-file-limit-input"
          label={i18nT("settings.editorLargeFileLimit", undefined, "Large-file limit")}
          unit="MB"
          invalid={editorLimitInvalid}
          value={editorLimitText ?? String(config.editor?.largeFileLimitMb ?? 10)}
          onChange={(raw) => {
            setEditorLimitText(raw);
            const v = parseEditorLimitMb(raw);
            if (v !== null) update((c) => { c.editor = { ...c.editor, largeFileLimitMb: v }; });
          }}
        />
      </Row>
    </Section>
  );
  return <DisplayPrefsSection files={files} />;
}
