import { useT, useUiPrimitive, useUiPrimitiveOrNull } from "@blackbelt-technology/dashboard-plugin-runtime";
// AgentMetricSlot is a slot CONSUMER (Phase-2 decorator slot), not a primitive
// — it stays as a direct import. See add-plugin-ui-primitive-registry Decision 4.
import { AgentMetricSlot } from "@blackbelt-technology/pi-dashboard-client-utils/extension-ui/AgentMetricSlot";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { closeLine } from "../flow-questions.js";
import type { FlowAgentState, FlowQuestionState } from "../types.js";
import { mdiCallSplit, mdiCodeBraces, mdiCodeTags, mdiEyeOffOutline, mdiEyeOutline, mdiFileDocumentOutline, mdiHelpCircleOutline, mdiRefresh, mdiSourceBranch } from "@mdi/js";
import { Icon } from "@mdi/react";
import React, { useState } from "react";
import { FlowAgentDetail } from "./FlowAgentDetail.js";
import { FlowQuestionBlock } from "./FlowQuestionBlock.js";
import { useOpenFileInEditor } from "./flow-files.js";
import { formatCost } from "./format-cost.js";

/** Shared shape of the card header's small badges (kind, question). */
const HEADER_BADGE = "text-[9px] px-1 rounded flex-shrink-0 inline-flex items-center gap-0.5";

/** Last path segment — the card's basename line. Mirrors the editor-pane copies. */
function basenameOf(p: string): string {
  const parts = p.split("/");
  return parts[parts.length - 1] || p;
}

