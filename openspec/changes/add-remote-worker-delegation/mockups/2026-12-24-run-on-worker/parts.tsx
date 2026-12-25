// Proposed parts, injected into the REAL shipped components (never a redraw): `Inject` portals new UI next to an
// element of the shipped DOM; `Css` hides the controls that stop applying once a worker is picked.
import { ItemRow } from "@app/components/settings/kit/ItemRow.tsx";
import { BTN, BTN_PRIMARY, PageHeader, Row, Section } from "@app/components/settings/kit/index.ts";
import { FolderSpawnButtons } from "@app/components/folder/FolderSpawnButtons.tsx";
import { WorktreeSpawnDialog } from "@app/components/worktree/WorktreeSpawnDialog.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import { SettingsCopyButton, SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { mdiCheck, mdiChevronDown, mdiServerNetwork } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, Issue } from "mock-site/kit";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { blocked, free, REPO, UNSAFE, WORKERS, type WorkerRow } from "./data.ts";

type Where = "before" | "after" | "prepend" | "append";
export function Inject({ anchor, where, as = "div", className = "", children }: { anchor: string; where: Where; as?: "div" | "span" | "li"; className?: string; children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const own = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const place = () => {
      if (own.current?.isConnected) return;
      const a = document.querySelector(anchor);
      if (!a) return;
      const h = document.createElement(as);
      h.className = className;
      if (where === "before") a.before(h);
      else if (where === "after") a.after(h);
      else if (where === "prepend") a.prepend(h);
      else a.append(h);
      own.current = h;
      setHost(h);
    };
    place();
    const mo = new MutationObserver(place);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { mo.disconnect(); own.current?.remove(); own.current = null; };
  }, [anchor, where, as, className]);
  return host ? createPortal(children, host) : null;
}
const id = (t: string) => `[data-testid="${t}"]`;
const Css = ({ children }: { children: string }) => <style>{children}</style>;

// ── Run on ───────────────────────────────────────────────────────────────────
export type Target = "local" | "any" | string;
export const targetName = (t: Target) => (t === "local" ? "Local" : t === "any" ? "Any worker" : t);
const ROW = "focus-ring flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left text-[13px] text-[var(--text-primary)] min-h-[44px] sm:min-h-0";

