/**
 * Live member chat beside the lead chat: the `editor-pane-tab` claim for
 * `team-chat:<memberSessionId>`. Body = the host's own chat (`ui:chat-view`: live
 * transcript and composer) of the member session, under a header line with the member's
 * name, role, status and Close. Tab persistence and restore are the host pane's.
 * See change: agent-teams-docked-panel (Phase B).
 */
import { useSessionState, useUiPrimitive } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiClose } from "@mdi/js";
import { Icon } from "@mdi/react";
import type { ReactElement } from "react";
import type { SnapshotMember } from "../shared/snapshot.js";
import { memberSessionOf, useSessionHistory } from "./member-chat.js";
import { ICONBTN } from "./recipes.js";
import { memberNameOf } from "./team-refs.js";
import { TeamsFeeder } from "./teams-feeder.js";
import { useSessionTeam } from "./teams-hooks.js";
import { type TeamsStore, teamsStore } from "./teams-store.js";
import { Empty, MemberStatusPill, useViewT } from "./view-kit.js";

export interface TeamChatTabProps {
  path: string;
  /** The session whose pane holds the tab. */
  session: { id: string };
  /** `collapse` also closes the split when no tab is left. */
  onClose: (opts?: { collapse?: boolean }) => void;
  store?: TeamsStore;
}

function useMember(viewed: string, memberSession: string, store: TeamsStore): { m: SnapshotMember | undefined; name: string | undefined; known: boolean } {
  const { snapshot } = useSessionTeam(viewed, store);
  const session = useSessionState(memberSession);
  const m = snapshot?.members.find((x) => x.sessionId === memberSession);
  return { m, name: m?.name ?? memberNameOf(session), known: session !== undefined };
}

export function TeamChatTab({ path, session, onClose, store = teamsStore }: TeamChatTabProps): ReactElement {
  const t = useViewT();
  const ChatView = useUiPrimitive("ui:chat-view");
  const memberSession = memberSessionOf(path);
  const { m, name, known } = useMember(session.id, memberSession, store);
  useSessionHistory(known ? memberSession : undefined);
  const label = name ?? t("chip.team");
  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]" data-testid="member-live" data-session={memberSession}>
      <TeamsFeeder sessionId={session.id} store={store} />
      <div className="flex min-h-9 shrink-0 items-center gap-2 border-b border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 text-xs">
        <span className="min-w-0 truncate font-semibold">{label}</span>
        {m?.role ? <span className="min-w-0 truncate text-[var(--text-secondary)]">{m.role}</span> : null}
        {m ? <MemberStatusPill status={m.status} /> : null}
        <span className="flex-1" />
        <button type="button" className={ICONBTN} data-testid="member-live-close" aria-label={t("chat.close", { name: label })} title={t("chat.close", { name: label })} onClick={() => onClose({ collapse: true })}>
          <Icon path={mdiClose} size={0.65} aria-hidden="true" />
        </button>
      </div>
      {known ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <ChatView sessionId={memberSession} compact />
        </div>
      ) : (
        <div className="p-3">
          <Empty testId="member-live-gone" title={t("chat.gone.title")} hint={t("chat.gone.hint")} />
        </div>
      )}
    </div>
  );
}
