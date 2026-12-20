// MOCK-ONLY sidebar variants for team sessions (change: agent-teams-docked-panel). Real `SessionCard`s and
// `ResizableSidebar`; the team strip / nested group are stand-ins for the proposed claims.
//   A = ONE lead card, members selectable inside it, teammate cards not listed (needs a core grouping seam).
//   B = lead card + a collapsible group of the REAL teammate cards nested below it.
import { ResizableSidebar } from "@app/components/shell/ResizableSidebar.tsx";
import { mdiChevronDown, mdiChevronUp } from "@mdi/js";
import { Icon } from "@mdi/react";
import type { SnapshotMember } from "@teams/shared/snapshot.ts";
import type { TeamUiSnapshot } from "@teams/shared/ui-protocol.ts";
import { Fix, Issue } from "mock-site/kit";
import { type ReactNode, useState } from "react";
import { TeamColumn, useTeamSummary } from "./docked-parts";
import { ALICE, Card, LEAD, PLAIN, SCOUT } from "./teams-host";
import { MEMBER_STATUS } from "./teams-status";

const noop = () => {};
const SIDEBAR = { width: 280, collapsed: false, setWidth: noop, toggleCollapse: noop };
const needsAttention = (m: SnapshotMember) => m.status === "disconnected" || m.status === "failed" || !!m.degraded;
const focus = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]";

function Chip({ m, selected, onPick }: { m: SnapshotMember; selected: boolean; onPick: () => void }) {
  const e = MEMBER_STATUS[m.status];
  return (
    <button
      type="button"
      data-testid={`card-chip-${m.name}`}
      aria-label={`${m.name}, ${e.text}${needsAttention(m) ? ", needs attention" : ""}`}
      aria-current={selected ? "true" : undefined}
      onClick={onPick}
      className={`inline-flex min-h-6 items-center gap-1 rounded-full border px-2 text-xs hover:bg-[var(--bg-hover)] ${focus} ${selected ? "border-[var(--accent)] bg-[var(--bg-tertiary)]" : "border-[var(--border-secondary)]"} ${needsAttention(m) ? "text-[var(--severity-warning-fg)]" : "text-[var(--text-primary)]"}`}
    >
      <span aria-hidden="true">{e.glyph}</span>
      {m.name}
    </button>
  );
}

