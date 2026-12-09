// Security & access › Folder access: what pi may touch without asking, and how long.
// Current = the REAL Access page (YOLO bar, grants, prompts log, provisioning requests, pi trust mirror, path gate on one page).
// Audit: F11 (jargon: "PROVISIONING REQUESTS", "grant stores", "defaultProjectTrust"), F12, F13 (permanent YOLO bar in folder settings),
// audit §4 (batch grant, remember per project, YOLO with scope + expiry, pi trust unchecked), ui-plan §3 + §7.
//
// Feature map (old control -> where it is now):
//   Access › YOLO "Stop asking for a while" ............. "Stop asking" section: scope + length + Start; running = countdown pill + Stop now 
//   Directory Settings › YOLO bar (permanent) ........... same section, scope fixed to the folder (folder scope frame)
//   Access › grants list ................................ "Folders pi can use": ItemRow per folder, Remove in ⋮ (confirms); no Add folder, no widening to read & edit here
//   Access › prompts log (verdicts, refusals) ........... "Recent questions": what pi asked, your answer, when; "Forget this answer" in ⋮
//   Access › Provisioning requests ...................... "Waiting for you": a project asks for folders in its .pi/access.json, allow line by line
//   Access › pi trust mirror ............................ "Trusted in pi": "Trust folders added without a dialog" ON by default (piTrustMirror.sources.pinned, saved with the Save bar), effective list with source + lifetime, ignored entries with reason codes, pi agent directory, every other piTrustMirror switch under "Trust settings", Stop trusting in ⋮ (confirms)
//   Access › agent path gate ............................ Advanced: "Check files outside the session folder" + "Ask before using files" (accessGrants.promptEnabled)
//   Access > hook trust, CORS, KB, preview egress ....... "Trusted in pi" (setup scripts) and "Other grants" (own section, Remove in ⋮ behind a confirm)
//   Access > pending access requests .................... "Waiting for you": answerable here (Allow / Deny), then listed under "Recent questions"
//   Protection kept: every grant bounded and listed, YOLO always ends (1 hour max), sudo and other folders still ask, trust opt-in.
import { Advanced, BTN, BTN_PRIMARY, ItemRow, NextPhone, NextSettings, PageHeader, Row, type SaveState, Section, Select, Switch } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { mdiCheckCircleOutline, mdiClockOutline, mdiFolderLockOpen, mdiFolderOutline, mdiShieldAlertOutline, mdiShieldCheckOutline, mdiTimerSandEmpty } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useEffect, useState } from "react";

const fixtures = (): Fixtures => ({
  har,
});
const stage = (h: number, n: ReactNode) => <div className="relative" style={{ height: h }}>{n}</div>;

