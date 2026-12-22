/**
 * Composer chip `Team · n working`: the `composer-context-group` claim of a team
 * session. It toggles the docked panel; on a narrow viewport, where no panel exists, it
 * is a link to the Team view route.
 * See change: agent-teams-docked-panel.
 */
import { mdiChevronDown, mdiChevronUp, mdiRobotOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import type { ReactElement } from "react";
import { Link } from "wouter";
import { panelId, setPanelCollapsed, useNarrow, usePanelCollapsed } from "./panel-state.js";
import { teamViewPath } from "./routes.js";
import { teamModel } from "./team-model.js";
import { TeamsFeeder } from "./teams-feeder.js";
import { useSessionTeam } from "./teams-hooks.js";
import { type TeamsStore, teamsStore } from "./teams-store.js";
import { useViewT } from "./view-kit.js";

const CHIP =
  "focus-ring inline-flex min-h-6 max-sm:min-h-[44px] items-center gap-1 whitespace-nowrap rounded-full border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";

export function TeamChipClaim({ session, store = teamsStore }: { session: { id: string }; store?: TeamsStore }): ReactElement {
  const t = useViewT();
  const narrow = useNarrow();
  const collapsed = usePanelCollapsed(session.id);
  const { snapshot } = useSessionTeam(session.id, store);
  const label = (
    <>
      <Icon path={mdiRobotOutline} size={0.6} aria-hidden="true" />
      <span>{t("chip.team")}</span>
      {snapshot ? <span className="text-[var(--text-secondary)]">· {t("panel.working", { n: teamModel(snapshot).working })}</span> : null}
    </>
  );
  return (
    <>
      <TeamsFeeder sessionId={session.id} store={store} />
      {narrow ? (
        <Link href={teamViewPath(session.id)} data-testid="team-chip" className={CHIP}>
          {label}
        </Link>
      ) : (
        <button type="button" data-testid="team-chip" className={CHIP} aria-expanded={!collapsed} aria-controls={panelId(session.id)} onClick={() => setPanelCollapsed(session.id, !collapsed)}>
          {label}
          <Icon path={collapsed ? mdiChevronUp : mdiChevronDown} size={0.55} aria-hidden="true" />
        </button>
      )}
    </>
  );
}
