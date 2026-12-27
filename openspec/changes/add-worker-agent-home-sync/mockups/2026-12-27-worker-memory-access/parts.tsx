// Access per worker, review of returned memory, and what a task was missing. Settings kit components, theme tokens only.
import { ItemRow } from "@app/components/settings/kit/ItemRow.tsx";
import { BTN, BTN_PRIMARY, PageHeader, Row, Section, Switch } from "@app/components/settings/kit/index.ts";
import { SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { mdiServerNetwork } from "@mdi/js";
import { Fix } from "mock-site/kit";
import { type ReactNode, useState } from "react";

const R = ({ n, tip, children }: { n?: string; tip: string; children: ReactNode }) => (n ? <Fix n={n} tip={tip} block>{children}</Fix> : <>{children}</>);
type Grant = "home" | "memory" | "propose" | "history" | "return" | "model";
const ROWS: { id: Grant; label: string; note: string; needs?: Grant }[] = [
  { id: "home", label: "Instructions, agents and prompts", note: "AGENTS.md, subagents, prompts and settings without keys. Read-only there." },
  { id: "memory", label: "Read memory", note: "Your notes and this project's notes." },
  { id: "propose", label: "Suggest new memory", note: "You review every suggestion before it is saved.", needs: "memory" },
  { id: "history", label: "Read session history", note: "All projects, 5.3 GB. Can contain secrets from old chats." },
  { id: "return", label: "Send its sessions back", note: "Finished sessions join your history.", needs: "history" },
  { id: "model", label: "Use your Claude subscription", note: "Sends a short-lived token to the worker. The agent never sees it." },
];

const Dialog = ({ children, testId }: { children: ReactNode; testId?: string }) => (
  <div className="absolute inset-0 z-30 flex items-start justify-center overflow-y-auto bg-black/50 p-4" data-testid={testId}>
    <div role="dialog" aria-modal="true" className="w-full max-w-[560px] rounded-xl border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 shadow-lg">{children}</div>
  </div>
);
const CONFIRM: Partial<Record<Grant, { title: string; body: string; ok: string }>> = {
  memory: { title: "Let node-5 read your memory?", body: "Sessions on node-5 get your notes and this project's notes. An agent there could send them to a host that worker may reach.", ok: "Allow reading" },
  history: { title: "Let node-5 read all session history?", body: "node-5 keeps a copy of 5.3 GB of old sessions from every project. They can contain secrets that were pasted into a chat. Whoever controls that machine can read them.", ok: "Allow reading" },
  model: { title: "Let node-5 use your Claude subscription?", body: "node-5 gets a token that works until it expires, also after you switch this off. Check that your plan allows use on other machines.", ok: "Allow use" },
};

export function AccessPage({ ring, on = ["home"], tls = true }: { ring?: string; on?: Grant[]; tls?: boolean }) {
  const [grants, setGrants] = useState<Grant[]>(on);
  const [ask, setAsk] = useState<Grant | null>(null);
  const add = (g: Grant) => { setGrants((x) => [...x, g]); setAsk(null); };
  const flip = (g: Grant) => {
    if (grants.includes(g)) setGrants((x) => x.filter((y) => y !== g && ROWS.find((r) => r.id === y)?.needs !== g));
    else if (CONFIRM[g]) setAsk(g);
    else add(g);
  };
  const c = ask ? CONFIRM[ask] : undefined;
  return (
    <div className="relative min-h-full bg-[var(--bg-secondary)] p-6 text-[var(--text-primary)]" data-testid="access-page">
      <PageHeader title="node-5" description="What sessions on this worker may use." />
      <R n={ring ? `${ring}a` : undefined} tip="Off unless you allow it">
        <Section title="Access" testId="worker-access">
          {ROWS.map((r) => {
            const locked = (!!r.needs && !grants.includes(r.needs)) || (r.id === "model" && !tls);
            const note = r.id === "model" && !tls ? "Needs a direct encrypted connection. node-5 connects through a tunnel." : r.needs && locked ? `Allow "${ROWS.find((x) => x.id === r.needs)?.label}" first.` : r.note;
            return <Row key={r.id} label={r.label} note={note} linkOnly><Switch checked={grants.includes(r.id)} disabled={locked} onChange={() => flip(r.id)} label={r.label} testId={`grant-${r.id}`} /></Row>;
          })}
        </Section>
      </R>
      {grants.includes("history") ? <p className="text-[12px] text-[var(--text-secondary)]" data-testid="history-progress">Copying history to node-5: 1.2 of 5.3 GB, newest first. Sessions can start meanwhile.</p> : <p className="text-[12px] text-[var(--text-secondary)]">Changes apply to new sessions. Switching something off applies at once.</p>}
      {c && ask ? (
        <Dialog testId="grant-confirm">
          <h2 className="text-[15px] font-semibold">{c.title}</h2>
          <p className="mt-2 text-[13px] text-[var(--text-secondary)]">{c.body}</p>
          <div className="mt-4 flex justify-end gap-2"><button type="button" className={BTN} onClick={() => setAsk(null)}>Cancel</button><button type="button" className={BTN_PRIMARY} data-testid="grant-ok" onClick={() => add(ask)}>{c.ok}</button></div>
        </Dialog>
      ) : null}
    </div>
  );
}

// ── Review ───────────────────────────────────────────────────────────────────
interface Item { id: string; kind: string; text: string; blocked?: string; skill?: boolean }
const ITEMS: Item[] = [
  { id: "1", kind: "Project note", text: "Bridge reconnect tests need fake timers. Real timers make them flaky on a loaded machine." },
  { id: "2", kind: "Project note", text: "docker/test-up.sh must finish before npm run test:e2e starts." },
  { id: "3", kind: "Your notes", text: "User prefers short commit messages.", blocked: "Contains an invisible character. It can't be saved." },
  { id: "4", kind: "Changed skill: debug-bridge", text: "- Run the reconnect test once.\n+ Run the reconnect test with --repeat 20.", skill: true },
];
export function ReviewDialog({ ring, onDone, busy }: { ring?: string; onDone?: () => void; busy?: boolean }) {
  const [done, setDone] = useState<Record<string, "saved" | "rejected">>({});
  const open = ITEMS.filter((i) => !done[i.id]);
  const set = (id: string, v: "saved" | "rejected") => setDone((d) => ({ ...d, [id]: v }));
  const all = () => setDone((d) => ({ ...Object.fromEntries(ITEMS.filter((i) => !i.blocked && !i.skill).map((i) => [i.id, "saved" as const])), ...d }));
  return (
    <Dialog testId="review-dialog">
      <h2 className="text-[15px] font-semibold">Review memory from node-5</h2>
      <p className="mt-1 text-[12px] text-[var(--text-secondary)]">Suggested by "Fix flaky bridge reconnect test". Saved entries are used by your local sessions too.</p>
      {busy ? <div className="mt-3"><SettingsNotice tone="warning">Another session is writing memory right now. Nothing was saved. Try again in a moment.</SettingsNotice></div> : null}
      <R n={ring ? `${ring}a` : undefined} tip="Exact text, nothing hidden">
        <ul className="mt-3 divide-y divide-[var(--border-secondary)] rounded-lg border border-[var(--border-secondary)]" data-testid="review-list">
          {ITEMS.map((i) => (
            <li key={i.id} className="p-3">
              <div className="text-[12px] font-semibold text-[var(--text-secondary)]">{i.kind}</div>
              <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-[12px] text-[var(--text-primary)]">{i.text}</pre>
              {i.blocked ? <p className="mt-1 text-[12px] text-[var(--severity-warning-fg)]">{i.blocked}</p> : null}
              {i.skill && !done[i.id] ? <p className="mt-1 text-[12px] text-[var(--text-secondary)]">Agents follow skills as instructions. Read it before you save it.</p> : null}
              {done[i.id] ? <div className="mt-2"><SettingsStatusPill tone={done[i.id] === "saved" ? "success" : "neutral"}>{done[i.id] === "saved" ? "Saved" : "Rejected"}</SettingsStatusPill></div> : (
                <div className="mt-2 flex gap-2">
                  {i.blocked ? null : <button type="button" className={BTN} data-testid={`save-${i.id}`} onClick={() => set(i.id, "saved")}>{i.skill ? "Save skill" : "Save"}</button>}
                  <button type="button" className={BTN} onClick={() => set(i.id, "rejected")}>Reject</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </R>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="mr-auto text-[12px] text-[var(--text-secondary)]" data-testid="review-left">{open.length} left</span>
        <button type="button" className={BTN} onClick={onDone}>Close</button>
        <R n={ring ? `${ring}b` : undefined} tip="Notes only, never skills"><button type="button" className={BTN_PRIMARY} data-testid="save-notes" onClick={all}>Save all notes</button></R>
      </div>
    </Dialog>
  );
}

export function TasksPage({ ring, proposed }: { ring?: string; proposed?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative min-h-full bg-[var(--bg-secondary)] p-6 text-[var(--text-primary)]" data-testid="tasks-page">
      <PageHeader title="Workers" description="Other machines that run sessions for this dashboard, each in its own container." />
      <Section title="Tasks · 2">
        <R n={proposed && ring ? ring : undefined} tip="Says that something waits">
          <ItemRow icon={mdiServerNetwork} title="Fix flaky bridge reconnect test" status={<SettingsStatusPill tone="success">Finished</SettingsStatusPill>} meta={proposed ? "4 memory suggestions to review · 3 files, +42 −7" : "3 files, +42 −7 · node-5"}
            action={<>{proposed ? <button type="button" className={BTN} data-testid="open-review" onClick={() => setOpen(true)}>Review memory</button> : null}<button type="button" className={BTN}>Review</button></>} />
        </R>
        <ItemRow icon={mdiServerNetwork} title="Rewrite docs search index" status={<SettingsStatusPill tone="info">Running</SettingsStatusPill>} meta="studio-mac · 1 file, +9 −2" action={<button type="button" className={BTN}>Stop</button>} />
      </Section>
      {open ? <ReviewDialog onDone={() => setOpen(false)} /> : null}
    </div>
  );
}
export function MissingNotices() {
  return (
    <div className="flex flex-col gap-3">
      <SettingsNotice tone="info">
        <p>Left out on node-5:</p>
        <ul className="mt-1 list-disc pl-5"><li>MCP server jira: its settings contain a key</li><li>MCP server figma: signs in on this machine only</li></ul>
      </SettingsNotice>
      <SettingsNotice tone="error">node-5 has no valid Claude token, so the agent can't answer. Sign in to Claude again on this machine.</SettingsNotice>
    </div>
  );
}
