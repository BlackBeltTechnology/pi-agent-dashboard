import { isWidgetBarPrompt, useSlotClaimsVersion, useSlotRegistryOrNull } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { EmptyState } from "@blackbelt-technology/pi-dashboard-client-utils/EmptyState";
import { Skeleton } from "@blackbelt-technology/pi-dashboard-client-utils/Skeleton";
import { useMediaQuery } from "@blackbelt-technology/pi-dashboard-client-utils/useMediaQuery";
import {
  isNotifyRowVisible,
  toolCallPrefKey,
  toolGroupMode,
} from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import type { SteerEntryView } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { mdiAlertCircleOutline, mdiCheck, mdiChevronDown, mdiChevronUp, mdiClose, mdiCommentQuestionOutline, mdiContentCopy, mdiLanDisconnect, mdiLoading, mdiSourceFork, mdiTextBox } from "@mdi/js";
import { Icon } from "@mdi/react";
import { defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import React, { forwardRef, lazy, Suspense, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useActiveChatSelection } from "../../hooks/useActiveChatSelection.js";
import { useChatMotion } from "../../hooks/useChatMotion.js";
import { isDebugTool } from "../../hooks/useDebugToolsVisible.js";
import { useDisplayPrefs } from "../../hooks/useDisplayPrefs.js";
import { useFxVisibility } from "../../hooks/useFxVisibility.js";
import { useMobile } from "../../hooks/useMobile.js";
import { attachmentOriginalUrl } from "../../lib/chat/attachment-original-url.js";
import { ChatMotionContext, type ChatMotionValue } from "../../lib/chat/chat-motion-context.js";
import { assembleClipboardParts, buildOutsideClipboardText, buildSelectionClipboardText, splitRangeAroundContainer } from "../../lib/chat/chat-selection-copy.js";
import { buildRowKeyToIndex, buildToolCallToRowIndex, buildTurnToFirstRowIndex, computeRowTextChars, estimateVirtualRowSize, isBurst, isGroup, liveSelectionRowSpan, mergeCopySpan, rangeRowSpanInContainer, rangeToRowIndexSpan, retainedSelectionRows, type SelectionRowSpan, virtualRowKey } from "../../lib/chat/chat-virtual-rows.js";
import { collapseRepeatedNotifies } from "../../lib/chat/collapse-repeated-notifies.js";
import { findActiveInteractiveToolResultIds, findRetriedErrorIds, findSurfaceSuppressedErrorIds } from "../../lib/chat/collapse-retried-errors.js";
// RetryBanner + ErrorBanner replaced by the unified SessionBanner mounted
// in App.tsx (sticky above the command input). See change:
// unify-status-banner-and-terminal-limit-stop.
import type { ChatImage, ChatMessage, InteractiveUiRequest, SessionState } from "../../lib/chat/event-reducer.js";
import { FollowGlide, planBottomPin } from "../../lib/chat/follow-glide.js";
import { type BurstItem, groupToolBursts, type ToolBurstGroup as ToolBurstGroupData } from "../../lib/chat/group-tool-bursts.js";
import { isStandaloneTool, type ToolCallGroup } from "../../lib/chat/group-tool-calls.js";
import { createToolOpenMemory, heldToolGroupId, type ToolOpenMemory } from "../../lib/chat/held-tool-group.js";
import {
  HISTORY_GAP_ROW_ID,
  type HistoryGapState,
  historyGapTerminus,
  isHeadFree,
  SETTLE_MS,
  shouldAutoLoadHistory,
} from "../../lib/chat/history-gap.js";
import { JumpLoop, type JumpTarget } from "../../lib/chat/jump-loop.js";
import { type ArrivalInput, type ArrivalToolRow, ArrivalTracker, BULK_ARRIVAL_LIMIT, NO_ARRIVALS, sameDecision } from "../../lib/chat/live-arrival.js";
import { derivePendingFreeFloating } from "../../lib/chat/pending-free-floating.js";
import { asMessage, derivePromptRail, findPromptRow, holdsPlace, type PromptRailModel, promptRowKey, type RailView } from "../../lib/chat/prompt-rail.js";
import { computeAnchorCorrection } from "../../lib/chat/selection-anchor.js";
import { splitTopLevelBlocks } from "../../lib/chat/split-markdown-blocks.js";
import { getClaimDisplayCategory, isToolCallKindVisible } from "../../lib/chat/tool-summary.js";
import { usePacedText } from "../../lib/chat/use-paced-text.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import {
  CHAT_TRANSCRIPT_BOUND,
  CHAT_TRANSCRIPT_FLOOR,
  CHAT_TRANSCRIPT_WEIGHT,
} from "../../lib/layout/chat-pane-row-class.js";
import { ownerDisplayName } from "../../lib/plugins/event-type-owners.js";
import { usePluginAvailability } from "../../lib/plugins/plugin-availability.js";
import type { HistoryLoadPhase } from "../../lib/replay/history-load-phase.js";
import { REPLAY_PILL_DELAY_MS } from "../../lib/replay/loading-history.js";
import { promptDesyncGatesFromState, usePromptDesync } from "../../lib/session/prompt-desync.js";
import { registerVisibleTranscript } from "../../lib/session/visible-transcripts.js";
import { formatMessageTime } from "../../lib/util/format.js";
import { buildTurnSummaries, type TurnSummary } from "../../lib/util/lineDelta.js";
import { isOutOfCwd, normalizeUnderCwd } from "../../lib/util/normalize-path.js";
import { ChangeSummaryBlock } from "../diff/ChangeSummaryBlock.js";
import { getInteractiveRenderer } from "../interactive-renderers/registry.js";
import { FilePreviewHost, FilePreviewProvider } from "../preview/FilePreviewContext.js";
import { ImageLightbox } from "../preview/ImageLightbox.js";
import { MarkdownContent } from "../preview/MarkdownContent.js";
import { CopyButton } from "../primitives/CopyButton.js";
import { ErrorBoundary } from "../primitives/ErrorBoundary.js";
import { Toast, useToast } from "../primitives/Toast.js";
import { RetriedErrorBadge } from "../session/RetriedErrorBadge.js";
import { useOptionalSplitWorkspace } from "../split/SplitWorkspaceContext.js";
import { ChatEnter } from "./ChatEnter.js";
import { LazyPromptRail } from "./lazy-prompt-rail.js";
import { normalizeSteering, PendingSteerCard, PendingSteerClearAll } from "./PendingSteerCard.js";
import type { PromptRailHandle } from "./PromptRail.js";
import { TrailingEdge } from "./TrailingEdge.js";

// D2/D3b (change: add-lazy-terminal-diff-bootstrap): the inline terminal card is
// a lazy boundary so a chat transcript without terminal history does not fetch
// xterm. A session whose history DOES contain a terminal card legitimately pays
// the fetch (Requirement-1 scoping, design D3b).
const InlineTerminalCard = lazy(() =>
  import("../terminal/InlineTerminalCard.js").then((m) => ({ default: m.InlineTerminalCard })),
);

import { CliSignInRow } from "../CliSignInCard.js";
import type { ToolContext } from "../tool-renderers/index.js";
import { withDefaultFileLink } from "../tool-renderers/make-tool-context.js";
import { BashOutputCard } from "./BashOutputCard.js";
import { CollapsedToolGroup } from "./CollapsedToolGroup.js";
import { CommandFeedbackCard } from "./CommandFeedbackCard.js";
import { CustomEntryRow, isBlankCustomEntry } from "./CustomEntryRow.js";
import { HistoryGapDivider } from "./HistoryGapDivider.js";
import { TranscriptLinkScope } from "./LinkResolutionProvider.js";
import { MissingToolInlineError } from "./MissingToolInlineError.js";
import { MultiAskPanel } from "./MultiAskPanel.js";
import { OwnedEventGroupCard } from "./OwnedEventGroupCard.js";
import { RawEventCard } from "./RawEventCard.js";
import { SkillInvocationCard } from "./SkillInvocationCard.js";
import { SlowLoadNotice } from "./SlowLoadNotice.js";
import { ThinkingBlock } from "./ThinkingBlock.js";
import { ToolBurstGroup } from "./ToolBurstGroup.js";
import { ToolCallStep } from "./ToolCallStep.js";

interface Props {
  sessionId?: string;
  state: SessionState;
  toolContext: ToolContext;
  /**
   * Pre-confirm file links in this transcript (icon slot, found/missing/gated state, batched resolution).
   * Only the dashboard `App` sets it; the `ui:chat-view` plugin primitive and dialogs leave it off and render
   * links as before. See change: rich-chat-links (D1).
   */
  transcriptLinks?: boolean;
  /**
   * Show the prompt rail beside the transcript (desktop only). Set only by the dashboard `App`; embedders keep the
   * plain transcript. See change: add-chat-prompt-rail (D6).
   */
  promptRail?: boolean;
  // onCancelPending removed — pi exposes no queue-mutation API, so the
  // cancel-pending callback was always a shadow-only lie. See change:
  // honest-mid-turn-queue-surface.
  onRespondToUi?: (requestId: string, result?: unknown, cancelled?: boolean) => void;
  /**
   * Fire a pending-prompt resync (`prompt_resync_request`) for this session.
   * Provided by the shell; the same single callback the refresh coordinator
   * uses. When omitted (embedded surface), the desync affordance never
   * renders — no dead button.
   * See change: fix-pending-prompt-lost-on-replay (D10).
   */
  onPromptResync?: (sessionId: string) => void;
  /** Send the agent a chat message on the user's click (an expired sign-in's "Try again"). See change: add-mid-turn-tool-oauth. */
  onSendMessage?: (text: string) => void;
  onAbort?: () => void;
  onForceKill?: () => void;
  onForkFromMessage?: (entryId: string) => void;
  /**
   * Re-send the preserved text of a pending prompt that failed because the
   * browser could not transmit it. Rendered as the marked exit (Nielsen #3) on
   * the connection-attributed failed arm.
   * See change: stop-discarding-known-session-state.
   */
  onRetryPendingPrompt?: () => void;
  /**
   * Start a fresh session in the same folder for an ended session that has no
   * saved transcript (the "Fork instead" exit). See change:
   * stop-discarding-known-session-state (task 2.3a).
   */
  onForkPendingPrompt?: () => void;
  /**
   * Close a live inline terminal card (sends close_inline_terminal). The
   * parent binds the owning sessionId. See change: add-inline-terminal-card.
   */
  onCloseInlineTerminal?: (terminalId: string) => void;
  // onDismissError / onRetryAfterError moved to App.tsx → SessionBanner.
  // See change: unify-status-banner-and-terminal-limit-stop.
  /**
   * Pending steer messages from `Session.pendingQueues.steering` — steers the
   * bridge still holds. Rendered inline at the bottom of the chat list as
   * `PendingSteerCard` bubbles (✕ cancel, image badge, `Clear all` from two
   * entries). At hand-off the bridge drops the entry and pi renders the real
   * user message. Legacy string entries render without a cancel control.
   * See change: add-followup-edit-and-steer-cancel, bridge-owned-cancellable-steer.
   */
  pendingSteering?: readonly (SteerEntryView | string)[];
  /** Cancel one held steer (`remove_steering_entry`). See change: bridge-owned-cancellable-steer. */
  onCancelSteer?: (id: string) => void;
  /** Cancel every held steer (`clear_steering_entries`). */
  onClearSteers?: () => void;
  /**
   * Selected session's "history loading" flag. When true and the chat is
   * empty, render a loading indicator instead of the "No messages yet"
   * placeholder — distinguishes history-in-flight from a genuinely empty
   * session. See change: show-chat-history-loading-indicator.
   */
  loadingHistory?: boolean;
  /**
   * How much of a REMOTE-origin session's transcript this dashboard holds.
   * Only `"incomplete"` renders anything: the transfer stopped early, so what
   * is on screen is NOT the whole conversation and saying nothing would let it
   * read as if it were. `"absent"` has nothing missing (the ordinary empty
   * state is the truth), `"complete"` is whole, and `undefined` is every local
   * session. See change: serve-retained-remote-transcripts (task 2.2).
   */
  retainedTranscript?: "complete" | "incomplete" | "absent";
  /**
   * Selected session's "replay in flight" flag. Unlike `loadingHistory` it
   * stays true until the TERMINAL replay batch lands, so it covers the window
   * where partial history is already painted but the transcript is still
   * filling in. Renders an indeterminate pill after `REPLAY_PILL_DELAY_MS`.
   * See change: show-replay-in-flight-indicator.
   */
  replayInFlight?: boolean;
  /**
   * Selected session's windowed-replay gap, when its replay was bounded by
   * `maxReplayEvents`. Drives the interstitial gap divider.
   * See change: lazy-load-session-history.
   */
  historyGap?: HistoryGapState;
  /** Request the gap slice adjacent to the TAIL. See change: fix-lazy-history-backfill-ux (D2). */
  onLoadEarlier?: () => void;
  /**
   * Bumped once per successful backfill splice. Keys the splice-commit
   * suppression latch — deliberately not `messages.length`, which a live event
   * also changes and which the final splice can leave unchanged.
   * See change: fix-lazy-history-backfill-ux (D6).
   */
  historySpliceRev?: number;
  /**
   * Client-only signal: the user manually collapsed the LIVE streaming
   * reasoning block. Sets `streamingThinkingCollapsed` on the session state so
   * the collapse survives the streaming→committed swap (committed block stays
   * collapsed, no hold-open timer). No server round-trip.
   * See change: reasoning-auto-collapse-timer.
   */
  onCollapseStreamingThinking?: () => void;
  /**
   * Selected session's derived history-load phase (App `historyPhaseMap`).
   * `waiting` / `failed` take precedence over the skeleton / "No messages yet"
   * branches; `idle` / `loading` leave them unchanged.
   * See change: show-session-history-load-state (design D8).
   */
  historyPhase?: HistoryLoadPhase;
  /** When the current load began; feeds the slow-load notice. */
  historyStartedAt?: number;
  /** Retry = full re-request (`handleRefreshChat`). */
  onRetryHistory?: () => void;
  /**
   * The session's process has ended. A process that dies mid-turn never sends
   * the event that leaves `streaming`, so the state alone cannot tell.
   * See change: keep-last-tool-call-open (D2).
   */
  sessionEnded?: boolean;
  /**
   * Send the per-session display-prefs override. Optional — omit when the
   * menu should not render (e.g. archived/dataUnavailable views).
   * See change: configurable-chat-display.
   */
  /** Current sparse override for the session, or `undefined`. */
}

function ImageAttachments({
  images,
  onImageLoad,
  sessionId,
}: {
  images: ChatImage[];
  /** Owning session — scopes the full-resolution originals request. */
  sessionId?: string;
  /**
   * Fired when an attached `<img>` finishes decoding. In the virtualized
   * transcript the owning row is first measured pre-decode (img ~0px); this
   * signal lets ChatView re-measure the row at its true post-decode height so
   * the message cannot stay collapsed and overlap its neighbour (issue #267).
   */
  onImageLoad?: (e: React.SyntheticEvent<HTMLImageElement>) => void;
}) {
  const [lightboxSrc, setLightboxSrc] = useState<
    { src: string; alt: string; fallbackSrc?: string } | null
  >(null);
  // Track decoded images so the reserved loading box is dropped once the real
  // intrinsic size is known (a bounded box avoids the near-zero pre-decode
  // measurement without distorting small decoded images).
  const [loaded, setLoaded] = useState<Set<number>>(() => new Set());
  return (
    <>
      <div className="flex gap-2 flex-wrap mb-2">
        {images.map((img, i) => {
          // Two-phase attachment render: the row is delivered before its fitted
          // image exists, so a block may be pending (no bytes yet) or failed.
          // Rendering a data URL for those would show a broken-image glyph.
          // See change: fit-attachments-for-display (D3/D12, test-plan #F1 #F3).
          if (img.attachmentState === "pending") {
            return (
              <div
                key={i}
                data-testid="attachment-pending"
                // `aria-label` on a roleless generic is ignored by assistive
                // tech. `role="img"` makes this stand-in for the image expose
                // its name, matching the real <img> it will become.
                role="img"
                className="min-w-[80px] min-h-[80px] w-[120px] h-[80px] rounded border border-white/20 bg-white/5 animate-pulse flex items-center justify-center text-[10px] text-white/40"
                aria-label={`Attachment ${i + 1} loading`}
              >
                loading
              </div>
            );
          }
          if (img.attachmentState === "failed") {
            return (
              <div
                key={i}
                data-testid="attachment-failed"
                className="min-w-[80px] min-h-[80px] w-[120px] h-[80px] rounded border border-red-500/40 bg-red-500/5 flex items-center justify-center text-[10px] text-red-300/70 text-center px-1"
                role="img"
                aria-label={`Attachment ${i + 1} failed to load`}
              >
                image unavailable
              </div>
            );
          }
          const src = `data:${img.mimeType};base64,${img.data}`;
          const reserve = !loaded.has(i) ? "min-w-[80px] min-h-[80px]" : "";
          return (
            // A real <button>, not a click handler on the <img>: zoom is the
            // ONLY route to the full-resolution original, and a bare img is
            // mouse-only — no tab stop, no Enter/Space, nothing for a screen
            // reader to announce. A native button gets all three from the user
            // agent, so there is no hand-rolled key handling to keep correct.
            <button
              key={i}
              type="button"
              aria-label={`Zoom attachment ${i + 1}`}
              className="p-0 border-0 bg-transparent cursor-pointer leading-none"
              onClick={() => {
                // Zoom shows the ORIGINAL when one is recoverable; the inline
                // image is only a 768 px display derivative. Falls back to that
                // derivative if the original cannot be served, so a failure
                // degrades the zoom alone (test-plan #F5 #F6).
                const original = attachmentOriginalUrl(sessionId, img.attachmentId);
                setLightboxSrc({
                  src: original ?? src,
                  alt: `Attachment ${i + 1}`,
                  fallbackSrc: original ? src : undefined,
                });
              }}
            >
              <img
                src={src}
                data-testid="attachment-image"
                // Empty alt on purpose: the button above already carries the
                // accessible name, so a described img would make AT announce
                // the same control twice.
                alt=""
                className={`max-w-[300px] max-h-[300px] ${reserve} rounded border border-white/20 object-contain`}
                onLoad={(e) => {
                  setLoaded((prev) => (prev.has(i) ? prev : new Set(prev).add(i)));
                  onImageLoad?.(e);
                }}
              />
            </button>
          );
        })}
      </div>
      {lightboxSrc && (
        <ImageLightbox
          src={lightboxSrc.src}
          alt={lightboxSrc.alt}
          fallbackSrc={lightboxSrc.fallbackSrc}
          onClose={() => setLightboxSrc(null)}
        />
      )}
    </>
  );
}

/**
 * Inline badge on a user bubble showing how pi delivered the message when it
 * arrived mid-stream (pi 0.77+ `InputEvent.streamingBehavior`). "steer" =
 * interrupted the current turn; "followUp" = queued for after it. Absent for
 * idle / non-interactive inputs. See change: surface-input-streaming-behavior.
 */
function StreamingBehaviorBadge({ behavior }: { behavior: "steer" | "followUp" }) {
  const isSteer = behavior === "steer";
  return (
    <span
      className="inline-flex items-center self-end mb-1 rounded-full border border-blue-500/30 bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-blue-300/80"
      title={
        isSteer
          ? "Interrupted and steered the current turn"
          : "Queued — delivered after the current turn ends"
      }
    >
      {isSteer ? "steered" : "queued"}
    </span>
  );
}

