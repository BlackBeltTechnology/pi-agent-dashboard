/**
 * Folder access lists: "Folders pi can use", "Recent questions" and "Other grants". Review-and-revoke
 * only: nothing here creates or widens a grant. Remove / Change to read only / Forget act at once;
 * Remove and Other grants' Remove confirm first and change nothing on Cancel; a failed action is
 * shown under its row.
 * See change: redesign-settings-ux-and-onboarding (task 13.4, spec access-settings-tab, mock 2026-12-01-settings-folder-access).
 */
import { SettingsActionError } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiCheckCircleOutline, mdiClockOutline, mdiFolderOutline, mdiShieldCheckOutline } from "@mdi/js";
import { type ReactNode, useState } from "react";
import { revokeAccessEntry } from "../../../lib/access-grants/access-grants-api.js";
import type { AccessEntry } from "../../../lib/access-grants/access-grants-types.js";
import { clearRefusal } from "../../../lib/access-grants/access-prompts-api.js";
import type { AccessPromptsView, VerdictView } from "../../../lib/access-grants/access-prompts-types.js";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { ConfirmDialog, ItemRow, type MenuAction, Section } from "../kit/index.js";
import { leafName, pathCovers, shortPath } from "./FolderAccessData.js";

const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" }) : "");

/** "9 min ago" / "2 h ago" / "Yesterday" / date. */
export function ago(at: number, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - at) / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.round(min / 60)} h ago`;
  if (min < 48 * 60) return "Yesterday";
  return new Date(at).toLocaleDateString([], { month: "short", day: "numeric" });
}

interface Failure { id: string; message: string }
const failText = (verb: string, e: unknown) => `${verb} failed: ${String((e as Error)?.message ?? e)}`;

/** Run one revoke batch; resolves to an error message or null. */
async function revokeAll(entries: AccessEntry[]): Promise<string | null> {
  for (const e of entries) {
    const res = await revokeAccessEntry(e);
    if (!res.ok) return res.error ?? `HTTP ${res.status}`;
  }
  return null;
}

interface FolderGrant { subject: string; read?: AccessEntry; write?: AccessEntry; all: AccessEntry[] }

function groupFolders(entries: AccessEntry[]): FolderGrant[] {
  const by = new Map<string, FolderGrant>();
  for (const e of entries) {
    if (e.store !== "pathGrants") continue;
    const g = by.get(e.subject) ?? { subject: e.subject, all: [] };
    g.all.push(e);
    if (e.mode === "write") g.write = e;
    else g.read = e;
    by.set(e.subject, g);
  }
  return [...by.values()];
}

function grantMeta(g: FolderGrant): string {
  const first = g.write ?? g.read;
  const parts = [g.write ? "Read & edit" : "Read only"];
  if (first?.scope === "session") parts.push("ends with the session");
  else if (first?.grantedAt) parts.push(`added ${day(first.grantedAt)}`);
  if (first?.via === "provision" && first.origin) parts.push(`provisioned for ${first.origin}`);
  return parts.join(" · ");
}

export function FolderGrantsSection({ entries, folderCwd, onChanged }: { entries: AccessEntry[] | null; folderCwd?: string; onChanged: () => void }) {
  const [confirm, setConfirm] = useState<FolderGrant | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const all = groupFolders(entries ?? []);
  const shown = folderCwd ? all.filter((g) => pathCovers(g.subject, folderCwd)) : all;
  const run = async (id: string, batch: AccessEntry[]) => {
    setFailure(null);
    try {
      const msg = await revokeAll(batch);
      if (msg) setFailure({ id, message: failText("Remove", msg) });
    } catch (e) {
      setFailure({ id, message: failText("Remove", e) });
    }
    onChanged();
  };
  return (
    <Section title={`Folders pi can use · ${shown.length}`} testId="grants" help="pi can read and edit these folders and everything below them without asking.">
      {shown.length === 0 && <div className="text-[13px] text-[var(--text-secondary)]" data-testid="grants-empty">{i18nT("settings.folderAccessLists.noFolderYetPiAsks", undefined, "No folder yet. pi asks the first time it needs one.")}</div>}
      {shown.map((g) => {
        const menu: MenuAction[] = [];
        if (g.write && g.read) menu.push({ label: "Change to read only", onSelect: () => void run(g.subject, [g.write as AccessEntry]) });
        menu.push({ label: "Remove", danger: true, onSelect: () => setConfirm(g) });
        return (
          <div key={g.subject}>
            <ItemRow testId={`grant-${leafName(g.subject)}`} icon={mdiFolderOutline} title={leafName(g.subject)} help={<code className="font-mono break-all">{shortPath(g.subject)}</code>} meta={grantMeta(g)} menu={menu} />
            {failure?.id === g.subject && <SettingsActionError id={`grant-err-${leafName(g.subject)}`} testId="grant-error">{failure.message}</SettingsActionError>}
          </div>
        );
      })}
      {confirm && (
        <ConfirmDialog title={`Remove access to ${leafName(confirm.subject)}?`} body="pi will ask again the next time it needs files there." confirmLabel="Remove"
          onCancel={() => setConfirm(null)} onConfirm={() => { const g = confirm; setConfirm(null); void run(g.subject, g.all); }} />
      )}
    </Section>
  );
}

interface AskRow { key: string; what: string; answer: "Allowed" | "Denied"; how: string; at: number; subject: string; plane: string; refusal: boolean }

const VERB: Record<string, string> = { filesystem: "Read", cwd: "Work in", network: "Reach", cors: "Allow website", "preview-egress": "Preview may load", "agent-path": "Use file" };
const HOW: Record<VerdictView["outcome"], string> = {
  "allow-once": "Just this once", "allow-always": "Remembered", deny: "Asked in a session", expired: "No answer in time", aborted: "Cancelled", failed: "Could not be saved",
  "auto-allowed": "Stop asking", "refused-by-prior-refusal": "Remembered refusal",
};
const askWhat = (plane: string, subject: string) => (plane === "filesystem" || plane === "cwd" || plane === "agent-path" ? `${VERB[plane] ?? "Use"} ${shortPath(subject)}` : `${VERB[plane] ?? "Allow"} ${subject}`);

function buildAsks(view: AccessPromptsView): AskRow[] {
  const rows: AskRow[] = view.verdicts.map((v) => ({
    key: `v:${v.answeredBy}:${v.at}:${v.plane}:${v.subject}`, what: askWhat(v.plane, v.subject),
    answer: v.outcome === "allow-once" || v.outcome === "allow-always" || v.outcome === "auto-allowed" ? "Allowed" : "Denied",
    how: HOW[v.outcome], at: v.at, subject: v.subject, plane: v.plane, refusal: false,
  }));
  // A remembered refusal with no verdict row of its own still shows (Stop asking never overrides it).
  for (const r of view.refusals) {
    rows.push({ key: `r:${r.plane}:${r.subject}`, what: askWhat(r.plane, r.subject), answer: "Denied", how: "Remembered refusal", at: r.refusedAt, subject: r.subject, plane: r.plane, refusal: true });
  }
  return rows.sort((a, b) => b.at - a.at);
}

export function RecentQuestionsSection({ view, folderCwd, onChanged }: { view: AccessPromptsView | null; folderCwd?: string; onChanged: () => void }) {
  const [forgotten, setForgotten] = useState<string[]>([]);
  const [failure, setFailure] = useState<Failure | null>(null);
  let rows = view ? buildAsks(view).filter((r) => !forgotten.includes(r.key)) : [];
  if (folderCwd) rows = rows.filter((r) => r.plane === "filesystem" || r.plane === "cwd" || r.plane === "agent-path" ? pathCovers(folderCwd, r.subject) : false);
  const refusals = view?.refusals ?? [];
  const forget = async (r: AskRow) => {
    setFailure(null);
    // Forgetting a remembered refusal sends only the forget request; a plain verdict is history, so it is only hidden. Nothing is ever granted.
    const hasRefusal = r.refusal || refusals.some((x) => x.plane === r.plane && x.subject === r.subject);
    if (hasRefusal) {
      try {
        const res = await clearRefusal(r.plane as Parameters<typeof clearRefusal>[0], r.subject);
        if (!res.ok) { setFailure({ id: r.key, message: failText("Forget", res.error ?? `HTTP ${res.status}`) }); return; }
      } catch (e) { setFailure({ id: r.key, message: failText("Forget", e) }); return; }
      onChanged();
    }
    setForgotten((f) => [...f, r.key]);
  };
  return (
    <Section title={i18nT("settings.folderAccessLists.recentQuestions", undefined, "Recent questions")} testId="asks" help={i18nT("settings.folderAccessLists.theLastAnswersYouGave", undefined, "The last answers you gave. Forgetting one means pi asks again.")}>
      {rows.length === 0 && <div className="text-[13px] text-[var(--text-secondary)]" data-testid="asks-empty">pi has not asked anything yet.</div>}
      {rows.map((r) => (
        <div key={r.key}>
          <ItemRow testId="ask-row" icon={r.answer === "Allowed" ? mdiCheckCircleOutline : mdiClockOutline} title={r.what} meta={`${r.answer} · ${r.how} · ${ago(r.at)}`}
            menu={[{ label: "Forget this answer", onSelect: () => void forget(r) }]} />
          {failure?.id === r.key && <SettingsActionError id={`ask-err-${r.key}`} testId="ask-error">{failure.message}</SettingsActionError>}
        </div>
      ))}
    </Section>
  );
}

interface OtherRow { id: string; entry: AccessEntry; title: string; meta: ReactNode }
const OTHER_STORES = new Set(["corsOrigins", "kbTrust", "previewEgress"]);

export function OtherGrantsSection({ entries, onChanged }: { entries: AccessEntry[] | null; onChanged: () => void }) {
  const [confirm, setConfirm] = useState<OtherRow | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const rows: OtherRow[] = (entries ?? []).filter((e) => OTHER_STORES.has(e.store)).map((e) => ({
    id: `${e.store}:${e.id}:${e.project ?? ""}`, entry: e, title: e.legacyHashOnly ? e.subject : e.store === "kbTrust" ? shortPath(e.subject) : e.subject,
    meta: e.store === "corsOrigins" ? "Website allowed to call the dashboard" : e.store === "kbTrust" ? "Knowledge base source you trust" : `Preview may load from it · project ${e.project ?? ""}`,
  }));
  const remove = async (row: OtherRow) => {
    setFailure(null);
    try {
      const res = await revokeAccessEntry(row.entry);
      if (!res.ok) setFailure({ id: row.id, message: failText("Remove", res.error ?? `HTTP ${res.status}`) });
    } catch (e) { setFailure({ id: row.id, message: failText("Remove", e) }); }
    onChanged();
  };
  return (
    <Section title={`Other grants · ${rows.length}`} testId="others" help="Websites, knowledge base sources and preview addresses you have allowed. Remove asks first.">
      {rows.length === 0 && <div className="text-[13px] text-[var(--text-secondary)]" data-testid="others-empty">{i18nT("settings.folderAccessLists.nothingElseIsAllowed", undefined, "Nothing else is allowed.")}</div>}
      {rows.map((r) => (
        <div key={r.id}>
          <ItemRow testId={`other-${r.entry.store}`} icon={mdiShieldCheckOutline} title={r.title} meta={r.meta} menu={[{ label: "Remove", danger: true, onSelect: () => setConfirm(r) }]} />
          {failure?.id === r.id && <SettingsActionError id={`other-err-${r.id}`} testId="other-error">{failure.message}</SettingsActionError>}
        </div>
      ))}
      {confirm && (
        <ConfirmDialog title={`Remove ${confirm.title}?`} body="It will no longer be allowed. pi or the dashboard will ask again when it is needed." confirmLabel="Remove"
          onCancel={() => setConfirm(null)} onConfirm={() => { const r = confirm; setConfirm(null); void remove(r); }} />
      )}
    </Section>
  );
}
