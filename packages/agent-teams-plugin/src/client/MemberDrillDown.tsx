/**
 * Member drill-down: the `content-view` claim of a team session, shown while the user has
 * a member open (`isMemberViewOpen`). The docked panel stays on top; below it the member's
 * recorded activity, read-only, in the shared `MinimalChatView`. Back returns to the lead
 * chat; there is no composer and nothing depends on Escape. A session-backed member also
 * offers "Open as chat".
 * See change: agent-teams-docked-panel.
 */
import { useSessionEvents, useSessionPluginState, useSessionState, useUiPrimitive } from "@blackbelt-technology/dashboard-plugin-runtime";
import { MinimalChatView } from "@blackbelt-technology/pi-dashboard-client-utils/minimal-chat";
import { type ReactElement, type ReactNode, useMemo } from "react";
import { useLocation } from "wouter";
import type { SnapshotMember } from "../shared/snapshot.js";
import { openMemberChat, useSessionHistory } from "./member-chat.js";
import { chatStatusOf, entriesFromEvents, type HistoryEvent, historyFromSubagent, type MemberHistory } from "./member-history.js";
import { closeMemberView, useOpenMember } from "./panel-state.js";
import { TeamPanel } from "./TeamPanel.js";
import { useSessionTeam } from "./teams-hooks.js";
import { type TeamsStore, teamsStore } from "./teams-store.js";
import { BTN, Empty, useViewT } from "./view-kit.js";

const NO_HISTORY: MemberHistory = { entries: [] };

function Transcript({ m, subtitle, history, sessionId, action }: { m: SnapshotMember; subtitle: string | undefined; history: MemberHistory; sessionId?: string; action?: ReactNode }): ReactElement {
  const t = useViewT();
  const Markdown = useUiPrimitive("ui:markdown-content");
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="member-readonly" data-member={m.name}>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border-secondary)] px-3 py-1.5 text-xs text-[var(--text-secondary)]">
        <button type="button" className={BTN} data-testid="member-back" onClick={closeMemberView}>
          <span aria-hidden="true">←</span>
          {t("member.back")}
        </button>
        <span className="min-w-0 flex-1">{t("member.readOnly")}</span>
        {action}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <MinimalChatView
          title={m.role ? `${m.name} · ${m.role}` : m.name}
          subtitle={subtitle}
          status={chatStatusOf(m.status)}
          entries={history.entries}
          meta={{ ...(m.model ? { modelName: m.model } : {}), ...history.meta }}
          emptyMessage={t("member.empty")}
          footer={
            history.summary ? (
              <div className="mt-3 border-t border-[var(--border-subtle)] pt-2" data-testid="member-summary">
                <Markdown content={history.summary} />
              </div>
            ) : undefined
          }
          sessionId={sessionId}
        />
      </div>
    </div>
  );
}

function SessionMember({ m, memberSession, viewedSession }: { m: SnapshotMember; memberSession: string; viewedSession: string }): ReactElement {
  const t = useViewT();
  const [, navigate] = useLocation();
  useSessionHistory(memberSession);
  const events = useSessionEvents(memberSession);
  const session = useSessionState(memberSession);
  const entries = useMemo(() => entriesFromEvents(events as readonly HistoryEvent[]), [events]);
  const history: MemberHistory = {
    entries,
    meta: {
      ...(session?.tokensIn !== undefined || session?.tokensOut !== undefined ? { tokens: { input: session.tokensIn ?? 0, output: session.tokensOut ?? 0 } } : {}),
      ...(session?.cost ? { cost: `$${session.cost.toFixed(4)}` } : {}),
    },
  };
  return (
    <Transcript
      m={m}
      subtitle={undefined}
      history={history}
      sessionId={memberSession}
      action={
        <button type="button" className={BTN} data-testid="member-open-chat" onClick={() => openMemberChat(navigate, viewedSession, memberSession)}>
          {t("member.openChat")}
        </button>
      }
    />
  );
}

/** In-process member: its subagent history lives on the lead session, under the subagents plugin's state. */
function InProcessMember({ m, leadSession, childAgentId }: { m: SnapshotMember; leadSession: string; childAgentId: string }): ReactElement {
  const t = useViewT();
  useSessionHistory(leadSession);
  const state = useSessionPluginState("subagents", leadSession);
  const history = useMemo(() => historyFromSubagent(state, childAgentId) ?? NO_HISTORY, [state, childAgentId]);
  return <Transcript m={m} subtitle={t("member.inProcess")} history={history} />;
}

function Unavailable({ children }: { children: ReactElement }): ReactElement {
  const t = useViewT();
  return (
    <div className="flex flex-col items-start gap-3 p-3" data-testid="member-unavailable">
      <button type="button" className={BTN} data-testid="member-back" onClick={closeMemberView}>
        <span aria-hidden="true">←</span>
        {t("member.back")}
      </button>
      {children}
    </div>
  );
}

/** `content-view` claim. */
export function MemberDrillDownClaim({ session, store = teamsStore }: { session: { id: string }; store?: TeamsStore }): ReactElement | null {
  const t = useViewT();
  const name = useOpenMember(session.id);
  const { phase, snapshot } = useSessionTeam(session.id, store);
  if (name === undefined) return null;
  const m = snapshot?.members.find((x) => x.name === name);
  const leadSession = snapshot?.leadSessionId ?? session.id;

  let body: ReactElement;
  if (m?.sessionId) body = <SessionMember key={m.sessionId} m={m} memberSession={m.sessionId} viewedSession={session.id} />;
  else if (m?.childAgentId) body = <InProcessMember key={m.childAgentId} m={m} leadSession={leadSession} childAgentId={m.childAgentId} />;
  else if (m) body = <Transcript m={m} subtitle={undefined} history={NO_HISTORY} />;
  else
    body = (
      <Unavailable>
        {phase === "loading" ? (
          <p role="status" className="text-xs text-[var(--text-secondary)]">
            {t("loading.label")}
          </p>
        ) : (
          <Empty title={t("member.gone.title", { name })} hint={t("member.gone.hint")} />
        )}
      </Unavailable>
    );

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]" data-testid="team-member-view">
      <div className="shrink-0">
        <TeamPanel sessionId={session.id} selected={name} store={store} />
      </div>
      {body}
    </div>
  );
}