export function FlowAgentCard({
  agent,
  selected,
  session,
  sessionId,
  onSelect,
  openQuestions,
  questionHistory,
  now,
}: {
  agent: FlowAgentState;
  /** Open parent-mailbox questions on this card (purple border, `question`
   *  badge, Question block). See change: adopt-flow-parent-mailbox (D4). */
  openQuestions?: readonly FlowQuestionState[];
  /** Closed questions on this card (`Questions (n)` history). */
  questionHistory?: readonly FlowQuestionState[];
  /** Clock for remaining times (one per panel, passed down). */
  now?: number;
  selected?: boolean;
  /** Phase-2 decorator host — used for `agent-metric` filtering by agentId. */
  session?: Pick<DashboardSession, "uiDecorators">;
  /** Session id of the parent flow — threaded to FlowAgentDetail. */
  sessionId?: string;
  /** Toggle shared graph⇄card selection. See change: improve-flow-graph-dialog-and-card-interaction. */
  onSelect?: (stepId: string) => void;
}) {
  const stepId = agent.stepId || agent.agentName;
  const t = useT();
  const AgentCardShell = useUiPrimitive(UI_PRIMITIVE_KEYS.agentCard);
  // Soft lookup: production registers `logBlock` (main.tsx); when absent the
  // code-node preview falls back to the reserved two-line body slot.
  const LogBlock = useUiPrimitiveOrNull(UI_PRIMITIVE_KEYS.logBlock);
  const formatTokens = useUiPrimitive(UI_PRIMITIVE_KEYS.formatTokens);
  const formatDuration = useUiPrimitive(UI_PRIMITIVE_KEYS.formatDuration);
  const Dialog = useUiPrimitive(UI_PRIMITIVE_KEYS.dialog);
  // File buttons open the file in the host editor (Split view).
  // See change: attach-flow-before-run.
  const openInEditor = useOpenFileInEditor(sessionId);

  // Eye-button detail state: opens the FlowAgentDetail run-history view in a
  // ui:dialog (replaces the prior anchored popover). See change:
  // improve-flow-graph-dialog-and-card-interaction.
  const [detailOpen, setDetailOpen] = useState(false);

  const displayName = agent.label || agent.stepId || agent.agentName;
  const displayRole = agent.cardRole || agent.model || "";
  const isComplete = agent.status === "complete" || agent.status === "error" || agent.status === "blocked";
  // Strip provider prefix for display (e.g., "anthropic/claude-opus-4-6" → "claude-opus-4-6")
  const displayModel = agent.resolvedModel
    ? (agent.resolvedModel.split("/").pop() ?? agent.resolvedModel)
    : "";
  const rawModel = agent.model || "";
  const hasAlias = rawModel.startsWith("@");

  // Node-kind badge. Card type is decided by `nodeKind` (surface-node-kind
  // contract); falls back to `stepType` for runs persisted before the
  // contract. See change: rework-flows-plugin-for-new-pi-flows.
  const kind = agent.nodeKind ?? agent.stepType;
  const isCodeKind = kind === "code" || kind === "code-decision";
  const kindBadge =
    kind === "code"
    ? <span className={`${HEADER_BADGE} text-cyan-400/80 bg-cyan-400/10`}><Icon path={mdiCodeTags} size={0.4} /> code</span>
    : kind === "code-decision"
    ? <span className={`${HEADER_BADGE} text-cyan-400/80 bg-cyan-400/10`}><Icon path={mdiCallSplit} size={0.4} /> decision</span>
    : kind === "fork" || kind === "agent-decision"
    ? <span className={`${HEADER_BADGE} text-amber-400/70 bg-amber-400/10`}><Icon path={mdiSourceBranch} size={0.4} /> fork</span>
    : null;

  // Code-node program logs ride the assistant-text channel; the card's
  // nodeKind makes them "logs". (surface-node-kind D1.)
  const logLines = isCodeKind
    ? agent.detailHistory.flatMap((e) => (e.kind === "text" ? [e.text] : []))
    : [];
  const outputs = agent.typedOutputs ? Object.entries(agent.typedOutputs).filter(([k]) => k !== "branch") : [];

  const asking = (openQuestions?.length ?? 0) > 0;
  const history = questionHistory ?? [];
  const baseHeaderRight = agent.loopIteration != null && agent.loopIteration > 0 ? (
    <span className="text-[10px] text-blue-400 flex-shrink-0 inline-flex items-center gap-0.5">
      <Icon path={mdiRefresh} size={0.4} />{agent.loopIteration}/{agent.loopMax}
    </span>
  ) : (agent.runCount ?? 1) > 1 ? (
    <span className="text-[10px] text-blue-400 flex-shrink-0 inline-flex items-center gap-0.5">
      <Icon path={mdiRefresh} size={0.4} />{agent.runCount}
    </span>
  ) : kindBadge;
  // The `question` badge goes BEFORE the loop / re-run / kind badge (all kept).
  const headerRight = asking ? (
    <span className="inline-flex items-center gap-1 flex-shrink-0">
      <span
        data-testid="flow-card-question-badge"
        className={`${HEADER_BADGE} text-[var(--accent-purple-text)] bg-[var(--tint-purple-bg)]`}
      >
        <Icon path={mdiHelpCircleOutline} size={0.4} /> {t("questionBadge", undefined, "question")}
      </span>
      {baseHeaderRight}
    </span>
  ) : (
    baseHeaderRight
  );

  // The stats line is the single carrier for secondary values (D7): a pending
  // blocked card shows `waiting: <deps>` there, else the complete/model/role
  // chain with cost preserved between tokens and duration.
  const waiting =
    agent.status === "pending" && agent.blockedBy.length > 0
      ? `waiting: ${agent.blockedBy.join(", ")}`
      : null;
  const stats = waiting ? (
    <span>{waiting}</span>
  ) : isComplete && agent.tokens ? (
    <span>↓{formatTokens(agent.tokens.input)} ↑{formatTokens(agent.tokens.output)}{agent.cost != null && agent.cost > 0 ? ` · ${formatCost(agent.cost)}` : ""} · {formatDuration(agent.duration ?? 0)}</span>
  ) : displayModel ? (
    <span>{displayModel}</span>
  ) : displayRole ? (
    <span>{displayRole}</span>
  ) : null;

  // One monospace basename line: handler target → agent .md source → @alias.
  // The full path/alias is the line's tooltip (D4).
  const basenameLine =
    isCodeKind && agent.codeTarget
      ? { text: basenameOf(agent.codeTarget), title: agent.codeTarget }
      : agent.sourcePath
        ? { text: basenameOf(agent.sourcePath), title: agent.sourcePath }
        : hasAlias
          ? { text: rawModel, title: rawModel }
          : null;

  // Display-only truncation to the LAST 2 tool calls, newest first (D3).
  const recentTools = agent.recentTools.slice(-2).reverse();

  return (
    <div data-step={stepId} data-selected={selected ? "true" : undefined} className="h-full [&>*]:h-full">
    <AgentCardShell
      name={displayName}
      status={agent.status}
      headerRight={headerRight}
      stats={stats}
      selected={selected}
      {...(asking ? { accent: "question" as const } : {})}
      onClick={onSelect ? () => onSelect(stepId) : undefined}
    >
      <div className="flex flex-col flex-1">
        {/* One monospace basename line; the full path/alias is the tooltip. */}
        {basenameLine && (
          <div
            data-testid="flow-card-basename"
            className="text-[10px] leading-[15px] text-[var(--text-tertiary)] font-mono truncate @max-[480px]:hidden"
            title={basenameLine.title}
          >
            {basenameLine.text}
          </div>
        )}

        {/* Phase-2 agent-metric decorator slot. See change: add-extension-ui-decorations. */}
        <AgentMetricSlot session={session} agentId={agent.agentName} />

        {/* Body: code nodes with logs show the LogBlock preview (it defines the
            height and the row grows with it); agent nodes and logless code
            nodes reserve two lines via an explicit line box, never pad rows. */}
        {isCodeKind ? (
          logLines.length > 0 && LogBlock ? (
            <div data-testid="flow-card-body" className="mt-1 @max-[480px]:hidden">
              <LogBlock
                label={t("programLog", undefined, "Program log")}
                text={logLines.join("\n")}
                preview
                previewLines={2}
              />
            </div>
          ) : (
            <div
              data-testid="flow-card-body"
              className="mt-1 text-[10px] leading-[15px] min-h-[30px] text-[var(--text-tertiary)] @max-[480px]:hidden"
            />
          )
        ) : (
          <div
            data-testid="flow-card-body"
            className="mt-1 text-[10px] leading-[15px] min-h-[30px] text-[var(--text-tertiary)] @max-[480px]:hidden"
          >
            {recentTools.map((tool, i) => (
              <div key={i} className="truncate">
                {i === 0 ? "▸" : "·"} {tool.toolName} {tool.inputPreview}
              </div>
            ))}
          </div>
        )}

        {/* Open questions: the Question block after the body. */}
        {openQuestions?.map((q) => <FlowQuestionBlock key={q.id} q={q} now={now ?? Date.now()} />)}

        {/* Chosen branch (code-decision / agent-decision) */}
        {agent.branch && (
          <div className="mt-1 text-[10px] font-mono">
            <span className="text-[var(--text-tertiary)]">branch </span>
            <span className="text-cyan-400 font-semibold">{agent.branch}</span>
          </div>
        )}

        {/* Typed outputs (agent + code contract) */}
        {outputs.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {outputs.map(([k, v]) => (
              <span key={k} className="text-[10px] font-mono bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-1 py-0.5 truncate max-w-[160px]" title={`${k}: ${v}`}>
                <span className="text-cyan-400">{k}</span>: {v}
              </span>
            ))}
          </div>
        )}

        {/* Soft (routed) vs hard (halted) failure outcome */}
        {agent.status === "error" && agent.outcome === "soft" && (
          <div className="mt-1 text-[10px] text-amber-400">⚠ soft-failed — routed to on_error</div>
        )}
        {agent.status === "error" && agent.outcome === "hard" && (
          <div className="mt-1 text-[10px] text-red-400">✕ hard-failed — halted flow</div>
        )}

        {/* Closed questions: `Questions (n)` with one close line each; the full
            line and the answerer's notes are the tooltip. */}
        {history.length > 0 && (
          <div data-testid="flow-card-question-history" className="mt-2 flex flex-col gap-0.5 border-t border-[var(--border-subtle)] pt-1 text-[11px]">
            <span className="text-[var(--text-tertiary)]">{t("questionsHistory", { n: history.length }, `Questions (${history.length})`)}</span>
            {history.map((q) => {
              const line = closeLine(q, t);
              const tip = [q.question, line, q.closed?.notes].filter(Boolean).join("\n");
              return (
                <div key={q.id} data-testid="flow-card-question-line" className="flex gap-1 min-w-0 text-[var(--text-secondary)]" title={tip}>
                  <Icon path={mdiHelpCircleOutline} size={0.4} className="shrink-0 mt-0.5 text-[var(--text-tertiary)]" />
                  <span className="truncate flex-1 min-w-0">{q.question}</span>
                  <span data-testid="flow-card-question-close" className="truncate max-w-[50%] text-[var(--text-tertiary)]">{line}</span>
                </div>
              );
            })}
          </div>
        )}

        {/* View source / detail icons — bottom-right of card */}
        <div className="flex justify-end mt-auto pt-1 gap-1">
            {openInEditor && isCodeKind && agent.codeTarget && (
              <button
                onClick={(e) => { e.stopPropagation(); openInEditor(agent.codeTarget as string); }}
                className="transition-colors h-6 w-6 rounded inline-flex items-center justify-center text-[var(--text-tertiary)] hover:text-cyan-400 hover:bg-[var(--bg-surface)]"
                title={t("openHandlerInEditor", undefined, "Open handler in editor")}
              >
                <Icon path={mdiCodeBraces} size={0.45} />
              </button>
            )}
            {openInEditor && agent.sourcePath && (
              <button
                onClick={(e) => { e.stopPropagation(); openInEditor(agent.sourcePath as string); }}
                className="transition-colors h-6 w-6 rounded inline-flex items-center justify-center text-[var(--text-tertiary)] hover:text-blue-400 hover:bg-[var(--bg-surface)]"
                title={t("openSourceInEditor", { name: displayName }, `Open ${displayName} source in editor`)}
              >
                <Icon path={mdiFileDocumentOutline} size={0.45} />
              </button>
            )}
          <button
            onClick={(e) => { e.stopPropagation(); setDetailOpen((prev) => !prev); }}
            className={`transition-colors min-h-6 px-1.5 py-0.5 rounded text-[11px] inline-flex items-center gap-1 border ${
              detailOpen
                ? "text-blue-400 bg-blue-400/10 border-blue-400/40"
                : "border-[var(--border-subtle)] text-[var(--text-tertiary)] hover:text-blue-400 hover:border-blue-400/40 hover:bg-blue-400/10"
            }`}
            title={
              detailOpen
                ? t("closeAgentDetail", { name: displayName }, `Close ${displayName} detail`)
                : t("viewAgentDetail", { name: displayName }, `View ${displayName} detail`)
            }
          >
            <Icon path={detailOpen ? mdiEyeOffOutline : mdiEyeOutline} size={0.55} />
            <span className="text-[10px]">{t("details", undefined, "Details")}</span>
          </button>
          {/* Agent detail opens in the ui:dialog (the dialog title carries the
              agent name; FlowAgentDetail's onBack maps to onClose). `h-[70vh]
              flex flex-col` gives MinimalChatView's `h-full` mode a concrete
              height + flex parent so the body scrolls instead of overflowing.
              See change: improve-flow-graph-dialog-and-card-interaction. */}
          <Dialog
            open={detailOpen}
            onClose={() => setDetailOpen(false)}
            size="lg"
            flush
          >
            {/* STAYS: a DEFINITE height pin, not a duplicated flex context —
                the popout keeps a stable height as the transcript grows.
                See change: fix-flush-dialog-scroll-and-close-collision. */}
            <div className="h-[70vh] overflow-hidden flex flex-col">
              <FlowAgentDetail
                agent={agent}
                onBack={() => setDetailOpen(false)}
                sessionId={sessionId}
              />
            </div>
          </Dialog>
        </div>
      </div>
    </AgentCardShell>
    </div>
  );
}