/** Same row recipe as the shipped "New session options" menu (AgentSpawnPicker): name + one line of facts. */
export function RunOnItems({ value, onPick }: { value: Target; onPick: (t: Target) => void }) {
  const open = WORKERS.reduce((n, w) => n + free(w), 0);
  const items: { t: Target; name: string; meta: string; off?: boolean }[] = [
    { t: "local", name: "Local", meta: "On the dashboard's own machine" },
    { t: "any", name: "Any worker", meta: `Picks a free one, ${open} slots free` },
    ...WORKERS.map((w) => ({ t: w.id, name: w.id, meta: blocked(w) ?? `${free(w)} of ${w.total} slots free`, off: !!blocked(w) })),
  ];
  return (
    <div role="group" aria-label="Run on">
      {items.map((i) => (
        <button key={i.t} type="button" role="menuitemradio" aria-checked={value === i.t} aria-disabled={i.off || undefined} data-testid={`run-on-${i.t}`}
          onClick={(e) => { e.stopPropagation(); if (!i.off) onPick(i.t); }}
          className={`${ROW} ${i.off ? "cursor-not-allowed" : "cursor-pointer hover:bg-[var(--bg-tertiary)]"}`}>
          <span className="mt-0.5 w-4 shrink-0">{value === i.t && <Icon path={mdiCheck} size={0.6} />}</span>
          <span className="flex min-w-0 flex-col">
            <span className={`truncate font-bold ${i.off ? "text-[var(--text-secondary)]" : ""}`}>{i.name}</span>
            <span className="truncate text-[11px] text-[var(--text-secondary)]">{i.meta}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

function RunOnPicker({ value, onPick }: { value: Target; onPick: (t: Target) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex">
      <button type="button" aria-haspopup="menu" aria-expanded={open} data-testid="run-on" onClick={() => setOpen(!open)}
        className="focus-ring inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2.5 text-[12px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] sm:min-h-[28px]">
        <Icon path={mdiServerNetwork} size={0.55} className="text-[var(--text-secondary)]" aria-hidden />
        <span className="text-[var(--text-secondary)]">Run on</span>
        <span className="font-semibold">{targetName(value)}</span>
        <Icon path={mdiChevronDown} size={0.55} aria-hidden />
      </button>
      {open && (
        <span role="menu" aria-label="Run on" className="absolute left-0 top-full z-40 mt-1 min-w-[16rem] rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1 shadow-lg" data-testid="run-on-menu">
          <RunOnItems value={value} onPick={(t) => { onPick(t); setOpen(false); }} />
        </span>
      )}
    </span>
  );
}

// ── New worktree dialog ──────────────────────────────────────────────────────
const WORKER_CSS = `${id("worktree-dialog-existing")},${id("worktree-source-toggle")},${id("worktree-dialog-create")}>h4,label:has(${id("worktree-path-input")}),${id("worktree-dialog-create")}>p,${id("worktree-dialog-create-submit")}{display:none !important}`;
const TOOLBAR = `${id("worktree-spawn-dialog")} div:has(> ${id("worktree-dialog-model-choice")})`;

export function WorktreeDialog({ proposed, start = "local", error, ring, onClose }: { proposed?: boolean; start?: Target; error?: boolean; ring?: string; onClose?: () => void }) {
  const [target, setTarget] = useState<Target>(start);
  const remote = proposed && target !== "local";
  const wrap = (n: string, tip: string, node: ReactNode, block = true) => (ring ? <Fix n={`${ring}${n}`} tip={tip} block={block}>{node}</Fix> : node);
  return (
    <>
      <WorktreeSpawnDialog cwd={REPO} onSpawn={() => {}} onCancel={onClose ?? (() => {})} />
      {proposed ? <Inject anchor={TOOLBAR} where="prepend" as="span">{wrap("a", "Pick the machine first", <RunOnPicker value={target} onPick={setTarget} />, false)}</Inject> : null}
      {!proposed && ring ? <Inject anchor={TOOLBAR} where="append" as="span" className="ml-auto"><Issue n={ring} tip="Always runs on the dashboard host"><span className="inline-block h-6 w-32" /></Issue></Inject> : null}
      {remote ? (
        <>
          <Css>{WORKER_CSS}</Css>
          <Inject anchor={id("worktree-dialog-create")} where="prepend">
            <h4 className="mb-2 text-[12px] font-semibold text-[var(--text-secondary)]">Start from a branch</h4>
          </Inject>
          <Inject anchor={`${id("worktree-dialog-create")} > div:has(> ${id("worktree-dialog-cancel")})`} where="before" className="mt-3">
            {wrap("b", "What is sent and what comes back", (
              <div data-testid="run-on-note" className="text-[12px] text-[var(--text-secondary)]">
                <p>{target === "any" ? "A free worker" : target} starts from the last commit on this branch. No worktree is created here.</p>
                <p className="mt-1">Its commits come back to this repo as their own branch, for you to review and merge. Uncommitted and ignored files, such as <code className="font-mono">.env</code>, are not sent.</p>
              </div>
            ))}
            {error ? (
              <div className="mt-3" data-testid="run-on-error">
                {wrap("c", "Says why, keeps your choices", (
                  <SettingsNotice tone="error">{target} has no free slot any more. Pick another worker, or wait for one of its tasks to finish.</SettingsNotice>
                ))}
              </div>
            ) : null}
          </Inject>
          <Inject anchor={id("worktree-dialog-cancel")} where="after" as="span">
            <button type="button" data-testid="run-on-submit" className="focus-ring inline-flex min-h-[44px] items-center rounded-md bg-[var(--accent-solid)] px-3 text-[13px] font-semibold text-white hover:brightness-110 sm:min-h-[36px]">
              {target === "any" ? "Start on a worker →" : `Start on ${target} →`}
            </button>
          </Inject>
        </>
      ) : null}
    </>
  );
}

// ── Folder "+ New Session" menu ──────────────────────────────────────────────
export function SpawnTray({ proposed, ring, onWorktree }: { proposed?: boolean; ring?: boolean; onWorktree?: () => void }) {
  const [target, setTarget] = useState<Target>("local");
  const items = <RunOnItems value={target} onPick={setTarget} />;
  return (
    <>
      <FolderSpawnButtons cwd={REPO} showWorktree onSpawnSession={() => {}} onSpawnWorktree={onWorktree ?? (() => {})} />
      {proposed && target !== "local" ? <Inject anchor={`${id("folder-spawn-session-btn")} > span`} where="append" as="span" className="truncate font-normal"><span data-testid="tray-target">· {targetName(target)}</span></Inject> : null}
      {proposed ? (
        <Inject anchor={id("folder-spawn-session-btn-menu")} where="append" as="li" className="mt-1 list-none border-t border-[var(--border-secondary)] pt-1">
          <div className="px-2 pb-0.5 pt-1 text-[11px] font-semibold text-[var(--text-secondary)]">Run on</div>
          {ring ? <Fix n={3} tip="Remembered per folder" block>{items}</Fix> : items}
          {target !== "local" ? <p className="px-2 pb-1 pt-1 text-[11px] text-[var(--text-secondary)]" data-testid="tray-note">Sends this folder as it is now, uncommitted changes included. Ignored files stay here.</p> : null}
        </Inject>
      ) : null}
    </>
  );
}

// ── Session card worker pill ─────────────────────────────────────────────────
export function WorkerPill({ session, worker, offline, ring }: { session: string; worker: string; offline?: boolean; ring?: string }) {
  const pill = (
    <span data-testid={`worker-pill-${session}`} title={offline ? `${worker} is offline. The task keeps running there and reconnects by itself.` : `Runs on worker ${worker}`}
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-full border px-1.5 text-[11px] ${offline ? "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]" : "border-[var(--border-subtle)] bg-[var(--bg-tertiary)] text-[var(--text-secondary)]"}`}>
      <Icon path={mdiServerNetwork} size={0.4} aria-hidden /> worker {worker}{offline ? " offline" : ""}
    </span>
  );
  return (
    <>
      <Css>{`${id(`session-origin-${session}`)}{display:none !important}`}</Css>
      <Inject anchor={id(`session-origin-${session}`)} where="after" as="span" className="shrink-0">{ring ? <Fix n={ring} tip={offline ? "Offline is said in words" : "Which machine, in words"}>{pill}</Fix> : pill}</Inject>
    </>
  );
}

// ── Settings › Workers ───────────────────────────────────────────────────────
const CMD = "npx @blackbelt-technology/pi-dashboard-worker pair https://dashboard.example";
function Pill({ w }: { w: WorkerRow }) {
  if (!w.online) return <SettingsStatusPill tone="neutral">Offline</SettingsStatusPill>;
  if (w.problem) return <SettingsStatusPill tone="error">Not taking tasks</SettingsStatusPill>;
  return free(w) ? <SettingsStatusPill tone="success">Online</SettingsStatusPill> : <SettingsStatusPill tone="info">Full</SettingsStatusPill>;
}
const TASKS = [
  { title: "Fix flaky bridge reconnect test", state: "Running", tone: "info", changes: "3 files, +42 −7", where: "node-5 · pi-agent-dashboard · from develop" },
  { title: "Rewrite docs search index", state: "Running", tone: "info", changes: "Nothing returned yet", where: "studio-mac · pi-agent-dashboard · from main" },
  { title: "Port session export to streams", state: "Worker offline", tone: "warning", changes: "5 files, +120 −31", where: "home-imac · pi-agent-dashboard · from develop" },
  { title: "Add HAR export to mock capture", state: "Finished", tone: "success", changes: "11 files, +310 −96", where: "node-5 · pi-agent-dashboard · from main" },
] as const;
const menu = [{ label: "Rename" }, { label: "Unpair", danger: true }];

export function WorkersPage({ empty, ring }: { empty?: boolean; ring?: boolean }) {
  const R = ({ n, tip, children }: { n: string; tip: string; children: ReactNode }) => (ring ? <Fix n={n} tip={tip} block>{children}</Fix> : <>{children}</>);
  return (
    <div data-testid="workers-page">
      <Css>{`${id("workers-page")} .truncate{white-space:normal}`}</Css>
      <PageHeader title="Workers" description="Other machines that run sessions for this dashboard, each in its own container." actions={<button type="button" className={BTN_PRIMARY}>Add a worker</button>} />
      {empty ? (
        <R n="7" tip="One command to get started">
          <Section title="Add your first worker" testId="workers-empty">
            <div className="text-[13px] text-[var(--text-primary)]">
              <p>Run this on the other machine. It needs git and Docker, OrbStack or Podman. You approve the pairing here.</p>
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 py-1.5">
                <code className="min-w-0 flex-1 break-all font-mono text-[12px]">{CMD}</code>
                <SettingsCopyButton text={CMD} label="Copy command" />
              </div>
            </div>
          </Section>
        </R>
      ) : (
        <>
          <R n="6a" tip="State, slots and the reason if blocked">
            <Section title={`Machines · ${WORKERS.length + 1}`} testId="workers-list">
              {[...WORKERS, UNSAFE].map((w) => (
                <ItemRow key={w.id} icon={mdiServerNetwork} title={w.id} status={<Pill w={w} />} menu={menu} testId={`worker-${w.id}`}
                  meta={!w.online ? `${w.runtime} · last seen ${w.seen}` : w.problem ? `${w.runtime} · containers there can reach your network` : `${w.runtime} · ${w.used} of ${w.total} ${w.total === 1 ? "slot" : "slots"} in use`}
                  action={w.problem ? <button type="button" className={BTN}>How to fix</button> : undefined} />
              ))}
            </Section>
          </R>
          <R n="6b" tip="Returned work is reviewed here">
            <Section title={`Tasks · ${TASKS.length}`} testId="workers-tasks">
              {TASKS.map((t) => (
                <ItemRow key={t.title} title={t.title} status={<SettingsStatusPill tone={t.tone}>{t.state}</SettingsStatusPill>} meta={`${t.changes} · ${t.where}`}
                  action={<>{t.changes === "Nothing returned yet" ? null : <button type="button" className={BTN}>Review</button>}{t.state === "Running" ? <button type="button" className={BTN}>Stop</button> : null}</>}
                  menu={t.state === "Finished" ? [{ label: "Merge" }, { label: "Push branch" }, { label: "Open pull request" }, { label: "Remove", danger: true }] : [{ label: "Open session" }, { label: "Push branch" }]} />
              ))}
            </Section>
          </R>
          <R n="6c" tip="Tools are checked before it starts">
            <Section title="Project setup" testId="workers-projects" help="Which container image a project runs in. Set here only: a file in the repository can't change it.">
              <Row label="pi-agent-dashboard" note="Image pi-worker-node:26 · needs node, pnpm, git" linkOnly><button type="button" className={BTN}>Edit</button></Row>
              <Row label="Every other project" note="The worker's own default image" linkOnly />
            </Section>
          </R>
        </>
      )}
    </div>
  );
}

/** The REAL Settings window with a Workers entry after "Other dashboards"; its page replaces the content column. */
export function SettingsWithWorkers({ start = false, empty, ring }: { start?: boolean; empty?: boolean; ring?: boolean }) {
  const [on, setOn] = useState(start);
  const col = `${id("settings-content")} [class*="max-w-[880px]"]`;
  return (
    <>
      {on ? <Css>{`${id("settings-page-header")}:not(${id("workers-page")} *),${id("other-dashboards")}{display:none !important}
${id("nav-other-dashboards")}{background:transparent !important;font-weight:400 !important;color:var(--text-secondary) !important}${id("nav-other-dashboards")}::before{display:none !important}
${id("settings-breadcrumb")}>:nth-last-child(2){display:none !important}
[data-workers-on]>:not([data-workers-host]){display:none !important}`}</Css> : null}
      <SettingsPage page="other-dashboards" />
      <Inject anchor={id("nav-other-dashboards")} where="after">
        <button type="button" data-testid="nav-workers" aria-current={on ? "page" : undefined} onClick={() => setOn(true)}
          className={`relative flex min-h-[36px] w-full cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2 text-sm transition-colors ${on ? "bg-[var(--bg-tertiary)] font-semibold text-[var(--text-primary)] before:absolute before:bottom-1.5 before:left-0 before:top-1.5 before:w-[3px] before:rounded-full before:bg-[var(--accent-primary)] before:content-['']" : "text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]"}`}>
          <Icon path={mdiServerNetwork} size={0.65} aria-hidden className="shrink-0" /><span>Workers</span>
        </button>
      </Inject>
      {on ? <Inject anchor={id("settings-breadcrumb")} where="append" as="span" className="order-last"><span className="font-semibold text-[var(--text-primary)]">Workers</span></Inject> : null}
      {on ? <ContentSwap anchor={col}><WorkersPage empty={empty} ring={ring} /></ContentSwap> : null}
    </>
  );
}
function ContentSwap({ anchor, children }: { anchor: string; children: ReactNode }) {
  useEffect(() => {
    const mark = () => {
      const h = document.querySelector("[data-workers-host]");
      if (h?.parentElement && !h.parentElement.hasAttribute("data-workers-on")) h.parentElement.setAttribute("data-workers-on", "");
    };
    mark();
    const mo = new MutationObserver(mark);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { mo.disconnect(); document.querySelector("[data-workers-on]")?.removeAttribute("data-workers-on"); };
  }, []);
  return <Inject anchor={anchor} where="prepend"><HostMark>{children}</HostMark></Inject>;
}
/** Marks the injected host element so the swap CSS keeps it and hides its siblings. */
function HostMark({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.parentElement?.setAttribute("data-workers-host", ""); }, []);
  return <div ref={ref}>{children}</div>;
}
