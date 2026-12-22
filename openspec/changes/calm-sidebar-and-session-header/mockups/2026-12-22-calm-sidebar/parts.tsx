// PROPOSED sidebar parts (mock-only code). Real sub-components are reused wherever one exists:
// AgentSpawnPicker, FolderActionsMenu, ServerSelector, ThemePicker, FocusToggle,
// status shapes + capsule counting. Every control keeps today's `data-testid`.
// Rules: one fact in one place; one icon and hue per kind of fact; a box only for the selected thing;
// zero and healthy say nothing until asked; every line is icon, value, action in the same columns.
import { AgentSpawnPicker } from "@app/components/AgentSpawnPicker.tsx";
import { ServerSelector } from "@app/components/connectivity/ServerSelector.tsx";
import { FolderActionsMenu, type FolderMenuItem } from "@app/components/folder/FolderActionsMenu.tsx";
import { HEADER_ICON_BTN, HEADER_ICON_SIZE } from "@app/components/primitives/header-icon-button.ts";
import { ContextRing } from "@app/components/session/ContextRing.tsx";
import { FocusToggle } from "@app/components/session/FocusToggle.tsx";
import { hostPressureLevel } from "@app/components/session/SessionCard.tsx";
import { laneMeta } from "@app/components/session/LaneHeader.tsx";
import { ringTier } from "@app/components/session/ring-math.ts";
import { SessionTitleMenu } from "@app/components/session/SessionTitleMenu.tsx";
import { LayoutModeSwitch } from "@app/components/split/LayoutModeSwitch.tsx";
import { createInitialState } from "@app/lib/chat/event-reducer.ts";
import { PiLogo } from "@app/components/primitives/PiLogo.tsx";
import { ThemePicker } from "@app/components/settings/ThemePicker.tsx";
import { countStatusCapsule, deriveStatusShape, type StatusShape, statusShapeIcon } from "@app/lib/session/session-status-visuals.ts";
import { type LaneId, LOCATION_LANE_ORDER, STATUS_LANE_ORDER } from "@blackbelt-technology/pi-dashboard-shared/session-group-by.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import {
  mdiAccountGroupOutline, mdiAlertCircleOutline, mdiDeleteOutline, mdiLoading, mdiRestore, mdiSitemapOutline, mdiRemoteDesktop, mdiAlertOutline, mdiShieldAlertOutline, mdiTextBoxCheckOutline, mdiViewGridPlusOutline, mdiArchiveOutline, mdiCheck, mdiCheckboxMarkedOutline, mdiClipboardTextOutline, mdiClockOutline, mdiConsoleLine, mdiFileCompare, mdiRadioboxMarked, mdiTagOutline, mdiWrenchOutline, mdiBookOpenVariant, mdiBroom, mdiChevronDown, mdiChevronRight, mdiClose, mdiCog,
  mdiDotsVertical, mdiEyeOffOutline, mdiFilterVariant, mdiFolderPlusOutline, mdiGraphOutline, mdiMagnify,
  mdiPin, mdiPlus, mdiServerOutline, mdiSourceBranch, mdiSourceBranchPlus, mdiTarget, mdiTimerCogOutline, mdiTrashCanOutline,
} from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fragment, type ReactNode, useMemo, useRef, useState } from "react";
import { DISCORD_PATH } from "./discord.ts";
import { ARCHIVED, ARCHIVED_COUNT, CHANGES, CONTEXT, ERRORS, FAILED_IDS, FLOW, FOLDER_GIT, GIT, GOAL, INIT_FAILED, INIT_RUNNING, PINNED, QUESTIONS, RESUME_ERRORS, RETRY, SESSIONS, WARNED, WORKING, WORKSPACES } from "./data.ts";
import { ViewMenu } from "./today.tsx";

const noop = () => {};
const leaf = (cwd: string) => cwd.split("/").pop() ?? cwd;
const groupOf = (s: DashboardSession) => s.gitWorktree?.mainPath ?? s.cwd;
const shapeOf = (s: DashboardSession) => deriveStatusShape(s, { hasError: FAILED_IDS.has(s.id) });
const Grip = () => (
  <svg viewBox="0 0 7 13" width="7" height="13" fill="var(--grip-dot)" aria-hidden="true" className="absolute left-1 top-3"><circle cx="1.5" cy="1.5" r="1.5" /><circle cx="1.5" cy="6.5" r="1.5" /><circle cx="1.5" cy="11.5" r="1.5" /><circle cx="5.5" cy="1.5" r="1.5" /><circle cx="5.5" cy="6.5" r="1.5" /><circle cx="5.5" cy="11.5" r="1.5" /></svg>
);
/** The one action at the end of a line: link colour, so it never reads as a label or a value. */
const ACTION = "focus-ring inline-flex min-h-6 items-center gap-1 whitespace-nowrap rounded text-[12px] tabular-nums text-[var(--link)] hover:underline";
type Kind = "branch" | "change" | "tasks" | "tools" | "process" | "tags";
/** One icon and one hue per kind of fact, the same in folders, cards and the chat header. */
const KIND: Record<Kind, { word: string; icon: string; fg: string }> = {
  branch: { word: "Branch", icon: mdiSourceBranch, fg: "text-[var(--accent-blue-text)]" },
  change: { word: "OpenSpec", icon: mdiClipboardTextOutline, fg: "text-[var(--accent-purple-text)]" },
  tasks: { word: "Tasks", icon: mdiCheckboxMarkedOutline, fg: "text-[var(--accent-green-text)]" },
  tools: { word: "Tools", icon: mdiWrenchOutline, fg: "text-[var(--text-secondary)]" },
  process: { word: "Process", icon: mdiConsoleLine, fg: "text-[var(--accent-yellow-text)]" },
  tags: { word: "Tags", icon: mdiTagOutline, fg: "text-[var(--text-secondary)]" },
};
const TEXT_BTN = "focus-ring inline-flex min-h-6 items-center rounded text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline";

type RowState = StatusShape | "review";
const stateOf = (s: DashboardSession): RowState => (s.unread && shapeOf(s) === "idle" ? "review" : shapeOf(s));
const SHAPE: Record<RowState, { cls: string; word: string }> = {
  "needs-you": { cls: "text-[var(--status-needs-you)]", word: "Needs you" },
  error: { cls: "text-[var(--status-error)]", word: "Failed" },
  working: { cls: "text-[var(--status-working)]", word: "Working" },
  notice: { cls: "text-[var(--status-notice)]", word: "Notice" },
  idle: { cls: "text-[var(--text-tertiary)]", word: "Idle" },
  review: { cls: "text-[var(--status-unread)]", word: "To review" },
  ended: { cls: "text-[var(--text-tertiary)]", word: "Ended" },
};
function StateGlyph({ shape }: { shape: RowState }) {
  return (
    <span className={`inline-flex size-4 shrink-0 items-center justify-center ${SHAPE[shape].cls}`} title={SHAPE[shape].word}>
      <Icon path={shape === "review" ? mdiRadioboxMarked : (statusShapeIcon[shape] ?? "")} size={0.5} aria-hidden="true" />
      <span className="sr-only">{SHAPE[shape].word}</span>
    </span>
  );
}

const age = (s: DashboardSession) => {
  const m = Math.max(0, Math.round((Date.now() - (s.lastActivityAt ?? s.startedAt)) / 60_000));
  return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
};
/** Context use: a small ring and the number, on the chat header ring's scale (`ringTier`). */
function ContextPct({ s }: { s: DashboardSession }) {
  const u = CONTEXT.get(s.id);
  if (!u) return null;
  const pct = Math.round((u.tokens / u.contextWindow) * 100);
  const tier = ringTier(pct);
  const hue = tier === "neutral" ? "var(--text-secondary)" : `var(--accent-${tier})`;
  const word = tier === "red" ? "font-semibold text-[var(--accent-red-text)]" : tier === "orange" ? "font-semibold text-[var(--accent-orange-text)]" : "";
  return (
    <span data-testid="context-usage-bar" title={`${pct}% context used (${u.tokens.toLocaleString("en")} / ${u.contextWindow.toLocaleString("en")})`}
      className={`inline-flex items-center justify-end gap-1 ${word}`}>
      <span aria-hidden="true" className="size-2.5 rounded-full [mask:radial-gradient(circle,transparent_2.5px,black_3px)]" style={{ background: `conic-gradient(${hue} ${pct}%, var(--border-strong) 0)` }} />
      {pct}%
    </span>
  );
}
const Cost = ({ s }: { s: DashboardSession }) => (s.cost ? <span>${s.cost.toFixed(2)}</span> : null);
const model = (s: DashboardSession) => s.model?.split("/").pop();

