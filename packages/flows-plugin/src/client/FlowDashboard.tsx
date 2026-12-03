import {SettingsStatusPill, 
  usePluginSend,
  useSessionEvents,
  useT,
  useUiPrimitive,
  useUiPrimitiveOrNull
} from "@blackbelt-technology/dashboard-plugin-runtime";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import type { DashboardSession, ImageContent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { mdiChevronDown, mdiChevronRight, mdiChevronUp, mdiClose, mdiCloseCircleOutline, mdiHelpCircleOutline, mdiLoading, mdiPlay, mdiStop } from "@mdi/js";
import { Icon } from "@mdi/react";
import React, { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { formatRemaining, nearestExpiry, openQuestions, waitingState } from "../flow-questions.js";
import type { FlowState } from "../types.js";
import { AskSessionButton, AskSessionProvider, useAskSessionApi } from "./AskSession.js";
import { openQuestionIds } from "./ask-session-store.js";
import { FlowGraph, flowStateToGraphSteps } from "./FlowGraph.js";
import { FlowHeaderActions } from "./FlowHeaderActions.js";
import { FlowLaunchDialog } from "./FlowLaunchDialog.js";
import { FlowStepCards, stepStateCounts } from "./FlowStepCards.js";
import { FlowSummarySections, FlowSummaryStatus } from "./FlowSummary.js";
import { type FlowsSessionState, useFlowsSessionState } from "./FlowsSessionStateContext.js";
import { type FlowTab, FlowTabBar } from "./FlowTabBar.js";
import { FlowYamlPopoverButton } from "./FlowYamlPopoverButton.js";
import { clearAttachment, resolveBaseline, useFlowAttachment } from "./flow-attach-store.js";
import { useFlowCollapsePersisted } from "./flow-collapse-storage.js";
import { type FlowNodeFiles, fetchFlowFile, useFlowNodeFiles, withNodeFiles } from "./flow-files.js";
import { buildIdleFlowState, type FlowAttachment, type FlowSlot, type IdleLoad, resolveFlowSlot } from "./flow-idle-state.js";
import { useFlowCatalog } from "./useFlowCatalog.js";
import { useMinuteClock } from "./useMinuteClock.js";

/**
 * Selection survives run progress; it resets only when the displayed flow
 * changes (tab switch / replacement) or the selected step no longer exists.
 * See change: attach-flow-before-run (D9).
 */
function useSelectionReset(
  displayState: FlowState,
  selectedStepId: string | null,
  setSelectedStepId: (id: string | null) => void,
) {
  const prevNameRef = useRef(displayState.flowName);
  useEffect(() => {
    if (prevNameRef.current !== displayState.flowName) {
      prevNameRef.current = displayState.flowName;
      setSelectedStepId(null);
      return;
    }
    if (selectedStepId && !hasStep(displayState, selectedStepId)) setSelectedStepId(null);
  }, [displayState, selectedStepId, setSelectedStepId]);
}

function hasStep(state: FlowState, stepId: string): boolean {
  if (state.agents.has(stepId)) return true;
  if (state.dagSteps?.some((s) => s.id === stepId)) return true;
  return Array.from(state.agents.values()).some((a) => (a.stepId || a.agentName) === stepId);
}

/** Run `onEnter` when `isIdle` flips false → true (not on first mount). */
function useOnEnterIdle(isIdle: boolean, onEnter: () => void) {
  const prevRef = useRef(isIdle);
  useEffect(() => {
    if (isIdle && !prevRef.current) onEnter();
    prevRef.current = isIdle;
  }, [isIdle, onEnter]);
}

/** Idle header controls: rejection reason, Run, Close (view-only: label, no Run). */
function IdleControls({ idle }: { idle: FlowDashboardIdle }) {
  const t = useT();
  return (
    <>
      {idle.viewOnly && (
        <span
          className="text-[11px] px-1.5 py-0.5 rounded border border-[var(--border-subtle)] text-[var(--text-secondary)] whitespace-nowrap"
          data-testid="flow-view-only-label"
        >
          {t("flowViewOnlyLabel", undefined, "view only - not registered")}
        </span>
      )}
      {idle.rejectionReason && (
        <span className="text-[10px] text-red-400 truncate" data-testid="flow-run-rejected">
          {idle.rejectionReason}
        </span>
      )}
      {!idle.viewOnly && (
        <button
          onClick={(e) => { e.stopPropagation(); idle.onRun(); }}
          disabled={idle.runDisabled}
          className="text-[10px] px-1.5 py-0.5 rounded border border-blue-500/30 text-blue-400 hover:bg-blue-500/10 disabled:opacity-50 disabled:cursor-not-allowed"
          data-testid="flow-idle-run"
        >
          <Icon path={mdiPlay} size={0.4} className="inline mr-0.5" />{t("runFlow", undefined, "Run")}
        </button>
      )}
      <button
        onClick={(e) => { e.stopPropagation(); idle.onClose(); }}
        className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border-subtle)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        data-testid="flow-idle-close"
      >
        <Icon path={mdiClose} size={0.4} className="inline mr-0.5" />{t("closeAttachedFlow", undefined, "Close")}
      </button>
    </>
  );
}

/** Not-started (attached) mode controls. See change: attach-flow-before-run (D2). */
interface FlowDashboardIdle {
  onRun: () => void;
  onClose: () => void;
  /** Run submitted and not yet started/rejected. */
  runDisabled?: boolean;
  /** Reason of the latest rejected start for this flow, shown inline. */
  rejectionReason?: string;
  /** Path-opened by the agent (`flow_open`): no Run, a view-only label. See change: add-flow-open-tool (D7). */
  viewOnly?: boolean;
}

type FlowDashboardProps = Parameters<typeof FlowDashboardPanel>[0];

/** Purple open-question pill: `? N question(s) · <nearest>`. The count is
 *  announced (`role="status"`); the time is not. See change: adopt-flow-parent-mailbox (D6). */
function QuestionPill({ count, remaining }: { count: number; remaining?: string | null }) {
  const t = useT();
  return (
    <span
      data-testid="flow-question-pill"
      className="inline-flex items-center gap-0.5 rounded-full border border-[var(--tint-purple-border)] bg-[var(--tint-purple-bg)] px-1.5 py-px text-[10px] font-medium text-[var(--accent-purple-text)] shrink-0"
    >
      <Icon path={mdiHelpCircleOutline} size={0.42} />
      <span role="status" aria-live="polite">
        {count === 1
          ? t("questionsOne", { n: count }, `${count} question`)
          : t("questionsMany", { n: count }, `${count} questions`)}
      </span>
      {remaining ? <span>{` · ${remaining}`}</span> : null}
    </span>
  );
}

/** Collapsed-header **Ask session**: one request per open question not yet sent. */
function HeaderAskSession({ questionIds, testId }: { questionIds: readonly string[]; testId: string }) {
  const api = useAskSessionApi();
  if (!api || questionIds.length === 0) return null;
  const unsent = api.unsent(questionIds);
  return (
    <AskSessionButton
      size="line"
      testId={testId}
      view={{ note: "unread", disabled: unsent.length === 0, sent: false }}
      onAsk={() => api.ask(unsent)}
    />
  );
}

export function FlowDashboard(props: FlowDashboardProps) {
  // One Ask session binding per panel (cards + headers share it). Only with a
  // session: the store folds that session's results. See change:
  // adopt-flow-parent-mailbox (D5).
  const { flowState, flowStates } = props;
  const openIds = useMemo(
    () => openQuestionIds([flowState, ...(flowStates?.values() ?? [])]),
    [flowState, flowStates],
  );
  if (!props.sessionId) return <FlowDashboardPanel {...props} />;
  return (
    <AskSessionProvider sessionId={props.sessionId} openIds={openIds}>
      <FlowDashboardPanel {...props} />
    </AskSessionProvider>
  );
}

function FlowDashboardPanel({
  flowState,
  flowStates,
  onAbort,
  onDismiss,
  onSendPrompt,
  session,
  sessionId,
  idle,
  nodeFiles,
  headerActions,
}: {
  flowState: FlowState;
  /** All flow states (one per distinct flow run this session) for tab navigation */
  flowStates?: Map<string, FlowState>;
  /** Abort; receives the run displayed when clicked (the slot run, or the
   *  selected tab's run). See change: fix-flow-reattach-per-run-state (D6). */
  onAbort: (displayed: FlowState) => void;
  onDismiss: () => void;
  onSendPrompt?: (text: string, images?: import("@blackbelt-technology/pi-dashboard-shared/types.js").ImageContent[]) => void;
  /** Phase-2 decorator host — carries breadcrumb + agent-metric descriptors. */
  session?: Pick<DashboardSession, "uiDecorators">;
  /** Session id — threaded so child cards can render popout URLs and the
      upper-slot question card can submit responses. See change: add-flow-agent-popout. */
  sessionId?: string;
  /** Set → render the not-started (attached) panel; never forwards to the
   *  summary, no Abort, no tabs. See change: attach-flow-before-run (D2). */
  idle?: FlowDashboardIdle;
  /** Reported agent / handler file paths, from the claim's poll. */
  nodeFiles?: FlowNodeFiles | null;
  /** Header actions (Open flow… / Edit…, or Run again / Open / Edit for the
   *  completed summary). See change: flows-dock-chip-and-panel-actions. */
  headerActions?: ReactNode;
}) {
  // Host layout flag + decorator slot via the primitive registry (a runtime bundle must not own them).
  // See change: externalize-flows-and-subagents (D6).
  const useIsMobile = useUiPrimitive(UI_PRIMITIVE_KEYS.useIsMobile);
  const BreadcrumbSlot = useUiPrimitive(UI_PRIMITIVE_KEYS.breadcrumbSlot);
  const isMobile = useIsMobile();
  const t = useT();
  // One panel for every phase: a completed flow renders here in `summary` mode
  // (no separate FlowSummary shell). See change: unify-flow-rendering (D1).
  const mode: "idle" | "live" | "summary" = idle ? "idle" : flowState.status === "running" ? "live" : "summary";
  const isSummary = mode === "summary";
  const Dialog = useUiPrimitiveOrNull(UI_PRIMITIVE_KEYS.dialog);
  const [graphOpen, setGraphOpen] = useState(false);
  // Shared graph⇄card selection. See change:
  // improve-flow-graph-dialog-and-card-interaction.
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Persisted per session so a collapsed dashboard stays collapsed across
  // remounts. See change: fix-flow-ui-graph-zoom-summary. Completed panels use
  // the `summary` key; the claim remounts on entering/leaving summary mode, so
  // the right key is read on first render. See change: unify-flow-rendering (D1).
  const [collapsed, toggleCollapsed] = useFlowCollapsePersisted(sessionId, isSummary ? "summary" : "dashboard");
  // Agent cards section: collapsed by default, persisted per session. The
  // graph is the primary view; a node click opens the section.
  // See change: update-flows-plugin (D7).
  const [cardsCollapsed, toggleCardsCollapsed] = useFlowCollapsePersisted(sessionId, "cards");
  const cardsRegionId = `flow-agent-cards-${useId().replace(/:/g, "")}`;
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [activeTabId, setActiveTabId] = useState<string>(flowState.flowName);
  const [followMode, setFollowMode] = useState(true);
  const prevFlowNameRef = useRef(flowState.flowName);

  // Build tab list from flowStates
  const tabs: FlowTab[] = useMemo(() => {
    if (idle || !flowStates || flowStates.size <= 1) return [];
    return Array.from(flowStates.keys()).map(name => ({
      id: name,
      label: name,
      isActive: name === flowState.flowName,
    }));
  }, [idle, flowStates, flowState.flowName]);

  // Follow mode: auto-switch to latest active flow
  useEffect(() => {
    if (followMode && flowState.flowName !== prevFlowNameRef.current) {
      setActiveTabId(flowState.flowName);
    }
    prevFlowNameRef.current = flowState.flowName;
  }, [followMode, flowState.flowName]);

  // Determine which flow state to display based on active tab
  const displayState = useMemo(() => {
    if (!idle && flowStates && activeTabId !== flowState.flowName) {
      return flowStates.get(activeTabId) || flowState;
    }
    return flowState;
  }, [idle, flowStates, activeTabId, flowState]);

  // A completed panel always shows the flow that completed — a manually
  // selected tab cannot leak into it. See change: unify-flow-rendering (D1).
  const shownState = isSummary ? flowState : displayState;

  // Agent / handler file paths so every card (idle, pending, running) can open
  // its file. See change: attach-flow-before-run.
  const agents = Array.from(withNodeFiles(shownState, nodeFiles ?? null).agents.values());
  const allAgents = Array.from(flowState.agents.values());

  const handleSelectStep = useCallback((stepId: string) => {
    setSelectedStepId((prev) => (prev === stepId ? null : stepId));
  }, []);
  // Graph node click: toggle the selection AND open the Agent cards section
  // (a second click clears the selection; the section stays open).
  const cardsCollapsedRef = useRef(cardsCollapsed);
  cardsCollapsedRef.current = cardsCollapsed;
  const handleSelectNode = useCallback(
    (stepId: string) => {
      setSelectedStepId((prev) => (prev === stepId ? null : stepId));
      if (cardsCollapsedRef.current) toggleCardsCollapsed();
    },
    [toggleCardsCollapsed],
  );
  useSelectionReset(shownState, selectedStepId, setSelectedStepId);
  // Entering idle (new attach / re-attach) starts fresh; leaving idle for live
  // keeps everything (same instance). See change: attach-flow-before-run (D2).
  const flowName = flowState.flowName;
  const resetOnEnterIdle = useCallback(() => {
    setSelectedStepId(null);
    setGraphOpen(false);
    setActiveTabId(flowName);
    setFollowMode(true);
  }, [flowName]);
  useOnEnterIdle(!!idle, resetOnEnterIdle);
  // Esc clears selection (Dialog handles its own Esc independently).
  useEffect(() => {
    if (!selectedStepId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedStepId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedStepId]);
  // Scroll the matching node + card (or fan-out group) into view on selection
  // (counterpart sync). Runs again once the Agent cards section opens. No
  // smooth scroll under reduced motion.
  useEffect(() => {
    if (!selectedStepId || !rootRef.current) return;
    const esc = selectedStepId.replace(/["\\]/g, "\\$&");
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = reduced ? "auto" : "smooth";
    for (const attr of ["data-node", "data-step"]) {
      rootRef.current
        .querySelector(`[${attr}="${esc}"]`)
        ?.scrollIntoView({ block: "nearest", inline: "nearest", behavior });
    }
  }, [selectedStepId, cardsCollapsed]);
  const doneCount = allAgents.filter(a => a.status === "complete" || a.status === "error" || a.status === "blocked" || a.status === "skipped").length;
  const counts = stepStateCounts(agents);
  const totalCount = allAgents.length;
  const isRunning = mode === "live";
  const progressText = idle
    ? t("flowNotStarted", undefined, "not started")
    : t("stepsCount", { done: doneCount, total: totalCount }, `${doneCount}/${totalCount} steps`);

  // Parent-mailbox questions: the run's open questions, the whole-run waiting
  // state and one 30 s clock for every remaining time in this panel.
  // See change: adopt-flow-parent-mailbox (D6).
  const runOpen = isRunning ? openQuestions(flowState) : [];
  const runOpenIds = runOpen.map((q) => q.id);
  const shownOpen = openQuestions(shownState);
  const waiting = isRunning ? waitingState(flowState) : null;
  const now = useMinuteClock([...runOpen, ...shownOpen].some((q) => typeof q.expiresAt === "number"));
  const remainingOf = (state: FlowState) => {
    const at = nearestExpiry(state);
    return at === undefined ? null : formatRemaining(at, now, t);
  };
  const runRemaining = runOpen.length > 0 ? remainingOf(flowState) : null;
  const waitingText = waiting
    ? waiting.kind === "waiting"
      ? t("waitingForAnswer", undefined, "waiting for answer")
      : t("nWaitingForAnswer", { n: waiting.n }, `${waiting.n} waiting for answer`)
    : null;

  const handleTabClick = (tabId: string) => {
    setActiveTabId(tabId);
    setFollowMode(false); // Manual click disables follow
  };

  const handleToggleFollow = () => {
    const newFollow = !followMode;
    setFollowMode(newFollow);
    if (newFollow) {
      // Re-enable: jump to latest active flow
      setActiveTabId(flowState.flowName);
    }
  };

  // Mobile collapsed bar (not-started and running only; a completed flow
  // renders its full panel).
  if (isMobile && !mobileExpanded && !isSummary) {
    return (
      <div
        data-testid="flow-dashboard-mobile-bar"
        onClick={() => setMobileExpanded(true)}
        className="px-3 py-2 bg-[var(--bg-tertiary)] border-b border-[var(--border-subtle)] cursor-pointer flex items-center gap-2"
      >
        <span className="text-blue-400 text-sm">π</span>
        <span className="text-sm text-[var(--text-primary)] truncate flex-1">
          {flowState.flowName} · {progressText}
          {waitingText && <span className="ml-1.5 text-[var(--accent-purple-text)] font-medium">· {waitingText}</span>}
        </span>
        {runOpen.length > 0 && <QuestionPill count={runOpen.length} remaining={runRemaining} />}
        <span className="text-[10px] text-[var(--text-tertiary)]">tap to expand</span>
      </div>
    );
  }

  const graphBlock = (
    <>
      <FlowGraph
        steps={flowStateToGraphSteps(shownState)}
        fit
        selectedStepId={selectedStepId}
        onSelectStep={handleSelectNode}
        onExpand={Dialog ? () => setGraphOpen(true) : undefined}
      />
      {shownState.flowSource && (
        <div className="mt-1">
          <FlowYamlPopoverButton
            flowSource={shownState.flowSource}
            flowName={shownState.flowName}
            sessionId={sessionId}
          />
        </div>
      )}
      {/* Expanded graph — centered Dialog with pan/zoom. See change: show-flow-cards-in-summary. */}
      {Dialog && (
        <Dialog
          open={graphOpen}
          onClose={() => setGraphOpen(false)}
          title={`Flow graph · ${shownState.flowName}`}
          size="full"
        >
          {/* Non-fit (pan/zoom) graph fills the full-size dialog. See change:
              improve-flow-graph-dialog-and-card-interaction. */}
          <div style={{ height: "82vh", overflow: "hidden" }}>
            <FlowGraph
              steps={flowStateToGraphSteps(shownState)}
              selectedStepId={selectedStepId}
              onSelectStep={handleSelectNode}
            />
          </div>
        </Dialog>
      )}
    </>
  );

  // Agent cards — every step card in a disclosure, collapsed by default
  // (graph-first panel). The header summarises the step count and states so
  // nothing hides silently. Geometry of the grid inside is unchanged (shared
  // helper). See change: update-flows-plugin (D7).
  const cardsSection = (
    <div className="mt-2 rounded-lg border border-[var(--border-secondary)]" data-testid="flow-agent-cards-section">
      <button
        type="button"
        data-testid="flow-agent-cards-toggle"
        aria-expanded={!cardsCollapsed}
        aria-controls={cardsRegionId}
        onClick={toggleCardsCollapsed}
        className="focus-ring w-full flex flex-wrap items-center gap-x-2 gap-y-1 min-h-[44px] sm:min-h-[32px] rounded-lg px-2 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
      >
        <Icon path={cardsCollapsed ? mdiChevronRight : mdiChevronDown} size={0.6} className="text-[var(--text-secondary)]" />
        <span>{t("agentCards", undefined, "Agent cards")}</span>
        <span className="text-[var(--text-secondary)]" data-testid="flow-agent-cards-count">{counts.steps}</span>
        <span className="flex flex-wrap items-center gap-1 font-normal">
          {counts.done > 0 && <SettingsStatusPill tone="success">{t("cardsDone", { n: counts.done }, `${counts.done} done`)}</SettingsStatusPill>}
          {counts.running > 0 && <SettingsStatusPill tone="info">{t("cardsRunning", { n: counts.running }, `${counts.running} running`)}</SettingsStatusPill>}
          {counts.failed > 0 && <SettingsStatusPill tone="error">{t("cardsFailed", { n: counts.failed }, `${counts.failed} failed`)}</SettingsStatusPill>}
          {counts.skipped > 0 && <SettingsStatusPill tone="neutral">{t("cardsSkipped", { n: counts.skipped }, `${counts.skipped} skipped`)}</SettingsStatusPill>}
          {shownOpen.length > 0 && <QuestionPill count={shownOpen.length} remaining={remainingOf(shownState)} />}
        </span>
      </button>
      <div id={cardsRegionId} hidden={cardsCollapsed} className="p-2 pt-0">
        {!cardsCollapsed && (
          <FlowStepCards
            state={shownState}
            agents={agents}
            session={session}
            sessionId={sessionId}
            selectedStepId={selectedStepId}
            onSelect={handleSelectStep}
            now={now}
          />
        )}
      </div>
    </div>
  );

  return (
    <div
      ref={rootRef}
      data-testid="flow-dashboard"
      data-flow-mode={mode}
      className="bg-[var(--bg-secondary)] border-b border-[var(--border-subtle)] px-3 py-2"
    >
      {/* Header */}
      {isSummary ? (
        <div className="flex items-center gap-2 mb-1.5">
          {/* Minimal disclosure chevron, left of the flow name (not near Dismiss). */}
          <button
            onClick={toggleCollapsed}
            data-testid="flow-summary-panel-toggle"
            title={collapsed ? "Expand summary" : "Collapse summary"}
            aria-expanded={!collapsed}
            className="inline-flex -ml-0.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
          >
            <Icon path={collapsed ? mdiChevronRight : mdiChevronDown} size={0.6} />
          </button>
          <FlowSummaryStatus flowState={flowState} agents={agents} />
          {headerActions}
          <button
            onClick={onDismiss}
            className="text-[11px] px-1.5 py-0.5 rounded border border-[var(--border-subtle)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
          >
            <Icon path={mdiCloseCircleOutline} size={0.4} className="inline mr-0.5" />Dismiss
          </button>
        </div>
      ) : (
      <div className="flex items-center gap-2 mb-2">
        <span
          className="inline-flex text-[var(--text-tertiary)] cursor-pointer"
          onClick={toggleCollapsed}
        >
          <Icon path={collapsed ? mdiChevronRight : mdiChevronDown} size={0.6} />
        </span>
        {/* Every working step waits on a question → a static purple `?`
            replaces the spinner; mixed keeps the spinner. (D6) */}
        {isRunning && waiting?.kind === "waiting" ? (
          <Icon
            path={mdiHelpCircleOutline}
            size={0.55}
            className="text-[var(--accent-purple-text)] shrink-0"
            aria-label={t("waitingAria", undefined, "waiting for an answer")}
            data-testid="flow-waiting-icon"
          />
        ) : isRunning ? (
          <Icon path={mdiLoading} size={0.55} className="text-blue-400 animate-spin shrink-0" />
        ) : (
          <span className="text-blue-400 text-sm font-medium">π</span>
        )}
        <span className="text-sm text-[var(--text-primary)] truncate flex-1">
          {flowState.flowName}
          <span className="text-[var(--text-tertiary)] ml-1.5">{progressText}</span>
          {waitingText && (
            <span data-testid="flow-waiting-text" className="ml-1.5 text-[var(--accent-purple-text)] font-medium">
              · {waitingText}
            </span>
          )}
        </span>

        {/* Collapsed: the open-question pill and Ask session. (D6) */}
        {collapsed && runOpen.length > 0 && (
          <>
            <QuestionPill count={runOpen.length} remaining={runRemaining} />
            <HeaderAskSession questionIds={runOpenIds} testId="flow-header-ask-session" />
          </>
        )}
        {headerActions}
        {idle && <IdleControls idle={idle} />}
        {isRunning && (
          <button
            onClick={(e) => { e.stopPropagation(); onAbort(shownState); }}
            className="text-[10px] px-1.5 py-0.5 rounded border border-red-500/30 text-red-400 hover:bg-red-500/10"
            title={t("abortFlow", undefined, "Abort flow")}
          >
            <Icon path={mdiStop} size={0.4} className="inline mr-0.5" />{t("abort", undefined, "Abort")}
          </button>
        )}
        {isMobile && (
          <button
            onClick={() => setMobileExpanded(false)}
            className="text-[10px] text-[var(--text-tertiary)]"
          >
            <Icon path={mdiChevronUp} size={0.4} className="inline mr-0.5" />collapse
          </button>
        )}
      </div>
      )}

      {isSummary ? (
        <>
          {/* Completed panel: collapse unmounts the body. Everything UNDER the
              graph lives in ONE fixed-height scroll box so the panel always
              fits the viewport. See change: unify-flow-rendering (D1). */}
          {!collapsed && (
            <>
              {graphBlock}
              <div className="mt-2 overflow-y-auto" style={{ maxHeight: "48vh" }} data-testid="flow-summary-scrollbox">
                {cardsSection}
                <FlowSummarySections flowState={flowState} agents={agents} onSendPrompt={onSendPrompt} />
              </div>
            </>
          )}
        </>
      ) : (
      /* DAG graph — structural minimap */
      <div className={`group-collapse ${collapsed ? "collapsed" : "expanded"}`}>
        <div>
          {/* Tab bar for multi-flow navigation */}
          <FlowTabBar
            tabs={tabs}
            activeTabId={activeTabId}
            followMode={followMode}
            onTabClick={handleTabClick}
            onToggleFollow={handleToggleFollow}
          />

          {/* Phase-2 breadcrumb decorator slot. See change: add-extension-ui-decorations. */}
          <BreadcrumbSlot session={session} />

          {graphBlock}
          {cardsSection}
        </div>
      </div>
      )}
    </div>
  );
}

const LOADING: IdleLoad = Object.freeze({ kind: "loading" }) as IdleLoad;

/**
 * Fetch + build the attached flow's idle state once per attach (id + source),
 * cancel-safe on unmount (FlowAgentCard fetch pattern). The built state is kept
 * in React state, so its `agents` / `dagSteps` references are stable.
 *
 * Retries once when the bridge's report arrives (`reportReady` false → true):
 * a runtime-registered flow dir 403s on the host fallback until then, and that
 * failure must not outlive the report. Bounded — the report flips at most once
 * per session. See change: attach-flow-before-run (D6, D11).
 */
function useAttachedFlowState(attachment: FlowAttachment | null, sessionId: string, reportReady: boolean): IdleLoad {
  const t = useT();
  const name = attachment?.name ?? "";
  const source = attachment?.source;
  // View-only (path-opened) files are admitted on the plugin route only.
  // See change: add-flow-open-tool (D7).
  const noHostFallback = attachment?.viewOnly === true;
  const key = attachment ? `${attachment.id}\u0000${source ?? ""}` : "";
  const [state, setState] = useState<{ key: string; load: IdleLoad } | null>(null);

  useEffect(() => {
    if (!key || !source) return;
    let cancelled = false;
    const fail = (message: string) => {
      if (!cancelled) setState({ key, load: { kind: "error", message } });
    };
    // Plugin file endpoint (runtime-registered flow dirs) → host fallback.
    fetchFlowFile(sessionId, source, { noHostFallback })
      .then((content) => {
        if (!cancelled) setState({ key, load: buildIdleFlowState(content, { name, source }) });
      })
      .catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
    };
  }, [key, name, source, sessionId, reportReady, noHostFallback]);

  if (!attachment) return LOADING;
  if (!source) {
    return { kind: "error", message: t("flowDefinitionLoadError", undefined, "Flow definition file unavailable") };
  }
  if (!state || state.key !== key) return LOADING;
  return state.load;
}

type Translate = ReturnType<typeof useT>;

function slotMessage(slot: FlowSlot, t: Translate): string {
  if (slot.mode === "loading") return t("flowLoading", undefined, "loading…");
  if (slot.error?.kind === "unavailable") return t("flowNoLongerAvailable", undefined, "no longer available");
  return slot.error?.message ?? "";
}

/**
 * Idle Run state: launch dialog → pending until the panel leaves idle or a
 * rejection for this flow newer than the submit arrives (compared on the event
 * clock, never the browser clock). A new attach starts fresh.
 * See change: attach-flow-before-run (D7).
 */
function useIdleRun(
  isIdle: boolean,
  attachmentId: string | undefined,
  flowName: string | undefined,
  lastRejection: FlowsSessionState["lastRejection"],
) {
  const t = useT();
  const [launchOpen, setLaunchOpen] = useState(false);
  const [pendingAfter, setPendingAfter] = useState<number | null>(null);
  const [rejectionReason, setRejectionReason] = useState<string | undefined>(undefined);
  // Identity of the latest submission; a stale send failure must not touch a
  // newer submission (or a new attach). Bumped on every submit and reset.
  const submissionRef = useRef(0);
  const reset = useCallback(() => {
    submissionRef.current++;
    setLaunchOpen(false);
    setPendingAfter(null);
    setRejectionReason(undefined);
  }, []);
  useEffect(() => {
    if (!isIdle) reset();
  }, [isIdle, reset]);
  const attachRef = useRef(attachmentId);
  useEffect(() => {
    if (attachRef.current !== attachmentId) reset();
    attachRef.current = attachmentId;
  }, [attachmentId, reset]);
  useEffect(() => {
    if (pendingAfter === null || !lastRejection) return;
    if (lastRejection.flowName !== flowName || lastRejection.timestamp <= pendingAfter) return;
    setPendingAfter(null);
    setRejectionReason(lastRejection.reason ?? t("flowRunRejected", undefined, "Start rejected"));
  }, [lastRejection, pendingAfter, flowName, t]);
  return {
    launchOpen,
    pending: pendingAfter !== null,
    rejectionReason,
    open: () => {
      setRejectionReason(undefined);
      setLaunchOpen(true);
    },
    cancel: () => setLaunchOpen(false),
    /** Returns the submission id to pass to `sendFailed`. */
    submitted: (): number => {
      setLaunchOpen(false);
      setPendingAfter(lastRejection?.timestamp ?? Number.NEGATIVE_INFINITY);
      return ++submissionRef.current;
    },
    /** The run request never reached the server — no rejection will arrive.
     *  Ignored when a newer submission / attach superseded `submission`. */
    sendFailed: (submission: number) => {
      if (submission !== submissionRef.current) return;
      setPendingAfter(null);
      setRejectionReason(t("flowRunSendFailed", undefined, "Could not start the flow"));
    },
  };
}

/** Minimal header for an attached flow that is loading or failed to load. */
function FlowSlotMessage({
  name,
  message,
  tone,
  onClose,
}: {
  name: string;
  message: string;
  tone: "muted" | "error";
  onClose: () => void;
}) {
  const t = useT();
  return (
    <div
      data-testid="flow-slot-message"
      data-tone={tone}
      className="bg-[var(--bg-secondary)] border-b border-[var(--border-subtle)] px-3 py-2 flex items-center gap-2"
    >
      <span className="text-blue-400 text-sm font-medium">π</span>
      <span className="text-sm text-[var(--text-primary)] truncate">{name}</span>
      <span className={`text-[11px] truncate flex-1 ${tone === "error" ? "text-red-400" : "text-[var(--text-tertiary)]"}`}>
        {message}
      </span>
      <button
        onClick={(e) => { e.stopPropagation(); onClose(); }}
        className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border-subtle)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        data-testid="flow-idle-close"
      >
        <Icon path={mdiClose} size={0.4} className="inline mr-0.5" />{t("closeAttachedFlow", undefined, "Close")}
      </button>
    </div>
  );
}

/**
 * Slot-consumer wrapper for the `content-header-sticky` claim.
 * Self-derives flow state from useFlowsSessionState and the per-session
 * attachment store, then resolves the slot: running flow → attached
 * (not-started) flow → completed summary → nothing. One
 * `<FlowDashboard key={flowName}>` keeps the instance across idle → live of the
 * same flow and remounts for a different one. See changes:
 * pluginize-flows-via-registry, attach-flow-before-run (D3, D4, D6-D8).
 */
export function FlowDashboardClaim({ session }: { session: DashboardSession }) {
  const sessionId = session.id;
  const { flowState, flowStates, lastFlowStartedAt, lastRejection } = useFlowsSessionState(sessionId);
  const events = useSessionEvents(sessionId);
  // Viewed session's flow panel: re-asks while the catalog is unknown.
  // See change: flows-dock-chip-and-panel-actions (D3, D5).
  const { flows: catalogFlows } = useFlowCatalog(sessionId, { autoAsk: true });
  const attachment = useFlowAttachment(sessionId);
  // Reported agent / handler file paths. Polling lives here (not in the panel)
  // because the panel does not render while the attached flow is loading or has
  // failed; a late report must still be able to resolve that failure.
  // See change: attach-flow-before-run (D11).
  const nodeFiles = useFlowNodeFiles(sessionId);
  const idleLoad = useAttachedFlowState(attachment, sessionId, nodeFiles !== null);
  const send = usePluginSend();
  const t = useT();

  const slot = resolveFlowSlot({
    live: flowState,
    liveStates: flowStates,
    attachment,
    idle: idleLoad,
    lastFlowStartedAt,
    flows: catalogFlows,
  });

  // Baseline from the first non-empty snapshot when attached on an empty
  // stream (replay arrives as one batch = the pre-attach history). (D4)
  const hasEvents = events.length > 0;
  useEffect(() => {
    if (attachment && attachment.baselineStartedAt === null && hasEvents) {
      resolveBaseline(sessionId, attachment.id, lastFlowStartedAt ?? 0);
    }
  }, [attachment, hasEvents, lastFlowStartedAt, sessionId]);

  // A consumed attachment never lingers in storage; the delete is conditional
  // on the id judged consumed, so another tab's fresh attach survives. (D4)
  useEffect(() => {
    if (attachment && slot.attachmentConsumed) clearAttachment(sessionId, attachment.id);
  }, [attachment, slot.attachmentConsumed, sessionId]);

  const attachedName = attachment?.name;
  const isIdle = slot.mode === "idle";
  const run = useIdleRun(isIdle, attachment?.id, attachedName, lastRejection);

  const idleDisplayState = isIdle ? slot.flowState : undefined;

  if (typeof import.meta !== "undefined" && (import.meta as { env?: { DEV?: boolean } }).env?.DEV) {
    // eslint-disable-next-line no-console
    console.debug("[flows] FlowDashboardClaim render", {
      sessionId,
      mode: slot.mode,
      flowName: slot.flowState?.flowName,
      flowStatus: slot.flowState?.status,
      flowsCount: flowStates.size,
    });
  }

  // Flow commands go to the flows plugin server as plugin_action, which relays
  // fixed pi events. See change: update-flows-plugin (D2).
  const flowControl = (action: "flow.abort") =>
    send({ type: "plugin_action", pluginId: "flows", sessionId, action });
  // Abort also closes the slot run when it runs, has a runId and is the run
  // displayed (no other tab selected), so it never reopens after a restart.
  // A failed dismiss leaves the run visible until a dismiss event arrives.
  // See change: fix-flow-reattach-per-run-state (D6).
  const abort = (displayed: FlowState) => {
    const sends = [flowControl("flow.abort")];
    if (flowState?.status === "running" && flowState.runId && displayed === flowState) sends.push(dismissRun(flowState.runId));
    for (const p of sends) {
      void Promise.resolve(p).catch((err: unknown) => console.error("[flows-plugin] plugin send failed:", err));
    }
  };
  // Dismiss names the run so the bridge persists it and replay keeps it gone.
  // See change: persist-flow-run-close (D3, D4).
  const dismissRun = (runId: string | undefined) =>
    send({ type: "plugin_action", pluginId: "flows", sessionId, action: "flow.dismiss-summary", ...(runId ? { payload: { runId } } : {}) });
  const detach = () => {
    if (attachment) clearAttachment(sessionId, attachment.id);
  };
  // Idle Close also dismisses the finished run the slot would fall back to, so
  // the slot ends empty and (with a runId) stays empty after replay; a run
  // without runId gets the legacy live-only clear-all. (D5)
  const closeIdle = () => {
    detach();
    if (flowState && flowState.status !== "running") void dismissRun(flowState.runId);
  };

  if (slot.mode === "none") return null;

  if (slot.mode === "loading" || slot.mode === "error") {
    // A view-only definition the server no longer admits (e.g. after a restart):
    // the agent can open it again. See change: add-flow-open-tool (D7).
    const reopen =
      slot.error?.kind === "load" && attachment?.viewOnly
        ? ` · ${t("flowViewOnlyReopenHint", undefined, "ask the agent to open it again")}`
        : "";
    return (
      <FlowSlotMessage
        name={attachedName ?? ""}
        message={slotMessage(slot, t) + reopen}
        tone={slot.mode === "error" ? "error" : "muted"}
        onClose={detach}
      />
    );
  }

  const shown = idleDisplayState ?? slot.flowState!;
  const flowInfo = catalogFlows.find((f) => f.name === shown.flowName);
  const headerVariant = isIdle ? "idle" : shown.status === "running" ? "live" : "summary";

  return (
    <>
      <FlowDashboard
        key={`${shown.flowName}:${headerVariant === "summary" ? "summary" : "active"}`}
        flowState={shown}
        flowStates={isIdle ? undefined : (flowStates as Map<string, FlowState>)}
        session={session}
        sessionId={sessionId}
        nodeFiles={nodeFiles}
        headerActions={
          <FlowHeaderActions
            sessionId={sessionId}
            flowName={shown.flowName}
            variant={headerVariant}
            viewOnly={isIdle && attachment?.viewOnly === true}
          />
        }
        idle={
          isIdle
            ? {
                onRun: run.open,
                onClose: closeIdle,
                runDisabled: run.pending,
                rejectionReason: run.rejectionReason,
                viewOnly: attachment?.viewOnly === true,
              }
            : undefined
        }
        onAbort={abort}
        onDismiss={() => dismissRun(shown.runId)}
        onSendPrompt={(text: string, images?: ImageContent[]) =>
          send({ type: "send_prompt", sessionId, text, images })
        }
      />
      {isIdle && run.launchOpen && (
        <FlowLaunchDialog
          flowName={shown.flowName}
          description={flowInfo?.description}
          session={session}
          onSubmit={(task) => {
            const submission = run.submitted();
            // Own the promise: a failed send yields no rejection event, so
            // re-enable Run here. See change: attach-flow-before-run (D7).
            void Promise.resolve(
              send({
                type: "plugin_action",
                pluginId: "flows",
                sessionId,
                action: "flow.run",
                payload: { flowName: shown.flowName, ...(task ? { task } : {}) },
              }),
            ).catch((err: unknown) => {
              console.error("[flows-plugin] plugin send failed:", err);
              run.sendFailed(submission);
            });
          }}
          onCancel={run.cancel}
        />
      )}
    </>
  );
}