// ---------------------------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------------------------
interface Grant { id: string; name: string; path: string; meta: string; ends?: string }
const GRANTS: Grant[] = [
  { id: "dash", name: "pi-agent-dashboard", path: "~/Projects/Pi-Packages/pi-agent-dashboard", meta: "Read & edit · added Nov 28 · used 5 min ago" },
  { id: "kb", name: "pi-kb-indexer", path: "~/Projects/Pi-Packages/pi-kb-indexer", meta: "Read & edit · until 4:12 PM", ends: "Ends in 42 min" },
  { id: "dot", name: "dotfiles", path: "~/dotfiles", meta: "Read only · added Nov 12 · used 3 days ago" },
];
interface Ask { id: string; what: string; answer: "Allowed" | "Denied"; how: string; when: string }
const ASKS: Ask[] = [
  { id: "a1", what: "Read ~/Projects/Pi-Packages/pi-kb-indexer/README.md", answer: "Allowed", how: "Just this once", when: "9 min ago" },
  { id: "a2", what: "Edit ~/dotfiles/.zshrc", answer: "Denied", how: "Asked in a session", when: "2 h ago" },
  { id: "a3", what: "Read ~/Downloads/design-spec.pdf", answer: "Allowed", how: "Just this once", when: "Yesterday" },
];
interface Other { id: string; name: string; store: string }
const OTHERS: Other[] = [
  { id: "o1", name: "https://dash.dana-home.example", store: "Website allowed to call the dashboard" },
  { id: "o2", name: "~/Notes/kb", store: "Knowledge base source you trust" },
  { id: "o3", name: "https://cdn.tailwindcss.com", store: "Preview may load from it · project /p" },
];
/** Effective dashboard trust: folder, source, lifetime (spec pi-trust-mirror). */
const TRUST: Record<string, { name: string; meta: string; dflt?: boolean }> = {
  dash: { name: "pi-agent-dashboard", meta: "Pinned folder · covers subfolders · until you stop trusting" },
  kb: { name: "pi-kb-indexer", meta: "Folder in a workspace · covers subfolders · until you stop trusting", dflt: true },
  docs: { name: "~/Documents", meta: "Pinned folder · covers subfolders · until you stop trusting", dflt: true },
};
const IGNORED = [
  { id: "tmp", name: "/private/tmp", code: "forbidden-folder", meta: "Access grant · not trusted in pi: pi never trusts this folder" },
  { id: "hook", name: "~/Projects/pi-experiments", code: "hook-changed", meta: "Setup script · hook changed — re-approve" },
];
const CODES: [string, string][] = [
  ["forbidden-folder", "pi never trusts this folder"], ["not-project-root", "not a project root"], ["hook-changed", "hook changed — re-approve"], ["source-off", "this trust source is off"],
  ["source-not-installed", "the source is not installed"], ["identity-mismatch", "folder identity differs"], ["choice-unreadable", "the stored choice cannot be read"], ["not-covered", "no dashboard trust source covers this folder"],
  ["identity-weak", "the bridge identity is weak"], ["live-timeout", "the live check timed out"], ["live-unreachable", "the live check could not reach the dashboard"], ["live-refused", "the dashboard refused the live check"],
  ["live-unsupported", "the bridge cannot do a live check"], ["live-rate-limited", "live checks are rate limited"], ["live-not-covered", "the live check found no covering entry"], ["live-error", "the live check failed"],
];
const HOOKS = [{ id: "dash", name: "pi-agent-dashboard", meta: "Setup script runs for new worktrees · Always for this folder" }];
const REQ_LINES = [
  { id: "r1", path: "~/Projects/Pi-Packages/pi-agent-dashboard", mode: "Read only" },
  { id: "r2", path: "~/.cache/pi-kb", mode: "Read & edit" },
];

/** "Trust this folder" switch, off every time it shows. */
function TrustSwitch() {
  const [on, setOn] = useState(false);
  return <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">Trust this folder<Switch checked={on} onChange={setOn} label="Trust this folder" /></span>;
}

/** A piTrustMirror setting switch; a change marks the page dirty (Save bar). */
function MirrorSwitch({ label, keyName, init, def, help, onDirty, testId }: { label: string; keyName: string; init: boolean; def: string; help: string; onDirty?: (key: string, d: boolean) => void; testId?: string }) {
  const [on, setOn] = useState(init);
  return (
    <Row label={label} keyName={keyName} def={def} help={help} testId={testId}>
      <Switch checked={on} onChange={(v) => { setOn(v); onDirty?.(keyName, v !== init); }} label={label} />
    </Row>
  );
}

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
/** Countdown pill: warning while running, error under 5 minutes. `live` ticks; stills stay frozen. */
function CountdownPill({ secs, live }: { secs: number; live?: boolean }) {
  const [left, setLeft] = useState(secs);
  useEffect(() => { setLeft(secs); }, [secs]);
  useEffect(() => { if (!live) return; const t = setInterval(() => setLeft((v) => Math.max(0, v - 1)), 1000); return () => clearInterval(t); }, [live]);
  return (
    <SettingsStatusPill tone={left < 300 ? "error" : "warning"}>
      <span data-testid="yolo-pill"><Icon path={mdiTimerSandEmpty} size={0.5} aria-hidden className="mr-1 inline" /><span aria-hidden>Not asking · <span className="tabular-nums">{mmss(left)}</span></span><span className="sr-only">{mmss(left)} left before pi asks again</span></span>
    </SettingsStatusPill>
  );
}

