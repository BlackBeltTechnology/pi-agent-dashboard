/**
 * Docked team panel: the `content-header-sticky` claim of a team session (lead or
 * teammate). One header line (name, lifecycle pill, counts, Open full view, Shut down
 * under the route's rule, collapse) and one row per member. The member list caps its own
 * height and scrolls inside, so the transcript and composer keep their room; on a narrow
 * viewport it renders nothing (chip and badge go to the route instead).
 * `TeamPanel` also heads the member drill-down (`MemberDrillDown.tsx`).
 * See change: agent-teams-docked-panel.
 */
import { SettingsActionError } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiChevronDown, mdiChevronUp, mdiOpenInNew, mdiRobotOutline, mdiStopCircleOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { memo, type ReactElement, type ReactNode } from "react";
import { Link } from "wouter";
import type { SnapshotMember } from "../shared/snapshot.js";
import type { TeamUiSnapshot } from "../shared/ui-protocol.js";
import { openMemberView, panelId, setPanelCollapsed, useNarrow, usePanelCollapsed } from "./panel-state.js";
import { ICONBTN } from "./recipes.js";
import { teamViewPath } from "./routes.js";
import { ShutdownButton } from "./ShutdownButton.js";
import { noteKey, useTeamControls } from "./team-controls.js";
import { useTeamModel } from "./team-model.js";
import { TeamsFeeder } from "./teams-feeder.js";
import { useSessionTeam } from "./teams-hooks.js";
import { type TeamsStore, teamsStore } from "./teams-store.js";
import { LINKBTN, MemberStatusPill, TeamStatusPill, useViewT } from "./view-kit.js";

interface RowProps {
  m: SnapshotMember;
  task: string | undefined;
  /** This member's own chat is on screen (its session is viewed, or its drill-down is open). */
  current: boolean;
  onOpen: (name: string) => void;
  /** The viewed session belongs to this member: the row marks it and goes nowhere. */
  self: boolean;
}

const ROW = "flex min-h-8 w-full items-center gap-2 rounded px-2 py-1 text-left text-xs";

const MemberRow = memo(function MemberRow({ m, task, current, onOpen, self }: RowProps): ReactElement {
  const t = useViewT();
  const body = (
    <>
      <MemberStatusPill status={m.status} />
      <span className="font-semibold text-[var(--text-primary)]">{m.name}</span>
      {m.role ? <span className="text-[var(--text-secondary)]">{m.role}</span> : null}
      <span className="min-w-0 flex-1 truncate text-[var(--text-secondary)]">{task ? `· ${task}` : null}</span>
    </>
  );
  const marked = current ? "bg-[var(--bg-tertiary)]" : "";
  return (
    <li>
      {self ? (
        <div data-testid={`team-row-${m.name}`} aria-current="true" title={t("panel.viewing")} className={`${ROW} ${marked}`}>
          {body}
        </div>
      ) : (
        <button
          type="button"
          data-testid={`team-row-${m.name}`}
          aria-label={m.role ? t("panel.openMemberRole", { name: m.name, role: m.role }) : t("panel.openMember", { name: m.name })}
          aria-current={current ? "true" : undefined}
          onClick={() => onOpen(m.name)}
          className={`focus-ring ${ROW} hover:bg-[var(--bg-hover)] ${marked}`}
        >
          {body}
        </button>
      )}
    </li>
  );
});

function PanelFrame({ sessionId, label, children }: { sessionId: string; label: string; children: ReactNode }): ReactElement {
  return (
    <section id={panelId(sessionId)} data-testid="team-panel" aria-label={label} className="border-b border-[var(--border-secondary)] bg-[var(--bg-secondary)] text-[var(--text-primary)]">
      {children}
    </section>
  );
}

const LINE = "flex min-h-9 items-center gap-2 px-3 py-1 text-xs";

interface ReadyPanelProps {
  snap: TeamUiSnapshot;
  sessionId: string;
  stale: boolean;
  /** Member whose drill-down is open. */
  selected: string | undefined;
  store: TeamsStore;
}

