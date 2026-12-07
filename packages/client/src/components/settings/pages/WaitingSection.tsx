/**
 * Folder access › Waiting for you: pending session access requests (Allow / Deny) and pending
 * provisioning requests ("<project> wants N folders" → Review → one row per line, nothing preselected).
 * A line is decided one by one: Allow / Skip this folder; the request settles once every folder has an
 * answer (the server settles a whole request). ⋮ Deny all = "Dismiss all pending". Without a prompt
 * capability the provisioning rows are read-only and say why. Nothing is allowed until the operator says so.
 * See change: redesign-settings-ux-and-onboarding (task 13.4, spec access-settings-tab, mock 2026-12-01-settings-folder-access).
 */

import { SettingsActionError } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { ProvisionResponseMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { mdiClockOutline, mdiFolderLockOpen, mdiFolderOutline } from "@mdi/js";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  answerPendingPrompt,
  dismissAllProvisionRequests,
  fetchProvisionRequests,
  type ProvisionRequestView,
  settleProvisionRequest,
} from "../../../lib/access-grants/access-prompts-api.js";
import type { AccessPromptsView, PendingPromptView } from "../../../lib/access-grants/access-prompts-types.js";
import { useHasGrantChannel } from "../../../lib/access-grants/grant-channel.js";
import { provisionPromptStore } from "../../../lib/access-grants/provision-prompt-store.js";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { BTN, ItemRow, Section } from "../kit/index.js";
import { Switch } from "../kit/Switch.js";
import { leafName, shortPath } from "./FolderAccessData.js";
import { ago } from "./FolderAccessLists.js";

const POLL_MS = 10_000;

type Decision = { verdict: "approve" | "reject"; piTrust?: boolean };
type Decisions = Record<string, Record<string, Decision>>;

const pendingTitle = (p: PendingPromptView) =>
  p.plane === "filesystem" ? `Read ${shortPath(p.subject)}` : p.plane === "cwd" ? `Work in ${shortPath(p.subject)}` : p.subject;