const FACTS = "text-[11px] leading-4 tabular-nums text-[var(--text-secondary)]";
const changeOf = (s: DashboardSession) => CHANGES.find((c) => c.name === s.attachedProposal);
const PHASE: Record<string, string> = { explore: "Exploring", propose: "Proposing", apply: "Applying", archive: "Archiving" };
/** Which change a session works on: always by name, on every row. The branch follows as an icon only, its name is one click away. */
function ChangeLine({ s, className = "" }: { s: DashboardSession; className?: string }) {
  const c = changeOf(s);
  if (!c && !s.gitWorktree) return null;
  const branch = <Icon path={mdiSourceBranch} size={0.45} aria-hidden="true" className={KIND.branch.fg} />;
  return (
    <div className={`${FACTS} flex items-center gap-1 ${className}`} data-testid="session-card-git-row">
      {c ? (
        <>
          <Icon path={KIND.change.icon} size={0.45} aria-hidden="true" className={`shrink-0 ${KIND.change.fg}`} />
          <span className="min-w-0 truncate" title={`OpenSpec change ${c.name}`} data-testid="attached-badge">{c.name}</span>
          {s.gitWorktree && <span className="shrink-0" title={`In worktree ${s.gitBranch}`}>{branch}<span className="sr-only">in worktree {s.gitBranch}</span></span>}
          <span className="ml-auto shrink-0 pl-2">{c.completedTasks} of {c.totalTasks} tasks</span>
        </>
      ) : <>{branch}<span className="min-w-0 truncate">{s.gitBranch}</span></>}
    </div>
  );
}

/** Today's dirty pill and Commit button open the same dialog: one control. */
function CommitButton({ status, testId = "git-dirty-pill" }: { status?: DashboardSession["gitStatus"]; testId?: string }) {
  if (!status || (!status.dirtyCount && !status.ahead)) return null;
  return (
    <button type="button" data-testid={testId} title={`${status.dirtyCount} uncommitted, ${status.ahead} to push. Commit changes`} className={ACTION}>
      Commit {status.dirtyCount}{status.ahead ? <span>↑{status.ahead}</span> : null}
    </button>
  );
}

/** What a plugin puts on a card: its own icon and words, always neutral; colour stays with the core kinds and warnings. */
interface PluginLine { word: string; icon: string; text: string; testId: string; action?: string; more?: { text: string; action: string } }
function pluginLines(s: DashboardSession): PluginLine[] {
  const all: (PluginLine | false)[] = [
    s.id === "p-flow" && { word: "Flow", icon: mdiSitemapOutline, text: `${FLOW.name}, ${FLOW.done} of ${FLOW.total} agents`, testId: "flow-badge", action: "Abort", more: { text: "1 question waiting", action: "Ask session" } },
    s.id === "p-goal" && { word: "Goal", icon: mdiTarget, text: `Turn ${GOAL.turnsUsed} of ${GOAL.maxTurns}: ${GOAL.goal}`, testId: "goal-chip" },
    "agent-teams-lead" in s && { word: "Team", icon: mdiAccountGroupOutline, text: "Team lead", testId: "team-badge" },
    s.kind === "automation" && { word: "Automation", icon: mdiTimerCogOutline, text: `Automation ${s.automationRun?.name}`, testId: "automation-badge" },
  ];
  return all.filter((x) => x !== false);
}

/** One fact per line in fixed columns: what kind (icon + hue), its value, the one action. Same grid in folders and cards.
 *  `more` = a second line of the same fact: the icon is not repeated. */
function Line({ kind, children, action, more = false }: { kind: Kind | PluginLine; children: ReactNode; action?: ReactNode; more?: boolean }) {
  const k = typeof kind === "string" ? KIND[kind] : { ...kind, fg: "text-[var(--text-secondary)]" };
  return (
    <div className="grid min-h-6 grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-x-2 text-[12px] max-md:min-h-11" data-line={k.word}>
      {more ? <span /> : (
        <span className={`inline-flex items-center justify-center ${k.fg}`} title={k.word}><Icon path={k.icon} size={0.6} aria-hidden="true" /><span className="sr-only">{k.word}</span></span>
      )}
      <span className="flex min-w-0 items-center gap-x-3 text-[var(--text-primary)]" data-line-value>{children}</span>
      <span className="flex justify-end">{action}</span>
    </div>
  );
}
const VALUE_BTN = "focus-ring inline-flex min-h-6 min-w-0 items-center whitespace-nowrap rounded text-[12px] text-[var(--text-primary)] hover:underline";

// ---------------------------------------------------------------- folder / worktree tools
interface Tool { id: string; testId: string; icon: string; label: string; value: string; say?: string; actions?: { label: string; testId: string }[] }
/** `say` = the warning shown while closed; every tool is listed, with its actions, behind More. */
const TOOLS: Tool[] = [
  { id: "kb", testId: "folder-kb-open-settings", icon: mdiBookOpenVariant, label: "Knowledge base", value: "37 stale", say: "37 stale docs", actions: [{ label: "Resolve", testId: "kb-stale-resolve" }, { label: "Reindex", testId: "folder-kb-card-reindex" }] },
  { id: "mcp", testId: "mcp-folder-pill", icon: mdiServerOutline, label: "MCP", value: "3 servers, 1 off", say: "1 MCP off" },
  { id: "automation", testId: "folder-automation-open-board", icon: mdiTimerCogOutline, label: "Automations", value: "2 tasks" },
  { id: "goals", testId: "folder-goals-open-board", icon: mdiTarget, label: "Goals", value: "None yet" },
  { id: "codegraph", testId: "folder-codegraph-open", icon: mdiGraphOutline, label: "Code graph", value: "31,902 symbols", actions: [{ label: "Reindex", testId: "folder-codegraph-card-action" }] },
];
const WORKTREE_TOOLS = TOOLS.filter((t) => ["kb", "mcp", "codegraph"].includes(t.id));

