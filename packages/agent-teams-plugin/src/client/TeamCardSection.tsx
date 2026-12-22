/**
 * TEAM section of a session card: the `session-card-team` claim (manifest
 * `cardSections`), drawn by the host inside its own subcard. In the lead's card it stands
 * in for the folded teammate cards: counts, an attention badge and member chips, or one
 * row per member when expanded. In a teammate's card it is one line naming the team.
 * Status always has a glyph and text (in the accessible name for chips), never colour alone.
 * See change: agent-teams-docked-panel.
 */
import { useSelectedSessionId } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiChevronDown, mdiChevronUp } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type MouseEvent, type ReactElement, useState } from "react";
import { Link, useLocation } from "wouter";
import type { SnapshotMember } from "../shared/snapshot.js";
import type { TeamUiSnapshot } from "../shared/ui-protocol.js";
import { subagentHref } from "./inproc-view.js";
import { closeMemberView, openMemberView, useNarrow, useOpenMember } from "./panel-state.js";
import { sessionPath, teamViewPath } from "./routes.js";
import { memberStatusEntry } from "./status-map.js";
import { needsAttention, type TeamModel, useTeamModel } from "./team-model.js";
import { teamRoleOf } from "./team-refs.js";
import { TeamsFeeder } from "./teams-feeder.js";
import { useSessionTeam } from "./teams-hooks.js";
import { type TeamsStore, teamsStore } from "./teams-store.js";
import { LINKBTN, useViewT } from "./view-kit.js";

const CHIPS_SHOWN = 4;
const WARN = "text-[var(--severity-warning-fg)]";

/** The section lives inside a clickable card: its own controls must not also select the lead session. */
const stopCardClick = (e: MouseEvent): void => e.stopPropagation();

/** Opens a member: its session, or (no session) its read-only history on the lead. */
function useSelectMember(leadSession: string): (m: SnapshotMember) => void {
  const [, navigate] = useLocation();
  const narrow = useNarrow();
  return (m) => {
    if (m.sessionId) {
      closeMemberView();
      navigate(sessionPath(m.sessionId));
    } else if (narrow) {
      navigate(subagentHref(leadSession, m.childAgentId) ?? teamViewPath(leadSession));
    } else {
      openMemberView(leadSession, m.name);
      navigate(sessionPath(leadSession));
    }
  };
}

interface MemberControlProps {
  m: SnapshotMember;
  current: boolean;
  onSelect: (m: SnapshotMember) => void;
}

function MemberChip({ m, current, onSelect }: MemberControlProps): ReactElement {
  const t = useViewT();
  const entry = memberStatusEntry(m.status);
  const attention = needsAttention(m);
  return (
    <button
      type="button"
      data-testid={`card-chip-${m.name}`}
      aria-label={t(attention ? "card.memberStateAttention" : "card.memberState", { name: m.name, status: t(entry.textKey) })}
      aria-current={current ? "true" : undefined}
      onClick={() => onSelect(m)}
      className={`focus-ring inline-flex min-h-6 max-w-full items-center gap-1 rounded-full border px-2 hover:bg-[var(--bg-hover)] ${current ? "border-[var(--accent-primary)] bg-[var(--bg-tertiary)]" : "border-[var(--border-secondary)]"} ${attention ? WARN : ""}`}
    >
      <span aria-hidden="true">{entry.glyph}</span>
      <span className="truncate">{m.name}</span>
    </button>
  );
}

function MemberRow({ m, current, onSelect }: MemberControlProps): ReactElement {
  const t = useViewT();
  const entry = memberStatusEntry(m.status);
  return (
    <li>
      <button
        type="button"
        data-testid={`card-row-${m.name}`}
        aria-current={current ? "true" : undefined}
        onClick={() => onSelect(m)}
        className={`focus-ring flex min-h-7 w-full items-center gap-2 rounded px-1.5 text-left hover:bg-[var(--bg-hover)] ${current ? "bg-[var(--bg-tertiary)]" : ""}`}
      >
        <span aria-hidden="true">{entry.glyph}</span>
        <span className="font-semibold text-[var(--text-primary)]">{m.name}</span>
        <span className="min-w-0 flex-1 truncate text-[var(--text-secondary)]">{m.role}</span>
        <span className={needsAttention(m) ? WARN : "text-[var(--text-secondary)]"}>
          {t(entry.textKey)}
          {m.degraded ? ` · ${t("members.limited")}` : null}
        </span>
      </button>
    </li>
  );
}

