// Today's sidebar and chat header: the SHIPPED components with the props App.tsx passes, plus the
// providers the proposed parts share.
import { ChatViewMenu } from "@app/components/chat/ChatViewMenu.tsx";
import { ServerSelector } from "@app/components/connectivity/ServerSelector.tsx";
import { SessionDiffContext } from "@app/components/diff/SessionDiffContext.tsx";
import { SessionHeader } from "@app/components/session/SessionHeader.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { SplitWorkspaceProvider } from "@app/components/split/SplitWorkspaceContext.tsx";
import { createInitialState } from "@app/lib/chat/event-reducer.ts";
import { I18nProvider } from "@app/lib/i18n/i18n.tsx";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { initStore } from "@app/lib/git/worktree-init-store.ts";
import { CardSectionsProvider } from "@app/lib/state/CardSectionsContext.tsx";
import { setQuestions } from "@app/lib/questions/question-store.ts";
import { FullSite } from "@locate/full-site.tsx";
import { createSlotRegistry, PluginContextProvider, publishSessionEvents } from "@rt/host.ts";
import { UiPrimitiveProvider } from "@rt/index.ts";
import { type ComponentProps, type ReactNode, useEffect, useMemo, useRef } from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { CONTEXT, FAILED_IDS, FLOW, GIT, GOAL, INIT_FAILED, INIT_RUNNING, OPENSPEC, PINNED, QUESTIONS, SESSIONS, WORKING } from "./data.ts";

export const SIDEBAR_W = 340;
const noop = () => {};
setQuestions(QUESTIONS);
const primitives = createHostPrimitiveRegistry();

/** Not part of the review: the init-hook trust banner (the fixture has no hook state), as other FullSite mocks do. */
const HIDE_BANNER = '[data-testid^="folder-banner-retrust-"]{display:none !important}';

const step = (stepId: string, agent: string, status: string) => [stepId, { agentName: agent, stepId, status }];
publishSessionEvents("p-flow", [{ eventType: "flow_run_snapshot", timestamp: Date.now(), data: { runId: "run-1", flowName: FLOW.name, startedAt: Date.now() - 360_000, state: {
  flowName: FLOW.name, task: "Check the 0.13 release", status: "running", runId: "run-1",
  agents: [step("smoke", "smoke-tester", "complete"), step("docs", "doc-checker", "complete"), step("bundle", "bundle-auditor", "running"), step("tray", "tray-tester", "running"), step("sum", "summary", "pending")],
  questions: { q1: { id: "q1", runId: "run-1", stepId: "tray", agent: "tray-tester", question: FLOW.question } },
} } }] as never);
publishSessionEvents("p-goal", [{ eventType: "goal_status", timestamp: Date.now(), data: GOAL }] as never);

/** Client-side init runs as the store holds them (they come over the socket in the app). */
export function SeedInitRuns({ children }: { children: ReactNode }) {
  useMemo(() => { initStore.seed([INIT_RUNNING]); initStore.markFailed(INIT_FAILED.cwd, INIT_FAILED.code, INIT_FAILED.message, INIT_FAILED.stderr); }, []);
  return children;
}
/** Focus mode on with the built-in profile, as the header button switches it. */
export function Focused({ children }: { children: ReactNode }) {
  const value = useMemo(() => ({ prefs: { focus: { enabled: true } }, connected: true, send: noop }), []);
  return <CardSectionsProvider value={value}><div className="h-full" data-fx-status="off" data-fx-glow="off">{children}</div></CardSectionsProvider>;
}
const ARCHIVE_KEY = "sidebar.search.includeArchive";
/** Today's list with a typed query and "Archived" on (read once from storage on mount, then put back). */
export function TodaySearch({ query, css }: { query: string; css?: string }) {
  const root = useRef<HTMLDivElement>(null);
  useMemo(() => localStorage.setItem(ARCHIVE_KEY, "true"), []);
  useEffect(() => {
    localStorage.removeItem(ARCHIVE_KEY);
    const t = setTimeout(() => {
      const el = root.current?.querySelector<HTMLInputElement>('[data-testid="session-search-input"]');
      if (!el) return;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, query);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, 300);
    return () => clearTimeout(t);
  }, [query]);
  return <div ref={root} className="h-full"><Today css={css} /></div>;
}

type ListProps = Partial<ComponentProps<typeof FullSite>["listProps"] & object>;
export function Today({ css = "", list, sessions = SESSIONS, banners = false, width = SIDEBAR_W, click }: { css?: string; list?: ListProps; sessions?: typeof SESSIONS; banners?: boolean; width?: number; click?: string }) {
  const hook = useMemo(() => memoryLocation({ path: "/" }).hook, []);
  const listProps = useMemo(() => ({
    selectedId: WORKING.id, openspecMap: OPENSPEC, contextUsageMap: CONTEXT, errorSessionIds: FAILED_IDS, collapsedGroups: PINNED.slice(1),
    onOpenPinDialog: noop,
    headerExtra: <ServerSelector servers={[]} currentHost="localhost" currentPort={8000} connected onSwitch={noop} />,
    ...list,
  }) as never, [list]);
  return (
    <Router hook={hook}>
      <FullSite main={<div />} pinned={PINNED} sessions={sessions} git={GIT} sidebarWidth={width} plugins listProps={listProps} click={click} css={(banners ? "" : HIDE_BANNER) + css} />
    </Router>
  );
}

/** Providers for the proposed parts (those `FullSite` mounts; without MobileProvider the layout is desktop at any pane height). */
export function Shell({ children }: { children: ReactNode }) {
  const hook = useMemo(() => memoryLocation({ path: "/" }).hook, []);
  const registry = useMemo(() => createSlotRegistry(), []);
  return (
    <Router hook={hook}>
      <UiPrimitiveProvider value={primitives}><ThemeProvider><I18nProvider>
        <PluginContextProvider registry={registry} sessions={SESSIONS}>{children}</PluginContextProvider>
      </I18nProvider></ThemeProvider></UiPrimitiveProvider>
    </Router>
  );
}

const DIFF = { sessionId: WORKING.id, isLoading: false, error: null, refresh: noop, data: { files: Array.from({ length: 14 }, (_, i) => ({ path: `packages/f${i}.ts` })), totalAdditions: 612, totalDeletions: 1204 } } as never;
/** Split + diff contexts the chat header reads. */
export function ChatContext({ children }: { children: ReactNode }) {
  return (
    <SplitWorkspaceProvider sessionId={WORKING.id} cwd={WORKING.cwd} orientation="h">
      <SessionDiffContext.Provider value={DIFF}>{children}</SessionDiffContext.Provider>
    </SplitWorkspaceProvider>
  );
}
export const ViewMenu = ({ iconOnly = false }: { iconOnly?: boolean }) => <ChatViewMenu sessionId={WORKING.id} iconOnly={iconOnly} currentOverride={undefined} send={noop} />;

export function TodayChatHeader() {
  const state = useMemo(() => createInitialState(), []);
  return (
    <ChatContext>
      <SessionHeader session={{ ...WORKING, piVersion: "0.68.1" }} state={state} onRename={noop} onRefresh={noop} onSeekToCard={noop} allTags={["plugins", "q4", "docs"]} onSetTags={noop}
        contextUsage={CONTEXT.get(WORKING.id)} hasFileChanges onOpenDiffView={noop} renderViewMenu={() => <ViewMenu />} />
    </ChatContext>
  );
}