/** Variant A: the team strip attached under the REAL lead card. */
export function TeamCardA({ snap, expanded: e0 = false, selected: s0, ring }: { snap: TeamUiSnapshot; expanded?: boolean; selected?: string; ring?: boolean }) {
  const [expanded, setExpanded] = useState(e0);
  const [sel, setSel] = useState<string | undefined>(s0);
  const sum = useTeamSummary(snap);
  const attn = snap.members.filter(needsAttention).length;
  const shown = snap.members.slice(0, 4);
  const body = (
    <div data-testid="team-card" className="flex flex-col gap-1" aria-label={`Team ${snap.name}`}>
      <ul className="m-0 list-none p-0">
        <Card session={LEAD} selectedId={sel ? undefined : LEAD.id} />
      </ul>
      <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-2 py-1.5">
        <button type="button" data-testid="card-team-toggle" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} className={`flex min-h-6 w-full items-center gap-1.5 text-left text-xs ${focus}`}>
          <span className="font-semibold text-[var(--text-primary)]">Team</span>
          <span className="text-[var(--text-secondary)]">· {sum.live} members · {sum.working} working</span>
          {attn ? <span className="rounded-full bg-[var(--severity-warning-bg)] px-1.5 text-[var(--severity-warning-fg)]">⚠ {attn}</span> : null}
          <span className="flex-1" />
          <Icon path={expanded ? mdiChevronUp : mdiChevronDown} size={0.65} aria-hidden="true" />
        </button>
        {expanded ? (
          <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0">
            {snap.members.map((m) => (
              <li key={m.name}>
                <button type="button" data-testid={`card-row-${m.name}`} aria-current={sel === m.name ? "true" : undefined} onClick={() => setSel(m.name)} className={`flex min-h-7 w-full items-center gap-2 rounded px-1.5 text-left text-xs hover:bg-[var(--bg-hover)] ${focus} ${sel === m.name ? "bg-[var(--bg-tertiary)]" : ""}`}>
                  <span aria-hidden="true">{MEMBER_STATUS[m.status].glyph}</span>
                  <span className="font-semibold">{m.name}</span>
                  <span className="text-[var(--text-secondary)]">{m.role}</span>
                  <span className="flex-1" />
                  <span className={needsAttention(m) ? "text-[var(--severity-warning-fg)]" : "text-[var(--text-secondary)]"}>{MEMBER_STATUS[m.status].text}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-1 flex flex-wrap gap-1">
            {shown.map((m) => <Chip key={m.name} m={m} selected={sel === m.name} onPick={() => setSel(m.name)} />)}
            {snap.members.length > shown.length ? <span className="inline-flex min-h-6 items-center px-1 text-xs text-[var(--text-secondary)]">+{snap.members.length - shown.length}</span> : null}
          </div>
        )}
      </div>
    </div>
  );
  return ring ? <Fix n={1} tip="One card, members inside" block>{body}</Fix> : body;
}

/** Variant B: real teammate cards nested under the lead card in a collapsible group. */
export function TeamGroupB({ expanded: e0 = false, selected: s0, ring }: { expanded?: boolean; selected?: string; ring?: boolean }) {
  const [expanded, setExpanded] = useState(e0);
  const mates = [ALICE, SCOUT];
  const body = (
    <div data-testid="team-group" className="flex flex-col gap-1">
      <ul className="m-0 list-none p-0">
        <Card session={LEAD} selectedId={s0 ?? LEAD.id} />
      </ul>
      <button type="button" data-testid="group-toggle" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} className={`ml-3 flex min-h-6 items-center gap-1.5 rounded text-left text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] ${focus}`}>
        <Icon path={expanded ? mdiChevronUp : mdiChevronDown} size={0.6} aria-hidden="true" />
        {mates.length} teammates · 1 working
        <span className="rounded-full bg-[var(--severity-warning-bg)] px-1.5 text-[var(--severity-warning-fg)]">⚠ 1</span>
      </button>
      {expanded ? (
        <ul className="m-0 ml-3 flex list-none flex-col gap-2 border-l-2 border-[var(--border-secondary)] p-0 pl-2">
          {mates.map((s) => <Card key={s.id} session={s} selectedId={s0} />)}
        </ul>
      ) : null}
    </div>
  );
  return ring ? <Fix n={1} tip="Real cards, nested, foldable" block>{body}</Fix> : body;
}

/** Today: lead and every teammate as flat top-level cards. */
export function FlatToday({ ring }: { ring?: boolean }) {
  const body = (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {[LEAD, ALICE, SCOUT].map((s) => <Card key={s.id} session={s} selectedId={LEAD.id} />)}
    </ul>
  );
  return ring ? <Issue n={1} tip="One card per member crowds" block>{body}</Issue> : body;
}

/** Sidebar column beside the team chat (right). `team` is the sidebar's team treatment. */
export function SidebarWithChat({ team, snap, height = 600, drill }: { team: ReactNode; snap: TeamUiSnapshot; height?: number; drill?: string }) {
  return (
    <div className="flex bg-[var(--bg-primary)] text-[var(--text-primary)]" style={{ height }}>
      <ResizableSidebar sidebar={SIDEBAR}>
        <div className="flex h-full w-[280px] flex-col gap-2 overflow-y-auto p-2" data-testid="mock-sidebar">
          {team}
          <ul className="m-0 list-none p-0"><Card session={PLAIN} /></ul>
        </div>
      </ResizableSidebar>
      <div className="min-h-0 min-w-0 flex-1">
        <TeamColumn snap={snap} drill={drill} />
      </div>
    </div>
  );
}
