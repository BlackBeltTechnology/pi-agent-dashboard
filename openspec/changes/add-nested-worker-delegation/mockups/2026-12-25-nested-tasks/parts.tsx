// The task tree on Settings > Workers (two layouts), the stop dialog, the session card links and the approval question.
// Rows are the shipped settings kit; the approval is the shipped ConfirmRenderer.
import { ConfirmRenderer } from "@app/components/interactive-renderers/ConfirmRenderer.tsx";
import { BTN, ConfirmDialog, ItemRow, PageHeader, Section } from "@app/components/settings/kit/index.ts";
import { SettingsStatusPill } from "@rt/settings-fields.tsx";
import { mdiChevronDown, mdiChevronRight, mdiSourceBranch, mdiSubdirectoryArrowRight } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix } from "mock-site/kit";
import { type ReactNode, useState } from "react";
import { count, descendants, live, type Root, type TaskRow, TREES } from "./data.ts";
import { Css, id, Inject } from "./inject.tsx";

export type Layout = "open" | "folded";
const TONE = { Running: "info", Idle: "neutral", Finished: "success", "Worker offline": "warning" } as const;
const ring = (n: string | undefined, tip: string, node: ReactNode) => (n ? <Fix n={n} tip={tip} block>{node}</Fix> : node);

function Task({ t, depth, layout, onStop, rings }: { t: TaskRow; depth: number; layout: Layout; onStop: (t: TaskRow) => void; rings?: string }) {
  const kids = t.children ?? [];
  const [open, setOpen] = useState(layout === "open");
  const running = descendants(t).filter(live).length;
  const menu = [{ label: "Open session" }, ...(depth > 0 && live(t) ? [{ label: "Detach from parent" }] : []), ...(t.changes === "Nothing returned yet" ? [] : [{ label: "Push branch" }]), ...(live(t) ? [] : [{ label: "Remove", danger: true }])];
  const row = (
    <ItemRow testId={`task-${t.id}`} title={t.title} status={<SettingsStatusPill tone={TONE[t.state]}>{t.state}</SettingsStatusPill>}
      meta={`${t.changes} · ${t.worker}${t.stopsIn ? ` · ${t.stopsIn}` : ""}`} menu={menu}
      action={<>{t.changes === "Nothing returned yet" ? null : <button type="button" className={BTN}>Review</button>}{live(t) ? <button type="button" className={BTN} data-testid={`stop-${t.id}`} onClick={() => onStop(t)}>Stop</button> : null}</>} />
  );
  const toggle = layout === "folded" && kids.length ? (
    <button type="button" aria-expanded={open} data-testid={`fold-${t.id}`} onClick={() => setOpen(!open)}
      className="focus-ring mt-1 inline-flex min-h-[44px] items-center gap-1 rounded-md text-[12px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] sm:min-h-[28px]">
      <Icon path={open ? mdiChevronDown : mdiChevronRight} size={0.65} aria-hidden />{count(descendants(t).length)}{running ? `, ${running} active` : ""}
    </button>
  ) : null;
  return (
    <li className="list-none">
      {rings && depth === 1 ? ring(`${rings}b`, "Child sits under its parent", row) : row}
      {toggle && rings && depth === 0 ? ring(`${rings}c`, "Counts stay visible when closed", toggle) : toggle}
      {kids.length && open ? (
        <ul aria-label={`Child tasks of ${t.title}`} className="m-0 ml-2 mt-2 flex flex-col gap-2 border-l border-[var(--border-secondary)] p-0 pl-4">
          {kids.map((k, i) => <Task key={k.id} t={k} depth={depth + 1} layout={layout} onStop={onStop} rings={i === 0 ? rings : undefined} />)}
        </ul>
      ) : null}
    </li>
  );
}

