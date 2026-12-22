// MOCK-ONLY parts for the docked team panel (change: agent-teams-docked-panel). Not production code.
// Real pieces: `ChatView` (transcript + mail cards via the host claim path), `MinimalChatView` (member drill-down,
// same adapter target as FlowAgentDetail), `SettingsStatusPill` through teams-status, `SessionCard` shell around it.
// Stand-ins (marked in ui-plan.md): the composer strip (CommandInput needs a live socket) and the flows panel strip.
import { ChatView } from "@app/components/chat/ChatView.tsx";
import { makeToolContext } from "@app/components/tool-renderers/make-tool-context.tsx";
import { type ChatMessage, createInitialState } from "@app/lib/chat/event-reducer.ts";
import { MinimalChatView } from "@blackbelt-technology/pi-dashboard-client-utils/minimal-chat";
import { mdiArrowLeft, mdiChevronDown, mdiChevronUp, mdiClose, mdiOpenInNew, mdiRobotOutline, mdiSend, mdiStopCircleOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import type { SnapshotMember } from "@teams/shared/snapshot.ts";
import type { TeamUiSnapshot } from "@teams/shared/ui-protocol.ts";
import { Fix, Issue } from "mock-site/kit";
import { type ReactNode, useMemo, useState } from "react";
import { LEAD_CWD, LEAD_SESSION, T0, chatMailRows } from "./teams-fixtures";
import { MemberStatusPill, TeamStatusPill } from "./teams-status";

const ctx = makeToolContext({ cwd: LEAD_CWD, sessionId: LEAD_SESSION });

// ---------------------------------------------------------------- derived (the shared view-model, design D2)

export function useTeamSummary(snap: TeamUiSnapshot) {
  const live = snap.members.filter((m) => m.status !== "gone" && m.status !== "failed");
  const working = snap.members.filter((m) => m.status === "busy").length;
  const done = snap.tasks.filter((t) => t.status === "completed").length;
  const taskOf = (name: string) => snap.tasks.find((t) => t.owner === name && t.status === "in_progress")?.title;
  return { live: live.length, working, done, total: snap.tasks.length, taskOf };
}

// ---------------------------------------------------------------- chip (composer-context-group claim)

export function TeamChip({ snap, expanded, onToggle }: { snap: TeamUiSnapshot; expanded: boolean; onToggle: () => void }) {
  const { working } = useTeamSummary(snap);
  return (
    <button
      type="button"
      data-testid="team-chip"
      aria-expanded={expanded}
      aria-controls="team-panel"
      onClick={onToggle}
      className="inline-flex min-h-6 items-center gap-1 rounded-full border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
    >
      <Icon path={mdiRobotOutline} size={0.6} aria-hidden="true" />
      <span>Team</span>
      <span className="text-[var(--text-secondary)]">· {working} working</span>
      <Icon path={expanded ? mdiChevronDown : mdiChevronUp} size={0.55} aria-hidden="true" />
    </button>
  );
}

// ---------------------------------------------------------------- panel (content-header-sticky claim)

const iconBtn =
  "inline-flex h-6 w-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]";

function MemberRow({ m, task, selected, onOpen }: { m: SnapshotMember; task?: string; selected: boolean; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        data-testid={`team-row-${m.name}`}
        aria-label={`Open ${m.name}, ${m.role}`}
        aria-current={selected ? "true" : undefined}
        onClick={onOpen}
        className={`flex min-h-8 w-full items-center gap-2 rounded px-2 py-1 text-left text-xs hover:bg-[var(--bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${selected ? "bg-[var(--bg-tertiary)]" : ""}`}
      >
        <MemberStatusPill status={m.status} />
        <span className="font-semibold text-[var(--text-primary)]">{m.name}</span>
        <span className="text-[var(--text-secondary)]">{m.role}</span>
        {task ? <span className="min-w-0 flex-1 truncate text-[var(--text-secondary)]">· {task}</span> : <span className="flex-1" />}
      </button>
    </li>
  );
}

export interface PanelProps {
  snap: TeamUiSnapshot;
  collapsed: boolean;
  onCollapse: () => void;
  selected?: string;
  onOpenMember: (name: string) => void;
  /** Max height of the member list in px (the row shrinks and scrolls inside, design D1). */
  listMax?: number;
  rings?: boolean;
}

export function TeamPanel({ snap, collapsed, onCollapse, selected, onOpenMember, listMax = 176, rings }: PanelProps) {
  const sum = useTeamSummary(snap);
  const body = (
    <section id="team-panel" data-testid="team-panel" aria-label={`Team ${snap.name}`} className="border-b border-[var(--border-secondary)] bg-[var(--bg-secondary)]">
      <div className="flex min-h-9 items-center gap-2 px-3 py-1 text-xs">
        <Icon path={mdiRobotOutline} size={0.7} className="text-[var(--text-secondary)]" aria-hidden="true" />
        <span className="truncate font-semibold text-[var(--text-primary)]">{snap.name}</span>
        <TeamStatusPill status={snap.status} />
        <span className="hidden truncate text-[var(--text-secondary)] sm:inline">
          {sum.live} members · {sum.working} working · {sum.done}/{sum.total} tasks
        </span>
        <span className="flex-1" />
        <a href="#full" data-testid="team-open-full" className={iconBtn} aria-label="Open full team view" title="Open full view">
          <Icon path={mdiOpenInNew} size={0.65} aria-hidden="true" />
        </a>
        {snap.viewerCanControl && (snap.status === "active" || snap.status === "starting" || snap.status === "orphaned") ? (
          <button type="button" className={iconBtn} aria-label="Shut down team" title="Shut down team">
            <Icon path={mdiStopCircleOutline} size={0.65} aria-hidden="true" />
          </button>
        ) : null}
        <button type="button" data-testid="team-collapse" className={iconBtn} aria-expanded={!collapsed} aria-controls="team-members" aria-label={collapsed ? "Expand team panel" : "Collapse team panel"} onClick={onCollapse}>
          <Icon path={collapsed ? mdiChevronDown : mdiChevronUp} size={0.7} aria-hidden="true" />
        </button>
      </div>
      {collapsed ? null : (
        <ul id="team-members" data-testid="team-members" className="m-0 flex list-none flex-col gap-0.5 overflow-y-auto px-1 pb-1" style={{ maxHeight: listMax }}>
          {snap.members.map((m) => (
            <MemberRow key={m.name} m={m} task={sum.taskOf(m.name)} selected={selected === m.name} onOpen={() => onOpenMember(m.name)} />
          ))}
        </ul>
      )}
    </section>
  );
  return rings ? (
    <Fix n={1} tip="Team panel docked above the chat" block>
      {body}
    </Fix>
  ) : (
    body
  );
}

// ---------------------------------------------------------------- stand-ins

/** MOCK-ONLY: the flows panel strip, so the two-sticky-panels budget can be shown (real FlowDashboard needs flow events). */
export function FlowStrip() {
  return (
    <section aria-label="Flow review-pipeline" className="flex min-h-9 items-center gap-2 border-b border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 py-1 text-xs">
      <span className="font-semibold text-[var(--text-primary)]">review-pipeline</span>
      <span className="rounded border border-[var(--border-secondary)] px-1.5 text-[var(--text-secondary)]">● step 3/5 · security-scan</span>
      <span className="flex-1" />
      <span className="text-[var(--text-secondary)]">AUTO · Abort</span>
    </section>
  );
}

/** MOCK-ONLY composer strip (CommandInput needs a live socket). Chip lives where `composer-context-group` renders. */
export function ComposerStand({ chip, compact, to = "the lead" }: { chip?: ReactNode; compact?: boolean; to?: string }) {
  return (
    <div className="border-t border-[var(--border-secondary)] bg-[var(--bg-primary)] p-2" data-testid="composer-stand">
      <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-2">
        <div className="min-h-5 text-sm text-[var(--text-secondary)]">Message {to}…</div>
        <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          {compact ? null : <span className="rounded-full border border-[var(--border-secondary)] px-2 py-0.5">claude-opus-4-1</span>}
          {chip}
          <span className="flex-1" />
          <span className={iconBtn}>
            <Icon path={mdiSend} size={0.7} aria-hidden="true" />
          </span>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- chat (real ChatView)

export function Chat({ memberName }: { memberName?: string }) {
  const state = useMemo(() => {
    const s = createInitialState();
    const first = memberName
      ? `[agent-teams] You are ${memberName}. Task #4: implement the status-map table.`
      : "Start a team: alice builds the status table, scout collects real mail samples, bob reviews.";
    s.messages.push({ id: "u1", role: "user", content: first, timestamp: T0 - 12 * 60_000 } as ChatMessage);
    const rows = chatMailRows().filter((r) => (memberName ? r.label === "message" || r.label === "task assigned" : ["message", "broadcast (urgent)", "idle", "notice (5 items)"].includes(r.label)));
    rows.forEach((r, i) =>
      s.messages.push({ id: `c${i}`, role: "custom", customType: r.customType, content: r.body, groupId: "other", timestamp: T0 - (10 - i) * 60_000 } as ChatMessage),
    );
    return s;
    // biome-ignore lint/correctness/useExhaustiveDependencies: rows fixed per pane
  }, [memberName]);
  return (
    <div className="min-h-0 flex-1 overflow-hidden bg-[var(--bg-primary)] text-[var(--text-primary)]" data-testid={memberName ? "member-chat" : "lead-chat"}>
      <ChatView sessionId={LEAD_SESSION} state={state} toolContext={ctx} />
    </div>
  );
}

// ---------------------------------------------------------------- member drill-down (Phase A, read-only)

export function MemberReadOnly({ m, onBack }: { m: SnapshotMember; onBack: () => void }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[var(--bg-primary)]" data-testid="member-readonly">
      <MinimalChatView
        title={`${m.name} · ${m.role}`}
        subtitle={m.sessionId ? `session ${m.sessionId.slice(0, 8)}` : "in-process subagent"}
        status={m.status === "busy" ? "running" : m.status === "failed" ? "error" : "complete"}
        mode="inline"
        onBack={onBack}
        meta={{ modelName: m.model?.split("/")[1], tokens: { input: 41200, output: 5800 }, cost: "$0.4210" }}
        entries={[
          { kind: "text", text: "Reading the status table before changing it." },
          { kind: "tool", toolName: "read", input: { path: "packages/client/src/lib/status-map.ts" }, output: "export const STATUS = …" },
          { kind: "thinking", text: "Neutral pair is 4.1:1 in light; needs a different token." },
          { kind: "tool", toolName: "edit", input: { path: "packages/client/src/lib/status-map.ts" }, output: "1 edit applied" },
          { kind: "text", text: "Table updated; running the contrast test next." },
        ]}
        footer={<div className="border-t border-[var(--border-secondary)] px-3 py-1.5 text-xs text-[var(--text-secondary)]">Read-only view. Message this member through the lead.</div>}
      />
    </div>
  );
}

// ---------------------------------------------------------------- live member pane (Phase B)

export function MemberLivePane({ m, onClose }: { m: SnapshotMember; onClose: () => void }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col border-l border-[var(--border-secondary)]" data-testid="member-live">
      <div className="flex min-h-9 items-center gap-2 border-b border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 text-xs">
        <span className="font-semibold">{m.name}</span>
        <span className="text-[var(--text-secondary)]">{m.role}</span>
        <MemberStatusPill status={m.status} />
        <span className="flex-1" />
        <button type="button" className={iconBtn} aria-label={`Close ${m.name} chat`} onClick={onClose}>
          <Icon path={mdiClose} size={0.65} aria-hidden="true" />
        </button>
      </div>
      <Chat memberName={m.name} />
      <ComposerStand compact to={m.name} />
    </div>
  );
}

// ---------------------------------------------------------------- the chat column of a team session

export interface ColumnProps {
  snap: TeamUiSnapshot;
  collapsed?: boolean;
  drill?: string;
  live?: boolean;
  /** Also render the flows strip (two sticky panels). */
  withFlow?: boolean;
  listMax?: number;
  /** Draw the Fix rings (Proposed pane). */
  rings?: boolean;
  /** `today`: no panel, no chip. */
  today?: boolean;
  /** Chat column only (phone): no panel, chip routes. */
  phone?: boolean;
  chipRing?: boolean;
}

export function TeamColumn({ snap, collapsed: c0 = false, drill: d0, live, withFlow, listMax, rings, today, phone, chipRing }: ColumnProps) {
  const [collapsed, setCollapsed] = useState(c0);
  const [drill, setDrill] = useState<string | undefined>(d0);
  const member = snap.members.find((m) => m.name === drill);
  const chip = today ? null : (
    <TeamChip snap={snap} expanded={phone ? false : !collapsed} onToggle={() => setCollapsed((v) => !v)} />
  );
  const chipNode = chip && chipRing ? (
    <Fix n={2} tip="Chip toggles the panel">
      {chip}
    </Fix>
  ) : chip;
  const lead = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {today || phone ? null : (
        <div className="flex min-h-0 shrink flex-col overflow-y-auto" style={{ maxHeight: "46%" }}>
          {withFlow ? <FlowStrip /> : null}
          <TeamPanel snap={snap} collapsed={collapsed} onCollapse={() => setCollapsed((v) => !v)} selected={drill} onOpenMember={setDrill} listMax={listMax} rings={rings} />
        </div>
      )}
      {drill && member && !live ? (
        rings ? (
          <Fix n={3} tip="Member opens read-only, with Back" block>
            <div className="flex min-h-0 flex-1 flex-col"><MemberReadOnly m={member} onBack={() => setDrill(undefined)} /></div>
          </Fix>
        ) : (
          <MemberReadOnly m={member} onBack={() => setDrill(undefined)} />
        )
      ) : (
        <Chat />
      )}
      <ComposerStand chip={chipNode} compact={phone} />
    </div>
  );
  return (
    <div className="flex h-full min-h-0 bg-[var(--bg-primary)] text-[var(--text-primary)]" data-testid="team-column">
      {lead}
      {live && member ? (
        rings ? (
          <Fix n={4} tip="Session-backed member as live chat pane" block>
            <div className="flex h-full min-h-0 min-w-0 flex-1"><MemberLivePane m={member} onClose={() => setDrill(undefined)} /></div>
          </Fix>
        ) : (
          <MemberLivePane m={member} onClose={() => setDrill(undefined)} />
        )
      ) : null}
    </div>
  );
}

/** Issue-ringed today column: the only team entry is the badge on the sidebar card. */
export function TodayColumn({ snap }: { snap: TeamUiSnapshot }) {
  return (
    <Issue n={1} tip="No team status in the chat; leave it for the route" block>
      <TeamColumn snap={snap} today />
    </Issue>
  );
}

export const BackLink = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick} className={iconBtn} aria-label="Back">
    <Icon path={mdiArrowLeft} size={0.7} aria-hidden="true" />
  </button>
);