function ToolLines({ tools, defaultOpen = false }: { tools: Tool[]; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const toggle = (
    <button type="button" aria-expanded={open} aria-label={open ? "Hide tools" : "Show all tools"} onClick={() => setOpen((o) => !o)} data-testid="tools-toggle" className={ACTION}>
      {open ? "Less" : "More"}<Icon path={open ? mdiChevronDown : mdiChevronRight} size={0.5} aria-hidden="true" />
    </button>
  );
  return (
    <div data-testid="tools-lines">
      <Line kind="tools" action={toggle}>
        {open ? <span className="text-[var(--text-secondary)]">{tools.length} available</span> : tools.filter((t) => t.say).map((t) => (
          <button key={t.id} type="button" data-testid={t.testId} className={`${VALUE_BTN} gap-1 !text-[var(--accent-orange-text)]`} title={`${t.label}: ${t.value}`}>
            <Icon path={t.icon} size={0.5} aria-hidden="true" className="shrink-0" />{t.say}
          </button>
        ))}
      </Line>
      {open && (
        <ul className="m-0 mb-1 list-none rounded-md bg-[var(--bg-tertiary)] px-2 py-1" data-testid="tools-list">
          {tools.map((t) => (
            <li key={t.id} className="flex min-h-7 items-center gap-2 text-[12px]">
              <Icon path={t.icon} size={0.55} aria-hidden="true" className={`shrink-0 ${t.say ? "text-[var(--accent-orange-text)]" : "text-[var(--text-secondary)]"}`} />
              <button type="button" data-testid={t.testId} className={VALUE_BTN}>{t.label}</button>
              <span className={`min-w-0 flex-1 truncate ${t.say ? "text-[var(--accent-orange-text)]" : "text-[var(--text-secondary)]"}`}>{t.value}</span>
              {t.actions?.map((a) => <button key={a.testId} type="button" data-testid={a.testId} className={ACTION}>{a.label}</button>)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- session row
function RowActions({ s }: { s: DashboardSession }) {
  const cls = "focus-ring inline-flex size-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]";
  const canArchive = shapeOf(s) === "idle" || shapeOf(s) === "error";
  return (
    <>
      {canArchive && <button type="button" className={cls} title="Archive session" aria-label="Archive session" data-testid="session-archive-btn"><Icon path={mdiArchiveOutline} size={0.6} /></button>}
      <button type="button" className={cls} title="Exit pi session" aria-label="Exit pi session" data-testid="session-close-btn"><Icon path={mdiClose} size={0.6} /></button>
      <button type="button" className={cls} title="Session actions (same menu as today, also on right-click)" aria-label="Session actions" data-testid={`session-actions-trigger-${s.id}`}><Icon path={mdiDotsVertical} size={0.6} /></button>
    </>
  );
}

/** Tag chips on theme tints (stable per name). The shipped `TagChip` palette is fixed for dark: 1.2 to 1.6:1 in light. */
const TAG_TINTS = [
  "border-[var(--tint-blue-border)] bg-[var(--tint-blue-bg)] text-[var(--tint-blue-fg)]",
  "border-[var(--tint-purple-border)] bg-[var(--tint-purple-bg)] text-[var(--tint-purple-fg)]",
  "border-[var(--tint-green-border)] bg-[var(--tint-green-bg)] text-[var(--tint-green-fg)]",
];
const Tags = ({ tags }: { tags: string[] }) => (
  <span className="flex min-w-0 flex-wrap gap-1.5">
    {tags.map((t) => <span key={t} className={`rounded-full border px-2 py-px text-[11px] ${TAG_TINTS[[...t].reduce((n, c) => n + c.charCodeAt(0), 0) % TAG_TINTS.length]}`}>#{t}</span>)}
  </span>
);

/** Everything the selected session carries: one line per kind, absent when there is nothing. */
function Detail({ s: full, focus }: { s: DashboardSession; focus: boolean }) {
  // Focus hides a line by hiding its card section (same ids as Settings, Session cards); the process line stays.
  const s = focus ? { ...full, gitWorktree: undefined, attachedProposal: undefined, tags: [] } : full;
  const c = changeOf(s);
  const plugins = focus ? [] : pluginLines(s);
  if (!s.gitWorktree && !s.attachedProposal && !s.processes?.length && !s.tags?.length && !plugins.length) return null;
  return (
    <div className="relative z-10 mt-1.5 border-t border-[var(--border-secondary)] pt-1.5" data-testid="session-detail">
      {s.gitWorktree && <Line kind="branch" action={<CommitButton status={s.gitStatus} />}><span className="truncate" title={`Worktree ${s.gitBranch}`}>{s.gitBranch}</span></Line>}
      {c && (
        <>
          <Line kind="change" action={<span className="text-[var(--text-secondary)]">{PHASE[s.openspecPhase ?? ""]}</span>}>
            <button type="button" title={`Open the proposal of ${c.name}`} data-testid="attached-badge" className={`${VALUE_BTN} font-medium`}><span className="truncate">{c.name}</span></button>
          </Line>
          <Line kind="change" more>{["Proposal", "Design", "Specs"].map((w) => (
            <button key={w} type="button" title={`${w} of ${c.name}: written`} data-testid={`stepper-segment-${w.toLowerCase()}`} className={VALUE_BTN}>
              <Icon path={mdiCheck} size={0.45} aria-hidden="true" className="mr-0.5 shrink-0 text-[var(--accent-green-text)]" />{w}
            </button>
          ))}</Line>
          <Line kind="tasks" action={<button type="button" disabled data-testid="stepper-segment-archive" title="Archive the change when all tasks are done" className="min-h-6 text-[12px] text-[var(--text-muted)]">Archive</button>}>
            <button type="button" data-testid="stepper-segment-tasks" className={`${VALUE_BTN} shrink-0 tabular-nums`}>{c.completedTasks} of {c.totalTasks} tasks</button>
            <span aria-hidden="true" className="h-1.5 min-w-4 flex-1 overflow-hidden rounded-full bg-[var(--border-secondary)]"><span className="block h-full rounded-full bg-[var(--accent-green)]" style={{ width: `${(c.completedTasks / c.totalTasks) * 100}%` }} /></span>
          </Line>
        </>
      )}
      {s.gitWorktree && <ToolLines tools={WORKTREE_TOOLS} />}
      {plugins.map((p) => (
        <Fragment key={p.word}>
          <Line kind={p} action={p.action && <button type="button" className={ACTION}>{p.action}</button>}><button type="button" data-testid={p.testId} title={`Open ${p.word.toLowerCase()}`} className={VALUE_BTN}><span className="truncate">{p.text}</span></button></Line>
          {p.more && <Line kind={p} more action={<button type="button" className={ACTION}>{p.more.action}</button>}><span className="truncate text-[var(--accent-orange-text)]">{p.more.text}</span></Line>}
        </Fragment>
      ))}
      {!!s.processes?.length && <Line kind="process" action={<button type="button" data-testid="process-summary-line" className={ACTION}>Manage</button>}><span className="truncate">pnpm dev <span className="ml-1 text-[var(--text-secondary)]">19 min</span></span></Line>}
      {!!s.tags?.length && <Line kind="tags"><span data-card-part="tags"><Tags tags={s.tags} /></span></Line>}
    </div>
  );
}

/** The one sentence under a title: what the session is doing, asks, or why it stopped. */
function happening(s: DashboardSession, brief = false): string | null {
  const shape = shapeOf(s);
  if (shape === "ended") return s.closedReason === "process_gone" ? "The pi process is gone, it did not close cleanly" : s.closedReason === "manual" ? "Closed by you" : null;
  if (RETRY.has(s.id)) return `Retrying, attempt ${RETRY.get(s.id)}`;
  if (shape === "working") return s.currentTool ? `Running ${s.currentTool}` : "Thinking";
  if (shape === "needs-you") return brief ? "Waiting for your answer" : (QUESTIONS.find((q) => q.sessionId === s.id)?.preview ?? "Waiting for your answer");
  if (shape === "error") return brief ? "Failed" : (ERRORS[s.id] ?? "Failed");
  if (s.processes?.length) return `${s.processes.length} background process still running`;
  return null;
}
/** Something is wrong around the session: one line per warning, icon + words, absent when healthy. */
function Warnings({ s }: { s: DashboardSession }) {
  const p = s.hostPressure ? hostPressureLevel(s, Date.now()) : null;
  const list = [
    p && { id: `session-host-pressure-${s.id}`, bad: p.state === "unresponsive", text: `${p.state === "unresponsive" ? "Not responding" : "Host slow"} for ${Math.round((p.silenceMs ?? 0) / 60_000)} min` },
    s.piBelowFloor && { id: "pi-below-floor-warning", bad: false, text: `Upgrade pi: ${s.piVersion} is below ${s.piBelowFloor.minimum}` },
    RESUME_ERRORS.has(s.id) && { id: "resume-error-banner", bad: true, text: `Could not resume: ${RESUME_ERRORS.get(s.id)}`, dismiss: true },
    s.cwdMissing && { id: "cwd-gone-pill", bad: true, text: "Its folder no longer exists" },
  ].filter((x) => !!x);
  return list.map((w) => (
    <div key={w.id} data-testid={w.id} className={`flex items-center gap-1 text-[12px] leading-[1.4] ${w.bad ? "text-[var(--accent-red-text)]" : "text-[var(--accent-orange-text)]"}`}>
      <Icon path={mdiAlertOutline} size={0.5} aria-hidden="true" className="shrink-0 self-start mt-0.5" /><span className="min-w-0 flex-1">{w.text}</span>
      {"dismiss" in w && w.dismiss && <button type="button" data-testid="resume-error-dismiss" title="Dismiss" aria-label="Dismiss" className="focus-ring relative z-20 inline-flex size-6 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-hover)] max-md:size-11"><Icon path={mdiClose} size={0.5} aria-hidden="true" /></button>}
    </div>
  ));
}
/** A phone never expands a row in the list, so the process sheet and the tags stay on the row, as on today's phone card. */
function PhoneExtras({ s }: { s: DashboardSession }) {
  const n = s.processes?.length ?? 0;
  if (!n && !s.tags?.length) return null;
  return (
    <div className="mt-0.5 flex items-center gap-3 md:hidden">
      {!!s.tags?.length && <span data-card-part="tags"><Tags tags={s.tags} /></span>}
      {n > 0 && <button type="button" data-testid="background-drawer-chip" title="Background processes" className={`${ACTION} relative z-20 ml-auto min-h-11`}><Icon path={KIND.process.icon} size={0.5} aria-hidden="true" />{n} process</button>}
    </div>
  );
}
/** Where it runs, when that is not "pi, here", and what is queued. */
function origin(s: DashboardSession): string[] {
  const queued = (s.pendingQueues?.steering.length ?? 0) + (s.pendingQueues?.followUp.length ?? 0);
  return [s.driver === "acp" && `${s.acpAgentId} (ACP)`, s.originDeviceId && `on ${s.originDeviceId}`, s.movedTo && `moved to ${s.movedTo.endpoint ?? s.movedTo.instanceId}`, queued > 0 && `${queued} queued`].filter((x): x is string => !!x);
}

/** Title, then what is happening, then quiet facts. Same order and same right edge on every row. */
export function SessionRow({ s, selected, onSelect, hover = false, brief = false, focus = false }: { s: DashboardSession; selected: boolean; onSelect: (id: string) => void; hover?: boolean; brief?: boolean; focus?: boolean }) {
  const shape = shapeOf(s);
  const loud = selected || shape === "needs-you" || shape === "error";
  const sentence = happening(s, brief);
  return (
    <li data-session-id={s.id} className={`group/row relative rounded-md py-2 pl-4 pr-2 ${selected ? "bg-[var(--bg-secondary)] outline outline-1 -outline-offset-1 outline-[var(--accent)]" : hover ? "bg-[var(--bg-hover)]" : "hover:bg-[var(--bg-hover)]"}`}>
      <span data-testid="drag-handle-session" title="Drag to reorder" className="absolute inset-y-0 left-0 z-10 w-3 cursor-grab opacity-0 group-hover/row:opacity-100"><Grip /></span>
      <div className="flex gap-1.5">
        <span className="flex h-5 shrink-0 items-center"><StateGlyph shape={stateOf(s)} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex h-5 items-center gap-2">
            <button type="button" onClick={() => onSelect(s.id)} aria-current={selected ? "true" : undefined}
              className={`focus-ring min-w-0 flex-1 truncate rounded text-left text-[13px] after:absolute after:inset-0 after:content-[''] ${shape === "ended" ? "text-[var(--text-secondary)]" : "text-[var(--text-primary)]"} ${loud ? "font-semibold" : "font-medium"}`}>{s.name}</button>
            <span className={`${FACTS} shrink-0 ${hover ? "hidden" : "group-hover/row:hidden group-focus-within/row:hidden pointer-coarse:hidden max-md:!inline"}`} title="Last activity">{age(s)}</span>
            <span className={`relative z-20 shrink-0 items-center ${hover ? "flex" : "hidden group-hover/row:flex group-focus-within/row:flex pointer-coarse:flex max-md:!hidden"}`}><RowActions s={s} /></span>
          </div>
          {sentence && <p className="m-0 line-clamp-2 text-[12px] leading-[1.4] text-[var(--text-primary)]" data-testid="session-card-status-row">{sentence}</p>}
          <Warnings s={s} />
          <div className={`${FACTS} mt-0.5 grid grid-cols-[minmax(0,1fr)_3rem_2.75rem] gap-x-1`} data-testid="session-card-meta-row">
            <span className="truncate" title={s.model}>{model(s)}{s.thinkingLevel ? ` (${s.thinkingLevel})` : ""}</span>
            <span className="text-right"><ContextPct s={s} /></span>
            <span className="text-right"><Cost s={s} /></span>
          </div>
          {origin(s).length > 0 && <div className={`${FACTS} flex items-center gap-1`} data-testid="session-origin"><Icon path={mdiRemoteDesktop} size={0.45} aria-hidden="true" className="shrink-0" /><span className="min-w-0 truncate">{origin(s).join(", ")}</span></div>}
          {!selected && !focus && <ChangeLine s={s} />}
          {!selected && !focus && pluginLines(s).map((p) => (
            <div key={p.word} className={`${FACTS} flex items-center gap-1`} data-testid={p.testId}><Icon path={p.icon} size={0.45} aria-hidden="true" className="shrink-0" /><span className="min-w-0 truncate">{p.text}</span>{p.more && <span className="ml-auto shrink-0 text-[var(--accent-orange-text)]">{p.more.text}</span>}</div>
          ))}
          {!focus && <PhoneExtras s={s} />}
          {selected && <Detail s={s} focus={focus} />}
        </div>
      </div>
    </li>
  );
}

// ---------------------------------------------------------------- directory
const CAP: { key: "needsYou" | "error" | "working" | "idle"; shape: StatusShape; test: string; word: string }[] = [
  { key: "needsYou", shape: "needs-you", test: "needs-you", word: "waiting on you" }, { key: "error", shape: "error", test: "error", word: "failed" },
  { key: "working", shape: "working", test: "working", word: "working" }, { key: "idle", shape: "idle", test: "idle", word: "idle" },
];
function Counts({ cwd, sessions, withIdle, onPick }: { cwd: string; sessions: DashboardSession[]; withIdle: boolean; onPick: (id: string) => void }) {
  const c = countStatusCapsule(sessions, { errorSessionIds: FAILED_IDS, widgetBar: () => false });
  return (
    <span className="flex shrink-0 items-center" data-testid={`folder-status-capsule-${cwd}`}>
      {CAP.filter((x) => c[x.key] > 0 && (withIdle || x.key !== "idle")).map((x) => {
        const label = `${c[x.key]} ${x.word}`;
        const inner = <><span className={SHAPE[x.shape].cls}><Icon path={statusShapeIcon[x.shape] ?? ""} size={0.42} aria-hidden="true" /></span>{c[x.key]}</>;
        const cls = "inline-flex min-h-6 min-w-6 items-center justify-center gap-0.5 rounded px-1 text-[11px] tabular-nums text-[var(--text-secondary)]";
        return x.key === "idle"
          ? <span key={x.key} role="img" aria-label={label} title={label} className={cls}>{inner}</span>
          : <button key={x.key} type="button" title={`${label}, go to first`} aria-label={`${label}, go to first`} data-testid={`folder-capsule-seg-${x.test}-${cwd}`} onClick={() => onPick(c.firstIds[x.key] ?? "")} className={`focus-ring hover:bg-[var(--bg-hover)] ${cls}`}>{inner}</button>;
      })}
    </span>
  );
}

export interface FolderNotice { tone: "info" | "warning" | "error"; icon: string; text: string; short: string; action: string; testId: string; dismiss?: boolean; log?: string; second?: string; spin?: boolean }
const TONE = {
  info: { box: "border-[var(--severity-info-border)] bg-[var(--severity-info-bg)] text-[var(--severity-info-fg)]", fg: "text-[var(--accent-blue-text)]" },
  warning: { box: "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]", fg: "text-[var(--accent-orange-text)]" },
  error: { box: "border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)]", fg: "text-[var(--accent-red-text)]" },
};
/** The folder cannot go on until you act: the only tinted box in the sidebar. Icon, one sentence, one action. */
function NoticeBox({ n }: { n: FolderNotice }) {
  const btn = "focus-ring inline-flex min-h-7 shrink-0 items-center rounded px-1 text-[12px] font-semibold underline max-md:min-h-11";
  return (
    <div role="region" aria-label="Folder action" data-testid={n.testId} className={`my-1 flex items-center gap-2 rounded-md border px-2 py-1 text-[12px] ${TONE[n.tone].box}`}>
      <Icon path={n.icon} size={0.6} aria-hidden="true" className={`shrink-0 ${n.spin ? "animate-spin motion-reduce:animate-none" : ""}`} />
      <span className="min-w-0 flex-1">{n.text}{n.log && <span className="block truncate font-mono text-[11px]" title={n.log}>{n.log}</span>}</span>
      {n.second && <button type="button" className={btn}>{n.second}</button>}
      <button type="button" className={btn}>{n.action}</button>
      {n.dismiss && <button type="button" aria-label="Dismiss" title="Dismiss" className={`${btn} min-w-7 justify-center`}><Icon path={mdiClose} size={0.5} aria-hidden="true" /></button>}
    </div>
  );
}
export const NOTICES: Record<string, FolderNotice> = {
  [PINNED[0] as string]: { tone: "error", icon: mdiAlertCircleOutline, text: "Session did not start: tmux is not installed.", short: "Start failed", action: "Details", testId: "spawn-error-banner", dismiss: true },
  [PINNED[1] as string]: { tone: "warning", icon: mdiShieldAlertOutline, text: "The init hook needs your trust before it can run.", short: "Trust needed", action: "Review", testId: "folder-banner-retrust" },
  [PINNED[2] as string]: { tone: "info", icon: mdiTextBoxCheckOutline, text: "Not a pi project yet.", short: "Setup needed", action: "Set up", testId: "folder-banner-setup" },
};

export const INIT_NOTICES: Record<string, FolderNotice> = {
  [PINNED[0] as string]: { tone: "info", icon: mdiLoading, spin: true, text: "Setting up this checkout, 48 s", log: INIT_RUNNING.lastLine, short: "Setting up", action: "Log", testId: "worktree-init-chip" },
  [PINNED[1] as string]: { tone: "error", icon: mdiAlertCircleOutline, text: `Setup failed (${INIT_FAILED.code}): ${INIT_FAILED.message}.`, short: "Setup failed", second: "Log", action: "Retry", testId: "worktree-init-error" },
};

// ---- lanes (Group by)
export type GroupBy = "status" | "location";
const laneOf = (s: DashboardSession, by: GroupBy): LaneId => {
  if (by === "location") return s.gitWorktree ? "worktrees" : "main";
  const st = stateOf(s);
  return st === "needs-you" || st === "error" || st === "working" || st === "review" ? st : "idle";
};
/** A lane is a small heading: glyph, word, count, fold. No rail; its rows line up with an ungrouped list. */
function Lane({ lane, sub, sessions, folded = false, children }: { lane: LaneId; sub?: string; sessions: DashboardSession[]; folded?: boolean; children: ReactNode }) {
  const [closed, setClosed] = useState(folded);
  const m = laneMeta(lane);
  return (
    <section aria-label={m.label} data-lane={lane}>
      <button type="button" aria-expanded={!closed} onClick={() => setClosed((c) => !c)} data-testid={`lane-toggle-${lane}`}
        className="focus-ring flex min-h-7 w-full items-center gap-1.5 rounded pl-4 pr-2 text-left text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] max-md:min-h-11">
        <span aria-hidden="true" className="inline-flex size-4 shrink-0 items-center justify-center" style={{ color: m.color }}><Icon path={m.icon} size={0.5} /></span>
        <span className="font-semibold">{m.label}</span>
        <span className="tabular-nums">{sessions.length}</span>
        {sub && <span className="min-w-0 truncate">{sub}</span>}
        <Icon path={closed ? mdiChevronRight : mdiChevronDown} size={0.5} aria-hidden="true" className="ml-auto shrink-0" />
      </button>
      {!closed && children}
    </section>
  );
}

/** An archived session is out of the way: one line, open by name, restore or delete at the end. */
function ArchivedRows() {
  const btn = "focus-ring relative z-20 inline-flex size-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] max-md:size-11";
  return (
    <ul className="m-0 flex list-none flex-col p-0 pl-1.5 max-md:pl-0">
      {ARCHIVED.map((a) => (
        <li key={a.id} data-testid="archived-session-row" className="relative flex min-h-8 items-center gap-1.5 rounded-md pl-4 pr-2 hover:bg-[var(--bg-hover)] max-md:min-h-11">
          <span className="inline-flex size-4 shrink-0 items-center justify-center text-[var(--text-secondary)]" title="Archived"><Icon path={mdiArchiveOutline} size={0.5} aria-hidden="true" /><span className="sr-only">Archived</span></span>
          <button type="button" className="focus-ring min-w-0 flex-1 truncate rounded text-left text-[13px] text-[var(--text-secondary)] after:absolute after:inset-0 after:content-['']">{a.name}</button>
          <span className={`${FACTS} shrink-0`}>{new Date(a.endedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
          <span className="flex shrink-0"><button type="button" className={btn} title="Restore session" aria-label={`Restore ${a.name}`} data-testid="session-unarchive-btn"><Icon path={mdiRestore} size={0.6} aria-hidden="true" /></button><button type="button" className={btn} title="Delete archived session" aria-label={`Delete ${a.name}`} data-testid="archived-delete-btn"><Icon path={mdiDeleteOutline} size={0.6} aria-hidden="true" /></button></span>
        </li>
      ))}
    </ul>
  );
}

const MENU: FolderMenuItem[] = [
  { id: "directory-settings", group: "directory", label: "Folder settings", icon: mdiCog, onSelect: noop },
  { id: "cleanup-broken", group: "directory", label: "Clean up broken (2)", icon: mdiBroom, onSelect: noop },
  { id: "remove-from-sidebar", group: "directory", label: "Remove from sidebar", icon: mdiTrashCanOutline, tone: "danger", onSelect: noop },
];

export function Directory({ cwd, collapsed, onToggle, selected, onSelect, toolsOpen, brief, rows = true, notice, groupBy, focus = false, endedOpen = false }: {
  cwd: string; collapsed: boolean; onToggle: () => void; selected: string; onSelect: (id: string) => void; toolsOpen?: boolean; brief?: boolean; rows?: boolean; notice?: FolderNotice; groupBy?: GroupBy; focus?: boolean; endedOpen?: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const all = SESSIONS.filter((s) => groupOf(s) === cwd);
  const live = all.filter((s) => s.status !== "ended");
  const past = all.filter((s) => s.status === "ended");
  const archived = cwd === PINNED[0] ? ARCHIVED_COUNT : 0;
  const [openPast, setOpenPast] = useState<"ended" | "archived" | null>(endedOpen ? "ended" : null);
  const list = (items: DashboardSession[]) => <ul className="m-0 flex list-none flex-col gap-0.5 p-0 pl-1.5 max-md:pl-0">{items.map((s) => <SessionRow key={s.id} s={s} selected={selected === s.id} onSelect={onSelect} brief={brief} focus={focus} />)}</ul>;
  const lanes = groupBy && (groupBy === "status" ? STATUS_LANE_ORDER : LOCATION_LANE_ORDER).map((lane: LaneId) => ({ lane, items: live.filter((s) => laneOf(s, groupBy) === lane) })).filter((l) => l.items.length > 0);
  return (
    <section aria-label={leaf(cwd)} className="border-t border-[var(--border-subtle)] px-1.5 py-1 first:border-t-0">
      <div className="group/dir relative flex min-h-8 items-center gap-1 max-md:min-h-11">
        <span data-testid="drag-handle-pinned" title="Drag to reorder" className="absolute -left-1.5 inset-y-0 w-3 cursor-grab opacity-0 group-hover/dir:opacity-100"><Grip /></span>
        <button type="button" data-testid="folder-toggle-btn" aria-expanded={!collapsed} aria-label={collapsed ? `Expand ${leaf(cwd)}` : `Collapse ${leaf(cwd)}`} onClick={onToggle}
          className="focus-ring inline-flex size-6 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
          <Icon path={collapsed ? mdiChevronRight : mdiChevronDown} size={0.6} aria-hidden="true" />
        </button>
        <a href="#home" onClick={(e) => e.preventDefault()} title={cwd} data-testid={`folder-header-name-${cwd}`} className="focus-ring min-w-0 flex-1 truncate rounded text-[13px] font-semibold leading-6 text-[var(--text-primary)] hover:underline">{leaf(cwd)}</a>
        <span title="Pinned" role="img" aria-label="Pinned" data-testid={`folder-pinned-indicator-${cwd}`} className="shrink-0 text-[var(--text-secondary)]"><Icon path={mdiPin} size={0.45} aria-hidden="true" /></span>
        {notice && collapsed && <button type="button" onClick={onToggle} title={notice.text} data-testid="folder-banner-chip" className={`focus-ring inline-flex min-h-6 shrink-0 items-center gap-1 rounded px-1 text-[12px] hover:underline ${TONE[notice.tone].fg}`}><Icon path={notice.icon} size={0.5} aria-hidden="true" />{notice.short}</button>}
        <Counts cwd={cwd} sessions={all} withIdle={false} onPick={onSelect} />
        {collapsed && !notice && live.length > 0 && <button type="button" onClick={onToggle} title={`${live.length} sessions, show them`} aria-label={`${live.length} sessions, show them`} data-testid={`folder-compact-count-${cwd}`} className="focus-ring inline-flex min-h-6 min-w-6 shrink-0 items-center justify-center rounded text-[12px] tabular-nums text-[var(--text-secondary)] hover:underline max-md:min-h-11 max-md:min-w-11">{live.length}</button>}
        <FolderActionsMenu cwd={cwd} items={MENU} open={menu} onOpenChange={setMenu} />
      </div>
      {!collapsed && (
        <>
          {!focus && <div className="pl-7 pr-2">
            {notice && <NoticeBox n={notice} />}
            <Line kind="branch" action={cwd === PINNED[0] && <CommitButton status={FOLDER_GIT} testId="group-commit-btn" />}>
              <button type="button" data-testid="git-branch-btn" title="Switch branch" className={VALUE_BTN}><span className="truncate">{(GIT as Record<string, string>)[cwd]}</span></button>
            </Line>
            {cwd === PINNED[0] && <Line kind="change"><button type="button" data-testid="folder-openspec-open-board" title="Open the OpenSpec board" className={VALUE_BTN}>{CHANGES.length} open changes</button></Line>}
            <ToolLines tools={TOOLS} defaultOpen={toolsOpen} />
            <div className="mb-1.5 mt-2 flex items-center gap-2">
              <div className="shrink-0">
                <AgentSpawnPicker cwd={cwd} onSpawn={noop} testId="folder-spawn-session-btn" title="New pi session" className="focus-ring flex h-8 items-center justify-center rounded-md border border-[var(--border-secondary)] px-2.5 max-md:h-11 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"><Icon path={mdiPlus} size={0.6} aria-hidden="true" className="text-[var(--accent-green-text)]" />New session</AgentSpawnPicker>
              </div>
              <button type="button" data-testid="folder-spawn-worktree-btn" title="New pi session in a git worktree" className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[12px] max-md:h-11 font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"><Icon path={mdiSourceBranchPlus} size={0.6} aria-hidden="true" className="text-[var(--accent-orange-text)]" />New worktree</button>
            </div>
          </div>}
          {rows && (lanes ? lanes.map((l) => (
            <Lane key={l.lane} lane={l.lane} sessions={l.items} sub={l.lane === "main" ? (GIT as Record<string, string>)[cwd] : undefined}>{list(l.items)}</Lane>
          )) : list(live))}
          {rows && !focus && (past.length > 0 || archived > 0) && (
            <div className="ml-7 flex items-center gap-4">
              {([["ended", past.length, `folder-ended-toggle-${cwd}`], ["archived", archived, `folder-archive-toggle-${cwd}`]] as const).filter(([, n]) => n > 0).map(([k, n, id]) => (
                <button key={k} type="button" aria-expanded={openPast === k} data-testid={id} onClick={() => setOpenPast((o) => (o === k ? null : k))} className={`${TEXT_BTN} min-h-7 max-md:min-h-11`}><Icon path={openPast === k ? mdiChevronDown : mdiChevronRight} size={0.5} aria-hidden="true" />{n} {k}</button>
              ))}
            </div>
          )}
          {rows && openPast === "ended" && list(past)}
          {rows && openPast === "archived" && <ArchivedRows />}
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- sidebar header / footer
function FilterPanel() {
  const chip = "focus-ring inline-flex min-h-7 items-center gap-1 rounded-md border border-[var(--border-secondary)] px-2 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]";
  const row = (label: string, body: ReactNode) => <div className="flex items-center gap-2"><span className="w-12 shrink-0 text-[12px] text-[var(--text-secondary)]">{label}</span><span className="flex flex-wrap gap-1">{body}</span></div>;
  return (
    <div className="absolute right-2 top-full z-popover mt-1 flex w-[290px] flex-col gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5 shadow-xl" data-testid="filter-funnel-panel">
      {row("Search", <><button type="button" aria-pressed="true" data-testid="search-scope-sessions" className={`${chip} !border-[var(--accent)] bg-[var(--accent-soft)] !text-[var(--text-primary)]`}>Sessions</button><button type="button" aria-pressed="false" data-testid="search-scope-folders" className={chip}>Folders</button></>)}
      {row("Show", <><button type="button" data-testid="search-include-archive" className={chip}><Icon path={mdiArchiveOutline} size={0.5} aria-hidden="true" />Archived</button><button type="button" data-testid="show-hidden-toggle" className={chip}><Icon path={mdiEyeOffOutline} size={0.5} aria-hidden="true" />Hidden</button></>)}
      {row("Tags", ["plugins", "q4", "docs"].map((t) => <button key={t} type="button" className={chip}>#{t}</button>))}
      {row("Phase", <button type="button" className={chip}>apply</button>)}
    </div>
  );
}

const Server = () => <ServerSelector servers={[]} currentHost="localhost" currentPort={8000} connected onSwitch={noop} />;
const Settings = () => <button type="button" title="Settings" aria-label="Settings" data-testid="settings-btn" className={HEADER_ICON_BTN}><Icon path={mdiCog} size={HEADER_ICON_SIZE} /></button>;
const Discord = () => <a href="#discord" onClick={(e) => e.preventDefault()} title="Join our Discord" aria-label="Join our Discord" data-testid="discord-btn" className={HEADER_ICON_BTN}><Icon path={DISCORD_PATH} size={HEADER_ICON_SIZE} /></a>;
const Home = () => <button type="button" title="Home" aria-label="Home" className="focus-ring inline-flex size-7 shrink-0 items-center justify-center rounded-md text-[var(--accent-primary)]"><PiLogo size={22} /></button>;

const MENU_ITEM = "focus-ring flex min-h-9 w-full items-center gap-2 px-3 text-left text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] max-md:min-h-11";
export function SidebarHeader({ filterOpen = false, addOpen = false, query, filters = 0 }: { filterOpen?: boolean; addOpen?: boolean; query?: string; filters?: number }) {
  const [filter, setFilter] = useState(filterOpen);
  const [add, setAdd] = useState(addOpen);
  return (
    <div className="@container relative border-b border-[var(--border-primary)] px-2 py-1.5 max-md:[&_a]:size-11 max-md:[&_button:not([role=menuitem])]:min-h-11 max-md:[&_button:not([role=menuitem])]:min-w-11 max-md:[&_label]:h-11">
      <div data-testid="header-app-bar" className="mb-1.5 flex min-h-8 items-center gap-1">
        <Home />
        <Discord />
        <span aria-hidden="true" className="h-4 w-px bg-[var(--border-secondary)]" />
        <ThemePicker />
        <FocusToggle />
        <span className="ml-auto" />
        <Server />
        <Settings />
      </div>
      <div className="flex items-center gap-1" data-testid="header-filter-bar">
        <label className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-primary)] px-2 text-[var(--text-secondary)] focus-within:border-[var(--accent)]">
          <Icon path={mdiMagnify} size={0.6} aria-hidden="true" className="shrink-0" />
          <input type="search" defaultValue={query} placeholder="Find a session" aria-label="Search sessions across folders" data-testid="session-search-input" className="w-full min-w-0 bg-transparent text-[12px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)]" />
        </label>
        <button type="button" aria-haspopup="dialog" aria-expanded={filter} onClick={() => setFilter((f) => !f)} title="Filter: archived, hidden, tags, phase" aria-label={`Filters, ${filters} on`} data-testid="filter-funnel-btn" className={HEADER_ICON_BTN}><Icon path={mdiFilterVariant} size={HEADER_ICON_SIZE} />{filters > 0 && <span data-testid="filter-funnel-badge" className="absolute -right-0.5 -top-0.5 min-w-[15px] rounded-full bg-[var(--accent-solid)] px-1 text-center text-[11px] font-semibold leading-[15px] text-white">{filters}</span>}</button>
        <button type="button" aria-haspopup="menu" aria-expanded={add} onClick={() => setAdd((a) => !a)} title="Add folder or workspace" aria-label="Add folder or workspace" data-testid="dashboard-add-btn" className={HEADER_ICON_BTN}><Icon path={mdiFolderPlusOutline} size={HEADER_ICON_SIZE} /></button>
        {add && (
          <div role="menu" className="absolute right-2 top-full z-popover mt-1 min-w-[200px] rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] py-1 shadow-xl">
            <button type="button" role="menuitem" data-testid="dashboard-add-folder-btn" className={MENU_ITEM}><Icon path={mdiFolderPlusOutline} size={0.65} aria-hidden="true" />Add folder</button>
            <button type="button" role="menuitem" data-testid="dashboard-new-workspace-btn" className={MENU_ITEM}><Icon path={mdiViewGridPlusOutline} size={0.65} aria-hidden="true" />New workspace</button>
          </div>
        )}
      </div>
      {filter && <FilterPanel />}
    </div>
  );
}

// ---------------------------------------------------------------- waiting on you
/** Questions, failures and finished-but-unread sessions from every folder: the rows of today's question pill plus failures. */
export function Waiting({ onSelect }: { onSelect: (id: string) => void }) {
  const rank = (s: DashboardSession) => (shapeOf(s) === "needs-you" ? 0 : shapeOf(s) === "error" ? 1 : s.unread ? 2 : 3);
  const items = SESSIONS.filter((s) => rank(s) < 3).sort((a, b) => rank(a) - rank(b));
  return (
    <section aria-label="Waiting on you" className="border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] px-1.5 pb-1.5 pt-2" data-testid="waiting-section">
      <h2 className="m-0 px-2 pb-1 text-[12px] font-semibold text-[var(--text-secondary)]">Waiting on you ({items.length})</h2>
      <ul className="m-0 flex list-none flex-col p-0">
        {items.map((s) => (
          <li key={s.id} className="relative flex gap-1.5 rounded-md px-2 py-1.5 hover:bg-[var(--bg-hover)]">
            <span className="flex h-5 shrink-0 items-center"><StateGlyph shape={stateOf(s)} /></span>
            <div className="min-w-0 flex-1">
              <div className="flex h-5 items-center gap-3">
                <button type="button" onClick={() => onSelect(s.id)} className="focus-ring min-w-0 flex-1 truncate rounded text-left text-[13px] font-semibold text-[var(--text-primary)] after:absolute after:inset-0 after:content-['']">{s.name}</button>
                <span className="shrink-0 text-[11px] text-[var(--text-secondary)]">{leaf(groupOf(s))}</span>
              </div>
              <div className="flex items-center gap-3">
                <p className="m-0 line-clamp-2 min-w-0 flex-1 text-[12px] leading-[1.4] text-[var(--text-primary)]">{rank(s) === 2 ? "Finished, not read yet" : happening(s)}</p>
                {rank(s) === 0 && <button type="button" data-testid="waiting-answer" className="focus-ring relative z-10 h-8 shrink-0 rounded-md border px-2.5 max-md:h-11 text-[12px] font-semibold tint-action-purple">Answer</button>}
              </div>
              <ChangeLine s={s} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------- chat header
const Divider = () => <span aria-hidden="true" className="h-4 w-px shrink-0 bg-[var(--border-secondary)]" />;
/** Three groups with a divider between them: which session, how it runs, what it belongs to. Then the tools. */
export function ChatHeader() {
  const state = useMemo(() => createInitialState(), []);
  return (
    <div data-testid="session-header" className="flex min-h-12 items-center gap-2.5 border-b border-[var(--border-primary)] px-4 text-[12px] text-[var(--text-secondary)]">
      <span className="flex min-w-0 shrink-[0.1] items-center"><SessionTitleMenu name={WORKING.name ?? ""} buttonRef={useRef(null)} onRename={noop} onReveal={noop} onEditTags={noop} onReload={noop} /></span>
      <Divider />
      <ContextRing usage={CONTEXT.get(WORKING.id)} breakdown={state.contextBreakdown} onOpenDetails={noop} />
      <span className="inline-flex shrink-0 items-center gap-1 tabular-nums" title="Running for 2h 0m, pi 0.68.1"><Icon path={mdiClockOutline} size={0.55} aria-hidden="true" />2h 0m</span>
      <Divider />
      <button type="button" data-testid="chat-header-change" title="externalize-flows-plugin: applying, 12 of 19 tasks. Open the proposal" className={`${TEXT_BTN} min-w-0 gap-1 !text-[var(--text-primary)]`}><Icon path={KIND.change.icon} size={0.55} aria-hidden="true" className={`shrink-0 ${KIND.change.fg}`} /><span className="truncate">{WORKING.attachedProposal}</span></button>
      <span className="ml-auto" />
      <button type="button" data-testid="changed-files-chip" title="Changed files" className={`${TEXT_BTN} shrink-0 gap-1.5 !text-[var(--text-primary)]`}><Icon path={mdiFileCompare} size={0.55} aria-hidden="true" className={KIND.branch.fg} />14 files <span className="tabular-nums text-[var(--accent-green-text)]">+612</span><span className="tabular-nums text-[var(--accent-red-text)]">-1204</span></button>
      <LayoutModeSwitch />
      <ViewMenu iconOnly />
    </div>
  );
}

// ---------------------------------------------------------------- close-ups + whole sidebar
export function RowsCloseUp() {
  const [selected, setSelected] = useState(WORKING.id);
  return (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-1.5">
      {SESSIONS.slice(0, 4).map((s) => <SessionRow key={s.id} s={s} selected={selected === s.id} onSelect={setSelected} />)}
      <li className="px-4 pb-1 pt-3 text-[12px] text-[var(--text-secondary)]">Pointer over a row, or keyboard focus in it:</li>
      <SessionRow s={SESSIONS[2] as DashboardSession} selected={false} onSelect={noop} hover />
    </ul>
  );
}

interface FoldersProps { rows?: boolean; toolsOpen?: boolean; brief?: boolean; notices?: boolean; groupBy?: GroupBy; cwds?: string[]; open?: string[]; phone?: boolean; focus?: boolean; endedOpen?: boolean; given?: Record<string, FolderNotice> }
function Folders({ focus, endedOpen, given = NOTICES, rows, toolsOpen, brief, notices, groupBy, cwds = PINNED, open = PINNED.slice(0, 1), phone }: FoldersProps) {
  // On a phone a tap opens the session; nothing expands in the list.
  const [selected, setSelected] = useState(rows === false || phone ? "" : WORKING.id);
  const [opened, setOpened] = useState(() => new Set(open));
  const toggle = (cwd: string) => setOpened((p) => { const n = new Set(p); if (!n.delete(cwd)) n.add(cwd); return n; });
  return <>{cwds.map((cwd) => <Directory key={cwd} cwd={cwd} rows={rows} toolsOpen={toolsOpen} brief={brief} groupBy={groupBy} focus={focus} endedOpen={endedOpen} notice={notices ? given[cwd] : undefined} collapsed={!opened.has(cwd)} onToggle={() => toggle(cwd)} selected={selected} onSelect={phone ? noop : setSelected} />)}</>;
}
export const NoticesCloseUp = () => <Folders rows={false} notices open={PINNED} />;
export const NoticesFolded = () => <Folders rows={false} notices open={[]} />;
export const LanesCloseUp = ({ groupBy }: { groupBy: GroupBy }) => <Folders groupBy={groupBy} cwds={PINNED.slice(0, 1)} />;
export const WarnedCloseUp = () => <ul className="m-0 flex list-none flex-col gap-0.5 p-1.5">{WARNED.map((s) => <SessionRow key={s.id} s={s} selected={false} onSelect={noop} />)}</ul>;

const TWO = PINNED.slice(0, 2);
export const InitCloseUp = () => <Folders rows={false} notices given={INIT_NOTICES} cwds={TWO} open={TWO} />;
export const InitFolded = () => <Folders rows={false} notices given={INIT_NOTICES} cwds={TWO} open={[]} />;
export const RowsOf = ({ sessions, selected = "" }: { sessions: DashboardSession[]; selected?: string }) => <ul className="m-0 flex list-none flex-col gap-0.5 p-1.5">{sessions.map((s) => <SessionRow key={s.id} s={s} selected={s.id === selected} onSelect={noop} />)}</ul>;
export const EndedCloseUp = () => <Folders cwds={PINNED.slice(0, 1)} endedOpen brief />;

/** The sparse view: a saved Focus profile that hides folder lines, tools, change, tags and buttons. */
export const FocusSidebar = () => (
  <div className="flex h-full w-full flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]" data-testid="focus-sidebar">
    <SidebarHeader />
    <Waiting onSelect={noop} />
    <div className="min-h-0 flex-1 overflow-y-auto"><Folders brief focus /></div>
  </div>
);

/** Search: only folders with a match, their matching sessions (ended included), then archived matches. */
export function SearchSidebar({ query, empty = false }: { query: string; empty?: boolean }) {
  const hit = (s: DashboardSession) => !empty && (s.name ?? "").toLowerCase().includes(query);
  const groups = PINNED.map((cwd) => ({ cwd, items: SESSIONS.filter((s) => groupOf(s) === cwd && hit(s)) })).filter((g) => g.items.length > 0);
  return (
    <div className="bg-[var(--bg-primary)] text-[var(--text-primary)]" data-testid="search-sidebar">
      <SidebarHeader query={query} filters={empty ? 0 : 1} />
      {groups.map((g) => (
        <section key={g.cwd} aria-label={leaf(g.cwd)} className="border-t border-[var(--border-subtle)] px-1.5 py-1 first:border-t-0">
          <div className="flex min-h-8 items-center gap-2 px-2"><a href="#home" onClick={(e) => e.preventDefault()} title={g.cwd} className="focus-ring min-w-0 flex-1 truncate rounded text-[13px] font-semibold leading-6 hover:underline">{leaf(g.cwd)}</a><span className={FACTS}>{g.items.length} found</span></div>
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">{g.items.map((s) => <SessionRow key={s.id} s={s} selected={false} onSelect={noop} />)}</ul>
          {g.cwd === PINNED[0] && <><h3 className="m-0 px-4 pb-0.5 pt-2 text-[12px] font-semibold text-[var(--text-secondary)]" data-testid="archive-matches">Archived ({ARCHIVED.length})</h3><ArchivedRows /></>}
        </section>
      ))}
      {empty && (
        <div className="px-4 py-4 text-[12px]" data-testid="folder-search-empty">
          <p className="m-0 text-[13px] font-semibold">No session matches "{query}"</p>
          <p className="m-0 mt-0.5 text-[var(--text-secondary)]">Archived sessions were not searched.</p>
          <div className="mt-1 flex gap-4"><button type="button" className={ACTION}>Search archived too</button><button type="button" className={ACTION}>Clear search</button></div>
        </div>
      )}
    </div>
  );
}

/** A workspace is a heading over its folders: name, count, its own add and menu. Folders keep their look inside. */
function Workspace({ w, folded = false }: { w: (typeof WORKSPACES)[number]; folded?: boolean }) {
  const [closed, setClosed] = useState(folded);
  const icon = "focus-ring inline-flex size-6 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] max-md:size-11";
  return (
    <section aria-label={`Workspace ${w.name}`} className="border-t border-[var(--border-primary)] first:border-t-0">
      <div className="group/ws relative flex min-h-8 items-center gap-1 bg-[var(--bg-secondary)] px-1.5" data-testid={`workspace-header-${w.id}`}>
        <span data-testid={`workspace-drag-handle-${w.id}`} title="Drag to reorder" className="absolute inset-y-0 left-0 w-3 cursor-grab opacity-0 group-hover/ws:opacity-100"><Grip /></span>
        <button type="button" aria-expanded={!closed} aria-label={`${closed ? "Expand" : "Collapse"} workspace ${w.name}`} data-testid={`workspace-toggle-${w.id}`} onClick={() => setClosed((c) => !c)} className={icon}><Icon path={closed ? mdiChevronRight : mdiChevronDown} size={0.6} aria-hidden="true" /></button>
        <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[var(--text-secondary)]" title="Double-click to rename" data-testid={`workspace-name-${w.id}`}>{w.name}<span className="ml-1.5 font-normal tabular-nums">{w.folders.length}</span></span>
        {closed && <Counts cwd={w.id} sessions={SESSIONS.filter((s) => w.folders.includes(groupOf(s)))} withIdle onPick={noop} />}
        <button type="button" title={`Add folder to ${w.name}`} aria-label={`Add folder to ${w.name}`} data-testid={`workspace-add-folder-btn-${w.id}`} className={icon}><Icon path={mdiFolderPlusOutline} size={0.6} aria-hidden="true" /></button>
        <button type="button" title="Rename or delete workspace" aria-label={`Actions for workspace ${w.name}`} data-testid={`workspace-menu-btn-${w.id}`} className={icon}><Icon path={mdiDotsVertical} size={0.6} aria-hidden="true" /></button>
      </div>
      {!closed && <Folders rows={false} cwds={w.folders} />}
    </section>
  );
}
export const WorkspacesCloseUp = ({ folded = false }: { folded?: boolean }) => <>{WORKSPACES.map((w, i) => <Workspace key={w.id} w={w} folded={folded && i === 0} />)}</>;

export const DirectoryCloseUp = ({ toolsOpen }: { toolsOpen?: boolean }) => <Folders rows={false} toolsOpen={toolsOpen} />;

export function CalmSidebar({ phone = false }: { phone?: boolean }) {
  return (
    <div className="flex h-full w-full flex-col border-r border-[var(--border-primary)] bg-[var(--bg-primary)] text-[var(--text-primary)]" data-testid="calm-sidebar">
      <SidebarHeader />
      <Waiting onSelect={noop} />
      <div className="min-h-0 flex-1 overflow-y-auto" data-testid="session-list-scroll"><Folders brief phone={phone} /></div>
    </div>
  );
}