function Tree({ r, layout, onStop, rings }: { r: Root; layout: Layout; onStop: (t: TaskRow) => void; rings?: string }) {
  if (r.task) return <ul className="m-0 p-0"><Task t={r.task} depth={0} layout={layout} onStop={onStop} rings={rings} /></ul>;
  return (
    <div>
      <div className="flex min-h-[36px] flex-wrap items-center gap-1.5 text-[13px] text-[var(--text-secondary)]">
        <span className="font-semibold text-[var(--text-primary)]">{r.session}</span><span>session on this machine</span>
      </div>
      <ul aria-label={`Child tasks of ${r.session}`} className="m-0 ml-2 mt-1 flex flex-col gap-2 border-l border-[var(--border-secondary)] p-0 pl-4">
        {(r.children ?? []).map((t) => <Task key={t.id} t={t} depth={1} layout={layout} onStop={onStop} />)}
      </ul>
    </div>
  );
}

export function StopDialog({ t, onClose }: { t: TaskRow; onClose: () => void }) {
  const n = descendants(t).filter(live).length;
  return (
    <ConfirmDialog testId="stop-dialog" title={n ? `Stop this task and ${count(n)}?` : "Stop this task?"} confirmLabel={n ? `Stop all ${n + 1}` : "Stop"} onConfirm={onClose} onCancel={onClose}
      body={<>Commits are returned to this machine first. Uncommitted files stay on the worker.{n ? " To keep a child running, detach it before you stop." : ""}</>} />
  );
}

export function TasksPage({ layout, rings }: { layout: Layout; rings?: string }) {
  const [stop, setStop] = useState<TaskRow | null>(null);
  return (
    <div data-testid="workers-page">
      <Css>{`${id("workers-page")} .truncate{white-space:normal}`}</Css>
      <PageHeader title="Workers" description="Other machines that run sessions for this dashboard, each in its own container." />
      <Section title="Tasks · 6" testId="workers-tasks" help="A child task was started by the agent of the task or session above it.">
        <div className="flex flex-col gap-4" data-testid="task-tree">
          {TREES.map((r, i) => <Tree key={r.session ?? r.task?.id} r={r} layout={layout} onStop={setStop} rings={i === 0 ? rings : undefined} />)}
        </div>
      </Section>
      {stop ? <StopDialog t={stop} onClose={() => setStop(null)} /> : null}
    </div>
  );
}

const CHIP = "focus-ring inline-flex min-h-[44px] max-w-full items-center gap-1 rounded-md text-left text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] sm:min-h-[24px]";
/** One line under a session card's facts: its parent, or how many children it has. */
export function CardLink({ session, parent, children: n, n: no }: { session: string; parent?: string; children?: number; n?: string }) {
  const node = (
    <button type="button" data-testid={`card-link-${session}`} className={CHIP} onClick={(e) => { e.stopPropagation(); if (parent) document.querySelector<HTMLElement>('[data-session-id="s-parent"]')?.click(); }}>
      <Icon path={parent ? mdiSubdirectoryArrowRight : mdiSourceBranch} size={0.55} aria-hidden className="shrink-0" />
      <span className="truncate">{parent ? `Started by ${parent}` : count(n ?? 0)}</span>
    </button>
  );
  return <Inject anchor={`[data-session-id="${session}"] ${id("session-card-meta-row")}`} where="after" className="mt-0.5 pl-1">{no ? <Fix n={no} tip={parent ? "Opens the parent session" : "Opens its child tasks"}>{node}</Fix> : node}</Inject>;
}

const noop = () => {};
export function Approval({ answered }: { answered?: boolean }) {
  return (
    <ConfirmRenderer requestId="r1" method="confirm" status={answered ? "resolved" : "pending"} result={answered ? { confirmed: true } : undefined} onRespond={noop} onCancel={noop}
      params={{ title: "Let this session send work to your workers?", message: "The agent wants to start **Measure row height on small screens** on **node-5**.\n\nThis copies the whole repository **pi-agent-dashboard** to that machine, including 3 uncommitted files. Ignored files stay here. Yes covers later child tasks of this session too." }} />
  );
}