function MessageBubble({ content, className, timestamp, entryId, onFork, context }: { content: string; className: string; timestamp?: number; entryId?: string; onFork?: (entryId: string) => void; context?: ToolContext }) {
  const contentRef = useRef<HTMLDivElement>(null);

  const getPlainText = useCallback(() => {
    return contentRef.current?.innerText ?? content;
  }, [content]);

  return (
    <div className={className}>
      <div ref={contentRef}>
        <MarkdownContent content={content} context={context} />
      </div>
      <div className="border-t border-[var(--border-secondary)] mt-2 pt-1.5 flex justify-end items-center gap-0.5 opacity-50 hover:opacity-100 transition-opacity">
        {timestamp != null && (
          <span className="text-[10px] text-[var(--text-tertiary)] mr-auto">{formatMessageTime(timestamp)}</span>
        )}
        <CopyButton getText={() => content} icon={<Icon path={mdiContentCopy} size={0.6} />} title={i18nT("common.copyAsMarkdown", undefined, "Copy as Markdown")} />
        <CopyButton getText={getPlainText} icon={<Icon path={mdiTextBox} size={0.6} />} title={i18nT("common.copyAsPlainText", undefined, "Copy as plain text")} />
        {entryId && onFork && (
          <button
            onClick={() => onFork(entryId)}
            title={i18nT("session.forkFromHere", undefined, "Fork from here")}
            className="p-0.5 rounded hover:bg-[var(--bg-secondary)] text-[var(--text-secondary)]"
          >
            <Icon path={mdiSourceFork} size={0.6} />
          </button>
        )}
      </div>
    </div>
  );
}

function InteractiveUiCard({ request, sessionId, onRespondToUi }: {
  request: InteractiveUiRequest;
  sessionId?: string;
  onRespondToUi?: (requestId: string, result?: unknown, cancelled?: boolean) => void;
}) {
  const Renderer = getInteractiveRenderer(request.method);
  const card = (
    <Renderer
      requestId={request.requestId}
      sessionId={sessionId}
      method={request.method}
      params={request.params}
      status={request.status}
      result={request.result}
      onRespond={(result) => onRespondToUi?.(request.requestId, result)}
      onCancel={() => onRespondToUi?.(request.requestId, undefined, true)}
    />
  );
  // A pending ask is the scroll/focus target of the question stack's
  // "Go to session" (`data-pending-ask`). See change: add-pending-question-stack.
  return request.status === "pending" ? (
    <div data-pending-ask="" tabIndex={-1} className="focus-ring rounded-lg">
      {card}
    </div>
  ) : (
    card
  );
}