export function WaitingSection({ view, onChanged }: { view: AccessPromptsView | null; onChanged: () => void }) {
  const version = useSyncExternalStore(provisionPromptStore.subscribe, provisionPromptStore.getVersion);
  const hasChannel = useHasGrantChannel();
  const [requests, setRequests] = useState<ProvisionRequestView[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [decisions, setDecisions] = useState<Decisions>({});
  const [trust, setTrust] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetchProvisionRequests();
      if (res.ok && res.data) setRequests(res.data.requests.filter((r) => r.status === "pending"));
      else if (res.status === 404) setRequests([]);
    } catch { /* keep the last list */ }
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the refetch trigger
  useEffect(() => { void load(); }, [load, version]);
  useEffect(() => {
    const id = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  const run = async (action: () => Promise<{ ok: boolean; status: number; error?: string }>) => {
    setBusy(true);
    setError(null);
    try {
      const res = await action();
      if (!res.ok) setError(res.error ?? `HTTP ${res.status}`);
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
      await load();
      onChanged();
    }
  };

  const answer = (p: PendingPromptView, verdict: "allow-once" | "allow-always" | "deny") =>
    void run(() => answerPendingPrompt(p.promptId, { plane: p.plane, subject: p.subject, verdict }));

  const decide = (r: ProvisionRequestView, lineId: string, d: Decision) => {
    const grantable = r.lines.filter((l) => l.classification === "grantable");
    const next = { ...(decisions[r.requestId] ?? {}), [lineId]: d };
    setDecisions({ ...decisions, [r.requestId]: next });
    if (!grantable.every((l) => next[l.lineId])) return;
    const lines: ProvisionResponseMessage["lines"] = grantable.map((l) => {
      const x = next[l.lineId] as Decision;
      return { lineId: l.lineId, verdict: x.verdict, ...(x.verdict === "approve" && l.projectRoot ? { piTrust: x.piTrust === true } : {}) };
    });
    void run(async () => {
      const res = await settleProvisionRequest(r.requestId, lines);
      if (res.ok) provisionPromptStore.claim(r.requestId);
      return res;
    });
  };

  const pending = view?.pending ?? [];
  const count = pending.length + requests.length;
  return (
    <Section title={`Waiting for you · ${count}`} testId="requests"
      help="A project can list the folders it needs in its .pi/access.json, and a session can ask for a file. Nothing is allowed until you say so.">
      {count === 0 && <div className="text-[13px] text-[var(--text-secondary)]" data-testid="requests-empty">{i18nT("settings.waitingSection.nothingIsWaiting", undefined, "Nothing is waiting.")}</div>}
      {pending.map((p) => (
        <ItemRow key={p.promptId} testId={`access-request-${p.promptId}`} icon={mdiClockOutline} title={pendingTitle(p)} meta={`pi is asking in a session · ${ago(p.recordedAt)}`}
          action={<button type="button" className={BTN} data-testid={`access-allow-${p.promptId}`} disabled={busy} onClick={() => answer(p, p.copy.mode === "held" ? "allow-once" : "allow-always")}>Allow</button>}
          menu={[{ label: "Deny", danger: true, onSelect: () => answer(p, "deny") }]} />
      ))}
      {requests.map((r) => {
        const lines = r.lines.filter((l) => l.classification === "grantable");
        const decided = decisions[r.requestId] ?? {};
        const isOpen = open === r.requestId;
        return (
          <div key={r.requestId} data-testid="request-row" data-request-id={r.requestId}>
            <ItemRow icon={mdiFolderLockOpen} title={`${leafName(r.projectRoot)} wants ${lines.length} ${lines.length === 1 ? "folder" : "folders"}`}
              meta={`From its .pi/access.json · ${ago(r.createdAt)}`}
              action={<button type="button" className={BTN} data-testid="request-review" onClick={() => setOpen(isOpen ? null : r.requestId)}>{isOpen ? "Hide" : "Review"}</button>}
              menu={hasChannel ? [{ label: "Deny all", danger: true, onSelect: () => void run(dismissAllProvisionRequests) }] : undefined} />
            {isOpen && lines.filter((l) => !decided[l.lineId]).map((l) => (
              <div key={l.lineId} className="pl-4" data-testid={`request-line-${l.lineId}`}>
                <ItemRow icon={mdiFolderOutline} title={<code className="font-mono text-[12px]">{shortPath(l.path)}</code>} meta={l.why}
                  action={hasChannel ? (
                    <>
                      {l.projectRoot && (
                        <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
                          Trust this folder
                          <Switch label="Trust this folder" checked={trust[l.lineId] === true} onChange={(v) => setTrust({ ...trust, [l.lineId]: v })} />
                        </span>
                      )}
                      <button type="button" className={BTN} data-testid={`request-allow-${l.lineId}`} disabled={busy}
                        onClick={() => decide(r, l.lineId, { verdict: "approve", piTrust: trust[l.lineId] === true })}>Allow</button>
                    </>
                  ) : undefined}
                  menu={hasChannel ? [{ label: "Skip this folder", onSelect: () => decide(r, l.lineId, { verdict: "reject" }) }] : undefined} />
              </div>
            ))}
            {isOpen && Object.keys(decided).length > 0 && (
              <div className="pl-4 text-[12px] text-[var(--text-secondary)]" data-testid="request-decided">
                Answered: {Object.values(decided).filter((d) => d.verdict === "approve").length} allowed, {Object.values(decided).filter((d) => d.verdict === "reject").length} skipped. Saved once every folder has an answer.
              </div>
            )}
          </div>
        );
      })}
      {requests.length > 0 && !hasChannel && (
        <div role="status" data-testid="requests-readonly" className="text-[12px] text-[var(--severity-warning-fg)]">
          Read-only: this browser can't answer these requests. Open the dashboard in the browser that holds the prompt capability to answer.
        </div>
      )}
      {error && <SettingsActionError id="requests-error" testId="requests-error">{`Request failed: ${error}`}</SettingsActionError>}
    </Section>
  );
}