function LeadSection({ snap, model, sessionId }: { snap: TeamUiSnapshot; model: TeamModel; sessionId: string }): ReactElement {
  const t = useViewT();
  const [open, setOpen] = useState(false);
  const selected = useSelectedSessionId();
  const openMember = useOpenMember(sessionId);
  const onSelect = useSelectMember(sessionId);
  const control = (m: SnapshotMember): MemberControlProps => ({
    m,
    onSelect,
    current: m.sessionId ? m.sessionId === selected : selected === sessionId && m.name === openMember,
  });
  const rest = snap.members.length - CHIPS_SHOWN;
  return (
    <div data-testid="team-section" className="flex flex-col gap-1 text-xs">
      <button type="button" data-testid="card-team-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="focus-ring flex min-h-6 w-full items-center gap-1.5 rounded text-left">
        <span className="whitespace-nowrap font-semibold text-[var(--text-primary)]">{t("panel.live", { n: model.live })}</span>
        <span className="whitespace-nowrap text-[var(--text-secondary)]">· {t("panel.working", { n: model.working })}</span>
        {model.attention > 0 ? (
          <span role="img" data-testid="card-team-attention" aria-label={t("card.attention", { n: model.attention })} title={t("card.attention", { n: model.attention })} className={`whitespace-nowrap rounded-full bg-[var(--severity-warning-bg)] px-1.5 ${WARN}`}>
            ⚠ {model.attention}
          </span>
        ) : null}
        <span className="flex-1" />
        <Icon path={open ? mdiChevronUp : mdiChevronDown} size={0.65} aria-hidden="true" />
      </button>
      {open ? (
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
          {snap.members.map((m) => (
            <MemberRow key={m.name} {...control(m)} />
          ))}
        </ul>
      ) : (
        <div className="flex flex-wrap gap-1">
          {snap.members.slice(0, CHIPS_SHOWN).map((m) => (
            <MemberChip key={m.name} {...control(m)} />
          ))}
          {rest > 0 ? (
            <button type="button" data-testid="card-team-more" aria-label={t("card.more", { n: rest })} onClick={() => setOpen(true)} className="focus-ring inline-flex min-h-6 items-center rounded px-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
              +{rest}
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}

/** One line in a teammate's own card (shown while the card is not folded into the lead's). */
function MateSection({ snap, model }: { snap: TeamUiSnapshot; model: TeamModel }): ReactElement {
  const t = useViewT();
  return (
    <div data-testid="team-section-mate" className="flex min-h-6 items-center gap-1.5 text-xs">
      <span className="whitespace-nowrap text-[var(--text-secondary)]">{t("card.memberOf")}</span>
      {snap.leadSessionId ? (
        <Link href={sessionPath(snap.leadSessionId)} data-testid="team-open-lead" className={`${LINKBTN} min-w-0 font-semibold`}>
          {snap.name}
        </Link>
      ) : (
        <span className="min-w-0 truncate font-semibold text-[var(--text-primary)]">{snap.name}</span>
      )}
      <span className="flex-1" />
      <span className="whitespace-nowrap text-[var(--text-secondary)]">{t("panel.working", { n: model.working })}</span>
    </div>
  );
}

function ReadySection({ snap, session }: { snap: TeamUiSnapshot; session: { id: string } }): ReactElement {
  const model = useTeamModel(snap);
  return teamRoleOf(session)?.kind === "lead" ? <LeadSection snap={snap} model={model} sessionId={session.id} /> : <MateSection snap={snap} model={model} />;
}

/** `session-card-team` claim. */
export function TeamCardSection({ session, store = teamsStore }: { session: { id: string }; store?: TeamsStore }): ReactElement {
  const t = useViewT();
  const { phase, snapshot } = useSessionTeam(session.id, store);
  return (
    <div onClick={stopCardClick}>
      <TeamsFeeder sessionId={session.id} store={store} />
      {snapshot ? (
        <ReadySection snap={snapshot} session={session} />
      ) : (
        <p role="status" data-testid={`team-section-${phase}`} className="text-xs text-[var(--text-secondary)]">
          {phase === "loading" ? t("loading.label") : t("panel.unavailable")}
        </p>
      )}
    </div>
  );
}