/** Check if markdown content contains a mermaid code block */
function hasMermaid(content: string): boolean {
  return /```mermaid\b/.test(content);
}

const SCROLL_THRESHOLD = 50;
/** Stable empties for the live-arrival inputs (motion off / no steering). See change: add-fluid-chat-motion. */
const EMPTY_ARRIVAL_ROWS: readonly ArrivalToolRow[] = [];
const EMPTY_STEERING_KEYS: readonly string[] = [];

/**
 * A scroll event whose position is the bottom-pin's own write after a
 * measurement clamped it: the view still sits at the value the pin ACHIEVED
 * (within a sub-pixel tolerance), the content is taller than it was at write
 * time, and the pin landed on real content. Only that shape is a clamp and
 * nothing else — see the `pin-bottom` branch in `handleScroll` for the full
 * reasoning.
 *
 * The tolerance is symmetric and deliberate: `scrollTop` readback is
 * fractional under non-100 % zoom and mobile device-pixel rounding, so an exact
 * `===` would silently reintroduce the defect on exactly those form factors,
 * while an open upper bound would wrongly hold a view that moved ABOVE the pin.
 * See change: fix-long-session-ux-degradation.
 */
function isPinnedBottomClamp(
  snapshot: { top: number; height: number } | null,
  el: { scrollTop: number; scrollHeight: number },
): boolean {
  return (
    snapshot !== null &&
    snapshot.height > 0 &&
    Math.abs(el.scrollTop - snapshot.top) <= 1 &&
    el.scrollHeight > snapshot.height
  );
}

// Retained-row ceilings for an active selection (changes:
// preserve-chat-selection-during-churn D3, keep-oversized-chat-selection D1/D5).
// Within the ceiling the `rangeExtractor` keeps EVERY selection-intersecting row
// mounted; past it only the endpoint rows stay mounted and the selection is
// NEVER cleared (copy fidelity comes from the copy handler's transient full-span
// mount, not from retention). Keyed on POINTER modality, not viewport size: rows
// carry heavy subtrees (Prism/xterm/mermaid/SubagentDetailView) + one
// ResizeObserver each, so a touch drag stays bounded lower.
const SELECTION_RETAIN_CAP_FINE = 100;
const SELECTION_RETAIN_CAP_COARSE = 40;
// Copy ceilings (D3): the transcript part of a copy larger than this is
// declined with a toast instead of freezing the tab mounting hundreds of rows.
// Calibrated end-to-end on the product build (design D3).
const SELECTION_COPY_CAP_FINE = 500;
const SELECTION_COPY_CAP_COARSE = 150;

/** Test-only copy timing sink: `window.__piCopyTimingEnabled = true` turns it on. */
function recordCopyTiming(ms: number) {
  const w = window as unknown as { __piCopyTimingEnabled?: boolean; __piCopyTiming?: number[] };
  if (!w.__piCopyTimingEnabled) return;
  (w.__piCopyTiming ??= []).push(ms);
}

const EDITABLE_SELECTOR = 'input, textarea, [contenteditable]:not([contenteditable="false"])';

// Per-session scroll state, persisted across session switches
const scrollStateMap = new Map<string, { anchorRowId: string | null; offset: number; nearBottom: boolean }>();

// Per-session manual folds and row toggles: rows unmount when they leave the
// virtualized window, and ChatView itself when a diff or preview replaces it.
// See change: keep-last-tool-call-open (D3b).
const toolOpenMemoryMap = new Map<string, ToolOpenMemory>();
function toolOpenMemoryFor(sessionId: string | undefined): ToolOpenMemory | undefined {
  if (!sessionId) return undefined;
  let memory = toolOpenMemoryMap.get(sessionId);
  if (!memory) {
    memory = createToolOpenMemory();
    toolOpenMemoryMap.set(sessionId, memory);
  }
  return memory;
}

export interface ChatViewHandle {
  scrollToTurn: (turnIndex: number) => void;
  /** Scroll to the row rendering a tool call (composer dock Show). No-op when the row is hidden. */
  scrollToTool: (toolCallId: string) => void;
}

/** Space left above a jumped-to prompt, and above the history divider (clear of the scroll-to-top button). */
const PROMPT_TOP_GAP = 12;
const GAP_ROW_TOP_GAP = 64;
const KEY_CONSUMERS = "input, textarea, select, [contenteditable], [role=textbox], [role=listbox]";
const SCROLL_KEYS = new Set(["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]);
/** Pane size below which the prompt rail costs more than it helps. */
const RAIL_MIN_WIDTH = 480;
const RAIL_MIN_HEIGHT = 240;
const isRailGap = (gap: HistoryGapState | undefined) => !!gap && historyGapTerminus(gap) === null;

const ChatViewInner = forwardRef<ChatViewHandle, Props>(function ChatView({ sessionId, state, toolContext: suppliedToolContext, transcriptLinks, promptRail, onRespondToUi, onPromptResync, onSendMessage, onAbort, onForceKill, onForkFromMessage, onRetryPendingPrompt, onForkPendingPrompt, onCloseInlineTerminal, pendingSteering, onCancelSteer, onClearSteers, loadingHistory, retainedTranscript, replayInFlight, historyGap, onLoadEarlier, historySpliceRev, onCollapseStreamingThinking, historyPhase, historyStartedAt, onRetryHistory, sessionEnded }, ref) {
  // On screen = full-rate streaming for this session (route view and `ui:chat-view`).
  // See change: reduce-live-stream-bandwidth (D5).
  useEffect(() => (sessionId ? registerVisibleTranscript(sessionId) : undefined), [sessionId]);
  // `ToolContext` is a published surface (re-exported from `chat-embed`), so an
  // external embedder builds one by hand and would carry no `fileLink` —
  // silently losing file-mention linkification with no type error. Merge a
  // default here, ONCE, and pass the merged value to every consumer below.
  //
  // `useMemo` is required, not cosmetic: `MarkdownContent` is `React.memo`'d, so
  // an inline merge would hand it a fresh `context` reference on every render
  // and defeat the memo. See change: cleanup-import-cycles (D4b).
  const toolContext = useMemo(() => withDefaultFileLink(suppliedToolContext), [suppliedToolContext]);
  // Link pre-confirmation (rich-chat-links): streaming text is never "settled", and every finished tool call of the
  // session can have created / deleted files, so the provider drops the session's cached link states when it grows.
  const streamingToolContext = useMemo<ToolContext>(() => ({ ...toolContext, linkSettled: false }), [toolContext]);
  const toolCompletions = useMemo(
    () => (transcriptLinks ? state.messages.reduce((n, m) => (m.toolStatus && m.toolStatus !== "running" ? n + 1 : n), 0) : 0),
    [transcriptLinks, state.messages],
  );
  // Show-delay for the replay-in-flight pill: paint only once the flag has
  // been true for REPLAY_PILL_DELAY_MS, so a fast replay never flashes an
  // indicator. Deliberately NOT conditioned on replay-cache state.
  // See change: show-replay-in-flight-indicator.
  //
  // The visible bit stores the SESSION the pill belongs to, not a bare boolean.
  // `<ChatView>` is rendered without a `key` and is React.memo'd, so the
  // instance is reused across session switches, and an effect-based reset runs
  // only AFTER the new session's first render — session B would briefly paint
  // A's pill. Requiring `pillForSession === sessionId` AT RENDER TIME closes
  // that frame without reaching for `useLayoutEffect`.
  const [pillForSession, setPillForSession] = useState<string | null>(null);
  // `sessionId` is optional on the published embed surface; an undefined id can
  // never match a recorded one, so the pill stays down for it.
  const showReplayPill = pillForSession !== null && pillForSession === sessionId;
  const replayPillTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!replayInFlight) {
      // Cancel a pending timer AND reset the visible bit: a replay that
      // resolves at 250ms must not leave a timer that paints the pill after.
      if (replayPillTimerRef.current) {
        clearTimeout(replayPillTimerRef.current);
        replayPillTimerRef.current = null;
      }
      setPillForSession(null);
      return;
    }
    replayPillTimerRef.current = setTimeout(() => {
      replayPillTimerRef.current = null;
      setPillForSession(sessionId ?? null);
    }, REPLAY_PILL_DELAY_MS);
    return () => {
      if (replayPillTimerRef.current) {
        clearTimeout(replayPillTimerRef.current);
        replayPillTimerRef.current = null;
      }
    };
  }, [replayInFlight, sessionId]);

  const scrollRef = useRef<HTMLDivElement>(null);
  // Pending-prompt desync affordance (design D10): the session reports
  // `ask_user` but no dialog renders, not ended, no replay in flight, held
  // past the 5 s grace. Disappears the moment a dialog renders — a `pending`
  // interactive request flips the selector off.
  // See change: fix-pending-prompt-lost-on-replay.
  const promptDesync = usePromptDesync(promptDesyncGatesFromState(state, !!replayInFlight), sessionId);
  // Embedded surfaces without the shell's resync sender (or without a session
  // id to target) never see the pill — no dead control.
  const showPromptDesyncAffordance =
    promptDesync && onPromptResync !== undefined && sessionId !== undefined;
  /**
   * ONE suppression window shared by EVERY programmatic `scrollTop` /
   * `scrollToIndex` writer in this file, rather than a list of per-writer refs.
   *
   * Enumerating the writers is how the previous revision failed: the list grows
   * and each omission is a silent auto-fetch. A writer stamps this immediately
   * before it writes, and the trigger ignores any edge inside the window — one
   * mechanism, closed to future writers by convention.
   * See change: add-tail-only-replay-window (D7).
   */
  const programmaticScrollUntilRef = useRef(0);
  /**
   * The follow-glide controller (change: add-fluid-chat-motion, D6). Created
   * lazily next to the virtualizer; declared here so the relocation writers
   * (`stampProgrammaticScroll`) can cancel an in-flight glide before writing.
   */
  const glideRef = useRef<FollowGlide | null>(null);
  /**
   * Jump path (change: add-chat-prompt-rail, D3). `heldRowRef` is the row the
   * last jump went to: `top` is where it came to rest in the viewport (null
   * while the loop runs), `index` a lookup hint. It is dropped as soon as the
   * row moves on screen.
   */
  const jumpLoopRef = useRef<JumpLoop | null>(null);
  if (jumpLoopRef.current === null) jumpLoopRef.current = new JumpLoop();
  const jumpLoop = jumpLoopRef.current;
  const heldRowRef = useRef<{ key: string; index: number; top: number | null } | null>(null);
  const releaseJump = useCallback(() => {
    jumpLoop.cancel();
    heldRowRef.current = null;
  }, [jumpLoop]);
  useEffect(() => () => jumpLoop.cancel(), [jumpLoop]);
  const railRef = useRef<PromptRailHandle>(null);
  const [glideBusy, setGlideBusy] = useState(false);
  /**
   * Suppress the scroll events a programmatic write is about to emit.
   *
   * `invalidateIntent` splits two genuinely different kinds of write, and the
   * distinction is load-bearing in both directions:
   *
   *  - A JUMP RELOCATES the user (`scrollToBottom`, `scrollToTurn`, restore,
   *    the bottom-pin). Any intent recorded before it is now about a position
   *    the user is no longer at, so it must be dropped. Without that,
   *    `scrollToBottom`'s `behavior: "smooth"` emits scroll events for
   *    300-500ms against a 120ms stamp, so a DOWNWARD scroll latches "asked to
   *    go up" and the next jump that lands `nearTop` fetches unbidden.
   *
   *  - A CORRECTION PRESERVES the user's position (the D7a splice anchor). It
   *    must still suppress its own events, but wiping intent here would eat a
   *    gesture the user really did make: the anchor runs ~20 frames after every
   *    splice, so an invalidating correction silently discards any scroll
   *    started during that window and the walk stalls until they scroll again.
   *
   * Callers that ARE intent (`scrollToTop`) must stamp FIRST, then set the flag.
   *
   * `reason` tags the write for `handleScroll` via `lastProgrammaticScrollRef`:
   * `"pin-bottom"` for the bottom-pin writers, `"jump"` (default) for every
   * other relocating write. A `"jump"` write supersedes any pending pin
   * snapshot — the position it achieved is no longer where the view is headed.
   * The tag is cleared by real user input and by the session-change reset, never
   * by the handler (a suppressed event must not consume the tag).
   * See change: add-tail-only-replay-window (D7), fix-long-session-ux-degradation (D5).
   */
  const stampProgrammaticScroll = useCallback(
    (invalidateIntent = true, reason: "pin-bottom" | "jump" = "jump") => {
      // Every relocating write cancels an in-flight glide BEFORE it writes; a
      // glide step itself stamps "pin-bottom" and so never cancels itself.
      if (reason === "jump") glideRef.current?.cancel();
      programmaticScrollUntilRef.current = Date.now() + SETTLE_MS;
      lastProgrammaticScrollRef.current = reason;
      if (reason === "jump") pinnedSnapshotRef.current = null;
      if (invalidateIntent) pendingUserIntentRef.current = false;
    },
    [],
  );
  /**
   * The user has asked to go UP since the last request. Tracks INTENT, not
   * position: `scrollTop` clamps at 0, so a user parked on the loading head
   * produces no further upward delta, and a splice smaller than the proximity
   * band produces no new rising edge either. Cleared on issue, at mount, and on
   * session change. See change: add-tail-only-replay-window (D7).
   */
  const pendingUserIntentRef = useRef(false);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const historyGapRef = useRef(historyGap);
  historyGapRef.current = historyGap;

  /**
   * The D7a anchor's target: the first previously-loaded row, plus the viewport
   * `top` it held when the backfill was REQUESTED.
   *
   * Captured at request time because a layout effect cannot supply it — layout
   * effects run after the DOM mutation, so by then the spliced rows are already
   * in place and the row has already moved. `null` when no request is in
   * flight, which is also what makes the anchor fire ONLY for a splice this
   * component asked for.
   *
   * An ELEMENT, deliberately, not a `scrollHeight` delta. A height-delta anchor
   * absorbs ALL growth, including rows below the viewport remeasuring away from
   * their estimates — growth that does not move the reading position and must
   * not be corrected for. Measured directly against the harness: it
   * over-corrected by ~2300px on a 33000px splice. Anchoring on the row states
   * the invariant D7a actually makes ("the first previously-loaded row holds its
   * viewport position") instead of a proxy for it.
   *
   * Element identity is SOUND here because `getItemKey` returns the row's
   * message id, so a row keeps its DOM node across a splice that changes its
   * index. A detached anchor (unmounted by virtualization) stops the correction
   * rather than correcting against a stale rect.
   * See change: add-tail-only-replay-window (D7a).
   */
  const anchorKeyRef = useRef<string | null>(null);
  const anchorTopRef = useRef<number | null>(null);
  /** Frame of the running anchor loop, so a jump can end it: one relocation at a time. */
  const anchorRafRef = useRef(0);

  /**
   * The first previously-loaded row: the mounted virtual row with the smallest
   * `data-index` STRICTLY BELOW the gap divider's own row. Returns `null` when
   * the divider is not mounted, which is the case where there is nothing to
   * anchor anyway.
   */
  const captureSpliceAnchor = useCallback((): void => {
    const el = scrollRef.current;
    anchorKeyRef.current = null;
    anchorTopRef.current = null;
    if (!el) return;
    const containerTop = el.getBoundingClientRect().top;
    const dividerRow = el
      .querySelector('[data-testid="history-gap-divider"]')
      ?.closest<HTMLElement>("[data-index]");
    if (!dividerRow) return;
    const dividerIndex = Number(dividerRow.dataset.index);
    if (!Number.isFinite(dividerIndex)) return;
    let best: HTMLElement | null = null;
    let bestIndex = Number.POSITIVE_INFINITY;
    for (const node of el.querySelectorAll<HTMLElement>("[data-index]")) {
      const i = Number(node.dataset.index);
      if (Number.isFinite(i) && i > dividerIndex && i < bestIndex) {
        best = node;
        bestIndex = i;
      }
    }
    if (!best?.dataset.rowKey) return;
    anchorKeyRef.current = best.dataset.rowKey;
    // CONTAINER-relative, not viewport-relative: the correction below computes
    // a target `scrollTop` from the row's offset in SCROLL space, and mixing in
    // the container's own viewport position would bake in an unrelated offset.
    anchorTopRef.current = best.getBoundingClientRect().top - containerTop;
  }, []);

  /**
   * Whether the load in flight came from the TRIGGER rather than from the user
   * pressing the affordance.
   *
   * The announcement is scoped to AUTOMATIC loads in a head-free window
   * (F16/F21): a user who pressed "Load earlier" already knows what they asked
   * for, so announcing it is redundant chatter, and a `head-tail` user who
   * never opted into this change must observe nothing new.
   * See change: add-tail-only-replay-window (D6).
   */
  const lastLoadWasAutoRef = useRef(false);
  /** Rows added by the most recent AUTOMATIC splice. `null` announces nothing. */
  const [autoLoadedCount, setAutoLoadedCount] = useState<number | null>(null);
  const messagesLenRef = useRef(state.messages.length);

  const handleLoadEarlier = useCallback(() => {
    // Clearing on ISSUE is what bounds this to one request per expression of
    // intent, for the button and the trigger alike.
    pendingUserIntentRef.current = false;
    lastLoadWasAutoRef.current = false;
    captureSpliceAnchor();
    onLoadEarlier?.();
  }, [onLoadEarlier, captureSpliceAnchor]);

  /** The trigger's issue path: identical, but marks the load automatic. */
  const autoLoadEarlier = useCallback(() => {
    pendingUserIntentRef.current = false;
    lastLoadWasAutoRef.current = true;
    captureSpliceAnchor();
    onLoadEarlier?.();
  }, [onLoadEarlier, captureSpliceAnchor]);

  /**
   * Produce the announcement from the SPLICE, not from the response.
   *
   * The row count is what the user is told about, and it is not the response's
   * event count: a backfilled segment reduces to fewer rows than it carries
   * events (a `message_start`/`update`/`end` trio is one row). Measuring the
   * rendered delta keeps the announced number equal to what actually appeared.
   */
  useEffect(() => {
    const prev = messagesLenRef.current;
    const now = state.messages.length;
    messagesLenRef.current = now;
    const added = now - prev;
    if (added > 0 && lastLoadWasAutoRef.current) {
      lastLoadWasAutoRef.current = false;
      setAutoLoadedCount(added);
    }
  }, [state.messages.length]);

  /**
   * Evaluate the auto-load trigger. Called at the SETTLE timer's expiry and at
   * the suppression window's expiry — never per scroll event: momentum is a
   * stream of scroll events, each restarting the timer, so evaluating at expiry
   * runs this exactly once when inertia stops.
   *
   * A SUPPRESSED evaluation changes NO state — it is deferred, not consumed —
   * and re-schedules itself for when the stamp lapses. That is what makes the
   * scroll-to-top landing deterministic regardless of how many frames the
   * ascent took. See change: add-tail-only-replay-window (D7).
   */
  const evaluateAutoLoad = useCallback(() => {
    const el = scrollRef.current;
    const gap = historyGapRef.current;
    if (!el || !gap) return;
    const now = Date.now();
    const suppressedUntil = programmaticScrollUntilRef.current;
    if (now < suppressedUntil) {
      // Defer: re-evaluate when the stamp lapses, consuming nothing.
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      settleTimerRef.current = setTimeout(evaluateAutoLoad, suppressedUntil - now + 1);
      return;
    }
    const fire = shouldAutoLoadHistory({
      headFree: isHeadFree(gap),
      nearTop: el.scrollTop <= SCROLL_THRESHOLD,
      pendingUserIntent: pendingUserIntentRef.current,
      suppressed: false,
      armed: gap.armed,
      pending: gap.pending,
      failed: gap.failed,
      atFloor: gap.atFloor,
    });
    if (fire) autoLoadEarlier();
  }, [autoLoadEarlier]);

  // Intent never survives a mount or a session switch: a restored transcript
  // can land at `scrollTop === 0` with no intent ever recorded, and `nearTop`
  // alone must never fire. See change: add-tail-only-replay-window (D7).
  useEffect(() => {
    pendingUserIntentRef.current = false;
    return () => {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    };
  }, []);
  useEffect(() => {
    pendingUserIntentRef.current = false;
  }, [sessionId]);
  /**
   * Backfill splice scroll ownership (D6): the correct invariant is ABSOLUTE
   * `scrollTop`, and it needs no correction at all.
   *
   * Events now splice BELOW the divider, and the divider is by definition in
   * the viewport (the user just clicked it), so nothing above the reading
   * position moves. The old distance-to-bottom anchor is not merely
   * unnecessary here, it is WRONG-SIGNED: it would add the full inserted
   * height to `scrollTop` and scroll the divider out of view on every splice.
   * It is deleted rather than made more elaborate.
   *
   * "Leave `scrollTop` alone" is NOT "nothing writes `scrollTop`". Deleting the
   * layout effect removed the only splice-time hook, so the two remaining
   * writers — the virtualizer grow-pin and the selection-anchor compensator —
   * need an explicit owner instead of inheriting the commit by accident. This
   * latch is that owner. It is armed on the splice revision (bumped exactly
   * once per successful splice, and the only signal that survives BOTH a live
   * event arriving mid-flight and the final splice whose net row count is
   * unchanged) and released one frame later, after the virtualizer has
   * measured the spliced rows. Disarming at click would be insufficient:
   * `handleScroll` can re-arm stick-to-bottom mid-flight.
   * See change: fix-lazy-history-backfill-ux (D6).
   */
  const spliceSuppressRef = useRef(false);
  /**
   * D7a — in `tail-only` the reasoning above INVERTS, and the two modes must
   * not share this branch.
   *
   * D6's premise is that events splice BELOW the divider, so nothing above the
   * reading position moves. That holds while the divider is mid-transcript. In
   * `tail-only` the divider is the FIRST row: the spliced rows land between the
   * loading head and everything else, so leaving `scrollTop` alone pins the
   * user to the head while the content they asked for accumulates below — and,
   * because the trigger is rising-edge, proximity never lapses and the walk
   * STALLS.
   *
   * So in this mode the splice preserves the viewport position of the first
   * previously-loaded row: `scrollTop` absorbs the inserted height, the older
   * messages occupy the space above it, and the loading head scrolls out of
   * proximity — which re-arms the rising edge for free, because scrolling up
   * again is what asks for more.
   *
   * APPROXIMATELY, not exactly. With `overflowAnchor: "none"` and a virtualizer
   * whose spliced rows carry ESTIMATED sizes until measured, the height at
   * commit is an estimate. The anchor therefore keeps correcting across
   * subsequent commits until measurement settles, rather than being consumed by
   * one layout pass — the same failure `fix-lazy-history-backfill-ux`
   * diagnosed in the head-first splice. `anchorBaselineRef` holds the
   * `scrollHeight` the last correction was computed against, so each pass
   * corrects only the NEW growth and the corrections telescope instead of
   * compounding.
   *
   * The selection-anchor compensator is deliberately NOT suppressed here: in
   * this mode the rows land ABOVE a held selection and genuinely displace it,
   * which is precisely the case the compensator exists for. Suppressing it (as
   * `head-tail` must) would let the selection slide by the full spliced height.
   * See change: add-tail-only-replay-window (D7a).
   */
  const headFreeGap = !!historyGap && isHeadFree(historyGap);
  const headFreeGapRef = useRef(headFreeGap);
  headFreeGapRef.current = headFreeGap;
  useLayoutEffect(() => {
    if (!historySpliceRev) return;
    const el = scrollRef.current;
    // `head-tail` keeps D6's behaviour verbatim: suppress the other writers for
    // one frame and correct nothing.
    if (!headFreeGapRef.current || !el) {
      spliceSuppressRef.current = true;
      const id = requestAnimationFrame(() => {
        spliceSuppressRef.current = false;
      });
      return () => {
        cancelAnimationFrame(id);
        spliceSuppressRef.current = false;
      };
    }

    /**
     * `tail-only`: hold the captured row at the viewport `top` it had when the
     * slice was requested, and KEEP holding it as the spliced rows remeasure
     * away from their estimates.
     *
     * The grow-pin is suppressed for the first frame (a splice IS content
     * growth, and the pin would otherwise yank to the bottom); the selection
     * compensator is released as soon as this effect's own write has landed,
     * per the docblock above.
     *
     * Correcting on the ROW's rect rather than on `scrollHeight` is what makes
     * this ignore remeasurement BELOW the reading position, which does not move
     * the row and must not be absorbed.
     */
    // `tail-only`: the grow-pin still has to be suppressed for the first frame
    // (a splice IS content growth, and the pin would yank to the bottom), but
    // the CORRECTION itself is owned by `useTailOnlySpliceAnchor` below — it
    // needs the virtualizer, which is not in scope this early in the component.
    // The selection compensator is released immediately, per the docblock.
    spliceSuppressRef.current = true;
    const id = requestAnimationFrame(() => {
      spliceSuppressRef.current = false;
    });
    return () => {
      cancelAnimationFrame(id);
      spliceSuppressRef.current = false;
    };
  }, [historySpliceRev]);
  // True when the user wants the chat to chase new content. Flips to false on
  // any real scroll-up gesture, on explicit navigation (scrollToTurn), and on
  // session restore when the saved position was away from the bottom. Re-arms
  // when the user clicks the scroll-to-bottom button or scrolls back to the end.
  const stickToBottomRef = useRef(true);
  // Last observed scroll height, used to distinguish content growth (legit
  // re-pin) from a user scroll (must NOT re-pin) in the virtualizer onChange.
  const lastScrollHeightRef = useRef(0);
  // True while a scroll-to-bottom descent is in flight. Under virtualization
  // the below-viewport rows are ESTIMATED; as the smooth scroll descends they
  // mount + measure and scrollHeight grows past the click-time target, so the
  // intermediate scroll events see nearBottom=false. Without this latch those
  // events cleared stickToBottomRef and the descent stalled short — the button
  // had to be clicked repeatedly. The latch holds the pin until arrival and is
  // cancelled by real user input (wheel / touch). See change:
  // virtualize-chat-transcript-tanstack (scroll-to-bottom regression fix).
  const descendingRef = useRef(false);
  // The writer of the most recent programmatic scroll, kept alongside the
  // suppression window so `handleScroll` can tell WHICH write produced the event
  // it is processing. The pin write and a measurement interleave in a way the
  // position-based checks cannot see: `el.scrollTop = el.scrollHeight` lands at
  // the extent that exists AT WRITE TIME, but rows below the viewport keep
  // measuring in, so the induced event can arrive after `scrollHeight` grew and
  // read nearBottom=false on a correct pin. With no gesture involved, the old
  // else-branch then cleared `stickToBottomRef` and the follow died mid-replay.
  //   null         → no programmatic write pending; position rules apply
  //   "pin-bottom" → a bottom-pin that landed at the then-current bottom
  //   "jump"       → another relocation (scrollToBottom/scrollToTurn/restore/
  //                  correction): its events are ignored, not judged.
  // Cleared by real user input, by a "jump" stamp, and on session change.
  // See change: fix-long-session-ux-degradation (D5).
  const lastProgrammaticScrollRef = useRef<"pin-bottom" | "jump" | null>(null);
  // The most recent bottom-pin write: the `scrollTop` it ACHIEVED (the write is
  // clamped to the then-current maximum) and the `scrollHeight` at write time.
  // `handleScroll` compares against both to separate a measurement clamp (top
  // matches, height grew → HOLD) from a real move (anything else → RELEASE).
  // The `height > 0` requirement guards the empty/zero-height container, where
  // every comparison is trivially satisfiable.
  // See change: fix-long-session-ux-degradation (D5).
  const pinnedSnapshotRef = useRef<{ top: number; height: number } | null>(null);
  // True while a scroll-to-TOP ascent is in flight (Decision 3, change:
  // fix-chat-scroll-to-top-estimate-drift). `scrollToIndex(0)` is BOUNDED
  // (maxAttempts=10) and a late async image-load remeasure can bump the view
  // off index 0 after the retries exhaust; this latch (a) re-issues
  // scrollToIndex(0) from `onChange` when a measurement grows the total size,
  // and (b) stops `handleScroll` re-arming the bottom-pin mid-flight (the
  // re-arm race: starting the ascent from the bottom would otherwise flip
  // stickToBottomRef back to true and yank the view down). Cleared on arrival
  // at the top or on real user input (wheel / touch), mirroring descendingRef.
  const ascendingRef = useRef(false);
  const [showScrollButton, setShowScrollButton] = useState(false);
  const [showScrollTopButton, setShowScrollTopButton] = useState(false);
  // Streaming-tail selection preservation (change: preserve-streaming-tail-selection).
  // While a selection is anchored inside the live tail, the tail renders from
  // this frozen snapshot instead of the growing `state.streamingText`, so
  // MarkdownContent's memo skips re-rendering and the committed Text nodes under
  // the selection are never replaced on a chunk append. The snapshot is held
  // across `message_end` too (the committed twin is hidden — see displayRows)
  // so the anchored node is not detached at turn completion. Cleared on the
  // selection's collapse → the tail flushes to the latest streamed text.
  const tailContainerRef = useRef<HTMLDivElement>(null);
  const [frozenTailText, setFrozenTailText] = useState<string | null>(null);
  const frozenTailTextRef = useRef<string | null>(null);
  // Mirror of the live streamingText read by the freeze effect (keyed on
  // isSelecting only) so per-chunk changes do not re-run the snapshot.
  // Holds the text the tail currently SHOWS (the paced reveal's output, which is
  // `state.streamingText` itself when motion is off), so a freeze snapshots what
  // the user saw. See change: add-fluid-chat-motion (D3).
  const streamingTextRef = useRef("");
  const thinkingContainerRef = useRef<HTMLDivElement>(null);
  // Whether the live reasoning block is expanded (reported by ThinkingBlock): reveal
  // inside a collapsed block is out of sight and buys nothing.
  const [thinkingExpanded, setThinkingExpanded] = useState(true);
  // Effective display prefs for this session (configurable-chat-display).
  const prefs = useDisplayPrefs(sessionId);
  // Effective motion = pref ∧ ¬reduced-motion ∧ document visible (D8).
  const effectiveMotion = useChatMotion(prefs);
  const effectiveMotionRef = useRef(effectiveMotion);
  effectiveMotionRef.current = effectiveMotion;
  const showDebugTools = prefs.debugTools;
  // Plugin availability for owned-event group rows; a status change swaps the
  // snapshot, re-renders and re-filters — it never re-reduces.
  const availability = usePluginAvailability();

  // Per-turn change-summary blocks (change: add-change-summary-table). Derived
  // client-side from the raw (unfiltered) Edit/Write events so counts are
  // independent of tool-call display filters; gated on the `changeSummaryTable`
  // display pref. Memoized on message identity (performance-optimization).
  const splitWs = useOptionalSplitWorkspace();
  const cwd = splitWs?.cwd;
  // Normalize an absolute-under-cwd path to the relative-posix key the
  // server's session-diff endpoint uses, so the diff tab resolves the file
  // instead of blanking. See change: fix-session-diff-open-nongit-and-preview.
  const openDiffFile = useCallback(
    (path: string) => splitWs?.openDiffTab(normalizeUnderCwd(path, cwd)),
    [splitWs, cwd],
  );
  const turnSummaries = useMemo(() => {
    if (!prefs.changeSummaryTable) return [];
    const raw = buildTurnSummaries(state.messages);
    // Normalize file paths at the source so the displayed row and the
    // diff-open lookup share the relative key and can never diverge. Files this
    // session wrote OUTSIDE cwd are suppressed unless the opt-in pref is on
    // (opt-in-out-of-cwd-session-diffs); totals recompute over the kept files.
    return raw.map((s) => {
      const files = s.files
        .filter((f) => prefs.showOutOfCwdSessionDiffs || !isOutOfCwd(f.path, cwd))
        .map((f) => ({ ...f, path: normalizeUnderCwd(f.path, cwd) }));
      const totalAdditions = files.reduce((n, f) => n + f.additions, 0);
      const totalDeletions = files.reduce((n, f) => n + f.deletions, 0);
      return { ...s, files, totalAdditions, totalDeletions };
    });
  }, [state.messages, prefs.changeSummaryTable, prefs.showOutOfCwdSessionDiffs, cwd]);
  const { anchoredSummaries, tailSummary } = useMemo(() => {
    const anchored = new Map<string, TurnSummary>();
    let tail: TurnSummary | null = null;
    for (const s of turnSummaries) {
      if (s.boundaryUserMessageId) anchored.set(s.boundaryUserMessageId, s);
      else tail = s;
    }
    return { anchoredSummaries: anchored, tailSummary: tail };
  }, [turnSummaries]);
  const prevSessionRef = useRef(sessionId);
  const isMobile = useMobile();
  // Pause the streaming bubble's glow/shimmer when it scrolls off-screen.
  // See change: reduce-chat-render-cpu-umbrella (Phase 1, task 2.5).
  const streamFxRef = useFxVisibility<HTMLDivElement>();
  const bubbleMax = isMobile ? "max-w-[95%]" : "max-w-[80%]";
  /** Force wide when message contains a mermaid diagram */
  const bubbleWide = isMobile ? "w-[95%]" : "w-[95%]";

  // Group consecutive repeated tool calls for cleaner display.
  // Also drop user messages flagged `retriedFrom` (manual Retry button
  // produced a duplicate of the prior user bubble after an error). See
  // change: unify-status-banner-and-terminal-limit-stop.
  const filteredMessages = useMemo(() => {
    const base = showDebugTools
      ? state.messages
      : state.messages.filter((m) => m.role !== "toolResult" || !isDebugTool(m.toolName ?? ""));
    return base.filter((m) => !m.retriedFrom);
  }, [state.messages, showDebugTools]);
  const retriedErrorIds = useMemo(() => findRetriedErrorIds(filteredMessages), [filteredMessages]);
  const hiddenToolResultIds = useMemo(() => findActiveInteractiveToolResultIds(filteredMessages), [filteredMessages]);
  // toolCallIds owned by live `interactiveUi` messages still in the list. The
  // paired `ask_user` tool card is redundant with the interactive card (both
  // render title + message), so it is suppressed while the interactive card
  // lives — regardless of pending/resolved status or adjacency (unlike
  // hiddenToolResultIds, which is pending + adjacency only). On history reload
  // an answered prompt has NO interactiveUi row, so the set misses and the tool
  // card renders as the sole record. The reducer stamps `toolCallId` top-level
  // on the interactiveUi row (event-reducer addInteractiveRequest); `requestId`
  // (in args) is the defensive fallback. See change: fix-ask-user-card-duplication.
  const interactiveToolCallIds = useMemo(() => {
    const ids = new Set<string>();
    for (const m of filteredMessages) {
      if (m.role !== "interactiveUi") continue;
      const key = m.toolCallId ?? (m.args as { requestId?: string } | undefined)?.requestId;
      if (key) ids.add(key);
    }
    return ids;
  }, [filteredMessages]);
  // Concurrently-pending free-floating asks (no `toolCallId`, not widget-bar)
  // are pulled out of the inline stream and grouped into one MultiAskPanel
  // below. Tool-paired asks keep their inline placement; notifies never enter
  // `interactiveRequests` so they are excluded here by construction.
  // `toolCallId` lives on the pushed `interactiveUi` row, so map requestId →
  // toolCallId off `state.messages`. See change: surface-concurrent-ask-user-prompts.
  const pendingFreeFloating = useMemo(
    () => derivePendingFreeFloating(state.messages, state.interactiveRequests),
    [state.messages, state.interactiveRequests],
  );
  const panelRequestIds = useMemo(
    () => new Set(pendingFreeFloating.map((r) => r.requestId)),
    [pendingFreeFloating],
  );
  // Registry-backed transparency predicate: a `custom` row is transparent to
  // BOTH grouping passes ONLY when its `customType` is claimed by a
  // `custom-entry-renderer` contribution. Read once and memoized on the
  // claim-list identity (D7b) — never evaluated live, so claims registering
  // late re-group at most once and a preference toggle never reshuffles the
  // transcript. With no claims the set is empty and burst formation is
  // byte-identical to before this change (D7).
  // See change: add-custom-entry-renderer-slot.
  const slotRegistry = useSlotRegistryOrNull();
  // The plugin enabled-set resolves AFTER first render and mutates the SAME
  // registry object, so subscribe to the invalidation signal and include it in
  // the deps — otherwise a disabled plugin's claimed types stay transparent.
  const claimsVersion = useSlotClaimsVersion();
  const transparentCustomTypes = useMemo(() => {
    const types = new Set<string>();
    if (!slotRegistry) return types;
    for (const claim of slotRegistry.getClaims("custom-entry-renderer")) {
      if (claim.customType) types.add(claim.customType);
    }
    return types;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- claimsVersion is the invalidation signal, not a value input
  }, [slotRegistry, claimsVersion]);
  const isTransparentCustomType = useCallback(
    (customType: string) => transparentCustomTypes.has(customType),
    [transparentCustomTypes],
  );
  /** "Try again" belongs to the last thing that happened; the user's next message answers it. */
  const lastUserMessageAt = useMemo(() => filteredMessages.findLast((m) => m.role === "user")?.timestamp ?? 0, [filteredMessages]);
  // Drop the redundant `ask_user` tool card BEFORE tool-burst grouping (every
  // toolResult is wrapped in a burst — threshold 1 — so post-group row filtering
  // never reaches it). The interactive card is the single render while its
  // interactiveUi row lives; on history reload (no pair) the tool card stays.
  // See change: fix-ask-user-card-duplication.
  const groupedMessages = useMemo(() => {
    const forGrouping = filteredMessages.filter(
      (m) =>
        !(m.role === "toolResult" && m.toolName === "ask_user" && interactiveToolCallIds.has(m.toolCallId ?? m.id)),
    );
    return groupToolBursts(forGrouping, isTransparentCustomType);
  }, [filteredMessages, interactiveToolCallIds, isTransparentCustomType]);
  // Single-red-surface: while the error-lifecycle surface (SessionBanner) owns
  // a failure, collapse the trailing inline failed-tool card so red isn't
  // shown twice. See change: unify-error-retry-lifecycle.
  const surfaceActive = !!(state.lastError || state.retryState);
  const surfaceSuppressedIds = useMemo(
    () => findSurfaceSuppressedErrorIds(filteredMessages, surfaceActive),
    [filteredMessages, surfaceActive],
  );

  // Prefs-gated / suppressed rows (the render's ~7 `return null` sites) are
  // filtered OUT here so the virtualizer's `count === displayRows.length` and
  // no index reserves empty spacer space (CR-5). getItemKey, the turn map, and
  // per-session persistence all key off displayRows.
  const isRowVisible = useCallback(
    (item: BurstItem): boolean => {
      if (isBurst(item) || isGroup(item)) return true;
      const msg = item as import("../../lib/chat/event-reducer.js").ChatMessage;
      switch (msg.role) {
        case "turnSeparator":
          return prefs.turnMetadata;
        // The gap disclosure is never prefs-gated: hiding it would make a
        // windowed replay indistinguishable from data loss.
        case "historyGap":
          return true;
        case "thinking":
          return prefs.reasoning;
        case "toolResult": {
          if (!showDebugTools && isDebugTool(msg.toolName ?? "")) return false;
          const kindKey = toolCallPrefKey(msg.toolName ?? "", getClaimDisplayCategory(msg.toolName ?? "", slotRegistry));
          if (kindKey !== null && !isToolCallKindVisible(prefs.toolCalls, kindKey, slotRegistry)) return false;
          if (hiddenToolResultIds.has(msg.id)) return false;
          return true;
        }
        case "interactiveUi": {
          const args = msg.args as Record<string, unknown> | undefined;
          // Pending free-floating asks render in the grouped MultiAskPanel, not
          // inline. See change: surface-concurrent-ask-user-prompts.
          const rid = args?.requestId as string | undefined;
          if (rid && panelRequestIds.has(rid)) return false;
          const cmp = (args?.params as Record<string, unknown> | undefined)?._promptBusComponent as
            | { type?: string }
            | undefined;
          if (cmp?.type && isWidgetBarPrompt(cmp.type)) return false;
          // Notify rows are gated by level; blocking asks never are. The shared
          // predicate fails open on anything it cannot positively identify as a
          // notify. Mirrored in the render branch below (D3).
          // See change: gate-notify-rows-by-level.
          return isNotifyRowVisible(
            {
              content: msg.content,
              method: args?.method,
              level: (args?.params as Record<string, unknown> | undefined)?.level,
            },
            prefs.notifyMinLevel,
          );
        }
        case "rawEvent":
          // An owned-event group row ignores the debug-tools setting: it shows
          // only while its owner is unavailable (decided here at render time,
          // never in the reducer). A plain raw row keeps the debug gate.
          // See change: decouple-plugins-from-core.
          if (msg.ownedGroup) return availability.isUnavailable(msg.ownedGroup.ownerId);
          return showDebugTools;
        case "custom":
          // Render-time gate only (rawEvent precedent): rows stay in state, so
          // toggling never replays anything. Per-group lookup keyed on the
          // server-stamped groupId; an un-annotated row is the catch-all
          // `other` (fail-visible). See change:
          // add-custom-event-group-filters (D1).
          return prefs.customEventGroups[msg.groupId ?? "other"] !== false && !isBlankCustomEntry(slotRegistry, msg);
        default:
          return true;
      }
    },
    // biome-ignore lint/correctness/useExhaustiveDependencies: `claimsVersion` is the invalidation key for the claim category lookup
    [prefs, showDebugTools, hiddenToolResultIds, panelRequestIds, availability, slotRegistry, claimsVersion],
  );
  const displayRows = useMemo(() => {
    const rows = groupedMessages.filter(isRowVisible);
    // While a tail selection is frozen ACROSS turn completion, the committed
    // assistant twin has appeared as the last row while the frozen tail still
    // shows the same text. Hide the twin (view-only; it is never dropped from
    // state.messages) so the text is not shown twice, until the selection
    // collapses. See change: preserve-streaming-tail-selection.
    if (frozenTailText && !state.streamingText && rows.length > 0) {
      const last = rows[rows.length - 1];
      if (!isBurst(last) && !isGroup(last)) {
        const lastMsg = last as import("../../lib/chat/event-reducer.js").ChatMessage;
        if (lastMsg.role === "assistant" && lastMsg.content.startsWith(frozenTailText)) {
          return collapseRepeatedNotifies(rows.slice(0, -1));
        }
      }
    }
    // Final step: adjacent identical notifies render as one row with a count,
    // INSIDE this memo so every index-keyed consumer reads one array (CR-5).
    // See change: collapse-and-order-notify-rows (D3).
    return collapseRepeatedNotifies(rows);
  }, [groupedMessages, isRowVisible, frozenTailText, state.streamingText]);
  // Keep last: derived from state on every render, never latched, so a row that
  // unmounts or a session switch cannot lose it. See change: keep-last-tool-call-open (D2).
  const heldGroupId =
    toolGroupMode(prefs) === "keep" && state.status === "streaming" && !sessionEnded
      ? heldToolGroupId(displayRows, state.messages, state.runId, (name) => {
          const key = toolCallPrefKey(name, getClaimDisplayCategory(name, slotRegistry));
          return key === null || isToolCallKindVisible(prefs.toolCalls, key, slotRegistry);
        })
      : undefined;
  // Precompute each row's aggregate rendered text length ONCE per displayRows
  // rebuild (task 2.1), so `estimateSize` stays O(1) per scroll pass and never
  // walks content blocks. Feeds the content-aware estimate (Decision 1).
  const rowTextChars = useMemo(() => displayRows.map(computeRowTextChars), [displayRows]);
  const displayRowsRef = useRef(displayRows);
  displayRowsRef.current = displayRows;
  const railModelRef = useRef<PromptRailModel | undefined>(undefined);
  const railGapLoadable = isRailGap(historyGap);
  // Same object while no prompt was added, so the memoized rail sits out streamed chunks.
  const railModel = useMemo(() => {
    if (!promptRail || isMobile) return undefined;
    railModelRef.current = derivePromptRail(displayRows, railGapLoadable, railModelRef.current);
    return railModelRef.current;
  }, [promptRail, isMobile, displayRows, railGapLoadable]);
  const turnToFirstRowIndex = useMemo(() => buildTurnToFirstRowIndex(displayRows), [displayRows]);
  const toolCallToRowIndex = useMemo(() => buildToolCallToRowIndex(displayRows), [displayRows]);

  // --- Active-selection preservation (change: preserve-chat-selection-during-churn) ---
  // Row count + device-aware retained-row ceiling read as refs so the stable
  // `mapChatRange` closure and the virtualizer `rangeExtractor` always see the
  // latest values without re-subscribing.
  const rowCountRef = useRef(0);
  rowCountRef.current = displayRows.length;
  // Ceilings follow the primary POINTER (D5), never the viewport: a short
  // desktop window is still a fine pointer. `useMobile()` stays for layout only.
  const coarsePointer = useMediaQuery("(pointer: coarse)");
  const selectionCapRef = useRef(SELECTION_RETAIN_CAP_FINE);
  selectionCapRef.current = coarsePointer ? SELECTION_RETAIN_CAP_COARSE : SELECTION_RETAIN_CAP_FINE;
  const copyCapRef = useRef(SELECTION_COPY_CAP_FINE);
  copyCapRef.current = coarsePointer ? SELECTION_COPY_CAP_COARSE : SELECTION_COPY_CAP_FINE;
  // displayRows key → index, so a live Range endpoint resolves by stable row
  // identity (the DOM `data-index` still holds pre-splice numbers right after a
  // splice). Memoized: rebuilt only when the transcript changes (D4).
  const keyToIndex = useMemo(() => buildRowKeyToIndex(displayRows), [displayRows]);
  const keyToIndexRef = useRef(keyToIndex);
  keyToIndexRef.current = keyToIndex;
  // Transient COPY span (D2): set only inside the copy handler, while the rows
  // of a past-the-working-set selection are force-mounted to be serialized.
  // `copyOnlyRef` is the subset mounted ONLY for that copy — the row render loop
  // leaves them unmeasured so the virtualizer size cache and scrollTop are
  // untouched. `bumpCopyGen` is the render trigger (the extractor is an inline
  // closure, so every render recomputes the range).
  const copySpanRef = useRef<SelectionRowSpan | null>(null);
  const copyOnlyRef = useRef<ReadonlySet<number>>(new Set());
  const [, bumpCopyGen] = useReducer((n: number) => n + 1, 0);
  const { messages: copyToasts, showToast: showCopyToast, dismissToast: dismissCopyToast } = useToast();
  const showCopyToastRef = useRef(showCopyToast);
  showCopyToastRef.current = showCopyToast;

  // The span is only RECORDED here. Past the retained-row ceiling the selection
  // is never cleared (change: keep-oversized-chat-selection, D1): the extractor
  // keeps the endpoint rows mounted, so neither Range boundary moves.
  const mapChatRange = useCallback((range: Range): SelectionRowSpan | null => {
    const el = scrollRef.current;
    if (!el) return null;
    return rangeToRowIndexSpan(range, el, rowCountRef.current);
  }, []);

  const { isSelecting, isSelectingRef, selectionSpanRef, selectionAnchorRef } = useActiveChatSelection(
    scrollRef,
    mapChatRange,
  );

  /**
   * Remap the retained-selection span across a backfill splice.
   *
   * `selectionSpanRef` holds a row INDEX span, and `rangeExtractor` unions it
   * into the mounted range so the selected rows are never unmounted. A splice
   * inserts rows BELOW the divider, which shifts the index of every row after
   * it — so the stored span silently comes to designate DIFFERENT rows. The
   * selected row then falls outside the retained union, the virtualizer
   * unmounts it, and the Range collapses: the selection is destroyed outright,
   * not merely displaced.
   *
   * Measured in a real browser against `tail-only`, where a ~500-row splice
   * lands above the reading position: a triple-click selection came back as the
   * empty string. It is a PRE-EXISTING defect that `tail-only` exposes rather
   * than causes — `head-tail` shifts indices too, just by less, and its own
   * gate missed it by installing a programmatic `Range` (which never populates
   * this span) over a splice that does not move `scrollTop`.
   *
   * DURING RENDER, deliberately, not in a layout effect: `rangeExtractor` is
   * consulted while the virtualizer computes its range, so by the time any
   * effect could run the rows are already gone and the selection with them.
   * Render-time ref writes are an established pattern in this component
   * (`rowCountRef`, `headFreeGapRef`).
   *
   * Only spans strictly BELOW the gap row shift. A `head-tail` selection ABOVE
   * the divider keeps its indices, and shifting it would corrupt a span that
   * was correct.
   * See change: add-tail-only-replay-window (D7a, test-plan F18).
   */
  const prevSpliceRevRef = useRef(historySpliceRev);
  const prevRowCountRef = useRef(displayRows.length);
  if (historySpliceRev !== prevSpliceRevRef.current) {
    const delta = displayRows.length - prevRowCountRef.current;
    const span = selectionSpanRef.current;
    if (delta > 0 && span) {
      const gapIndex = displayRows.findIndex(
        (row) => (row as { id?: string }).id === HISTORY_GAP_ROW_ID,
      );
      // `gapIndex < 0` means the divider was spliced out entirely by this same
      // update (the two-sided exhaustion path). Everything that was below it
      // still shifted, so the span still needs the correction.
      if (gapIndex < 0 || span.min > gapIndex) {
        selectionSpanRef.current = { min: span.min + delta, max: span.max + delta };
      }
    }
    prevSpliceRevRef.current = historySpliceRev;
  }
  prevRowCountRef.current = displayRows.length;
  // Freeze/flush the streaming tail around an anchored selection (change:
  // preserve-streaming-tail-selection). On the isSelecting false→true edge, if
  // the selection sits inside the live tail, snapshot streamingText so the tail
  // stops re-rendering per chunk (buffer). On the true→false edge, clear the
  // snapshot to flush the latest text. Keyed on isSelecting only — the snapshot
  // value comes from a ref so per-chunk streamingText changes do not re-run it.
  useLayoutEffect(() => {
    if (isSelecting) {
      if (frozenTailTextRef.current == null && streamingTextRef.current) {
        const sel = typeof window !== "undefined" ? window.getSelection() : null;
        const tailEl = tailContainerRef.current;
        const inTail = !!(
          sel &&
          tailEl &&
          ((sel.anchorNode && tailEl.contains(sel.anchorNode)) ||
            (sel.focusNode && tailEl.contains(sel.focusNode)))
        );
        if (inTail) {
          frozenTailTextRef.current = streamingTextRef.current;
          setFrozenTailText(streamingTextRef.current);
        }
      }
    } else if (frozenTailTextRef.current != null) {
      frozenTailTextRef.current = null;
      setFrozenTailText(null);
    }
  }, [isSelecting]);

  // Rebuild clipboard text for ANY copy whose selection intersects the
  // transcript (changes: chat-copy-fidelity-intercept, keep-oversized-chat-
  // selection D2/D3/D7). A `document` listener — a range that STARTS outside the
  // transcript never reaches a container `onCopy`. It acts only when (a) the copy
  // does not originate in an editable field, (b) the range intersects this
  // container and (c) this container is the FIRST transcript the range
  // intersects (document-order arbitration between ChatView instances; a range
  // intersecting several transcripts is declined with a toast).
  //
  // The transcript part is serialized after force-mounting its full row span in
  // one synchronous task (copy-only rows are unmeasured and never painted); the
  // parts before/after the transcript are plain DOM reads. A transcript part
  // above the copy ceiling is DECLINED (preventDefault, no setData — the prior
  // clipboard survives) with a toast; the selection is never touched.
  useEffect(() => {
    const onCopy = (e: ClipboardEvent) => {
      const container = scrollRef.current;
      const sel = window.getSelection();
      if (!container || !sel || sel.rangeCount === 0 || sel.isCollapsed) return;
      const target = e.target instanceof Element ? e.target : ((e.target as Node | null)?.parentElement ?? null);
      if (target?.closest(EDITABLE_SELECTOR)) return;
      const range = sel.getRangeAt(0);
      if (!range.intersectsNode(container)) return;
      const hit = Array.from(document.querySelectorAll('[data-testid="chat-scroll-container"]')).filter((c) =>
        range.intersectsNode(c),
      );
      if (hit[0] !== container) return;
      const decline = (key: string, text: string) => {
        e.preventDefault();
        showCopyToastRef.current(text, "warning", { key });
      };
      if (hit.length > 1) {
        decline(
          "chat-copy-multi",
          i18nT("chat.copyMultiTranscript", undefined, "The selection spans several transcripts. Copy each transcript separately."),
        );
        return;
      }
      const parts = splitRangeAroundContainer(range, container);
      if (!parts?.mid) return;
      const span = rangeRowSpanInContainer(range, container, keyToIndexRef.current, rowCountRef.current, selectionSpanRef.current);
      if (!span) return;
      if (span.max - span.min + 1 > copyCapRef.current) {
        decline(
          "chat-copy-too-large",
          i18nT("chat.copyTooLarge", undefined, "Selection too large to copy at once. Copy it in parts."),
        );
        return;
      }
      const started = performance.now();
      let midText: string;
      try {
        try {
          copySpanRef.current = span;
          flushSync(bumpCopyGen);
          midText = buildSelectionClipboardText(parts.mid, container);
        } finally {
          copySpanRef.current = null;
          try {
            flushSync(bumpCopyGen);
          } catch {
            bumpCopyGen();
          }
        }
        const text = assembleClipboardParts([
          parts.pre && buildOutsideClipboardText(parts.pre, document.body),
          midText,
          parts.post && buildOutsideClipboardText(parts.post, document.body),
        ]);
        if (!text) return;
        e.clipboardData?.setData("text/plain", text);
        e.preventDefault();
      } catch (err) {
        // Serialization failed: leave the browser's native copy in charge (it
        // copies what is mounted) and surface the cause instead of swallowing it.
        console.error("[ChatView] transcript copy serialization failed", err);
      } finally {
        recordCopyTiming(performance.now() - started);
      }
    };
    document.addEventListener("copy", onCopy);
    return () => document.removeEventListener("copy", onCopy);
  }, [selectionSpanRef]);
  // Anchor-shift compensation state (change:
  // anchor-chat-selection-against-row-growth). `isSelectingRef` now comes from
  // the hook, published synchronously inside the `selectionchange` listener
  // (D6) — the old render-time mirror `isSelectingRef.current = isSelecting`
  // lagged by a microtask AND a render, so a chunk landing on the first frame
  // of a drag still hit the bottom-pin.
  //
  // `anchorPrevTopRef` / `anchorPrevScrollTopRef` are the anchor row's
  // viewport-relative top and the container's scrollTop at the last baseline;
  // null means "not baselined yet" (first frame of a drag). The pair is all the
  // compensator needs — D2's veto is derived from their geometry, NOT from a
  // scroll-event flag, which could not tell the virtualizer's programmatic
  // `scrollToFn` write from a user gesture and went stale.
  const anchorPrevTopRef = useRef<number | null>(null);
  const anchorPrevScrollTopRef = useRef(0);

  const prevPinSessionRef = useRef(sessionId);
  const prevPinMessageCountRef = useRef(state.messages.length);
  if (glideRef.current === null) {
    glideRef.current = new FollowGlide({
      getEl: () => scrollRef.current,
      // Blocked = the glide must end: selection held, motion inactive, follow released.
      isBlocked: () => isSelectingRef.current || !effectiveMotionRef.current || !stickToBottomRef.current,
      beforeWrite: () => stampProgrammaticScroll(true, "pin-bottom"),
      afterWrite: (achieved) => {
        pinnedSnapshotRef.current = achieved;
        lastScrollHeightRef.current = achieved.height;
      },
      onBusyChange: setGlideBusy,
    });
  }
  /**
   * The ONE bottom-pin function (change: add-fluid-chat-motion, D6). Both writers
   * route here:
   *  - `"live"` — the content/reveal layout effect; may GLIDE (when `opts.glide`
   *    and the remaining distance ≤ clientHeight), else today's instant write;
   *  - `"measure"` — the virtualizer `onChange` grow-pin; re-targets an in-flight
   *    glide only when `opts.guardsPass` and the remaining distance ≤ clientHeight,
   *    otherwise cancels it and writes instantly.
   * With no glide in flight and `opts.glide` false this is byte-for-byte the
   * previous write path (stamp → write → snapshot).
   */
  /**
   * True from render until the end of this commit's layout effects when the
   * commit is a live, non-bulk growth in a followed session. A row mounting in
   * that commit is measured (virtualizer `onChange`) BEFORE the content effect
   * runs, so the measure path needs it to start the glide itself.
   */
  const liveGlideEligibleRef = useRef(false);
  // Assigned IN RENDER on purpose: the measure `onChange` reads it before this commit's layout effects run.
  liveGlideEligibleRef.current =
    effectiveMotion &&
    prevPinSessionRef.current === sessionId &&
    state.messages.length - prevPinMessageCountRef.current <= BULK_ARRIVAL_LIMIT &&
    !replayInFlight &&
    !loadingHistory &&
    !ascendingRef.current &&
    !descendingRef.current;
  const pinBottom = (kind: "live" | "measure", opts: { glide?: boolean; guardsPass?: boolean } = {}) => {
    const el = scrollRef.current;
    const glide = glideRef.current;
    if (!el || !glide) return;
    const plan = planBottomPin({
      kind,
      glideAllowed: kind === "measure" ? liveGlideEligibleRef.current : !!opts.glide,
      guardsPass: !!opts.guardsPass,
      glideActive: glide.isActive(),
      remaining: glide.remaining(),
      clientHeight: el.clientHeight,
    });
    if (plan === "glide") {
      // Attribute the view's CURRENT position to this follow before any scroll
      // event for it can land. A row that mounted in this commit may already have
      // moved `scrollTop` (the virtualizer's above-viewport correction), and that
      // event arrives a frame later, off the bottom: without a claim it falls
      // through and releases follow. This is a stamp, not a write.
      // Position-only claim (height 1): rows mounting in this commit are measured
      // against estimates, so the extent routinely SHRINKS before the event lands.
      stampProgrammaticScroll(true, "pin-bottom");
      pinnedSnapshotRef.current = { top: el.scrollTop, height: 1 };
      glide.start(); // no-op while a glide already runs: it re-reads its target each frame
      return;
    }
    glide.cancel();
    stampProgrammaticScroll(true, "pin-bottom");
    el.scrollTop = el.scrollHeight;
    pinnedSnapshotRef.current = { top: el.scrollTop, height: el.scrollHeight };
  };
  const pinBottomRef = useRef(pinBottom);
  pinBottomRef.current = pinBottom;

  // Re-pin when the SCROLLER itself resizes (e.g. the canvas chip slot above the
  // composer appears and the transcript gives up its height). The virtualizer
  // `onChange` re-pins only on a `scrollHeight` change; a viewport shrink leaves
  // scrollTop/scrollHeight untouched, so the newest row would end up hidden.
  // Follow mode only, same guards as the measure pin (+ no descent in flight); a
  // scrolled-up reader is never moved. Keyed on `sessionId`: the scroller sits
  // under `<FilePreviewProvider key={sessionId}>`, so a session switch remounts
  // it and the observer must follow the new node. See change:
  // fix-chat-transcript-layout (D6).
  // biome-ignore lint/correctness/useExhaustiveDependencies: refs read at callback time; sessionId re-attaches to the remounted scroller
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let lastClientHeight = el.clientHeight;
    const ro = new ResizeObserver(() => {
      if (el.clientHeight === lastClientHeight) return;
      lastClientHeight = el.clientHeight;
      if (
        stickToBottomRef.current &&
        !descendingRef.current &&
        !isSelectingRef.current &&
        !copySpanRef.current &&
        !spliceSuppressRef.current
      ) {
        // "measure": re-targets an in-flight follow glide instead of cancelling it.
        pinBottomRef.current("measure", { guardsPass: true });
        lastScrollHeightRef.current = el.scrollHeight;
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [sessionId]);

  const virtualizer = useVirtualizer({
    count: displayRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => estimateVirtualRowSize(displayRows[i], rowTextChars[i]),
    getItemKey: (i) => virtualRowKey(displayRows[i], i),
    overscan: 6,
    // Union the retained selection rows into the mounted range (D3/D4), so rows
    // the selection intersects stay mounted, positioned and measured by the
    // virtualizer itself. Runs on EVERY recompute before the unmount decision.
    // Two sources, one union: the event-time stored span (covers churn between
    // `selectionchange` events) and a READ-ONLY live read of the Selection
    // (covers a late/swallowed event), resolved by row key. Within the retained
    // ceiling every row of the hull is kept; past it only the endpoint rows, so
    // the Range boundaries never move and the selection is never cleared. A
    // transient copy span (D2) is unioned on top; its rows are published in
    // `copyOnlyRef` so the render loop leaves them unmeasured. The closure is
    // new every render, so every ChatView render recomputes the range — key any
    // future `useCallback` on all of: stored span, live selection, copy span.
    rangeExtractor: (range) => {
      const container = scrollRef.current;
      const stored = selectionSpanRef.current;
      const live = container ? liveSelectionRowSpan(container, keyToIndexRef.current, range.count, stored) : null;
      const retained = retainedSelectionRows(stored, live, selectionCapRef.current, range.count);
      const { rows, copyOnly } = mergeCopySpan(defaultRangeExtractor(range), retained, copySpanRef.current, range.count);
      copyOnlyRef.current = copyOnly;
      return rows;
    },
    // Re-pin the bottom on measurement-driven size changes while following.
    // Bottom-pin stays DOM-measured (CR-1): getTotalSize() excludes the live
    // tail siblings, so pin to the real scrollHeight, not the virtual total.
    //
    // onChange fires on EVERY scroll (range recompute), not only on growth.
    // Guard the pin on an actual scrollHeight change so a small user scroll-up
    // inside the near-bottom band is NOT yanked back to the bottom (the
    // ping-pong bug). A pin sets scrollTop, not scrollHeight, so the next
    // onChange sees no growth and the loop cannot sustain itself.
    onChange: () => {
      const el = scrollRef.current;
      if (!el) return;
      const grew = el.scrollHeight !== lastScrollHeightRef.current;
      lastScrollHeightRef.current = el.scrollHeight;
      // Suspend the bottom-pin while a transcript selection is held (D2) so the
      // selected row is not scrolled out of its overscan band. stickToBottomRef
      // is NOT cleared — follow resumes on collapse.
      // A backfill splice grows the content from ABOVE the reading position, so
      // any user inside the near-bottom band would be yanked to the bottom (D6).
      if (grew && stickToBottomRef.current && !isSelectingRef.current && !copySpanRef.current && (!spliceSuppressRef.current || glideRef.current?.isActive())) {
        pinBottom("measure", { guardsPass: !spliceSuppressRef.current });
      }
      // Ascending: re-target index 0 whenever a measurement grows the total
      // size (an above-viewport row mounting/measuring, INCLUDING the async
      // image-load remeasure). scrollToIndex is bounded to maxAttempts frames,
      // so without this a late remeasure would leave the view off index 0.
      if (ascendingRef.current) {
        if (el.scrollTop <= 0) ascendingRef.current = false;
        else if (grew) {
          stampProgrammaticScroll();
          virtualizer.scrollToIndex(0, { align: "start" });
        }
      }
    },
  });
  const virtualItems = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();

  /** Row index of a message key; `hint` avoids a scan while no rows were spliced in. */
  const rowIndexOf = (key: string, hint: number): number => {
    const rows = displayRowsRef.current;
    const at = rows[hint];
    return at && findPromptRow([at], key) === 0 ? hint : findPromptRow(rows, key);
  };
  /** Viewport offset of a mounted row, measured at the prompt bubble: the row may start with the previous turn's change summary. */
  const mountedRowTop = (index: number): number | null => {
    const el = scrollRef.current;
    const row = el?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    if (!el || !row) return null;
    const target = row.querySelector("[data-prompt-bubble]") ?? row;
    return target.getBoundingClientRect().top - el.getBoundingClientRect().top;
  };
  /** The view rests on the row the last jump went to. */
  const holdsJumpedRow = (): boolean => {
    const held = heldRowRef.current;
    if (!held || held.top === null) return false;
    held.index = rowIndexOf(held.key, held.index);
    const top = mountedRowTop(held.index);
    return top !== null && holdsPlace(held.top, top);
  };
  const holdsJumpedRowRef = useRef(holdsJumpedRow);
  holdsJumpedRowRef.current = holdsJumpedRow;

  /**
   * Bring a row to `gapAbove` px below the top of the viewport and leave auto-follow.
   * `scrollToOffset` (not `scrollToIndex`): its target is absolute, so TanStack
   * replaces any pending target of its own and never re-aims behind our back.
   * See change: add-chat-prompt-rail (D3).
   */
  const jumpToRow = (key: string, gapAbove = PROMPT_TOP_GAP): void => {
    const held = { key, index: rowIndexOf(key, -1), top: null as number | null };
    if (held.index < 0) return;
    descendingRef.current = false;
    ascendingRef.current = false;
    stickToBottomRef.current = false;
    // An anchor captured before this jump would pull the view back.
    cancelAnimationFrame(anchorRafRef.current);
    anchorKeyRef.current = null;
    setShowScrollButton(true);
    heldRowRef.current = held;
    jumpLoop.start({
      target: (): JumpTarget => {
        const el = scrollRef.current;
        held.index = rowIndexOf(key, held.index);
        if (!el || held.index < 0) return null;
        const mounted = mountedRowTop(held.index);
        const rowTop = mounted ?? (virtualizer.measurementsCache[held.index]?.start ?? 0) - el.scrollTop;
        const max = Math.max(0, el.scrollHeight - el.clientHeight);
        return { top: Math.min(max, Math.max(0, el.scrollTop + rowTop - gapAbove)), settled: mounted !== null };
      },
      write: (top) => {
        stampProgrammaticScroll();
        virtualizer.scrollToOffset(top);
      },
      onEnd: () => {
        const el = scrollRef.current;
        held.top = mountedRowTop(held.index);
        if (!el || held.top === null) {
          heldRowRef.current = null;
          return;
        }
        // The last write's scroll event is still to come.
        stampProgrammaticScroll();
        const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < SCROLL_THRESHOLD;
        const rows = displayRowsRef.current;
        const isPrompt = (row: BurstItem) => asMessage(row)?.role === "user";
        const isLastPrompt = isPrompt(rows[held.index]) && !rows.slice(held.index + 1).some(isPrompt);
        // Follow resumes only on the last prompt: re-arming on an earlier one
        // would drag a reader stepping back through short turns down again.
        stickToBottomRef.current = nearBottom && isLastPrompt;
        setShowScrollButton(!nearBottom);
        railRef.current?.refresh();
      },
    });
    railRef.current?.refresh();
  };
  const jumpToRowRef = useRef(jumpToRow);
  jumpToRowRef.current = jumpToRow;

  /** What the rail needs to know about the viewport. Read on demand, so scrolling renders nothing here. */
  const getRailView = useCallback((): RailView | null => {
    const el = scrollRef.current;
    const items = virtualizer.getVirtualItems();
    if (!el || items.length === 0) return null;
    const line = el.scrollTop - Number.parseFloat(getComputedStyle(el).paddingTop || "0") + PROMPT_TOP_GAP + 1;
    const top = items.find((vi) => vi.end > line) ?? items[items.length - 1];
    const bottom = items.findLast((vi) => vi.start < line + el.clientHeight) ?? top;
    // Still reading the change summary above the bubble: that is the previous turn.
    const aboveBubble = (rowTopRef.current(top.index) ?? 0) > PROMPT_TOP_GAP + 24;
    const held = heldRowRef.current;
    return {
      topRow: aboveBubble && top.start <= line ? top.index - 1 : top.index,
      bottomRow: bottom.index,
      atEnd: el.scrollHeight - el.scrollTop - el.clientHeight < 8,
      chosenKey: held && (jumpLoop.isActive() || holdsJumpedRowRef.current()) ? held.key : null,
    };
  }, [virtualizer, jumpLoop]);
  const rowTopRef = useRef(mountedRowTop);
  rowTopRef.current = mountedRowTop;
  const onRailJump = useCallback((key: string, kind: "prompt" | "gap") => {
    jumpToRowRef.current(key, kind === "gap" ? GAP_ROW_TOP_GAP : PROMPT_TOP_GAP);
  }, []);
  const getRailRows = useCallback(() => displayRowsRef.current, []);

  // Rail visibility. Measured on the wrapper, not the padded scroller, so the
  // gutter cannot toggle itself; the wrapper remounts on a session switch.
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [railFits, setRailFits] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: sessionId re-attaches to the remounted wrapper
  useLayoutEffect(() => {
    const el = wrapperRef.current;
    if (!promptRail || isMobile || !el) return;
    const measure = () => setRailFits(el.clientWidth >= RAIL_MIN_WIDTH && el.clientHeight >= RAIL_MIN_HEIGHT);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [promptRail, isMobile, sessionId]);
  const showRail = !!railModel && railFits && railModel.items.filter((i) => i.kind === "prompt").length >= 2;

  // Every change that can move a row goes through a commit.
  useLayoutEffect(() => {
    railRef.current?.refresh();
    // A growing reply moves the bottom away without a scroll event.
    const el = scrollRef.current;
    if (el && heldRowRef.current && !stickToBottomRef.current && !jumpLoop.isActive()) {
      setShowScrollButton(el.scrollHeight - el.scrollTop - el.clientHeight >= SCROLL_THRESHOLD);
    }
  });

  /**
   * D7a — the `tail-only` splice anchor's CORRECTION half.
   *
   * Lives here, after the virtualizer, because it corrects in SCROLL SPACE
   * rather than against a DOM rect, and that is not an optimisation — it is the
   * only formulation that works. Two DOM-based attempts were measured against
   * the harness and both failed for the same structural reason:
   *
   *   1. `Δ scrollHeight` — absorbs growth from rows BELOW the viewport
   *      remeasuring away from their estimates, which moves nothing the user is
   *      looking at. Over-corrected by ~3200px on a 34000px splice.
   *   2. anchor row's `getBoundingClientRect()` — the row is displaced by the
   *      full spliced height BEFORE any correction runs, so the virtualizer has
   *      already UNMOUNTED it and there is no rect to read. Corrected 0px.
   *
   * The virtualizer's measurement cache has neither problem: a row's `start`
   * offset is defined whether or not it is mounted, and it moves only when rows
   * ABOVE it change size. Holding `scrollTop` at `start - anchorTop` therefore
   * states D7a's invariant directly — the first previously-loaded row keeps the
   * viewport position it had when the slice was requested.
   *
   * Re-run across ~20 frames because the spliced rows carry ESTIMATED sizes
   * until measured, so `start` keeps moving; D7a requires the anchor to keep
   * correcting until measurement settles rather than being consumed by one
   * layout pass. Bounded, so it cannot become a second permanent scroll owner.
   * See change: add-tail-only-replay-window (D7a).
   */
  useLayoutEffect(() => {
    if (!historySpliceRev) return;
    // The user jumped to a row and is still on it: keep THAT row in place. A
    // running jump finds its row by key and needs no help.
    const held = heldRowRef.current;
    if (held && !stickToBottomRef.current) {
      if (held.top !== null) jumpToRow(held.key, held.top);
      return;
    }
    if (!headFreeGapRef.current) return;
    const key = anchorKeyRef.current;
    const anchorTop = anchorTopRef.current;
    if (key === null || anchorTop === null) return;

    let frames = 0;
    /**
     * Resolved ONCE, not per frame. `displayRows` is deliberately captured for
     * the whole correction window, so the index cannot change across it; on a
     * post-splice transcript of ~10k rows, re-scanning on each of 20 frames
     * costs ~200k comparisons on exactly the frame budget this is protecting.
     */
    const idx = displayRows.findIndex((row, i) => virtualRowKey(row, i) === key);
    // The anchor row left the transcript entirely (event trim, session switch).
    // Stop rather than correct against a row that is not there.
    if (idx < 0) return;
    const correct = (): void => {
      const node = scrollRef.current;
      if (!node) return;
      const start = virtualizer.measurementsCache[idx]?.start;
      if (typeof start === "number") {
        const target = start - anchorTop;
        // Sub-pixel drift is measurement noise, not displacement; writing for
        // it would fight the virtualizer every frame for no visible benefit.
        if (Math.abs(node.scrollTop - target) > 0.5) {
          // PRESERVES position — suppress our own events, keep the user's intent.
          stampProgrammaticScroll(false);
          node.scrollTop = target;
        }
      }
      if (++frames < 20) anchorRafRef.current = requestAnimationFrame(correct);
    };
    anchorRafRef.current = requestAnimationFrame(correct);
    return () => {
      cancelAnimationFrame(anchorRafRef.current);
    };
    // `displayRows` and `virtualizer` are deliberately NOT dependencies: this
    // effect must run once per SPLICE, and `displayRows` changes identity on
    // every render (including the ones this effect's own scroll writes
    // provoke), which would restart the correction window indefinitely.
    //
    // Staleness is not a hazard here. The effect runs AFTER the splice commit,
    // so the captured `displayRows` already contains the spliced rows and the
    // anchor's index in it is the post-splice one. `virtualizer` is a stable
    // mutable instance, so `measurementsCache` is read LIVE on every frame —
    // which is what lets the loop track measurement convergence.
    // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the splice revision by design
  }, [historySpliceRev]);

  // Streaming-tail content: the frozen snapshot while a tail selection is held
  // (buffers chunks; survives the message_end unmount), else the live text.
  // See change: preserve-streaming-tail-selection.
  //
  // Paced reveal (change: add-fluid-chat-motion, D3): the answer tail and live
  // inline reasoning show a prefix of the received text that grows on animation
  // frames. With motion off (or scroll-locked, hidden, replaying) the hook is a
  // pass-through, so this is exactly `state.streamingText` as before.
  const motionLive = effectiveMotion && !replayInFlight && !loadingHistory;
  const paceFollowing = motionLive && stickToBottomRef.current;
  const selectionInside = (el: HTMLElement | null): boolean => {
    const sel = typeof window !== "undefined" ? window.getSelection() : null;
    return !!(
      sel &&
      el &&
      ((sel.anchorNode && el.contains(sel.anchorNode)) || (sel.focusNode && el.contains(sel.focusNode)))
    );
  };
  const revealedTail = usePacedText(state.streamingText, {
    active: paceFollowing,
    frozen: effectiveMotion && isSelecting && selectionInside(tailContainerRef.current),
    isFrozen: () => effectiveMotion && isSelectingRef.current && selectionInside(tailContainerRef.current),
  });
  const pacedReasoning = paceFollowing && prefs.reasoning && prefs.reasoningInlineFlow && thinkingExpanded;
  const revealedThinking = usePacedText(state.streamingThinking, {
    active: pacedReasoning,
    // A NEW freeze, only while motion is active (motion off behaves as today).
    frozen: effectiveMotion && isSelecting && selectionInside(thinkingContainerRef.current),
    isFrozen: () => effectiveMotion && isSelectingRef.current && selectionInside(thinkingContainerRef.current),
  });
  streamingTextRef.current = revealedTail;
  const streamingTailText = frozenTailText ?? revealedTail;
  // Soft trailing edge: only while the reveal is paced and unfrozen (no overlay
  // when inactive, scroll-locked, frozen on a selection, or ended).
  // Render-cost step 2 (D4): while motion is on, render the tail as parser-derived
  // top-level blocks so completed blocks skip re-render. Decided by `effectiveMotion`
  // ALONE (never by following/frozen), so the DOM shape cannot flip mid-stream and
  // remount a node a selection is anchored in. Motion off → one instance, as today.
  const tailBlocks = useMemo(
    () => (effectiveMotion && streamingTailText ? splitTopLevelBlocks(streamingTailText) : null),
    [effectiveMotion, streamingTailText],
  );
  const trailingEdgeOn = paceFollowing && frozenTailText === null && !!state.streamingText;
  // `data-chat-motion-busy` (design D9 observable): present only while pacing, the
  // glide or the overlay schedule frames; absent otherwise.
  const motionBusy =
    glideBusy ||
    (trailingEdgeOn && revealedTail.length < state.streamingText.length) ||
    (pacedReasoning && revealedThinking.length < state.streamingThinking.length);

  // Async image-decode re-measure (issue #267). A base64 data-URL decodes after
  // mount, so an image-bearing row is first measured near-zero. The reused
  // (not remounted) ChatView + no-op ResizeObserver paths can leave that stale
  // collapsed height cached, overlapping the next row. Each `<img onLoad>` asks
  // us to re-measure its owning virtual row (the `[data-index]` ancestor that
  // already carries `ref={virtualizer.measureElement}`). Coalesce to one
  // measure per row per animation frame so a many-image message can't storm.
  const pendingRowMeasure = useRef<Map<number, HTMLElement>>(new Map());
  const rowMeasureRaf = useRef<number | null>(null);
  const requestRowMeasure = useCallback(
    (from: HTMLElement | null) => {
      const row = from?.closest?.("[data-index]") as HTMLElement | null;
      if (!row) return;
      const index = Number(row.getAttribute("data-index"));
      // A copy-only row is mounted for one synchronous copy and is deliberately
      // unmeasured: feeding it to the size cache would shift the scroll position.
      if (copyOnlyRef.current.has(index)) return;
      pendingRowMeasure.current.set(index, row);
      if (rowMeasureRaf.current != null) return;
      rowMeasureRaf.current = requestAnimationFrame(() => {
        rowMeasureRaf.current = null;
        // Skip nodes that unmounted (or were replaced) while queued — e.g. an
        // `<img onLoad>` firing after a copy released its transient rows would
        // otherwise measure a DETACHED node into the size cache.
        const live = new Set(virtualizer.getVirtualItems().map((vi) => vi.index));
        for (const [i, node] of pendingRowMeasure.current) {
          if (node.isConnected && live.has(i) && !copyOnlyRef.current.has(i)) virtualizer.measureElement(node);
        }
        pendingRowMeasure.current.clear();
      });
    },
    [virtualizer],
  );
  useLayoutEffect(
    () => () => {
      if (rowMeasureRaf.current != null) cancelAnimationFrame(rowMeasureRaf.current);
    },
    [],
  );

  /**
   * The user scrolls away from a jumped-to row: their next scroll event counts at
   * once, and a history splice landing before that event must not re-aim the jump.
   */
  const endJumpByUser = useCallback(() => {
    if (!heldRowRef.current) return;
    releaseJump();
    programmaticScrollUntilRef.current = 0;
  }, [releaseJump]);
  // Pressing (scrollbar, text) ends a running jump, but alone it moves nothing: a settled one keeps its prompt current.
  const onScrollerPointerDown = useCallback(() => {
    if (jumpLoop.isActive()) endJumpByUser();
  }, [jumpLoop, endJumpByUser]);
  // Keyboard scrolling has no wheel / touch event of its own.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!heldRowRef.current || e.defaultPrevented || !SCROLL_KEYS.has(e.key)) return;
      // Typing in the composer, or pressing a button with Space, does not scroll.
      const consumers = e.key === " " ? `button, ${KEY_CONSUMERS}` : KEY_CONSUMERS;
      if (e.target instanceof Element && e.target.closest(consumers)) return;
      endJumpByUser();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [endJumpByUser]);

  // Real user input (wheel / touch) cancels an in-flight descent so the user
  // can always escape mid-flight.
  const cancelDescent = useCallback(() => {
    descendingRef.current = false;
    // Real user input also escapes an in-flight scroll-to-top ascent so the
    // onChange re-issue cannot fight the user scrolling back down.
    ascendingRef.current = false;
    // Real user input is the one place that means "the user took over": drop
    // the programmatic-write tag and the pin snapshot, so a gesture already
    // seen cannot be re-attributed to our own write when its event lands.
    lastProgrammaticScrollRef.current = null;
    pinnedSnapshotRef.current = null;
    // Wheel / touch also ends a follow-glide: the user can always escape mid-flight.
    glideRef.current?.cancel();
    endJumpByUser();
  }, [endJumpByUser]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < SCROLL_THRESHOLD;
    const nearTop = el.scrollTop <= SCROLL_THRESHOLD;
    // Classify by WRITER before the position rules run. A relocation ("jump")
    // owns its event entirely; a bottom-pin holds only when the event is
    // consistent with a measurement clamp.
    const suppressed = Date.now() < programmaticScrollUntilRef.current;
    const pinSnapshot = pinnedSnapshotRef.current;
    const clampHolds =
      lastProgrammaticScrollRef.current === "pin-bottom" && isPinnedBottomClamp(pinSnapshot, el);
    // The pin's OWN immediate event, inside the suppression window, BEFORE any
    // measurement growth: position still matches and the extent has not shrunk.
    // Treated as pin-owned too, so the anchor-fallback's deliberate RELEASED
    // follow is preserved rather than re-armed by the near-bottom position rule
    // (the pin landed at the bottom, so `nearBottom` reads true with no gesture).
    const suppressedPinHolds =
      suppressed &&
      lastProgrammaticScrollRef.current === "pin-bottom" &&
      pinSnapshot !== null &&
      pinSnapshot.height > 0 &&
      Math.abs(el.scrollTop - pinSnapshot.top) <= 1 &&
      el.scrollHeight >= pinSnapshot.height;
    // A glide step is an attributed bottom-pin that claims the position it
    // achieved. Matching is by POSITION only: the extent may legitimately shrink
    // or re-measure between the write and its event, which would defeat the
    // extent checks above while the view is still exactly where the step put it.
    // See change: add-fluid-chat-motion (D6).
    const glideHolds =
      lastProgrammaticScrollRef.current === "pin-bottom" && glideRef.current?.matches(el.scrollTop) === true;
    const pinHolds = suppressedPinHolds || clampHolds || glideHolds;
    // The view is moving to, or resting on, a row the user jumped to. Events here
    // come from the jump or from rows re-measuring: they must neither re-arm
    // follow nor count as the user reaching the top.
    // See change: add-chat-prompt-rail (D3).
    const jumpHolds = jumpLoop.isActive() || holdsJumpedRowRef.current();
    if (!jumpHolds) heldRowRef.current = null;
    // SINGLE-USE: the first event tested against the snapshot consumes it,
    // matched or not. Without this a stale snapshot could survive a whole
    // scrollbar-only session and be re-matched by an unrelated event that
    // happens to land on the same position while content grew.
    if (lastProgrammaticScrollRef.current === "pin-bottom") pinnedSnapshotRef.current = null;
    if (jumpHolds || (suppressed && lastProgrammaticScrollRef.current === "jump")) {
      // A relocating write owns this event. Moving the refs at all would fight
      // the writer — in particular `scrollToBottom`'s single event lands inside
      // the window and a position rule here could clear the pin it just ended
      // at. Button state included: leave it to the writer.
    } else if (pinHolds) {
      // Measurement clamp: HOLD the follow by PRESERVING the sticky state the
      // pin established. Never force it true — the anchor-row-not-found fallback
      // deliberately pins while leaving `stickToBottomRef === false`, and
      // preserving `false` is exactly as correct. Button state is deliberately
      // untouched: flipping it here is the escape affordance the spec forbids
      // mid-replay.
    } else if (descendingRef.current) {
      // In-flight descent: hold the pin through intermediate (not-yet-bottom)
      // scroll events; clear the latch on arrival.
      if (nearBottom) descendingRef.current = false;
      stickToBottomRef.current = true;
      setShowScrollButton(false);
    } else if (ascendingRef.current) {
      // In-flight ascent: hold scroll-lock and NEVER re-arm the bottom-pin,
      // even if an early frame reads nearBottom (starting from the bottom).
      // Clear the latch on arrival at the top.
      if (nearTop) ascendingRef.current = false;
      stickToBottomRef.current = false;
      setShowScrollButton(true);
    } else {
      stickToBottomRef.current = nearBottom;
      setShowScrollButton(!nearBottom);
      // A fall-through (scrollbar drag, keyboard, find-in-page, …) while gliding
      // ends the glide before its next step. See change: add-fluid-chat-motion (D6).
      glideRef.current?.cancel();
    }
    setShowScrollTopButton(!nearTop);
    // Persist scroll position for this session in VIRTUAL coordinates (CR-6):
    // the first below-the-fold row's stable id + its intra-row offset. Raw
    // scrollTop is meaningless once total size is an estimate across a remount.
    if (sessionId) {
      const items = virtualizer.getVirtualItems();
      const anchor = items.find((vi) => vi.start + vi.size > el.scrollTop) ?? items[0];
      scrollStateMap.set(sessionId, {
        anchorRowId: anchor ? String(anchor.key) : null,
        offset: anchor ? el.scrollTop - anchor.start : el.scrollTop,
        // A clamp-preserved event must persist the state it PRESERVED, not the
        // raw `false`, or the follow survives in-session and is then thrown away
        // by the next session switch (restoring mid-transcript after no gesture).
        nearBottom: pinHolds ? stickToBottomRef.current : nearBottom,
      });
    }
    /**
     * Trigger bookkeeping ONLY — this never evaluates the predicate. An edge
     * inside the suppression window is a programmatic scroll and records no
     * intent; anything else is the user asking to move. The settle timer is
     * restarted on every event, so the evaluation happens once, when motion
     * stops. See change: add-tail-only-replay-window (D7).
     */
    if (!jumpHolds && Date.now() >= programmaticScrollUntilRef.current) {
      pendingUserIntentRef.current = true;
    }
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(evaluateAutoLoad, SETTLE_MS);
  }, [sessionId, virtualizer, evaluateAutoLoad, jumpLoop]);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    // Smooth when quiet, instant when streaming/tool output is active so the
    // animation cannot race with incoming chunks and re-introduce jumps.
    const isStreaming = Boolean(state.streamingText || state.streamingThinking || pendingSteering?.length);
    releaseJump();
    descendingRef.current = true;
    stampProgrammaticScroll();
    el.scrollTo({ top: el.scrollHeight, behavior: isStreaming ? "instant" : "smooth" });
    stickToBottomRef.current = true;
    setShowScrollButton(false);
    if (sessionId) {
      scrollStateMap.set(sessionId, { anchorRowId: null, offset: 0, nearBottom: true });
    }
  }, [sessionId, state.streamingText, state.streamingThinking, pendingSteering, releaseJump]);

  // Scroll-to-top (Decision 3). Latch suppression FIRST, then scroll: escape
  // sticky-bottom so streaming can't pull the view back down, mark the ascent
  // so handleScroll won't re-arm the pin and onChange re-issues on remeasure,
  // then target index 0 top-aligned. `scrollToIndex` mounts the first row if
  // unmounted and (for index 0) self-corrects toward offset 0.
  const scrollToTop = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    releaseJump();
    descendingRef.current = false;
    ascendingRef.current = true;
    stickToBottomRef.current = false;
    setShowScrollButton(true);
    /**
     * ACTIVATION is intent, even though the motion it causes is programmatic:
     * the user asked to go to the top, and the loading head is what they land
     * on. The stamp suppresses the ascent's own scroll events; the intent flag
     * set here is what the post-ascent evaluation reads.
     * See change: add-tail-only-replay-window (D7).
     */
    // Stamp FIRST: the stamp clears intent, and this activation IS intent.
    stampProgrammaticScroll();
    pendingUserIntentRef.current = true;
    virtualizer.scrollToIndex(0, { align: "start" });
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(evaluateAutoLoad, SETTLE_MS);
  }, [virtualizer, stampProgrammaticScroll, evaluateAutoLoad, releaseJump]);

  // Save scroll state when leaving, restore when arriving. Layout effect keeps
  // the restored position synchronized with the first paint so there is no flash.
  // Restore runs ONLY on session switch; displayRows/virtualizer are read via
  // the current-render closure. Listing them would re-run restore on every row
  // change (CR-6), so the dep list is intentionally [sessionId] only.
  // biome-ignore lint/correctness/useExhaustiveDependencies: intentional session-switch-only restore; see comment above.
  useLayoutEffect(() => {
    if (sessionId !== prevSessionRef.current) {
      // Outgoing scroll state is kept fresh by handleScroll (persists the
      // virtual anchor on every scroll), so no re-capture here — re-capturing
      // now would read the INCOMING session's virtualizer (CR-6).
      prevSessionRef.current = sessionId;
      // Attribution does not outlive the session it was recorded in: a snapshot
      // from the outgoing transcript must never be tested against the incoming
      // session's first event. Placed in the UNCONDITIONAL prologue — NOT beside
      // the descendingRef/stickToBottomRef clears below, which run only on the
      // scroll-locked-restore path and would skip the near-bottom/first-visit
      // switch that needs it most.
      lastProgrammaticScrollRef.current = null;
      pinnedSnapshotRef.current = null;
      // A glide or a jump never outlives the session it was chasing.
      glideRef.current?.cancel();
      releaseJump();

      // Restore incoming session scroll state in virtual coordinates.
      const saved = sessionId ? scrollStateMap.get(sessionId) : undefined;
      if (saved && !saved.nearBottom && saved.anchorRowId) {
        // Scroll-locked: resolve the saved row id → current index, scroll it to
        // the top, then re-apply the intra-row offset once the row measures.
        descendingRef.current = false;
        stickToBottomRef.current = false;
        setShowScrollButton(true);
        const anchorId = saved.anchorRowId;
        const idx = displayRows.findIndex((r, i) => virtualRowKey(r, i) === anchorId);
        if (idx >= 0) {
          // A session restored to the TOP drives `scrollTop → 0` on first
          // paint. Unstamped, that is an unlatched ascent and a silent
          // auto-fetch. See change: add-tail-only-replay-window (D7).
          stampProgrammaticScroll();
          virtualizer.scrollToIndex(idx, { align: "start" });
          const off = saved.offset;
          requestAnimationFrame(() => {
            const el = scrollRef.current;
            stampProgrammaticScroll();
            if (el) el.scrollTop += off;
          });
        } else {
          // Anchor row not found: this pins to the bottom like any other writer,
          // and it fires precisely in the target population (long session, anchor
          // outside the retained window). The branch deliberately leaves
          // `stickToBottomRef === false`; the clamp branch PRESERVES that.
          stampProgrammaticScroll(true, "pin-bottom");
          const node = scrollRef.current;
          if (node) {
            node.scrollTo(0, node.scrollHeight);
            pinnedSnapshotRef.current = { top: node.scrollTop, height: node.scrollHeight };
          }
        }
      } else {
        // Near bottom or first visit: scroll to end and follow new content. This
        // is the write the "opens at the latest message" behavior depends on, so
        // it claims bottom-pin attribution (not a jump).
        stickToBottomRef.current = true;
        setShowScrollButton(false);
        stampProgrammaticScroll(true, "pin-bottom");
        const node = scrollRef.current;
        if (node) {
          node.scrollTo(0, node.scrollHeight);
          pinnedSnapshotRef.current = { top: node.scrollTop, height: node.scrollHeight };
        }
      }
    }
  }, [sessionId]);

  // Auto-scroll on new content when the user has not escaped the bottom.
  // Layout effect keeps the DOM and scroll position synchronized before paint,
  // eliminating the per-line jumps caused by async scrollTo calls.
  //
  // Suspended while a transcript selection is held (D2) WITHOUT clearing
  // stickToBottomRef, so the selected row is not scrolled out of its overscan
  // band. `isSelecting` is in the dep array so the `→ false` edge re-fires the
  // pin even when no content arrived after collapse (else the user is stranded
  // at a stale position). On that edge lastScrollHeightRef is resynced so the
  // next onChange does not read a stale height and fire a spurious pin.
  const wasSelectingRef = useRef(false);
  // `isSelectingRef` is read for its CURRENT value at commit time and must NOT
  // become a dependency — that is the render-time mirror D6 deleted, and it
  // re-opens the first-frame hole. The listed deps are deliberate TRIGGERS (new
  // content, and the `isSelecting` → false edge that resumes follow).
  // biome-ignore lint/correctness/useExhaustiveDependencies: refs are read at commit time, never dependencies
  useLayoutEffect(() => {
    const el = scrollRef.current;
    // Glide eligibility (D6): live growth in the SAME session, non-bulk, motion
    // active, not replaying / loading / splicing, not mid ascent/descent.
    const sameSession = prevPinSessionRef.current === sessionId;
    prevPinSessionRef.current = sessionId;
    const bulk = state.messages.length - prevPinMessageCountRef.current > BULK_ARRIVAL_LIMIT;
    prevPinMessageCountRef.current = state.messages.length;
    const glideOk =
      effectiveMotionRef.current &&
      sameSession &&
      !bulk &&
      !replayInFlight &&
      !loadingHistory &&
      !spliceSuppressRef.current &&
      !ascendingRef.current &&
      !descendingRef.current;
    // Read BOTH clocks (D6). The `isSelecting` STATE crosses a queueMicrotask
    // AND a render, so on the first frame of a drag it is still false while the
    // synchronous ref already knows — and a chunk landing in that window would
    // otherwise execute `el.scrollTop = el.scrollHeight` and yank the selection
    // away. The state is still required for the dep array: it is what re-runs
    // this effect on the → false edge so follow resumes with no new content.
    if (isSelecting || isSelectingRef.current) {
      wasSelectingRef.current = true;
      glideRef.current?.cancel(); // a selection start ends the glide
      return;
    }
    const resumedFromSelection = wasSelectingRef.current;
    wasSelectingRef.current = false;
    if (resumedFromSelection && el) lastScrollHeightRef.current = el.scrollHeight;
    if (stickToBottomRef.current && el) {
      pinBottom("live", { glide: glideOk });
      lastScrollHeightRef.current = el.scrollHeight;
    }
  }, [state.messages.length, state.streamingText, state.pendingPrompt, state.streamingThinking, pendingSteering, isSelecting, revealedTail.length, revealedThinking.length]);

  // Eligibility is per COMMIT: clear it once this commit's layout effects have run.
  useLayoutEffect(() => {
    liveGlideEligibleRef.current = false;
  });

  // Motion turning inactive (pref off, reduced motion, document hidden) cancels an
  // in-flight glide with ONE instant pin, so the view lands where the instant
  // writer would have put it. See change: add-fluid-chat-motion (D6).
  // biome-ignore lint/correctness/useExhaustiveDependencies: refs read at commit time
  useLayoutEffect(() => {
    if (effectiveMotion) return;
    const glide = glideRef.current;
    if (!glide?.isActive()) return;
    glide.cancel();
    const el = scrollRef.current;
    if (el && stickToBottomRef.current && !isSelectingRef.current) pinBottom("live");
  }, [effectiveMotion]);
  useEffect(() => () => glideRef.current?.cancel(), []);

  // Anchor the viewport to the selection's drag-origin row while a selection is
  // held (change: anchor-chat-selection-against-row-growth, D1/D3/D5).
  //
  // NO dependency array on purpose (D3): every mutation that can shift a row
  // routes through a React commit (measureElement → resizeItem →
  // measurementsCache setState → render; tool_execution_end → reducer → render;
  // insert/reorder → render), so "after every commit" covers the whole trigger
  // table without enumerating it. A layout effect runs after DOM mutation and
  // BEFORE paint, the only window where a correction is invisible; useEffect
  // would show the jump and then undo it.
  //
  // Runs DOWNSTREAM of TanStack's own above-viewport `resizeItem` correction, so
  // a resize it already handled presents as ~0 residual and writes nothing (D1)
  // — the double-move that `fix-chat-scroll-to-top-estimate-drift` decision (2)
  // forbids is avoided by ordering, not by re-implementing its predicate.
  //
  // Reads exactly one rect and performs at most one scrollTop write per commit,
  // and only while selecting; with no selection it early-returns before touching
  // the DOM, so the idle render cost is unchanged.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const anchorEl = selectionAnchorRef.current;
    // A detached anchor (a rangeExtractor bug; the drag-origin row is an endpoint
    // row, retained even past the retained-row ceiling) must STOP compensation, never correct against a stale rect.
    if (!el || !isSelectingRef.current || !anchorEl?.isConnected) {
      anchorPrevTopRef.current = null;
      return;
    }

    const nextTop = anchorEl.getBoundingClientRect().top;
    const nextScrollTop = el.scrollTop;
    const prevTop = anchorPrevTopRef.current;
    const prevScrollTop = anchorPrevScrollTopRef.current;

    /**
     * A backfill splice above a held selection displaces the anchor row, which
     * this compensator would read as drift and "correct" — writing scrollTop on
     * the one commit that must not move. Re-baseline instead of correcting.
     *
     * `head-tail` ONLY (D7a). In `tail-only` the spliced rows land ABOVE the
     * selection and genuinely displace it, which is exactly the displacement
     * this compensator exists to cancel; suppressing it there would let the
     * selected content slide by the full spliced height. The gate is on the
     * ANNOUNCED window shape, never on a sentinel, so the two modes cannot
     * collapse into one branch.
     * See change: fix-lazy-history-backfill-ux (D6), add-tail-only-replay-window (D7a).
     */
    if (spliceSuppressRef.current && !headFreeGapRef.current) {
      anchorPrevTopRef.current = nextTop;
      anchorPrevScrollTopRef.current = nextScrollTop;
      return;
    }

    // First commit of this drag: establish the baseline, correct nothing.
    if (prevTop === null) {
      anchorPrevTopRef.current = nextTop;
      anchorPrevScrollTopRef.current = nextScrollTop;
      return;
    }

    const correction = computeAnchorCorrection({ prevTop, nextTop, prevScrollTop, nextScrollTop });
    if (correction === 0) {
      anchorPrevTopRef.current = nextTop;
      anchorPrevScrollTopRef.current = nextScrollTop;
      return;
    }

    // The selection-anchor compensator writes `scrollTop`, so it stamps like
    // every other writer. See change: add-tail-only-replay-window (D7).
    stampProgrammaticScroll();
    el.scrollTop = nextScrollTop + correction;
    // Re-baseline immediately after the write, inside the same effect, so the
    // next commit does not observe our own correction as new drift (the feedback
    // loop in the design's Risks section).
    //
    // Derived, NOT re-measured: a second `getBoundingClientRect()` here would be
    // a second forced reflow per commit. The anchor's new viewport top is
    // `nextTop - applied` by construction, and reading back `scrollTop` (rather
    // than trusting `correction`) keeps that exact when the browser CLAMPS the
    // write to [0, scrollHeight - clientHeight].
    const applied = el.scrollTop - nextScrollTop;
    anchorPrevTopRef.current = nextTop - applied;
    anchorPrevScrollTopRef.current = el.scrollTop;
  });

  useImperativeHandle(ref, () => ({
    scrollToTurn(turnIndex: number) {
      // Works for OFF-SCREEN (unmounted) turns, and lands on the prompt bubble
      // rather than the row, which can start with the previous turn's change
      // summary. See change: add-chat-prompt-rail (D3).
      const row = displayRowsRef.current[turnToFirstRowIndex.get(turnIndex) ?? -1];
      if (row) jumpToRowRef.current(promptRowKey(row as ChatMessage));
    },
    scrollToTool(toolCallId: string) {
      const rowIndex = toolCallToRowIndex.get(toolCallId);
      if (rowIndex == null) return;
      // Same jump semantics as `scrollToTurn`: leave the sticky bottom so the
      // stream does not pull the user off the command they asked to see.
      releaseJump();
      cancelAnimationFrame(anchorRafRef.current);
      anchorKeyRef.current = null;
      descendingRef.current = false;
      ascendingRef.current = false;
      stickToBottomRef.current = false;
      setShowScrollButton(true);
      stampProgrammaticScroll();
      virtualizer.scrollToIndex(rowIndex, { align: "center" });
    },
  }), [turnToFirstRowIndex, toolCallToRowIndex, virtualizer, stampProgrammaticScroll, releaseJump]);

  // ── Live-arrival detection (change: add-fluid-chat-motion, D2) ──────────────
  // The decision is a READ in render; the commit is recorded in a layout effect
  // after the commit lands (whether or not a row is mounted), so StrictMode
  // double-render is stable and an off-screen arrival never animates later.
  const arrivalTrackerRef = useRef<ArrivalTracker | null>(null);
  if (arrivalTrackerRef.current === null) arrivalTrackerRef.current = new ArrivalTracker();
  const arrivalTracker = arrivalTrackerRef.current;
  // Unfiltered tool rows (display filters never make an id "new"). Built only
  // while motion is active, so the motion-off cost is exactly today's.
  const arrivalToolRows = useMemo<readonly ArrivalToolRow[]>(
    () =>
      effectiveMotion
        ? state.messages
            .filter((m) => m.role === "toolResult")
            .map((m) => ({ id: m.toolCallId ?? m.id, running: m.toolStatus === "running" }))
        : EMPTY_ARRIVAL_ROWS,
    [effectiveMotion, state.messages],
  );
  // Held steers, normalised (legacy strings → no id). Keyed by id so two
  // steers with the same text stay distinct. See change: bridge-owned-cancellable-steer.
  const pendingSteers = useMemo(() => normalizeSteering(pendingSteering), [pendingSteering]);
  const pendingSteerKeys = useMemo(() => pendingSteers.map((steer) => steer.key), [pendingSteers]);
  const arrivalInput: ArrivalInput = {
    sessionId,
    toolRows: arrivalToolRows,
    hasPendingPrompt: !!state.pendingPrompt,
    hasTail: !!streamingTailText,
    hasThinking: !!(state.streamingThinking && prefs.reasoning),
    steering: pendingSteerKeys.length > 0 ? pendingSteerKeys : EMPTY_STEERING_KEYS,
    motionActive: effectiveMotion,
    replayAware: replayInFlight !== undefined,
    following: stickToBottomRef.current,
    selecting: isSelectingRef.current,
    replayInFlight: !!replayInFlight,
    loadingHistory: !!loadingHistory,
  };
  const arrival = effectiveMotion ? arrivalTracker.decide(arrivalInput) : NO_ARRIVALS;
  const motionValueRef = useRef<ChatMotionValue & { decision: typeof arrival }>({ enteringToolIds: arrival.enteringToolIds, cueAllowed: arrival.cueAllowed, decision: arrival });
  if (!sameDecision(motionValueRef.current.decision, arrival)) {
    motionValueRef.current = { enteringToolIds: arrival.enteringToolIds, cueAllowed: arrival.cueAllowed, decision: arrival };
  }
  const arrivalInputRef = useRef(arrivalInput);
  arrivalInputRef.current = arrivalInput;
  // Recorded after EVERY commit: cheap when nothing changed (identity checks),
  // and the only way an off-screen arrival is guaranteed to be seen.
  useLayoutEffect(() => {
    arrivalTracker.commit(arrivalInputRef.current);
  });

  return (
    // Key by sessionId so switching sessions (ChatView is reused, not remounted)
    // resets the hoisted preview — a preview open in session A never leaks into B.
    <FilePreviewProvider key={sessionId}>
    {/* The link provider wraps the transcript only: `FilePreviewHost` below (and every overlay) stays outside it. */}
    <TranscriptLinkScope enabled={transcriptLinks} sessionId={toolContext.sessionId ?? sessionId} toolCompletions={toolCompletions}>
    <div
      ref={wrapperRef}
      style={{
        flex: `${CHAT_TRANSCRIPT_WEIGHT} ${CHAT_TRANSCRIPT_WEIGHT} ${CHAT_TRANSCRIPT_FLOOR}px`,
        minHeight: `${CHAT_TRANSCRIPT_BOUND}px`,
      }}
      className="relative overflow-hidden flex flex-col"
    >
    {/* Keyed "selection too large / several transcripts" copy-decline toast. Local
        to ChatView so embedders (plugin chat primitive) get it without App's host. */}
    <Toast messages={copyToasts} onDismiss={dismissCopyToast} />
    {/* overflowAnchor:"none" is load-bearing: TanStack's built-in above-viewport
        correction (resizeItem) drives scroll compensation itself, so browser
        scroll-anchoring must stay OFF (it would double-move). Do NOT add
        `scroll-behavior: smooth` here or on an ancestor — smooth would animate
        each synchronous measurement correction and race the next, reintroducing
        the scroll-to-top drift. See change: fix-chat-scroll-to-top-estimate-drift. */}
    <div ref={scrollRef} onScroll={handleScroll} onWheel={cancelDescent} onTouchMove={cancelDescent} onPointerDown={onScrollerPointerDown} style={{ overflowAnchor: "none" }} data-testid="chat-scroll-container" data-tour="I-transcript" data-selection-retain-cap={selectionCapRef.current} data-selection-copy-cap={copyCapRef.current} data-chat-motion-busy={motionBusy ? "" : undefined} className={`chat-cv h-full overflow-y-auto ${isMobile ? "p-2" : showRail ? "p-4 pl-11" : "p-4"}`}>
      {/* Windowed historical rows (TanStack Virtual): only viewport + overscan
          are mounted. The spacer reserves getTotalSize(); each row is absolutely
          positioned + re-measured on mount. chat-cv-skip keeps Step A's
          content-visibility off the spacer (windowing supersedes it). Bottom-pin
          + scroll-lock stay on the DOM scroll machine (CR-1). See change:
          virtualize-chat-transcript-tanstack. */}
      <ChatMotionContext.Provider value={motionValueRef.current}>
      <div className="chat-cv-skip" style={{ position: "relative", width: "100%", height: totalSize }}>
        {virtualItems.map((vi) => {
          const item: BurstItem = displayRows[vi.index];
          return (
            <div
              key={vi.key}
              data-index={vi.index}
              /* Stable per-ROW handle: `getItemKey` returns the row's message
                 id, so this survives a splice that shifts every `data-index`.
                 The D7a anchor re-locates its row through this after the
                 coarse correction remounts it — `data-index` cannot serve,
                 because the same index denotes a DIFFERENT row post-splice.
                 See change: add-tail-only-replay-window (D7a). */
              data-row-key={vi.key}
              ref={copyOnlyRef.current.has(vi.index) ? undefined : virtualizer.measureElement}
              style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${vi.start}px)` }}
            >
              {((): React.ReactNode => {
        // Temporal burst group of heterogeneous tool calls (carries collapse
        // state → key by first-member id, NOT positional idx, so event-trim
        // head churn cannot bleed one burst's state into another (finding 3).
        if ((item as ToolBurstGroupData).type === "burst") {
          const burst = item as ToolBurstGroupData;
          return (
            <ToolBurstGroup
              key={burst.id}
              burst={burst}
              toolContext={toolContext}
              onAbort={onAbort}
              onForceKill={onForceKill}
              held={burst.id === heldGroupId}
              runId={state.runId}
              openMemory={toolOpenMemoryFor(sessionId)}
            />
          );
        }
        // Bare semantic ×N group (sub-threshold burst that still folded a poll).
        if ((item as ToolCallGroup).type === "group") {
          const group = item as ToolCallGroup;
          return <CollapsedToolGroup key={group.messages[0]?.id ?? group.toolName} group={group} toolContext={toolContext} />;
        }

        const msg = item as import("../../lib/chat/event-reducer.js").ChatMessage;

        // (The retired `/view` inline PreviewCard row is gone — `/view` now
        // opens the editor pane. See change: open-view-command-in-editor-pane.)

        if (msg.role === "turnSeparator") {
          if (!prefs.turnMetadata) return null;
          return <div key={msg.id} className="mx-4 my-2 border-t border-[var(--border-subtle)]" />;
        }

        if (msg.role === "historyGap") {
          if (!historyGap) return null;
          return (
            <HistoryGapDivider
              key={msg.id}
              gap={historyGap}
              onLoadEarlier={handleLoadEarlier}
            />
          );
        }

        if (msg.role === "user") {
          // Per-turn change block for the turn that ENDS at this user message
          // (change: add-change-summary-table). Renders above the bubble that
          // starts the next turn; the in-progress turn renders at the tail.
          const changeBlock = anchoredSummaries.get(msg.id) ? (
            <ChangeSummaryBlock summary={anchoredSummaries.get(msg.id)!} onOpenFile={openDiffFile} />
          ) : null;
          // Skill invocations render as a distinct collapsible card so chat
          // doesn't show walls of expanded skill body. Plain user messages
          // continue to render as the existing blue bubble.
          // See change: render-skill-invocations-collapsibly.
          if (msg.skill) {
            return (
              <React.Fragment key={msg.id}>
              {changeBlock}
              <div data-prompt-bubble="" className="mt-4 mb-4 flex flex-col items-end" {...(msg.turnIndex != null ? { "data-turn": msg.turnIndex } : {})}>
                {msg.streamingBehavior && <StreamingBehaviorBadge behavior={msg.streamingBehavior} />}
                <div className={bubbleMax}>
                  {msg.images && msg.images.length > 0 && (
                    <div className="mb-2">
                      <ImageAttachments images={msg.images} sessionId={sessionId} onImageLoad={(e) => requestRowMeasure(e.currentTarget)} />
                    </div>
                  )}
                  <SkillInvocationCard
                    skill={msg.skill}
                    rawContent={msg.content}
                    timestamp={msg.timestamp}
                    entryId={msg.entryId}
                    onFork={onForkFromMessage}
                  />
                </div>
              </div>
              </React.Fragment>
            );
          }
          return (
            <React.Fragment key={msg.id}>
            {changeBlock}
            <div data-prompt-bubble="" className="mt-4 mb-4 flex flex-col items-end" {...(msg.turnIndex != null ? { "data-turn": msg.turnIndex } : {})}>
              {msg.streamingBehavior && <StreamingBehaviorBadge behavior={msg.streamingBehavior} />}
              <div className={`bg-blue-500/10 border border-blue-500/20 border-l-2 border-l-blue-400 rounded-xl shadow-md px-4 py-2 ${bubbleMax}`}>
                {msg.images && msg.images.length > 0 && (
                  <ImageAttachments images={msg.images} sessionId={sessionId} onImageLoad={(e) => requestRowMeasure(e.currentTarget)} />
                )}
                {msg.content && (
                  <MessageBubble
                    content={msg.content}
                    className=""
                    timestamp={msg.timestamp}
                    entryId={msg.entryId}
                    onFork={onForkFromMessage}
                  />
                )}
              </div>
            </div>
            </React.Fragment>
          );
        }

        if (msg.role === "thinking") {
          if (!prefs.reasoning) return null;
          return (
            <ThinkingBlock
              key={msg.id}
              content={msg.content}
              startedAt={msg.startedAt}
              duration={msg.duration}
              streamedLive={msg.streamedLive}
              autoCollapseMs={prefs.reasoningAutoCollapseMs}
              keepOpenUntilTurnEnds={prefs.keepReasoningOpenUntilTurnEnds}
              turnActive={state.status === "streaming"}
              inlineFlow={prefs.reasoningInlineFlow}
            />
          );
        }

        if (msg.role === "toolResult") {
          if (!showDebugTools && isDebugTool(msg.toolName ?? "")) return null;
          // Gate by tool-kind preference. `ask_user` is non-hidable
          // (toolCallPrefKey returns null → always render).
          const kindKey = toolCallPrefKey(msg.toolName ?? "", getClaimDisplayCategory(msg.toolName ?? "", slotRegistry));
          if (kindKey !== null && !isToolCallKindVisible(prefs.toolCalls, kindKey, slotRegistry)) return null;
          if (hiddenToolResultIds.has(msg.id)) return null;
          if (retriedErrorIds.has(msg.id) || surfaceSuppressedIds.has(msg.id)) {
            return (
              <RetriedErrorBadge
                key={msg.id}
                toolName={msg.toolName ?? "unknown"}
                toolCallId={msg.toolCallId ?? msg.id}
                args={msg.args}
                result={msg.result}
                context={toolContext}
                startedAt={msg.startedAt}
                duration={msg.duration}
                toolDetails={msg.toolDetails}
              />
            );
          }
          const step = (
            <ToolCallStep
              key={msg.id}
              toolName={msg.toolName ?? "unknown"}
              toolCallId={msg.toolCallId ?? msg.id}
              nested={msg.nested}
              nestedComplete={msg.nestedComplete}
              args={msg.args}
              status={msg.toolStatus ?? "running"}
              result={msg.result}
              images={msg.images}
              context={toolContext}
              startedAt={msg.startedAt}
              duration={msg.duration}
              toolDetails={msg.toolDetails}
              showResultBody={prefs.toolResults || msg.toolName === "ask_user"}
              onAbort={msg.toolStatus === "running" ? onAbort : undefined}
              onForceKill={msg.toolStatus === "running" ? onForceKill : undefined}
            />
          );
          if (!isStandaloneTool(msg)) return step;
          return (
            <CliSignInRow
              key={msg.id}
              sessionId={sessionId}
              toolCallId={msg.toolCallId ?? msg.id}
              running={(msg.toolStatus ?? "running") === "running"}
              args={msg.args}
              result={msg.result}
              send={toolContext.send}
              onSendMessage={msg.timestamp >= lastUserMessageAt ? onSendMessage : undefined}
            >
              {step}
            </CliSignInRow>
          );
        }

        if (msg.role === "bashOutput") {
          const args = msg.args as any;
          // Missing shell binary: render the actionable inline error with a
          // deep-link into Settings → Tools instead of the output card.
          // See change: register-bash-and-tool-install-help.
          if (args?.missingTool?.kind === "missing-tool") {
            return (
              <MissingToolInlineError key={msg.id} toolName={args.missingTool.toolName} />
            );
          }
          return (
            <BashOutputCard
              key={msg.id}
              command={args?.command ?? ""}
              output={msg.content}
              exitCode={args?.exitCode ?? 0}
              excludeFromContext={args?.excludeFromContext ?? false}
              source={args?.source}
              timestamp={msg.timestamp}
            />
          );
        }

        if (msg.role === "inlineTerminal") {
          const args = msg.args as any;
          return (
            // Card-local boundaries: the Suspense fallback reserves the card's
            // height so the transcript stays scrollable and does not jump while
            // xterm loads. The ErrorBoundary contains a REJECTED chunk import —
            // otherwise it escalates to the app-level boundary and takes the
            // whole transcript with it. See change:
            // add-lazy-terminal-diff-bootstrap.
            <ErrorBoundary
              fallback={
                <div role="alert" className="rounded border border-[var(--border-primary)] bg-[var(--bg-code)] p-3 text-xs text-[var(--text-tertiary)]" style={{ height: 320 }}>
                  {i18nT("status.terminalLoadFailed", undefined, "Terminal failed to load.")}
                </div>
              }
            >
              <Suspense
                key={msg.id}
                fallback={<div role="status" aria-label={i18nT("status.loadingTerminal", undefined, "Loading terminal")} className="rounded border border-[var(--border-primary)] bg-[var(--bg-code)]" style={{ height: 320 }} />}
              >
                <InlineTerminalCard
                  terminalId={args?.terminalId ?? ""}
                  closed={args?.closed ?? false}
                  transcript={msg.content}
                  onClose={(tid) => onCloseInlineTerminal?.(tid)}
                />
              </Suspense>
            </ErrorBoundary>
          );
        }

        if (msg.role === "commandFeedback") {
          const args = msg.args as any;
          return (
            <CommandFeedbackCard
              key={msg.id}
              command={args?.command ?? ""}
              status={args?.status ?? "started"}
              message={msg.content || undefined}
            />
          );
        }

        if (msg.role === "interactiveUi") {
          const args = msg.args as any;
          // Suppress widget-bar-placed prompts from chat. A widget-bar slot
          // owns the render (a plugin's widget-bar prompt component). The
          // shell uses the placement primitive only — no plugin-specific
          // component-type literals. See change: fix-flows-plugin-polish (B2).
          const cmp = (args?.params as Record<string, unknown> | undefined)?._promptBusComponent as
            | { type?: string }
            | undefined;
          if (cmp?.type && isWidgetBarPrompt(cmp.type)) {
            return null;
          }
          // Second gate site, mirroring the `rawEvent` precedent below: the
          // filter above already drops sub-floor notifies, so this is the
          // defensive half of the D3 pair — it must never disagree with it.
          // See change: gate-notify-rows-by-level.
          if (
            !isNotifyRowVisible(
              {
                content: msg.content,
                method: args?.method,
                level: (args?.params as Record<string, unknown> | undefined)?.level,
              },
              prefs.notifyMinLevel,
            )
          ) {
            return null;
          }
          const request: InteractiveUiRequest = {
            requestId: args.requestId,
            method: args.method,
            params: args.params,
            status: args.status,
            result: args.result,
          };
          return (
            <InteractiveUiCard
              key={msg.id}
              request={request}
              sessionId={sessionId}
              onRespondToUi={onRespondToUi}
            />
          );
        }

        if (msg.role === "custom") {
          // `CustomEntryRow` owns the group gate, the plugin-claim lookup, the
          // per-claim ErrorBoundary, and the collapsed-first expand/fetch — the
          // identical container the burst and ×N absorption sites use, so
          // absorption changes position, never content.
          // See change: add-custom-entry-renderer-slot (D3/D6/D8/D9).
          return <CustomEntryRow key={msg.id} msg={msg} sessionId={toolContext.sessionId} />;
        }

        if (msg.role === "rawEvent") {
          if (msg.ownedGroup) {
            // Mirrors the visibility gate above (second gate site).
            if (!availability.isUnavailable(msg.ownedGroup.ownerId)) return null;
            return (
              <OwnedEventGroupCard
                key={msg.id}
                eventType={msg.toolName ?? "unknown"}
                pluginName={ownerDisplayName(msg.ownedGroup.ownerId)}
                count={msg.ownedGroup.count}
                payloads={msg.ownedGroup.payloads}
              />
            );
          }
          if (!showDebugTools) return null;
          return (
            <RawEventCard
              key={msg.id}
              eventType={msg.toolName ?? "unknown"}
              content={msg.content}
              timestamp={msg.timestamp}
            />
          );
        }

        // assistant
        const bMax = hasMermaid(msg.content) ? bubbleWide : bubbleMax;
        return (
          <div key={msg.id} className="mt-4 mb-4 flex justify-start">
            <MessageBubble
              content={msg.content}
              className={`bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] rounded-xl shadow-md px-4 py-2 ${bMax}`}
              timestamp={msg.timestamp}
              entryId={msg.entryId}
              onFork={onForkFromMessage}
              context={toolContext}
            />
          </div>
        );
              })()}
            </div>
          );
        })}
      </div>
      </ChatMotionContext.Provider>

      {/* Streaming thinking. `chat-cv-skip` opts the live tail out of the
          content-visibility optimization so it is never skipped. See change:
          reduce-chat-render-cpu-umbrella (Phase 2, task 4.2). */}
      {state.streamingThinking && prefs.reasoning && (
        <ChatEnter ref={thinkingContainerRef} entering={arrival.thinking} className="chat-cv-skip">
          <ThinkingBlock
            content={revealedThinking}
            onExpandedChange={setThinkingExpanded}
            isStreaming
            defaultExpanded
            startedAt={state.thinkingStartedAt}
            onUserCollapse={onCollapseStreamingThinking}
            inlineFlow={prefs.reasoningInlineFlow}
          />
        </ChatEnter>
      )}

      {/* Streaming text — carries the same liveness cue as a running group
          (edge-pulse glow + shimmer sweep) while the turn is alive. Settles
          static the instant streaming ends. See change: enhance-tool-call-grouping.
          `streamingTailText` is the frozen snapshot while a tail selection is
          held (buffering chunks + surviving the message_end unmount), else the
          live streamingText. See change: preserve-streaming-tail-selection. */}
      {streamingTailText && (
        <ChatEnter ref={tailContainerRef} entering={arrival.tail} className="flex justify-start chat-cv-skip">
          <div ref={streamFxRef} className={`chat-stream-live bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] rounded-xl shadow-md px-4 py-2 ${hasMermaid(streamingTailText) ? bubbleWide : bubbleMax}`}>
            {tailBlocks ? (
              <div className="markdown-split">
                {tailBlocks.map((block, i) => (
                  // Index keys are stable: blocks only append, and a completed block's text never changes.
                  // biome-ignore lint/suspicious/noArrayIndexKey: append-only parser blocks
                  <MarkdownContent key={i} content={block} context={streamingToolContext} />
                ))}
              </div>
            ) : (
              <MarkdownContent content={streamingTailText} context={streamingToolContext} />
            )}
            {trailingEdgeOn && <TrailingEdge text={revealedTail} revealing={revealedTail.length < state.streamingText.length} />}
            {state.streamingText && (
              <span className="inline-block w-1.5 h-4 bg-[var(--bg-surface)] animate-pulse ml-0.5" />
            )}
          </div>
        </ChatEnter>
      )}

      {/* Retry banner + Error banner replaced by the unified SessionBanner
          mounted in App.tsx, sticky above the command input. Race overlap
          between yellow + red is impossible by construction — the selector
          picks exactly one variant. See change:
          unify-status-banner-and-terminal-limit-stop. */}

      {/* In-progress turn change summary (change: add-change-summary-table):
          the final turn has no following user message to anchor above, so its
          block renders at the stream tail. */}
      {tailSummary && (
        <div className="mx-4">
          <ChangeSummaryBlock summary={tailSummary} onOpenFile={openDiffFile} />
        </div>
      )}

      {/* Inline-chat steering: steers the bridge still holds render here as
          user-style bubbles at the bottom of the chat list, cancellable until
          the bridge hands them to pi (completed turn_end, or the settle
          drain). At hand-off the bubble disappears and pi renders the real
          user message. See change: honest-mid-turn-queue-surface,
          bridge-owned-cancellable-steer. */}
      {pendingSteers.map((steer, idx) => (
        <ChatEnter key={`pending-steer-${steer.key}`} entering={arrival.steering[idx] ?? false} data-testid="pending-steer-card" className="mt-4 mb-4 flex justify-end chat-cv-skip">
          <PendingSteerCard steer={steer} maxWidthClass={bubbleMax} onCancel={onCancelSteer} />
        </ChatEnter>
      ))}
      {pendingSteers.length >= 2 && onClearSteers && <PendingSteerClearAll onClear={onClearSteers} />}

      {/* Grouped multi-ask panel: concurrently-pending free-floating asks
          render here as one cohesive stack, each answering its own requestId.
          Hidden inline (isRowVisible) while pending; reappears inline as an
          answered/history card once resolved. See change:
          surface-concurrent-ask-user-prompts. */}
      <MultiAskPanel requests={pendingFreeFloating} sessionId={sessionId} onRespondToUi={onRespondToUi} />

      {/* Optimistic pending-prompt card (idle-scoped). Re-wired write site in
          useSessionActions.handleSend / handleSendPromptToSession. Two progress
          states keyed off `pendingPrompt.status`, sharing identical bubble
          geometry with a server-sourced user card so confirmation causes zero
          layout shift. No queue-text suppression: idle-scoping guarantees the
          card can never co-exist with a mid-turn queue chip.
          See change: optimistic-prompt-progress. */}
      {state.pendingPrompt && (
        <ChatEnter entering={arrival.pendingPrompt} data-testid="pending-prompt-card" data-status={state.pendingPrompt.status} className="mt-4 mb-4 flex justify-end">
          <div className={`bg-blue-500/10 border border-blue-500/20 border-l-2 border-l-blue-400 rounded-xl shadow-md px-4 py-2 ${bubbleMax} ${state.pendingPrompt.status === "sending" ? "opacity-60 prompt-sending-fx prompt-edge-pulse" : ""}`}>
            {state.pendingPrompt.images && state.pendingPrompt.images.length > 0 && (
              <ImageAttachments images={state.pendingPrompt.images} sessionId={sessionId} />
            )}
            <div className="flex items-start gap-2">
              <div className="flex-1">
                {state.pendingPrompt.text && <MarkdownContent content={state.pendingPrompt.text} />}
              </div>
              <div className="flex items-center gap-1.5 shrink-0 mt-0.5">
                {state.pendingPrompt.status === "sending" ? (
                  <>
                    <Icon path={mdiLoading} size={0.7} className="animate-spin text-blue-400" />
                    <span className="text-[10px] text-blue-400/70 font-medium">sending</span>
                  </>
                ) : state.pendingPrompt.status === "failed" ? (
                  /* Failed arm: the prompt text is preserved so the user can
                     retry; never the emerald success tick.
                     See change: fix-optimistic-prompt-stuck-sending. */
                  <>
                    <Icon path={mdiAlertCircleOutline} size={0.7} className="text-[var(--severity-error-fg)]" />
                    <span className="text-[10px] text-[var(--severity-error-fg)]/80 font-medium" data-testid="pending-prompt-failed">not sent</span>
                  </>
                ) : (
                  <>
                    <Icon path={mdiCheck} size={0.7} className="text-emerald-400 prompt-tick-in" />
                    <span className="text-[10px] text-emerald-400/80 font-medium" data-testid="pending-prompt-sent">sent</span>
                  </>
                )}
              </div>
            </div>
            {state.pendingPrompt.status === "failed" && state.pendingPrompt.failureCause && (
              /* Cause + marked exit on a divider row under the preserved text.
                 Error conveyed by icon + text + border, never colour alone
                 (WCAG 1.4.1). See change: stop-discarding-known-session-state. */
              <div className="flex items-center gap-2 mt-1.5 pt-1.5 border-t border-[var(--severity-error-border)] text-[11.5px] text-[var(--severity-error-fg)]">
                <span aria-hidden className="shrink-0 leading-none">⚠</span>
                <span className="flex-1">
                  {state.pendingPrompt.failureCause === "connection"
                    ? i18nT(
                        "session.promptNotSentConnection",
                        undefined,
                        "Dashboard is offline — your prompt never left this browser.",
                      )
                    : i18nT(
                        "session.promptNotSentNoSessionFile",
                        undefined,
                        "This session has no saved transcript, so it can't be resumed.",
                      )}
                </span>
                {state.pendingPrompt.failureCause === "connection"
                  ? onRetryPendingPrompt && (
                      <button
                        type="button"
                        onClick={onRetryPendingPrompt}
                        className="shrink-0 rounded-md border border-[var(--severity-error-border)] px-2.5 py-1 text-[11px] font-semibold text-[var(--severity-error-fg)] hover:bg-[var(--severity-error-bg)] min-h-[36px] pointer-coarse:min-h-[44px]"
                      >
                        {i18nT("session.promptRetry", undefined, "Retry")}
                      </button>
                    )
                  : onForkPendingPrompt && (
                      <button
                        type="button"
                        onClick={onForkPendingPrompt}
                        className="shrink-0 rounded-md border border-[var(--severity-error-border)] px-2.5 py-1 text-[11px] font-semibold text-[var(--severity-error-fg)] hover:bg-[var(--severity-error-bg)] min-h-[36px] pointer-coarse:min-h-[44px]"
                      >
                        {i18nT("session.promptForkInstead", undefined, "Fork instead")}
                      </button>
                    )}
              </div>
            )}
          </div>
        </ChatEnter>
      )}

      {/*
        A retained REMOTE transcript that stopped mid-transfer. Rendered
        REGARDLESS of whether the transcript is empty — a partial transfer that
        delivered some messages is the more dangerous case, because it looks
        complete. See change: serve-retained-remote-transcripts (task 2.2).
      */}
      {retainedTranscript === "incomplete" && (
        <div
          role="status"
          data-testid="retained-transcript-incomplete"
          className="mx-4 my-2 rounded-md border border-warning/40 bg-warning/20 px-3 py-2 text-xs text-warning"
        >
          {i18nT(
            "session.retainedTranscriptIncomplete",
            undefined,
            "Only part of this remote session's history reached this dashboard. Earlier messages may be missing.",
          )}
        </div>
      )}

      {/*
        3-way empty state (see change: show-chat-history-loading-indicator):
        loading spinner while history is in flight, "No messages yet" for a
        genuinely-empty session, else nothing (bubbles render above).
      */}
      {state.messages.length === 0 && !state.streamingText && !state.pendingPrompt && !(pendingSteering && pendingSteering.length > 0) && (
        // waiting / failed first (see change: show-session-history-load-state);
        // otherwise the existing skeleton / placeholder logic, unchanged.
        historyPhase === "waiting" ? (
          <div className="flex items-center justify-center h-full" role="status" data-testid="chat-history-waiting">
            <EmptyState
              icon={<Icon path={mdiLanDisconnect} size={1.2} />}
              title={i18nT("status.historyWaiting", undefined, "Waiting for connection")}
              body={i18nT("status.historyWaitingBody", undefined, "History will load when the dashboard reconnects.")}
            />
          </div>
        ) : historyPhase === "failed" ? (
          <div className="flex items-center justify-center h-full" role="alert" data-testid="chat-history-failed">
            <EmptyState
              icon={<Icon path={mdiAlertCircleOutline} size={1.2} />}
              title={i18nT("status.historyFailed", undefined, "Couldn't load history")}
              body={i18nT("status.historyFailedBody", undefined, "The session's history didn't arrive. Try loading it again.")}
              action={onRetryHistory ? { label: i18nT("common.retry", undefined, "Retry"), onClick: onRetryHistory, testId: "chat-history-retry" } : undefined}
            />
          </div>
        ) : loadingHistory ? (
          <>
            {historyPhase === "loading" && historyStartedAt !== undefined ? (
              <SlowLoadNotice key={historyStartedAt} startedAt={historyStartedAt} onRetry={onRetryHistory} />
            ) : null}
            <div
              className="flex flex-col gap-3 px-4 py-3"
              aria-busy="true"
              role="status"
              aria-label={i18nT("status.loadingConversation", undefined, "Loading conversation…")}
              data-testid="chat-history-skeleton"
            >
              <Skeleton variant="bubble" count={3} />
            </div>
          </>
        ) : (
          <div className="flex items-center justify-center h-full">
            <EmptyState
              title={i18nT("session.noMessagesYet", undefined, "No messages yet")}
              body={i18nT(
                "session.noMessagesYetBody",
                undefined,
                "Send a prompt below to start the conversation.",
              )}
            />
          </div>
        )
      )}
    </div>
    {/*
      Auto-load announcement. Lives HERE, outside the virtualized list, because
      a live region only announces if it is in the DOM when its text changes —
      and the gap divider is a virtualized row that the virtualizer unmounts
      once a splice pushes it out of the overscan band.

      POLITE, never assertive: content inserted above the reading position is
      not urgent and must not interrupt reading. The splice never moves focus.
      Scoped to AUTOMATIC loads (see `autoLoadedCount`), so a user who pressed
      the affordance, or any head-tail user, observes nothing new.
      See change: add-tail-only-replay-window (test-plan F16, F21).
    */}
    <div aria-live="polite" className="sr-only" data-testid="history-gap-live-region">
      {autoLoadedCount != null && autoLoadedCount > 0
        ? i18nT(
            "chat.historyGap.announced",
            { count: autoLoadedCount.toLocaleString() },
            `${autoLoadedCount.toLocaleString()} earlier messages loaded`,
          )
        : ""}
    </div>
    {/*
      Replay-in-flight indicator: a decorative tail scrim + a centred label.
      Both OVERLAY the list (absolutely positioned siblings, like the scroll
      buttons) rather than inserting a row or trailing padding, so they cannot
      perturb scroll anchoring. Indeterminate by design — no count, total, or
      percentage. Mutually exclusive with the loading skeleton, which only
      renders while the message list is empty.

      Both are rendered under the SAME condition so a scrim can never be left
      dimming the transcript after its label has gone. The label sits at 64px
      (`bottom-16`); the scroll-to-bottom button is `bottom-4` + `p-2` around a
      0.8 icon, so it spans roughly 16..51px — ~13px of clearance, separated by
      LAYOUT, not paint order. Both are centred (`left-1/2 -translate-x-1/2`),
      so the clearance is purely vertical and therefore identical at every
      viewport width rather than lucky at one. Do NOT reposition the
      scroll controls below: their resting position must not depend on replay
      state. See change: fix-replay-pill-a11y-and-collision.
    */}
    {showReplayPill && state.messages.length > 0 && (
      <>
        <div
          data-testid="replay-in-flight-scrim"
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-0 h-28 bg-gradient-to-t from-[var(--bg-primary)] to-transparent"
        />
        <div
          data-testid="replay-in-flight-pill"
          role="status"
          aria-busy="true"
          className="absolute bottom-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-strong)] px-3 py-1 shadow-lg"
        >
          <Icon path={mdiLoading} size={0.6} className="animate-spin text-[var(--text-primary)]" />
          <span className="text-[11px] text-[var(--text-primary)]">
            {i18nT("status.loadingHistoryInFlight", undefined, "Loading earlier messages…")}
          </span>
        </div>
      </>
    )}
    {showPromptDesyncAffordance && (
      <button
        type="button"
        data-testid="prompt-desync-resync"
        onClick={() => {
          if (sessionId) onPromptResync(sessionId);
        }}
        className="absolute bottom-16 left-1/2 -translate-x-1/2 z-overlay flex items-center gap-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-strong)] px-3 py-1 shadow-lg hover:bg-[var(--bg-tertiary)] transition-colors"
      >
        {/* Pending-prompt desync affordance (design D10): the agent is blocked
            on an answer this view does not render. Activation fires the SAME
            single resync callback the refresh uses — no duplicate send path.
            Never coexists with the replay pill: the selector requires no
            replay in flight, so it safely claims the pill's `bottom-16` slot
            (the scroll-to-bottom button stays at `bottom-4`, layout-separated).
            See change: fix-pending-prompt-lost-on-replay. */}
        <Icon path={mdiCommentQuestionOutline} size={0.7} className="text-[var(--text-primary)]" />
        <span className="text-[11px] text-[var(--text-primary)]">
          {i18nT("status.promptDesyncResync", undefined, "Waiting for your answer — resync")}
        </span>
      </button>
    )}
    {showRail && railModel && (
      // The rail is optional: failing to load or render it must not take the transcript down.
      <ErrorBoundary fallback={<></>} fallbackForChunkErrors>
        <Suspense fallback={null}>
          <LazyPromptRail ref={railRef} model={railModel} scrollerRef={scrollRef} getView={getRailView} getRows={getRailRows} onJump={onRailJump} onUserScroll={cancelDescent} />
        </Suspense>
      </ErrorBoundary>
    )}
    {showScrollTopButton && (
      <button
        data-testid="scroll-to-top"
        onClick={scrollToTop}
        className="absolute top-4 left-1/2 -translate-x-1/2 z-10 bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] rounded-full p-2 shadow-lg hover:bg-[var(--bg-surface)] transition-colors"
        title={i18nT("common.scrollToTop", undefined, "Scroll to top")}
      >
        <Icon path={mdiChevronUp} size={0.8} className="text-[var(--text-secondary)]" />
      </button>
    )}
    {showScrollButton && (
      <button
        data-testid="scroll-to-bottom"
        onClick={scrollToBottom}
        className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] rounded-full p-2 shadow-lg hover:bg-[var(--bg-surface)] transition-colors"
        title={i18nT("common.scrollToBottom", undefined, "Scroll to bottom")}
      >
        <Icon path={mdiChevronDown} size={0.8} className="text-[var(--text-secondary)]" />
      </button>
    )}
    </div>
    </TranscriptLinkScope>
    <FilePreviewHost />
    </FilePreviewProvider>
  );
});

// Memoized so keystrokes into the command input (which re-render App) do not
// re-render the full transcript. Prerequisite for honest Phase 3 batching
// measurement — un-memoized renders otherwise mask the gains.
// See change: reduce-chat-render-cpu-umbrella (Phase 4).
// Props are stabilized at the call site (App.tsx): the 4 previously-unstable
// props (onForkFromMessage, onCloseInlineTerminal, onCollapseStreamingThinking,
// pendingSteering) are now referentially stable via useCallback / EMPTY const.
export const ChatView = React.memo(ChatViewInner);
