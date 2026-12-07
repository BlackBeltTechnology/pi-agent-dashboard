/**
 * Filesystem / working-directory access prompt in plain words: titled by project, one body sentence
 * naming the file(s) and the session folder, three choice cards (This project / Just this once /
 * Stop asking for a while), a Folder ladder, a "Trust this folder" switch that is off every time,
 * and a "Why am I seeing this?" disclosure. Choosing a card grants nothing: only Allow applies it;
 * Don't allow, Esc and close deny. Joined denials (same project root) list every subject.
 * See change: redesign-settings-ux-and-onboarding (task 13.4, spec access-grant-dialog / access-grant-yolo).
 */

import { SettingsNotice, SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { Dialog } from "@blackbelt-technology/pi-dashboard-client-utils/Dialog";
import type { GrantRequestMessage, GrantVerdict } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { mdiChevronDown, mdiChevronRight, mdiShieldAlertOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useId, useState } from "react";
import { activateYolo } from "../../lib/access-grants/access-prompts-api.js";
import { useYoloStatus, type YoloStatusStore, yoloStatus } from "../../lib/access-grants/yolo-status.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { fetchPiTrustMirrorConfig } from "../../lib/pi-trust-mirror/pi-trust-mirror-api.js";
import { OptionCard } from "../settings/kit/OptionCard.js";
import { Switch } from "../settings/kit/Switch.js";

type Choice = "project" | "once" | "stop";
const STOP_MINUTES = [15, 60] as const;
const CONTROL = "focus-ring min-h-[32px] rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-[13px] text-[var(--text-primary)]";
const CODE = "rounded bg-[var(--bg-tertiary)] px-2 py-1 font-mono text-[12px] break-all text-[var(--text-primary)]";

const baseName = (p: string) => p.replace(/\/+$/, "").split("/").pop() || p;
const rel = (p: string, root?: string) => (root && p.startsWith(`${root}/`) ? p.slice(root.length + 1) : p);
const endTime = (minutes: number) => new Date(Date.now() + minutes * 60_000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export interface FileGrantDialogProps {
  prompt: GrantRequestMessage;
  /** Other denials joined into this prompt (same plane, action and project root). */
  joined?: GrantRequestMessage[];
  /** The session's own folder, relative to the project when inside it. */
  sessionFolder?: string;
  yoloStore?: YoloStatusStore;
  /** Epoch ms, ticked by the host; drives the held countdown. */
  now?: number;
  /** Other prompts waiting behind this one. */
  queued?: number;
  onAnswer(verdict: GrantVerdict, subject: string, piTrust?: boolean): void;
}

function StopTrustNote({ roots }: { roots: boolean }) {
  return roots ? (
    <SettingsNotice tone="warning" testId="grant-pi-trust">{i18nT("ui.fileGrantDialog.theseFoldersAreTrustedIn", undefined, "These folders are trusted in pi until it ends. Extensions and servers found there will run.")}</SettingsNotice>
  ) : (
    <SettingsNotice tone="info" testId="grant-pi-trust">{i18nT("ui.fileGrantDialog.stopAskingDoesNotTrust", undefined, "Stop asking does not trust this folder in pi. Extensions and servers found there still ask.")}</SettingsNotice>
  );
}

export function FileGrantDialog({ prompt, joined = [], sessionFolder, yoloStore = yoloStatus, now = Date.now(), queued = 0, onAnswer }: FileGrantDialogProps) {
  const { subject, copy, groupRoot } = prompt;
  const held = copy.mode === "held";
  const all = [prompt, ...joined];
  const rungs = (copy.ladder ?? []).map((r) => r.subject);
  const ladder = rungs.length > 0 ? [...new Set([subject, ...rungs])] : [];
  const [rung, setRung] = useState(groupRoot && ladder.includes(groupRoot) ? groupRoot : subject);
  const [choice, setChoice] = useState<Choice>("project");
  const [minutes, setMinutes] = useState<number>(STOP_MINUTES[0]);
  const [trust, setTrust] = useState(false);
  const [why, setWhy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [yoloTrust, setYoloTrust] = useState(false);
  const yolo = useYoloStatus(yoloStore);
  const stopUnavailable = yolo !== null && !yolo.available;
  const whyId = useId();
  useEffect(() => {
    let live = true;
    void fetchPiTrustMirrorConfig().then((c) => { if (live) setYoloTrust(c.sources.yolo); });
    return () => { live = false; };
  }, []);

  const project = baseName(groupRoot ?? subject);
  const verb = prompt.action === "write" ? "change" : "read";
  const deny = () => onAnswer("deny", subject);
  const single = all.length === 1;

  const allow = async () => {
    if (busy) return;
    if (choice === "project") return onAnswer("allow-always", rung, trust ? true : undefined);
    if (choice === "once") return onAnswer("allow-once", subject, undefined);
    setBusy(true);
    setError(null);
    try {
      const res = await activateYolo({ durationMinutes: minutes, base: subject, root: rung });
      if (!res.ok) throw new Error(res.error ?? `HTTP ${res.status}`);
      onAnswer(held ? "allow-once" : "deny", subject, undefined);
    } catch (e) {
      setError(i18nT("yolo.failed", { error: String((e as Error)?.message ?? e) }, "YOLO request failed: {error}"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={deny} title={i18nT("grantPrompt.fileTitle", { project }, "Let pi work in {project}?")} icon={mdiShieldAlertOutline} size="md" testId="grant-dialog">
      {(held || queued > 0) && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {held && (
            <span data-testid="grant-dialog-waiting" className="rounded bg-[var(--severity-info-bg)] px-1.5 py-0.5 text-[var(--severity-info-fg)]">
              {i18nT("grantPrompt.waiting", { seconds: Math.max(0, Math.ceil((prompt.expiresAt - now) / 1000)) }, "Request waiting — {seconds}s left")}
            </span>
          )}
          {queued > 0 && <span data-testid="grant-dialog-queued" className="ml-auto text-[var(--text-tertiary)]">{i18nT("grantPrompt.queued", { count: queued }, "{count} more waiting")}</span>}
        </div>
      )}
      <p data-testid="grant-body" className="text-[13px] text-[var(--text-secondary)]">
        pi wants to {verb} {single ? <code className="font-mono text-[12px] text-[var(--text-primary)]">{rel(subject, groupRoot)}</code> : `these ${all.length} paths`}. {single ? "It is" : "They are"} outside the folder of this session{sessionFolder ? <>, <code className="font-mono text-[12px] text-[var(--text-primary)]">{sessionFolder}</code></> : null}.
      </p>
      {!single && <ul data-testid="grant-paths" className="flex flex-col gap-1">
        {all.map((p) => <li key={p.promptId}><code className={`${CODE} block`}>{rel(p.subject, groupRoot)}</code></li>)}
      </ul>}

      <div role="radiogroup" aria-label={i18nT("ui.fileGrantDialog.howLong", undefined, "How long")} className="flex flex-col gap-2">
        <OptionCard testId="grant-project" selected={choice === "project"} onSelect={() => setChoice("project")} title={i18nT("ui.fileGrantDialog.thisProject", undefined, "This project")}
          badge={<SettingsStatusPill tone="success">{i18nT("ui.fileGrantDialog.recommended", undefined, "Recommended")}</SettingsStatusPill>}
          summary={<><code className="font-mono" data-testid="grant-project-path">{rung}</code> and below. Saved in <code className="font-mono" data-testid="grant-store">{copy.store}</code>.</>}
          details={`pi can read and edit files in this folder and below. Other folders still ask. We remember this for the project.${prompt.action === "write" ? " Allowing also allows reading and saving text documents there." : ""}`} />
        {held && <OptionCard testId="grant-once" selected={choice === "once"} onSelect={() => setChoice("once")} title={i18nT("ui.fileGrantDialog.justThisOnce", undefined, "Just this once")}
          summary={single ? "Only this path, only now." : `Only the ${all.length} paths listed, only now.`} />}
        <OptionCard testId="grant-stop" selected={choice === "stop"} onSelect={() => !stopUnavailable && setChoice("stop")} title={i18nT("ui.fileGrantDialog.stopAskingForAWhile", undefined, "Stop asking for a while")}
          summary={stopUnavailable ? "Not available while the host check only reports." : "No file questions in this project until the timer ends."} />
      </div>

      {ladder.length > 1 && (
        <label className="flex flex-col gap-1 text-[12px] font-semibold text-[var(--text-secondary)]">
          Folder
          <select aria-label={i18nT("ui.fileGrantDialog.folder", undefined, "Folder")} className={`${CONTROL} w-full`} value={rung} onChange={(e) => setRung(e.target.value)}>
            {ladder.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <span className="font-normal">{i18nT("ui.fileGrantDialog.startNarrowEachStepUp", undefined, "Start narrow. Each step up covers everything below it.")}</span>
          {copy.ladder?.[copy.ladder.length - 1]?.boundary && <span data-testid="grant-boundary" className="font-normal">{copy.ladder[copy.ladder.length - 1].boundary}</span>}
        </label>
      )}
      {ladder.length > 0 && (
        <p data-testid="grant-selected" className="text-xs text-[var(--text-tertiary)]">
          Answer applies to: <span className="font-mono break-all text-[var(--text-primary)]">{choice === "once" ? subject : rung}</span>
        </p>
      )}

      <div data-testid="grant-trust" className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-[var(--text-primary)]">{i18nT("ui.fileGrantDialog.trustThisFolder", undefined, "Trust this folder")}</div>
          <p className="text-[12px] text-[var(--text-secondary)]">{i18nT("ui.fileGrantDialog.startsEveryExtensionAndMcp", undefined, "Starts every extension and MCP server found in this folder and below. This is wider than the access above.")}</p>
          <p className={`text-[12px] ${trust ? "text-[var(--severity-warning-fg)]" : "text-[var(--text-secondary)]"}`}>
            {trust ? "pi will run any extension or server in this folder. Turn this on only for code you wrote or reviewed." : "Off. pi asks before it starts anything it finds here."}
          </p>
        </div>
        <Switch checked={trust} onChange={setTrust} label="Trust this folder" />
      </div>

      {choice === "stop" && (
        <>
          <StopTrustNote roots={yoloTrust} />
          <div data-testid="grant-timer" className="flex flex-wrap items-center gap-3">
            <label htmlFor={`${whyId}-dur`} className="text-[13px] font-semibold text-[var(--text-primary)]">{i18nT("ui.fileGrantDialog.stopAskingFor", undefined, "Stop asking for")}</label>
            <select id={`${whyId}-dur`} aria-label={i18nT("ui.fileGrantDialog.duration", undefined, "Duration")} className={`${CONTROL} w-36`} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
              {STOP_MINUTES.map((m) => <option key={m} value={m}>{m === 60 ? "1 hour" : `${m} minutes`}</option>)}
            </select>
            <p className="w-full text-[12px] text-[var(--severity-warning-fg)]">Ends at {endTime(minutes)}. A countdown shows at the top of the session; Stop now ends it early.</p>
            <p className="w-full text-[12px] text-[var(--text-secondary)]">{i18nT("ui.fileGrantDialog.appliesToThisProjectOnly", undefined, "Applies to this project only. Sudo and other folders still ask.")}</p>
          </div>
        </>
      )}
      {error && <p role="alert" className="text-xs text-[var(--severity-error-fg)]">{error}</p>}

      <div>
        <button type="button" aria-expanded={why} aria-controls={`${whyId}-why`} onClick={() => setWhy(!why)} className="focus-ring inline-flex min-h-[32px] items-center gap-1 rounded text-[13px] font-semibold text-[var(--text-primary)]">
          <Icon path={why ? mdiChevronDown : mdiChevronRight} size={0.6} aria-hidden />Why am I seeing this?
        </button>
        {why && <p id={`${whyId}-why`} data-testid="grant-why-body" className="mt-1 text-[13px] text-[var(--text-secondary)]">pi only touches files you have let it use. Anything outside the session's own folder needs a yes. Choosing "This project" once means you won't be asked again for it.</p>}
      </div>

      <Dialog.Footer>
        <Dialog.Cancel onClick={deny} testId="grant-deny">{i18nT("ui.fileGrantDialog.donTAllow", undefined, "Don't allow")}</Dialog.Cancel>
        <Dialog.Action intent="neutral" onClick={() => void allow()} testId="grant-allow" disabled={busy}>Allow</Dialog.Action>
      </Dialog.Footer>
    </Dialog>
  );
}