function ReadyPanel({ snap, sessionId, stale, selected, store }: ReadyPanelProps): ReactElement {
  const t = useViewT();
  const model = useTeamModel(snap);
  const controls = useTeamControls(snap.id, store);
  const collapsed = usePanelCollapsed(sessionId);
  const listId = `${panelId(sessionId)}-members`;
  const open = (name: string): void => openMemberView(sessionId, name);
  return (
    <PanelFrame sessionId={sessionId} label={t("panel.label", { name: snap.name })}>
      {/* One line; in a very narrow pane the controls wrap below, so the name is never squeezed out. */}
      <div className={`${LINE} flex-wrap`} data-testid="team-panel-header">
        <Icon path={mdiRobotOutline} size={0.7} className="shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
        <span className="min-w-[4rem] max-w-[16rem] truncate font-semibold" data-testid="team-panel-name">
          {snap.name}
        </span>
        <TeamStatusPill status={snap.status} />
        <span className="min-w-0 flex-1 basis-0 truncate text-[var(--text-secondary)]" data-testid="team-panel-counts">
          {t("panel.live", { n: model.live })} · {t("panel.working", { n: model.working })} · {t("panel.tasks", { done: model.done, total: model.total })}
          {stale ? <> · {t("panel.stale")}</> : null}
        </span>
        <Link href={teamViewPath(sessionId)} data-testid="team-open-full" className={ICONBTN} aria-label={t("panel.openFull")} title={t("panel.openFull")}>
          <Icon path={mdiOpenInNew} size={0.65} aria-hidden="true" />
        </Link>
        <ShutdownButton snap={snap} pending={controls.shutdownPending} onShutdown={controls.shutdown} className={ICONBTN} testId="team-panel-shutdown" label={t("header.shutdown")}>
          <Icon path={mdiStopCircleOutline} size={0.65} aria-hidden="true" />
        </ShutdownButton>
        <button
          type="button"
          data-testid="team-collapse"
          className={ICONBTN}
          aria-expanded={!collapsed}
          aria-controls={listId}
          aria-label={collapsed ? t("panel.expand") : t("panel.collapse")}
          onClick={() => setPanelCollapsed(sessionId, !collapsed)}
        >
          <Icon path={collapsed ? mdiChevronDown : mdiChevronUp} size={0.7} aria-hidden="true" />
        </button>
      </div>
      {controls.shutdownNote !== undefined ? (
        <div className="px-3 pb-1">
          <SettingsActionError id={`${listId}-error`} testId="team-panel-shutdown-error">
            {t(noteKey(controls.shutdownNote))}
          </SettingsActionError>
        </div>
      ) : null}
      {collapsed ? null : (
        <ul id={listId} data-testid="team-panel-members" className="m-0 flex max-h-44 list-none flex-col gap-0.5 overflow-y-auto px-1 pb-1">
          {snap.members.map((m) => (
            <MemberRow key={m.name} m={m} task={model.taskOf(m.name)} self={m.sessionId === sessionId} current={m.sessionId === sessionId || m.name === selected} onOpen={open} />
          ))}
          {snap.members.length === 0 ? <li className="px-2 py-1 text-xs text-[var(--text-secondary)]">{t("members.empty.title")}</li> : null}
        </ul>
      )}
    </PanelFrame>
  );
}

export interface TeamPanelProps {
  sessionId: string;
  selected?: string | undefined;
  /** Test seam; defaults to the shared module store. */
  store?: TeamsStore;
}

/** The panel in every state; never blank, so a lead whose frames cannot be resolved still says so. */
export function TeamPanel({ sessionId, selected, store = teamsStore }: TeamPanelProps): ReactElement {
  const t = useViewT();
  const { phase, snapshot, stale, retry } = useSessionTeam(sessionId, store);
  return (
    <>
      <TeamsFeeder sessionId={sessionId} store={store} />
      {snapshot ? (
        <ReadyPanel snap={snapshot} sessionId={sessionId} stale={stale} selected={selected} store={store} />
      ) : (
        <PanelFrame sessionId={sessionId} label={t("chip.team")}>
          <div className={LINE} role="status" aria-busy={phase === "loading"} data-testid={`team-panel-${phase}`}>
            <span className="text-[var(--text-secondary)]">{phase === "loading" ? t("loading.label") : t("panel.unavailable")}</span>
            {phase === "error" ? (
              <button type="button" className={LINKBTN} data-testid="team-panel-retry" onClick={retry}>
                {t("common.retry")}
              </button>
            ) : null}
          </div>
        </PanelFrame>
      )}
    </>
  );
}

/** `content-header-sticky` claim. */
export function TeamPanelClaim({ session, store }: { session: { id: string }; store?: TeamsStore }): ReactElement | null {
  return useNarrow() ? null : <TeamPanel sessionId={session.id} store={store} />;
}