// ---------------------------------------------------------------------------------------------
// Confirm dialog (S5): destructive actions name what they remove
// ---------------------------------------------------------------------------------------------
interface Confirm { kind: "grant" | "trust" | "hook" | "other"; id: string }
function ConfirmDialog({ title, body, action, onCancel, onConfirm, fixed = false }: { title: string; body: string; action: string; onCancel: () => void; onConfirm: () => void; fixed?: boolean }) {
  return (
    <div className={`${fixed ? "fixed" : "absolute"} inset-0 z-10 flex items-center justify-center bg-[var(--bg-primary)]/80 p-4`} data-testid="confirm-dialog">
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-[400px] rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 shadow-lg">
        <h3 className="text-base font-semibold text-[var(--text-primary)]">{title}</h3>
        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">{body}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={BTN} onClick={onCancel} data-testid="confirm-cancel">Cancel</button>
          <button type="button" className={BTN_PRIMARY} onClick={onConfirm} data-testid="confirm-ok">{action}</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Page body
// ---------------------------------------------------------------------------------------------
interface Opts {
  /** Folder scope: only this folder's rows, scope of "Stop asking" fixed. */
  folder?: boolean;
  grants?: Grant[]; yolo?: { secs: number } | null; yoloScope?: "folder" | "global"; confirm?: Confirm | null;
  review?: boolean; trusted?: string[]; trustSwitch?: boolean; gateOff?: boolean; envGate?: boolean; advancedOpen?: boolean; live?: boolean; r?: string;
}
interface Ctl {
  grants: Grant[]; setGrants: (g: Grant[]) => void; confirm: Confirm | null; setConfirm: (c: Confirm | null) => void;
  trusted: string[]; setTrusted: (t: string[]) => void;
  hooks: typeof HOOKS; setHooks: (h: typeof HOOKS) => void; others: Other[]; setOthers: (o: Other[]) => void;
}
function useCtl(o: Opts): Ctl {
  const [grants, setGrants] = useState<Grant[]>(o.grants ?? GRANTS);
  const [confirm, setConfirm] = useState<Confirm | null>(o.confirm ?? null);
  const [trusted, setTrusted] = useState<string[]>(o.trusted ?? ["dash", "kb", "docs"]);
  const [hooks, setHooks] = useState(HOOKS);
  const [others, setOthers] = useState(OTHERS);
  return { grants, setGrants, confirm, setConfirm, trusted, setTrusted, hooks, setHooks, others, setOthers };
}
const nameOf = (id: string) => GRANTS.find((g) => g.id === id)?.name ?? TRUST[id]?.name ?? id;
function dialogFor(ctl: Ctl, fixed = false) {
  const c = ctl.confirm;
  if (!c) return null;
  const done = () => ctl.setConfirm(null);
  if (c.kind === "grant") {
    return <ConfirmDialog fixed={fixed} title={`Remove access to ${nameOf(c.id)}?`} body="pi will ask again the next time it needs files there." action="Remove" onCancel={done}
      onConfirm={() => { ctl.setGrants(ctl.grants.filter((g) => g.id !== c.id)); done(); }} />;
  }
  if (c.kind === "hook") {
    return <ConfirmDialog fixed={fixed} title={`Stop running the setup script in ${nameOf(c.id)}?`} body="pi will ask before it runs the script again." action="Stop running" onCancel={done}
      onConfirm={() => { ctl.setHooks(ctl.hooks.filter((h) => h.id !== c.id)); done(); }} />;
  }
  if (c.kind === "other") {
    const name = ctl.others.find((o) => o.id === c.id)?.name ?? c.id;
    return <ConfirmDialog fixed={fixed} title={`Remove ${name}?`} body="It will no longer be allowed. pi or the dashboard will ask again when it is needed." action="Remove" onCancel={done}
      onConfirm={() => { ctl.setOthers(ctl.others.filter((o) => o.id !== c.id)); done(); }} />;
  }
  return <ConfirmDialog fixed={fixed} title={`Stop trusting ${nameOf(c.id)} in pi?`} body="pi will ask before it starts extensions or servers found in this folder." action="Stop trusting" onCancel={done}
    onConfirm={() => { ctl.setTrusted(ctl.trusted.filter((t) => t !== c.id)); done(); }} />;
}

function Body({ ctl, folder = false, yolo: y0 = null, yoloScope: s0 = "folder", review: v0 = false, trustSwitch: t0 = true, gateOff = false, envGate = false, advancedOpen = false, live, r = "", onDirty }: Opts & { ctl: Ctl; onDirty?: (key: string, d: boolean) => void }) {
  const [yolo, setYolo] = useState(y0);
  const [scope, setScope] = useState(s0);
  const [mins, setMins] = useState("15");
  const [review, setReview] = useState(v0);
  const [allowed, setAllowed] = useState<string[]>([]);
  const [asks, setAsks] = useState(ASKS);
  const [trustNew, setTrustNew] = useState(t0);
  const [gate, setGate] = useState(!gateOff);
  const [prompting, setPrompting] = useState(true);
  const [pending, setPending] = useState([{ id: "p1", what: "Read ~/Documents/budget.xlsx", age: "1 min ago" }]);
  const { grants, setGrants, setConfirm, trusted, hooks, others } = ctl;
  const shown = folder ? grants.filter((g) => g.id === "dash") : grants;
  const lines = REQ_LINES.filter((l) => !allowed.includes(l.id));
  const waiting = (lines.length ? 1 : 0) + pending.length;
  const answerPending = (id: string, what: string, answer: "Allowed" | "Denied") => {
    setPending(pending.filter((x) => x.id !== id));
    setAsks([{ id: `n-${id}`, what, answer, how: answer === "Allowed" ? "Just this once" : "From this page", when: "just now" }, ...asks]);
  };
  const visibleAsks = folder ? asks.filter((a) => !a.what.includes("Downloads")) : asks;
  const folderName = "pi-agent-dashboard";
  return (
    <div>
      <PageHeader title="Folder access" description={folder ? `What pi may touch in ${folderName} without asking.` : "What pi may touch without asking, and for how long."} />

      <Fix n={`${r}1`} tip="Scope, length and a visible countdown" block>
        <Section title="Stop asking" testId="yolo"
          help="For a set time, pi stops asking before it uses files in the folder you pick. Sudo and other folders still ask. It ends by itself.">
          {yolo ? (
            <ItemRow icon={mdiTimerSandEmpty} testId="yolo-running" title={scope === "global" ? "Not asking in any folder" : `Not asking in ${folderName}`}
              meta="Started 3:12 PM · ends 4:12 PM" status={<CountdownPill secs={yolo.secs} live={live} />}
              action={<button type="button" className={BTN_PRIMARY} data-testid="yolo-stop" onClick={() => setYolo(null)}>Stop now</button>} />
          ) : (
            <Row label="Stop asking for a while" testId="yolo-start" note={!folder && scope === "global" ? "Every folder pi can reach stops asking until the time ends. These folders are trusted in pi until it ends." : "These folders are trusted in pi until it ends."} noteTone={!folder && scope === "global" ? "warning" : "muted"}>
              {!folder && <Select label="Where" width="w-44" value={scope} onChange={(v) => setScope(v as "folder" | "global")} options={[{ value: "folder", label: `Only ${folderName}` }, { value: "global", label: "Global" }]} />}
              <Select label="For how long" width="w-28" value={mins} onChange={setMins} options={[{ value: "15", label: "15 min" }, { value: "30", label: "30 min" }, { value: "60", label: "1 hour" }]} />
              <button type="button" className={BTN} data-testid="yolo-go" onClick={() => setYolo({ secs: Number(mins) * 60 })}>Start</button>
            </Row>
          )}
        </Section>
      </Fix>

      <Fix n={`${r}2`} tip="One row per folder, Remove in ⋮" block>
        <Section title={`Folders pi can use · ${shown.length}`} testId="grants"
          help="pi can read and edit these folders and everything below them without asking.">
          {shown.length === 0 && <div className="text-[13px] text-[var(--text-secondary)]" data-testid="grants-empty">No folder yet. pi asks the first time it needs one.</div>}
          {shown.map((g) => (
            <ItemRow key={g.id} testId={`grant-${g.id}`} icon={mdiFolderOutline} title={g.name} help={<code className="font-mono break-all">{g.path}</code>} meta={g.meta}
              status={g.ends ? <SettingsStatusPill tone="info">{g.ends}</SettingsStatusPill> : undefined}
              menu={[...(g.meta.startsWith("Read only") ? [] : [{ label: "Change to read only" }]), { label: "Remove", danger: true, onSelect: () => setConfirm({ kind: "grant", id: g.id }) }]} />
          ))}
        </Section>
      </Fix>

      {!folder && (
        <Fix n={`${r}3`} tip="Asks from projects, in plain words" block>
          <Section title={`Waiting for you · ${waiting}`} testId="requests"
            help="A project can list the folders it needs in its .pi/access.json, and a session can ask for a file. Nothing is allowed until you say so.">
            {waiting === 0 && <div className="text-[13px] text-[var(--text-secondary)]">Nothing is waiting.</div>}
            {pending.map((x) => (
              <ItemRow key={x.id} testId={`access-request-${x.id}`} icon={mdiClockOutline} title={x.what} meta={`pi is asking in a session · ${x.age}`}
                action={<button type="button" className={BTN} data-testid={`access-allow-${x.id}`} onClick={() => answerPending(x.id, x.what, "Allowed")}>Allow</button>}
                menu={[{ label: "Deny", danger: true, onSelect: () => answerPending(x.id, x.what, "Denied") }]} />
            ))}
            {lines.length > 0 && (
              <>
                <ItemRow testId="request-kb" icon={mdiFolderLockOpen} title="pi-kb-indexer wants 2 folders" meta="From its .pi/access.json · 12 min ago"
                  action={<button type="button" className={BTN} data-testid="request-review" onClick={() => setReview(!review)}>{review ? "Hide" : "Review"}</button>}
                  menu={[{ label: "Deny all", danger: true, onSelect: () => setAllowed(REQ_LINES.map((l) => l.id)) }]} />
                {review && lines.map((l) => (
                  <div key={l.id} className="pl-4">
                    <ItemRow testId={`request-line-${l.id}`} icon={mdiFolderOutline} title={<code className="font-mono text-[12px]">{l.path}</code>} meta={l.mode}
                      action={<><TrustSwitch /><button type="button" className={BTN} onClick={() => { setAllowed([...allowed, l.id]); setGrants([...grants, { id: l.id, name: l.path.split("/").pop() ?? l.path, path: l.path, meta: `${l.mode} · added just now` }]); }}>Allow</button></>}
                      menu={[{ label: "Skip this folder", onSelect: () => setAllowed([...allowed, l.id]) }]} />
                  </div>
                ))}
              </>
            )}
          </Section>
        </Fix>
      )}

      <Fix n={`${r}${folder ? 3 : 4}`} tip="What pi asked, what you said" block>
        <Section title="Recent questions" testId="asks" help="The last answers you gave. Forgetting one means pi asks again.">
          {visibleAsks.length === 0 && <div className="text-[13px] text-[var(--text-secondary)]">pi has not asked anything yet.</div>}
          {visibleAsks.map((a) => (
            <ItemRow key={a.id} testId={`ask-${a.id}`} icon={a.answer === "Allowed" ? mdiCheckCircleOutline : mdiClockOutline} title={a.what} meta={`${a.answer} · ${a.how} · ${a.when}`}
              menu={[{ label: "Forget this answer", onSelect: () => setAsks(asks.filter((x) => x.id !== a.id)) }]} />
          ))}
        </Section>
      </Fix>

      <Fix n={`${r}${folder ? 4 : 5}`} tip="On by default, listed when on" block>
        <Section title={`Trusted in pi · ${trusted.length + hooks.length}`} testId="pi-trust"
          help="Trusting a folder lets pi start every extension and MCP server found there, including ones added later. That is wider than folder access.">
          <Row label="Trust folders added without a dialog" def="On" keyName="piTrustMirror.sources.pinned" help={"Dialogs always open with \"Trust this folder\" off."} testId="trust-new" note={trustNew ? "Wider than access: pi starts any extension or server it finds." : undefined} noteTone="warning">
            <Switch checked={trustNew} onChange={(v) => { setTrustNew(v); onDirty?.("pinned", v !== t0); }} label="Trust folders added without a dialog" />
          </Row>
          {!folder && (
            <>
              <Row label="Which trust wins" testId="trust-precedence"
                help="Dashboard trust takes precedence over pi's defaultProjectTrust. Unless coverInteractive is on in the config of the machine the session runs on, it applies to dashboard-spawned headless sessions only. Live entries end with their source. Server-side views such as the folder MCP page count live entries whatever the session kind, while each pi session still applies coverInteractive. Bridges on other machines are trusted only when the content of pi's trust-requiring resources matches the server's. Sessions started with --no-approve or --no-extensions, and pi's own CLI commands, do not use it." />
              <Row label="pi agent directory" testId="trust-agent-dir" help="The entries recorded in pi's own trust store in this directory are listed with the dashboard's.">
                <code className="font-mono text-[12px] text-[var(--text-primary)]">~/.pi/agent</code>
              </Row>
              <Advanced label="Trust settings " count={8}>
                <MirrorSwitch label="Use dashboard trust in pi" keyName="piTrustMirror.enabled" init def="On" help="Off: dashboard trust is never used, pi asks as it did before." onDirty={onDirty} testId="mirror-enabled" />
                <MirrorSwitch label="Also cover sessions you start yourself" keyName="piTrustMirror.coverInteractive" init={false} def="Off" help="Off: dashboard trust covers dashboard-started headless sessions only." onDirty={onDirty} testId="mirror-cover-interactive" />
                <MirrorSwitch label="Ask the running session" keyName="piTrustMirror.liveQuery" init def="On" help="A session asks the dashboard live, so a trusted folder is covered at once." onDirty={onDirty} testId="mirror-live-query" />
                <MirrorSwitch label="Setup scripts" keyName="piTrustMirror.sources.worktreeInit" init def="On" help="Folders whose setup script you approved with Always." onDirty={onDirty} />
                <MirrorSwitch label="Workflows" keyName="piTrustMirror.sources.workflow" init def="On" help="Folders whose workflow you trusted." onDirty={onDirty} />
                <MirrorSwitch label="Folders in workspaces" keyName="piTrustMirror.sources.folderWorkspaces" init def="On" help="Folders you added to a workspace." onDirty={onDirty} />
                <MirrorSwitch label="Stop asking" keyName="piTrustMirror.sources.yolo" init def="On" help="Folders covered while Stop asking runs." onDirty={onDirty} testId="mirror-yolo" />
                <MirrorSwitch label="Access grants" keyName="piTrustMirror.sources.accessGrants" init={false} def="Off" help="Project roots you gave folder access to." onDirty={onDirty} />
              </Advanced>
            </>
          )}
          {(folder ? trusted.filter((t) => t === "dash") : trusted).map((t) => (
            <ItemRow key={t} testId={`trusted-${t}`} icon={mdiShieldCheckOutline} title={nameOf(t)} meta={TRUST[t]?.meta ?? "Extensions and servers start without asking"}
              status={TRUST[t]?.dflt ? <SettingsStatusPill tone="neutral">by default</SettingsStatusPill> : undefined}
              menu={[{ label: "Stop trusting", danger: true, onSelect: () => setConfirm({ kind: "trust", id: t }) }]} />
          ))}
          {(folder ? hooks.filter((h) => h.id === "dash") : hooks).map((h) => (
            <ItemRow key={`hook-${h.id}`} testId={`hook-${h.id}`} icon={mdiShieldCheckOutline} title={`Setup script · ${h.name}`} meta={h.meta}
              menu={[{ label: "Stop running", danger: true, onSelect: () => setConfirm({ kind: "hook", id: h.id }) }]} />
          ))}
          {!folder && IGNORED.map((x) => (
            <ItemRow key={x.id} testId={`ignored-${x.id}`} icon={mdiShieldAlertOutline} title={x.name} meta={x.meta}
              status={<SettingsStatusPill tone="warning"><code className="font-mono">{x.code}</code></SettingsStatusPill>} />
          ))}
          {!folder && (
            <details data-testid="trust-codes" className="text-[13px] text-[var(--text-secondary)]">
              <summary className="focus-ring min-h-[32px] cursor-pointer rounded font-semibold text-[var(--text-primary)]">Reason codes · {CODES.length}</summary>
              <dl className="mt-1 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
                {CODES.map(([c, l]) => <div key={c} className="contents"><dt><code className="font-mono text-[12px] text-[var(--text-primary)]">{c}</code></dt><dd>{l}</dd></div>)}
              </dl>
            </details>
          )}
        </Section>
      </Fix>

      {!folder && (
        <Fix n={`${r}6`} tip="Everything else that is allowed" block>
          <Section title={`Other grants · ${others.length}`} testId="others" help="Websites, knowledge base sources and preview addresses you have allowed. Remove asks first.">
            {others.length === 0 && <div className="text-[13px] text-[var(--text-secondary)]">Nothing else is allowed.</div>}
            {others.map((o) => (
              <ItemRow key={o.id} testId={`other-${o.id}`} icon={mdiShieldCheckOutline} title={o.name} meta={o.store}
                menu={[{ label: "Remove", danger: true, onSelect: () => setConfirm({ kind: "other", id: o.id }) }]} />
            ))}
          </Section>
        </Fix>
      )}

      {!folder && (
        <Fix n={`${r}7`} tip="The file check, off needs a Save" block>
          <Advanced open={advancedOpen} count={2}>
            <Row label="Check files outside the session folder" testId="path-gate" keyName="agentPathGate.enabled" def="On"
              status={envGate ? <SettingsStatusPill tone="info">Set by environment</SettingsStatusPill> : undefined}
              help={envGate ? "The environment sets this (PI_DASHBOARD_AGENT_PATH_GATE=off), so it cannot be changed here." : "When pi reads or writes outside the folder of its session, it asks first. Turning this off removes that check."}
              note={envGate || !gate ? "pi can read and change files anywhere you can." : undefined} noteTone="warning">
              <Switch checked={envGate ? false : gate} disabled={envGate} onChange={(v) => { setGate(v); onDirty?.("gate", v !== !gateOff); }} label="Check files outside the session folder" />
            </Row>
            <Row label="Ask before using files" testId="prompt-enabled" keyName="accessGrants.promptEnabled" def="On" help="pi shows an access prompt when it needs a folder you have not allowed. Off: it refuses without asking.">
              <Switch checked={prompting} onChange={(v) => { setPrompting(v); onDirty?.("prompt", v === false); }} label="Ask before using files" />
            </Row>
          </Advanced>
        </Fix>
      )}
    </div>
  );
}

function Page(o: Opts & { scope?: "global" | "folder"; h?: number }) {
  // One Save bar count per changed setting (each key counted once).
  const [changed, setChanged] = useState<string[]>(o.gateOff ? ["gate"] : []);
  const count = changed.length;
  const ctl = useCtl(o);
  const bar: SaveState = count ? { kind: "dirty", count } : { kind: "clean" };
  const onDirty = (key: string, d: boolean) => setChanged((c) => (d ? (c.includes(key) ? c : [...c, key]) : c.filter((k) => k !== key)));
  return <NextSettings page="folder-access" scope={o.scope ?? "global"} setup={null} saveBar={bar} dirty={count ? ["folder-access"] : []} overlay={dialogFor(ctl)} children={<Body {...o} ctl={ctl} onDirty={onDirty} />} />;
}

function PhoneBody({ r }: { r: string }) {
  const ctl = useCtl({});
  return <><Body ctl={ctl} r={r} yolo={{ secs: 3480 }} />{dialogFor(ctl, true)}</>;
}

const Current = ({ n }: { n: number }) => <Issue n={n} tip="YOLO, grants, logs on one page" block>{stage(900, <SettingsPage page="access" />)}</Issue>;

const mock: Mock = {
  title: "Folder access - grants, stop asking, pi trust",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="access" />, fixtures, width: 1200, height: 760,
    script: [{ say: "Access today: YOLO, grants, trust, path gate", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="access" />, fixtures, script: [{ say: "Access today", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Folder access - desktop", width: 1200, fixtures,
      why: "F11/F13: jargon sections and a permanent YOLO bar -> plain sections, Stop asking with scope, length and a countdown.",
      current: <Current n={1} />,
      proposed: stage(3000, <Page />),
    },
    {
      title: "Stop asking - states", width: 1200, fixtures,
      why: "YOLO stays opt-in and always ends: pick scope and length, watch the countdown, stop early. Global warns.",
      steps: [
        { label: "off", proposed: stage(520, <Page r="a" />) },
        { label: "Global chosen", proposed: stage(520, <Page yoloScope="global" r="b" />) },
        { label: "running", proposed: stage(520, <Page yolo={{ secs: 3480 }} r="c" />) },
        { label: "under 5 minutes", proposed: stage(520, <Page yolo={{ secs: 252 }} r="d" />) },
      ],
    },
    {
      title: "Grants - empty, review, remove", width: 1200, fixtures,
      why: "S11/S5: an empty state says what happens next; project asks are allowed line by line; Remove confirms.",
      steps: [
        { label: "no folder yet", proposed: stage(900, <Page grants={[]} trusted={[]} r="e" />) },
        { label: "review a project's ask", proposed: stage(1000, <Page review r="f" />) },
        { label: "remove asks first", proposed: stage(900, <Page confirm={{ kind: "grant", id: "dot" }} r="g" />) },
        { label: "stop trusting asks first", proposed: stage(900, <Page confirm={{ kind: "trust", id: "dash" }} r="h" />) },
      ],
    },
    {
      title: "Path check - set by the environment", width: 1200, fixtures,
      why: "PI_DASHBOARD_AGENT_PATH_GATE decides the path check. The switch shows the effective value and is read-only.",
      proposed: stage(2600, <Page envGate advancedOpen r="z" />),
    },
    {
      title: "Path check - off needs a Save", width: 1200, fixtures,
      why: "The path check stays on by default. Turning it off shows what it removes and waits for Save.",
      proposed: stage(3000, <Page gateOff advancedOpen r="i" />),
    },
    {
      title: "Folder scope - one folder", width: 1200, fixtures,
      why: "F13: the same page in the shared shell (no separate modal, no permanent bar). Scope of Stop asking is fixed.",
      proposed: stage(1100, <Page scope="folder" folder r="j" />),
    },
    {
      title: "Folder access - click through", width: 1200, fixtures,
      why: "Start a 15 min Stop asking, see the countdown, stop it; Remove names the folder and Cancel keeps it (S5).",
      proposed: stage(900, <Page live r="k" />),
      script: [
        { say: "Pick how long, then Start", target: "yolo-go", act: "click" },
        { say: "A countdown pill shows what is left", target: "yolo-running", act: "spot" },
        { say: "Stop now ends it", target: "yolo-stop", act: "click" },
        { say: "Open the menu of dotfiles", target: '[data-testid="grant-dot"] [data-testid="next-menu"]', act: "click" },
        { say: "Remove", target: '[data-testid="grant-dot"] [role="menuitem"]:last-child', act: "click" },
        { say: "The confirm names the folder", target: "confirm-dialog", act: "spot" },
        { say: "Cancel keeps it", target: "confirm-cancel", act: "click" },
      ],
    },
    {
      title: "Folder access - phone", phone: true, fixtures,
      why: "F10: sections stack, rows keep a ⋮ menu, the countdown pill stays on the row, confirm fits the screen.",
      current: <Issue n={1} tip="Everything stacked, no hierarchy" block><div style={{ height: 760 }}><SettingsPage page="access" /></div></Issue>,
      proposed: <Fix n={1} tip="Countdown and Stop now on the row" block><div style={{ height: 760 }}><NextPhone page="folder-access" setup={null} pages={{ "folder-access": <PhoneBody r="p" /> }} /></div></Fix>,
    },
  ],
};
export default mock;
