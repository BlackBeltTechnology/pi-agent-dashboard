/**
 * Folder access › Advanced (Settings only): "Check files outside the session folder"
 * (`agentPathGate.enabled`, config draft; read-only when `PI_DASHBOARD_AGENT_PATH_GATE` sets it),
 * "Ask before using files" (`accessGrants.promptEnabled`, a draft source written on Save; inert, never
 * hidden, while report mode or the kill switch blocks prompting) and the path check's answer window.
 * Turning the check off shows what it removes and changes nothing until Save.
 * See change: redesign-settings-ux-and-onboarding (task 13.4, spec access-settings-tab, mock 2026-12-01-settings-folder-access).
 */
import { SettingsStatusPill, useSettingsDraftSource } from "@blackbelt-technology/dashboard-plugin-runtime";
import { useCallback, useRef, useState } from "react";
import { setPromptEnabled } from "../../../lib/access-grants/access-prompts-api.js";
import type { AccessPromptsView } from "../../../lib/access-grants/access-prompts-types.js";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { Advanced, CONTROL, Row } from "../kit/index.js";
import { Switch } from "../kit/Switch.js";
import { useConfigPage } from "./page-context.js";

export function FolderAccessAdvanced({ view, onChanged }: { view: AccessPromptsView | null; onChanged: () => void }) {
  const { config, update } = useConfigPage();
  const gate = config.agentPathGate ?? { enabled: true, timeoutSeconds: 120 };
  const env = config.agentPathGateEnvOverride ?? null;
  const gateOn = env ? env === "on" : gate.enabled;

  const blockers = view?.prompting.blockers ?? [];
  const blocked = blockers.includes("report-mode") || blockers.includes("kill-switch");
  const saved = view ? view.prompting.enabled && !blockers.includes("kill-switch") : true;
  const [draft, setDraft] = useState<boolean | null>(null);
  const prompting = draft ?? saved;
  const isDirty = draft !== null && draft !== saved;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const commit = useCallback(async () => {
    if (draftRef.current === null) return;
    const res = await setPromptEnabled(draftRef.current);
    if (!res.ok) throw new Error(res.error ?? "prompting");
    setDraft(null);
    onChanged();
  }, [onChanged]);
  const reset = useCallback(() => setDraft(null), []);
  useSettingsDraftSource({ id: "folder-access-prompting", page: "folder-access", isDirty, commit, reset });

  return (
    <Advanced count={3}>
      <Row label="Check files outside the session folder" testId="path-gate" keyName="agentPathGate.enabled" def="On"
        status={env ? <SettingsStatusPill tone="info">{i18nT("settings.folderAccessAdvanced.setByEnvironment", undefined, "Set by environment")}</SettingsStatusPill> : undefined}
        help={env ? `The environment sets this (PI_DASHBOARD_AGENT_PATH_GATE=${env}), so it cannot be changed here.` : "When pi reads or writes outside the folder of its session, it asks first. Turning this off removes that check."}
        note={env || !gate.enabled ? "pi can read and change files anywhere you can." : undefined} noteTone="warning">
        <Switch label="Check files outside the session folder" checked={gateOn} disabled={env !== null} onChange={(v) => update((c) => { c.agentPathGate = { ...gate, enabled: v }; })} />
      </Row>
      <Row label="Ask before using files" testId="prompt-enabled" keyName="accessGrants.promptEnabled" def="On"
        help="pi shows an access prompt when it needs a folder you have not allowed. Off: it refuses without asking."
        note={blocked ? (blockers.includes("kill-switch") ? "Prompting is switched off by the server." : "Not available while the host check only reports.") : undefined} noteTone="warning">
        <Switch label="Ask before using files" checked={prompting} disabled={blocked} onChange={setDraft} />
      </Row>
      <Row label="Answer within (seconds)" testId="path-gate-timeout" keyName="agentPathGate.timeoutSeconds" def="120" help="No answer in time denies the access (the agent is told why).">
        <input aria-label={i18nT("settings.folderAccessAdvanced.answerWithinSeconds", undefined, "Answer within (seconds)")} inputMode="numeric" className={`${CONTROL} w-24`} data-testid="agent-path-gate-timeout" value={String(gate.timeoutSeconds)}
          onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n > 0) update((c) => { c.agentPathGate = { ...gate, timeoutSeconds: Math.round(n) }; }); }} />
      </Row>
    </Advanced>
  );
}
