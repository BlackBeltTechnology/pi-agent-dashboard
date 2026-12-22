/**
 * Harness of the docked surfaces: the plugin's claims in a REAL slot registry with the
 * manifest's own predicates, rendered through the host's slot consumers, fed by the
 * scripted `/teams` server of `team-view-harness`, inside a memory router. Narrow
 * viewport, selected session and shell sessions are parameters; `sent` records what the
 * plugin sends to the shell. See change: agent-teams-docked-panel.
 */
import { ComposerContextGroupSlot, ContentHeaderStickySlot, ContentViewSlot, createSlotRegistry, PluginCardSectionSlot, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { __resetSessionEventsStoreForTests, withUiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { render } from "@testing-library/react";
import type { ComponentType, ReactElement } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import type { TeamUiSnapshot } from "../../shared/ui-protocol.js";
import { isMemberViewOpen, isTeamSession } from "../index.js";
import { MemberDrillDownClaim } from "../MemberDrillDown.js";
import { __resetPanelStateForTests } from "../panel-state.js";
import { TeamCardSection } from "../TeamCardSection.js";
import { TeamChipClaim } from "../TeamChip.js";
import { TeamPanelClaim } from "../TeamPanel.js";
import { createTeamsStore, type TeamsStore } from "../teams-store.js";
import { createServer, type FakeServer, flush } from "./team-view-harness.js";

export const leadSession = (over: Record<string, unknown> = {}): DashboardSession => ({ id: "S-lead", cwd: "/ws/lead", status: "idle", name: "lead", "agent-teams-lead": { teamId: "t1" }, ...over }) as never;
export const mateSession = (name: string, over: Record<string, unknown> = {}): DashboardSession => ({ id: `S-${name}`, cwd: "/ws/lead", status: "idle", name: `Team A/${name}`, "agent-teams": { teamId: "t1", member: name }, ...over }) as never;
export const plainSession = { id: "S-plain", cwd: "/ws", status: "idle" } as never as DashboardSession;

export interface DockedOptions {
  /** The session the surfaces render for. */
  session?: DashboardSession;
  sessions?: DashboardSession[];
  selected?: string;
  narrow?: boolean;
  server?: Partial<FakeServer>;
  /** `false`: the plugin registers no claim (absent plugin). */
  plugin?: boolean;
  /** Per-session plugin state of other plugins (`subagents`). */
  pluginState?: (pluginId: string, sessionId: string) => unknown;
  /** Extra tree beside the slots. */
  extra?: (store: TeamsStore) => ReactElement;
  /** Keep storage and module state of the previous mount (a page that remounts). */
  keepState?: boolean;
}

/** Records the props of the host chat instead of mounting it. */
const ChatStub = ({ sessionId, readOnly }: { sessionId: string; readOnly?: boolean }) => <div data-testid="chat-stub" data-session={sessionId} data-readonly={String(readOnly === true)} />;

function primitives(narrow: boolean): Record<string, unknown> {
  return {
    "ui:use-is-mobile": () => narrow,
    "ui:markdown-content": ({ content }: { content: string }) => <div>{content}</div>,
    "ui:chat-view": ChatStub,
    "ui:confirm-dialog": ({ message, onConfirm, onCancel }: { message: string; onConfirm: () => void; onCancel: () => void }) => (
      <div data-testid="confirm-dialog">
        {message}
        <button type="button" data-testid="confirm-ok" onClick={onConfirm} />
        <button type="button" data-testid="confirm-cancel" onClick={onCancel} />
      </div>
    ),
  };
}

export async function mountDocked(snapshot: TeamUiSnapshot | undefined, opts: DockedOptions = {}) {
  if (!opts.keepState) {
    localStorage.clear();
    __resetPanelStateForTests();
    __resetSessionEventsStoreForTests();
  }
  const session = opts.session ?? leadSession();
  const sessions = opts.sessions ?? [session, leadSession(), mateSession("alice"), mateSession("bob")].filter((s, i, all) => all.findIndex((x) => x.id === s.id) === i);
  const { server, fetch } = createServer(snapshot, opts.server);
  const store = createTeamsStore({ fetch });
  const registry = createSlotRegistry();
  if (opts.plugin !== false) {
    const claim = (slot: string, Comp: ComponentType<never>, predicate: (s: unknown) => boolean) => {
      const Inner = Comp as unknown as ComponentType<Record<string, unknown>>;
      registry.addClaim({ pluginId: "agent-teams", priority: 100, slot: slot as never, predicate: predicate as never, Component: ((p: Record<string, unknown>) => <Inner {...p} store={store} />) as never });
    };
    claim("content-header-sticky", TeamPanelClaim as never, isTeamSession);
    claim("composer-context-group", TeamChipClaim as never, isTeamSession);
    claim("content-view", MemberDrillDownClaim as never, isMemberViewOpen);
    claim("session-card-team", TeamCardSection as never, isTeamSession);
  }
  const { hook, history } = memoryLocation({ path: `/session/${session.id}`, record: true });
  const sent: Array<Record<string, unknown>> = [];
  const cardClicks: unknown[] = [];
  const tree = (): ReactElement =>
    withUiPrimitiveProvider(
      primitives(opts.narrow === true) as never,
      <PluginContextProvider
        registry={registry}
        sessions={sessions}
        selectedSessionId={opts.selected ?? session.id}
        connectionStatus="connected"
        send={(m: unknown) => void sent.push(m as Record<string, unknown>)}
        useSessionPluginState={opts.pluginState}
      >
        <Router hook={hook}>
          <div data-testid="slot-header">
            <ContentHeaderStickySlot session={session} />
          </div>
          <div data-testid="slot-chip">
            <ComposerContextGroupSlot session={session} />
          </div>
          <div data-testid="slot-view">
            <ContentViewSlot session={session} routeParams={{}} onClose={() => undefined} />
          </div>
          <div data-testid="slot-card" onClick={(e) => cardClicks.push(e.target)}>
            <PluginCardSectionSlot slot={"session-card-team" as never} pluginId="agent-teams" session={session} />
          </div>
          {opts.extra?.(store)}
        </Router>
      </PluginContextProvider>,
    );
  const view = render(tree());
  await flush();
  return {
    server,
    store,
    sent,
    /** Clicks that reached the session card around the section. */
    cardClicks,
    history: history as string[],
    rerender: () => view.rerender(tree()),
    unmount: () => {
      view.unmount();
      store.dispose();
    },
  };
}
