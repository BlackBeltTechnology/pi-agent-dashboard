// MOCK-ONLY TEAM card section body (claim of slot `session-card-team`, declared through manifest `cardSections`).
// The REAL SessionCard wraps it in its own `SessionSubcard` titled TEAM, inside the lead's (or teammate's) card.
import { mdiChevronDown, mdiChevronUp } from "@mdi/js";
import { Icon } from "@mdi/react";
import type { SnapshotMember } from "@teams/shared/snapshot.ts";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { type ComponentType, useState } from "react";
import { useTeamSummary } from "./docked-parts";
import { snapshot } from "./teams-fixtures";
import { MEMBER_STATUS } from "./teams-status";

const focus = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]";
const attn = (m: SnapshotMember) => m.status === "disconnected" || m.status === "failed" || !!m.degraded;

export function makeTeamSection(o: { expanded?: boolean; selected?: string; hint?: string } = {}): ComponentType<{ session: DashboardSession }> {
  return function TeamSection({ session }) {
    const snap = snapshot();
    const lead = !!(session as Record<string, unknown>)["agent-teams-lead"];
    const me = (session as { name?: string }).name?.split(" ")[0];
    const [open, setOpen] = useState(!!o.expanded);
    const [sel, setSel] = useState(o.selected);
    const sum = useTeamSummary(snap);
    const bad = snap.members.filter(attn).length;
    if (!lead)
      return (
        <div data-testid="team-section-mate" className="flex min-h-6 items-center gap-1.5 text-xs">
          <span className="text-[var(--text-secondary)]">member of</span>
          <button type="button" data-testid="team-open-lead" className={`font-semibold text-[var(--text-primary)] underline-offset-2 hover:underline ${focus}`}>{snap.name}</button>
          <span className="flex-1" />
          <span className="text-[var(--text-secondary)]">{sum.working} working</span>
        </div>
      );
    return (
      <div data-testid="team-section" className="flex flex-col gap-1 text-xs">
        <button type="button" data-testid="card-team-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={`flex min-h-6 w-full items-center gap-1.5 text-left ${focus}`}>
          <span className="whitespace-nowrap font-semibold text-[var(--text-primary)]">{sum.live} members</span>
          <span className="whitespace-nowrap text-[var(--text-secondary)]">· {sum.working} working</span>
          {bad ? <span className="whitespace-nowrap rounded-full bg-[var(--severity-warning-bg)] px-1.5 text-[var(--severity-warning-fg)]">⚠ {bad}</span> : null}
          <span className="flex-1" />
          <Icon path={open ? mdiChevronUp : mdiChevronDown} size={0.65} aria-hidden="true" />
        </button>
        {open ? (
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {snap.members.map((m) => (
              <li key={m.name}>
                <button type="button" data-testid={`card-row-${m.name}`} aria-current={sel === m.name ? "true" : undefined} onClick={() => setSel(m.name)} className={`flex min-h-7 w-full items-center gap-2 rounded px-1.5 text-left hover:bg-[var(--bg-hover)] ${focus} ${sel === m.name ? "bg-[var(--bg-tertiary)]" : ""}`}>
                  <span aria-hidden="true">{MEMBER_STATUS[m.status].glyph}</span>
                  <span className="font-semibold">{m.name}</span>
                  <span className="text-[var(--text-secondary)]">{m.role}</span>
                  <span className="flex-1" />
                  <span className={attn(m) ? "text-[var(--severity-warning-fg)]" : "text-[var(--text-secondary)]"}>{MEMBER_STATUS[m.status].text}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-wrap gap-1">
            {snap.members.slice(0, 4).map((m) => (
              <button key={m.name} type="button" data-testid={`card-chip-${m.name}`} aria-label={`${m.name}, ${MEMBER_STATUS[m.status].text}${attn(m) ? ", needs attention" : ""}`} aria-current={sel === m.name ? "true" : undefined} onClick={() => setSel(m.name)} className={`inline-flex min-h-6 items-center gap-1 rounded-full border px-2 hover:bg-[var(--bg-hover)] ${focus} ${sel === m.name ? "border-[var(--accent)] bg-[var(--bg-tertiary)]" : "border-[var(--border-secondary)]"} ${attn(m) ? "text-[var(--severity-warning-fg)]" : ""}`}>
                <span aria-hidden="true">{MEMBER_STATUS[m.status].glyph}</span>
                {m.name}
              </button>
            ))}
            {snap.members.length > 4 ? <span className="inline-flex min-h-6 items-center px-1 text-[var(--text-secondary)]">+{snap.members.length - 4}</span> : null}
          </div>
        )}
      </div>
    );
  };
}
