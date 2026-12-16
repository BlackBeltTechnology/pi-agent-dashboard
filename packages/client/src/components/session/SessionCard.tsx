import { ActionListMenuContext } from "@blackbelt-technology/pi-dashboard-client-utils/ActionListMenuContext";
import { Confirm } from "@blackbelt-technology/pi-dashboard-client-utils/Confirm";
import { DialogPortal } from "@blackbelt-technology/pi-dashboard-client-utils/DialogPortal";
import {
  HOST_PRESSURE_DEGRADED_MS,
  HOST_PRESSURE_UNRESPONSIVE_MS,
} from "@blackbelt-technology/pi-dashboard-shared/host-pressure.js";
import { mdiAlertOutline, mdiArchiveOutline, mdiArrowRightCircleOutline, mdiClose, mdiCommentQuestion, mdiConsoleLine, mdiFlash, mdiLoading, mdiPaperclip, mdiPlay, mdiRefresh, mdiRemoteDesktop, mdiSourceBranch } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getApiBase } from "../../lib/api/api-context.js";
import { isComposerWorking } from "../../lib/chat/composer-liveness.js";
import { openExternalUrl, SafeLink } from "../../lib/nav/safe-navigation.js";
import { useTrackedNavigate } from "../../lib/nav/useTrackedNavigate.js";
import {
  deriveDotColorWithFlags,
  deriveIconStatusColor,
  deriveStatusShape,
  getCardPulseClass,
  getCardStripeFxClass,
  type StatusShape,
  sourceBadgeColors as sourceBadgeColorsExt,
  sourceIcons,
  sourceLabels,
  statusColors as statusColorsExt,
  statusShapeIcon,
} from "../../lib/session/session-status-visuals.js";

// Re-export the relocated card-state helpers so existing test imports that
// reference them from SessionCard resolve unchanged.
// See change: port-session-card-state-visuals-to-openspec-board.
export { getCardPulseClass, getCardStripeFxClass } from "../../lib/session/session-status-visuals.js";

// Re-export for any downstream consumers that historically imported these
// from SessionCard. See change: add-session-status-to-folder-proposal-rows.
export const statusColors = statusColorsExt;
export const sourceBadgeColors = sourceBadgeColorsExt;

import {
  type DeclaredCardSection,
  PluginCardSectionSlot,
  SessionCardActionBarSlot,
  SessionCardBadgeSlot,
  SessionCardMemorySlot,
  useDeclaredCardSections,
  useHasWidgetBarPrompt,
  useSlotHasClaimsForSession,
  useSlotHasVisibleClaimsForSession,
  useSlotPluginIds,
  WorktreeCardSectionSlot,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { folderKeyForSession, pluginSectionId } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import type { SlotId } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-types.js";
import { parseModelId } from "@blackbelt-technology/pi-dashboard-shared/model-id.js";
import type { ClosedReason, CommandInfo, DashboardSession, GitStatus, ImageContent, OpenSpecChange, OpenSpecData, OpenSpecGroup, OpenSpecReadiness, OpenSpecReadinessReason } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { deriveChangeState } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { useDisplayPrefs } from "../../hooks/useDisplayPrefs.js";
import { useFxVisibility } from "../../hooks/useFxVisibility.js";
import type { InflightBashTool } from "../../hooks/useInflightBashTools.js";
import { useMobile } from "../../hooks/useMobile.js";
import { refreshGitStatus, setCachedGitStatus, useGitStatus } from "../../lib/git/git-status-cache.js";
import { isMergePrimary } from "../../lib/git/merge-primary.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { useOpenSpecConfig } from "../../lib/openspec/openspec-config-api.js";
import { useAttachmentResolution } from "../../lib/openspec/useAttachmentResolution.js";
import type { HistoryLoadPhase } from "../../lib/replay/history-load-phase.js";
import { selectBadgeTimestamp } from "../../lib/session/session-card-time.js";
import { getSessionDisplayName } from "../../lib/session/session-display-name.js";
import { inferPlatform, pathKey } from "../../lib/session/session-grouping.js";
import type { SessionDialogKind, SessionMenuActions, SessionMenuCtx } from "../../lib/session/session-menu-items.js";
import { hasMovedAway, isRemoteOrigin, metaChipsVisible } from "../../lib/session/session-origin-view.js";
import { useAnyCardSectionVisible, useCardSectionVisible, useCardToast, usePluginNames, usePluginSectionFilter } from "../../lib/state/CardSectionsContext.js";
import { sessionScopeKey, useSessionMenuScope } from "../../lib/state/SessionMenuScopeContext.js";
import { formatRelativeTime, formatTokens } from "../../lib/util/format.js";
// flows-plugin components (FlowActivityBadge, SessionFlowActions) are
// rendered exclusively via plugin slot consumers (SessionCardBadgeSlot /
// SessionCardActionBarSlot) per change pluginize-flows-via-registry.
import { CollapseSummary } from "../chat/collapse-summary.js";
import { CwdGonePill } from "../folder/CwdGonePill.js";
import { AttachmentTrace, isLiveActive } from "../openspec/AttachmentTrace.js";
import { OpenSpecActivityBadge } from "../openspec/OpenSpecActivityBadge.js";
import { SessionOpenSpecActions } from "../openspec/SessionOpenSpecActions.js";
import { InlineRenameInput } from "../primitives/InlineRenameInput.js";
import { TagStrip } from "../tags/TagStrip.js";
import { type ProcessEntry, ProcessList } from "../terminal/ProcessList.js";
import { useCommitDialog } from "../worktree/CommitDialog.js";
import { GitDirtyPill } from "../worktree/GitDirtyPill.js";
import { PrSegment, probeGhAvailable } from "../worktree/WorktreeActionsMenu.js";
import { ContextUsageBar } from "./ContextUsageBar.js";
import { DriverChip } from "./DriverChip.js";
import { LazySessionCardDialogs } from "./lazy-session-menu.js";
import { PiBelowFloorWarning } from "./PiBelowFloorWarning.js";
import { SessionActionsMenu } from "./SessionActionsMenu.js";
import { formatElapsed, SessionActivityBar, truncateCommand } from "./SessionActivityBar.js";
import type { ContextUsageInfo } from "./SessionList.js";
import { SESSION_TEXT_COLUMN_CLASS, SessionStatusChip, TITLE_ROW_GAP_CLASS } from "./SessionStatusChip.js";
import { SessionSubcard } from "./SessionSubcard.js";
import { useSessionCardDragHandle } from "./SortableSessionCard.js";

/**
 * The card's single activity slot. Precedence:
 * `resuming → ended → ask_user → retry → currentTool → streaming → failed → idle`.
 * `failed` (idle/active + `hasError`) replaces only the final `Idle` label:
 * `lastError` persists across a continuation, so a live tool/thinking label is
 * the more current fact. See change: fix-ui-status-indicators (D2).
 *
 * `retryAttempt` outranks `currentTool` and `streaming` because during a
 * backoff no tool is executing — printing "Thinking…" while pi sits in a retry
 * wait is the lie this branch removes. `ask_user` still wins: blocked-on-you is
 * the more urgent signal. The label takes `--severity-warning-fg`, NOT raw
 * `--status-working` (1.68:1 on the light card surface).
 * See change: unify-retry-visibility (design D3/D4).
 */
export function activityContent(
  session: DashboardSession,
  retryAttempt: number | undefined,
  // Suppress chat-routed indicators when a widget-bar slot owns the prompt.
  // Plugin-agnostic via the `placement` primitive. See change:
  // fix-flows-plugin-polish (B1).
  hasWidgetBarPrompt: boolean,
  hasError = false,
): React.ReactNode {
  if (session.resuming) {
    // Status colour on the SHAPE, never the word (D2b): `--status-working` is
    // 1.84:1 as text in light. See change: align-ui-with-theme-tokens.
    return (
      <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]" data-testid="activity-resuming">
        <StatusDot status="working" />
        {i18nT("common.resuming", undefined, "Resuming…")}
      </span>
    );
  }

  // Ended sessions have no activity, so this slot used to be blank (it
  // `return`ed null). It now carries WHY the session ended; a MOVED session
  // keeps the MovedBadge instead (one fact, one pill).
  // See change: stop-discarding-known-session-state.
  if (session.status === "ended") {
    return hasMovedAway(session) || !session.closedReason ? null : <EndedReasonPill session={session} />;
  }

  if (session.awaitingFileAccess === true || (session.currentTool === "ask_user" && !hasWidgetBarPrompt)) {
    // Blocked-on-you: distinct "Needs you" label + needs-you color + icon.
    // See change: improve-dashboard-attention-routing.
    return <span className="text-[var(--text-secondary)] truncate inline-flex items-center gap-0.5"><StatusGlyph status="needs-you" path={mdiCommentQuestion} /> {i18nT("common.needsYou", undefined, "Needs you")}</span>;
  }

  if (retryAttempt !== undefined) {
    return <span className="text-[var(--severity-warning-fg)] truncate inline-flex items-center gap-0.5"><Icon path={mdiRefresh} size={0.5} /> {i18nT("session.retryAttempt", { attempt: retryAttempt }, "Retry {attempt}")}</span>;
  }

  if (session.currentTool) {
    return <span className="text-[var(--text-secondary)] truncate inline-flex items-center gap-0.5"><StatusGlyph status="working" path={mdiFlash} /> {session.currentTool}</span>;
  }

  if (session.status === "streaming") {
    return (
      <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
        <StatusDot status="working" />
        {i18nT("session.thinking", undefined, "Thinking…")}
      </span>
    );
  }

  if ((session.status === "idle" || session.status === "active") && hasError) {
    return (
      <span className="text-[var(--text-secondary)] truncate inline-flex items-center gap-0.5" data-testid="activity-failed">
        <StatusGlyph status="error" path={statusShapeIcon.error as string} /> {i18nT("common.failed", undefined, "Failed")}
      </span>
    );
  }

  if (session.status === "idle" || session.status === "active") {
    // Turn-finished passive state: distinct "Idle" label, never "Waiting for
    // input". See change: improve-dashboard-attention-routing.
    return <span className="text-[var(--text-secondary)]">{i18nT("status.idle", undefined, "Idle")}</span>;
  }

  return null;
}

/**
 * Presentational wrapper over `activityContent`: the card reads
 * `useHasWidgetBarPrompt` once and passes it down, so the status-row gate and
 * the indicator share one decision. See change: compact-session-card-header (D8).
 */
export function ActivityIndicator({ session, retryAttempt, hasWidgetBarPrompt, hasError = false }: { session: DashboardSession; retryAttempt?: number; hasWidgetBarPrompt: boolean; hasError?: boolean }) {
  return <>{activityContent(session, retryAttempt, hasWidgetBarPrompt, hasError)}</>;
}

/**
 * Status colour carriers for the activity slot: the `--status-*` token paints
 * a decorative (aria-hidden) dot or glyph, and the adjacent word stays
 * `--text-secondary`. See change: align-ui-with-theme-tokens (D2b).
 */
function StatusDot({ status }: { status: "working" | "needs-you" }) {
  return (
    <span
      aria-hidden="true"
      data-status-dot={status}
      className={`inline-block w-1.5 h-1.5 rounded-full flex-shrink-0 ${status === "working" ? "bg-[var(--status-working)]" : "bg-[var(--status-needs-you)]"}`}
    />
  );
}

function StatusGlyph({ status, path }: { status: "working" | "needs-you" | "error"; path: string }) {
  const tone = status === "working" ? "text-[var(--status-working)]" : status === "error" ? "text-[var(--status-error)]" : "text-[var(--status-needs-you)]";
  return (
    <span
      aria-hidden="true"
      data-status-dot={status}
      className={`inline-flex flex-shrink-0 ${tone}`}
    >
      <Icon path={path} size={0.5} />
    </span>
  );
}

/**
 * Small shape marker overlaid on the status icon. Encodes session state by
 * shape (filled / half / ring / ✕) so state survives grayscale + reduced
 * motion. `ended` renders nothing. The `data-status-shape` attribute is the
 * test hook. See change: improve-dashboard-attention-routing.
 */
export function StatusShapeBadge({ shape, colorClass }: { shape: StatusShape; colorClass: string }) {
  const path = statusShapeIcon[shape];
  if (!path) return null;
  return (
    <span
      data-status-shape={shape}
      aria-hidden="true"
      className={`absolute -bottom-1 -right-1 inline-flex rounded-full bg-[var(--bg-tertiary)] leading-none ${colorClass}`}
    >
      <Icon path={path} size={0.34} />
    </span>
  );
}

// ── Host pressure ───────────────────────────────────────────────────────────
// The VERDICT is the server's (`host-pressure-tracker.ts`), pushed on a state
// transition as `session.hostPressure`. The card only renders it and counts the
// elapsed silence from the server-stamped `since`.
//
// It deliberately does NOT derive the verdict from `processMetrics.updatedAt`:
// that field arrives once, in the connect `sessions_snapshot`, and is never
// refreshed — deriving silence from it read EVERY live session as unresponsive
// about a minute after page load.
// See changes: stop-discarding-known-session-state, fix-false-unresponsive-badge.

// Thresholds come from `packages/shared`: the escalation below happens BETWEEN
// server transitions, so it must use the very numbers the server fires on.
// Re-exported so existing `SessionCard` import sites keep working.
export { HOST_PRESSURE_DEGRADED_MS, HOST_PRESSURE_UNRESPONSIVE_MS };

/** Card-level re-render cadence; the sidebar has no ticker of its own. */
const HOST_PRESSURE_TICK_MS = 5_000;

type HostPressureState = "unknown" | "healthy" | "degraded" | "unresponsive";

export interface HostPressureDerivation {
  state: HostPressureState;
  silenceMs?: number;
  eventLoopMaxMs?: number;
}

/**
 * Read the server's pressure verdict off the session row.
 *
 * `hostPressure` absent → `unknown` ("we have not heard" is a different fact
 * from "all is well"); explicit `null` → recovered/healthy; an object → the
 * server saw silence, and `since` (its receipt time of the last frame) anchors
 * the locally-ticking duration.
 *
 * The state is re-derived from elapsed silence so the pill escalates
 * degraded → unresponsive between transitions, but it never falls BELOW the
 * server's verdict — a browser clock behind the server's must not erase a
 * badge the server put there. `eventLoopMaxMs` stays retroactive corroboration
 * only: a blocked loop cannot report itself.
 * See change: fix-false-unresponsive-badge.
 */
export function deriveHostPressure(session: DashboardSession, now: number): HostPressureDerivation {
  const pressure = session.hostPressure;
  const eventLoopMaxMs = session.processMetrics?.eventLoopMaxMs;
  if (pressure === undefined) return { state: "unknown" };
  if (pressure === null) return { state: "healthy", silenceMs: 0, eventLoopMaxMs };
  const silenceMs = Math.max(0, now - pressure.since);
  if (silenceMs >= HOST_PRESSURE_UNRESPONSIVE_MS) {
    return { state: "unresponsive", silenceMs, eventLoopMaxMs };
  }
  if (silenceMs > HOST_PRESSURE_DEGRADED_MS) {
    return { state: "degraded", silenceMs, eventLoopMaxMs };
  }
  return { state: pressure.state, silenceMs, eventLoopMaxMs };
}

/**
 * Past-tense corroboration. A frozen loop cannot report itself, so a non-zero
 * `eventLoopMaxMs` can only ever describe a stall the session already
 * recovered from — never the one in progress. See design D4.
 */
export function formatEventLoopCorroboration(eventLoopMaxMs: number): string {
  const duration = formatElapsed(eventLoopMaxMs);
  return i18nT(
    "session.eventLoopStalledEarlier",
    { duration },
    `Event loop stalled ${duration} earlier — already recovered.`,
  );
}

function formatHostPressureTooltip(d: HostPressureDerivation): string {
  const duration = formatElapsed(d.silenceMs ?? 0);
  const parts = [
    i18nT("session.hostPressureSilence", { duration }, `No frames received from this session for ${duration}.`),
  ];
  if (d.eventLoopMaxMs != null && d.eventLoopMaxMs > 0) {
    parts.push(formatEventLoopCorroboration(d.eventLoopMaxMs));
  }
  return parts.join(" ");
}

/**
 * The degraded/unresponsive derivation the pill renders, or `null` when nothing
 * renders (ended session, healthy, unknown).
 */
export function hostPressureLevel(session: DashboardSession, now: number): HostPressureDerivation | null {
  // Metrics are latest-only and never retained for a dead session.
  if (session.status === "ended") return null;
  const d = deriveHostPressure(session, now);
  return d.state === "degraded" || d.state === "unresponsive" ? d : null;
}

/**
 * Per-session host-pressure pill (live sessions only). Renders NOTHING for a
 * healthy or unknown session — zero added pixels keeps the Von Restorff
 * isolation that makes a genuinely sick card stand out among dozens (Nielsen
 * #8). Every rendered state carries a glyph as well as a colour (WCAG 1.4.1).
 *
 * Presentational: the card owns ONE clock (a 5 s interval running only while
 * `session.hostPressure != null`) and injects `now`, so the status-row gate
 * (`hostPressureLevel`) and this pill agree at a threshold boundary.
 * See changes: stop-discarding-known-session-state, compact-session-card-header (D8).
 */
function HostPressureIndicator({ session, now }: { session: DashboardSession; now: number }) {
  const d = hostPressureLevel(session, now);
  if (!d) return null;

  const isError = d.state === "unresponsive";
  const silence = formatElapsed(d.silenceMs ?? 0);
  const label = i18nT(
    isError ? "session.hostUnresponsive" : "session.hostSlow",
    { duration: silence },
    isError ? `unresponsive · ${silence}` : `host slow · ${silence}`,
  );
  return (
    <span
      data-testid={`session-host-pressure-${session.id}`}
      data-host-pressure={d.state}
      title={formatHostPressureTooltip(d)}
      className={`flex-shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0 text-[11px] rounded-full border ${
        isError
          ? "bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)] border-[var(--severity-error-border)]"
          : "bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)] border-[var(--severity-warning-border)]"
      }`}
    >
      <span aria-hidden="true">◐</span>
      {label}
    </span>
  );
}

const ENDED_REASON_CLASS: Record<ClosedReason, string> = {
  manual: "bg-[var(--bg-tertiary)] text-[var(--text-secondary)] border-[var(--border-subtle)]",
  process_gone: "bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)] border-[var(--severity-error-border)]",
  spawn_failed: "bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)] border-[var(--severity-error-border)]",
  unknown: "bg-[var(--bg-tertiary)] text-[var(--text-secondary)] border-[var(--border-subtle)]",
};

const ENDED_REASON_GLYPH: Record<ClosedReason, string | undefined> = {
  manual: undefined,
  process_gone: "✕",
  spawn_failed: "✕",
  unknown: "?",
};

const ENDED_REASON_LABEL: Record<ClosedReason, { key: string; fallback: string }> = {
  manual: { key: "session.endedReasonManual", fallback: "closed" },
  process_gone: { key: "session.endedReasonProcessGone", fallback: "process gone" },
  spawn_failed: { key: "session.endedReasonSpawnFailed", fallback: "restart failed" },
  unknown: { key: "session.endedReasonUnknown", fallback: "ended — reason unknown" },
};

const ENDED_REASON_TITLE: Record<ClosedReason, { key: string; fallback: string }> = {
  manual: { key: "session.endedReasonManualTitle", fallback: "Closed by you" },
  process_gone: { key: "session.endedReasonProcessGoneTitle", fallback: "The pi process is gone — this session did not close cleanly" },
  spawn_failed: { key: "session.endedReasonSpawnFailedTitle", fallback: "pi could not be restarted" },
  unknown: { key: "session.endedReasonUnknownTitle", fallback: "Ended — the reason is unknown" },
};

/**
 * Why an ended session stopped. The subtitle row used to `return null` for
 * every ended session, so a kill, a spawn failure and a clean exit all read as
 * a bare `ended`. Mirrors the `moved` micro-pill — same class of fact ("why
 * this card is no longer live"). Renders nothing when the reason is absent, or
 * when the session MOVED (the MovedBadge already explains that case).
 * See change: stop-discarding-known-session-state.
 */
function EndedReasonPill({ session }: { session: DashboardSession }) {
  if (session.status !== "ended") return null;
  if (hasMovedAway(session)) return null;
  const reason = session.closedReason;
  if (!reason) return null;
  // Defensive: a persisted value outside the vocabulary must not crash the card
  // (`title.key` on `undefined`). The boundary normalizes too; this is the last
  // line of defence. Keyed on vocabulary MEMBERSHIP, not a nullish fallback —
  // `manual`'s glyph is legitimately absent (a silent close) and must stay so.
  // See change: stop-discarding-known-session-state.
  // `Object.hasOwn`, not `in`: `"constructor"` (and any other inherited
  // `Object.prototype` key) passes the `in` operator and resolves the map to
  // `Object`'s own member, crashing the `.key` read. A wire frame
  // (`session_updated.updates`) can carry any string at runtime.
  const safeReason: ClosedReason = Object.hasOwn(ENDED_REASON_LABEL, reason)
    ? reason
    : "unknown";
  const label = ENDED_REASON_LABEL[safeReason];
  const title = ENDED_REASON_TITLE[safeReason];
  const glyph = ENDED_REASON_GLYPH[safeReason];
  const klass = ENDED_REASON_CLASS[safeReason];
  return (
    <span
      data-testid={`session-ended-reason-${session.id}`}
      data-closed-reason={safeReason}
      className={`flex-shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0 text-[11px] rounded-full border ${klass}`}
      title={i18nT(title.key, undefined, title.fallback)}
    >
      {glyph ? <span aria-hidden="true">{glyph}</span> : null}
      {i18nT(label.key, undefined, label.fallback)}
    </span>
  );
}

/**
 * MOVED marker. A session that moved to another dashboard instance keeps
 * `status === "ended"` (the `SessionStatus` union gained no "moved" member),
 * so without this pill it reads as crashed/dead. Renders nothing for a session
 * that did not move. See change: add-pi-gateway-transport-identity.
 */
function MovedBadge({ session }: { session: DashboardSession }) {
  if (!hasMovedAway(session)) return null;
  const target = session.movedTo?.endpoint ?? session.movedTo?.instanceId ?? "";
  return (
    <span
      data-testid={`session-moved-badge-${session.id}`}
      className="flex-shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0 text-[11px] rounded-full bg-[var(--bg-tertiary)] text-[var(--text-secondary)] border border-[var(--border-subtle)]"
      title={i18nT("session.movedToTitle", { target }, `Moved to ${target}`)}
    >
      <Icon path={mdiArrowRightCircleOutline} size={0.4} />
      {i18nT("session.moved", undefined, "Moved")}
    </span>
  );
}

/**
 * Originating device for a REMOTE-origin session. `originDeviceId` absent means
 * LOCAL, so nothing renders for a local session.
 * See change: add-pi-gateway-transport-identity.
 */
function OriginDeviceChip({ session }: { session: DashboardSession }) {
  if (!isRemoteOrigin(session)) return null;
  const device = session.originDeviceId as string;
  return (
    <span
      data-testid={`session-origin-${session.id}`}
      className="flex-shrink-0 inline-flex items-center gap-0.5 max-w-[10rem] text-[11px] text-[var(--text-tertiary)]"
      title={i18nT("session.originDeviceTitle", { device }, `Runs on remote device ${device}`)}
    >
      <Icon path={mdiRemoteDesktop} size={0.4} />
      <span className="truncate">{device}</span>
    </span>
  );
}

export function TokenStats({ session }: { session: DashboardSession }) {
  const hasStats = (session.tokensIn ?? 0) > 0 || (session.tokensOut ?? 0) > 0;
  if (!hasStats) return null;

  return (
    <span className="text-[var(--text-tertiary)] whitespace-nowrap">
      {formatTokens(session.tokensIn ?? 0)}↓ {formatTokens(session.tokensOut ?? 0)}↑
      {(session.cacheRead ?? 0) > 0 && (
        <span className="ml-1">R{formatTokens(session.cacheRead ?? 0)}</span>
      )}
      {(session.cacheWrite ?? 0) > 0 && (
        <span className="ml-1">W{formatTokens(session.cacheWrite ?? 0)}</span>
      )}
      {session.cost != null && session.cost > 0 && (
        <span className="ml-1">${session.cost.toFixed(2)}</span>
      )}
    </span>
  );
}

/** Outline marker for a plugin's STATUS badge cell. See change: settings-fixes-r2 (D6). */
const badgeCardPart = (pluginId: string): string | undefined => pluginSectionId("badge", pluginId) ?? undefined;

/**
 * Header git row of the desktop card (row 3): worktree pill → branch → PR
 * status → dirty/drift pill. Only the branch shrinks; when even 6 characters of
 * it do not fit, the pills wrap to a second line instead of overflowing. Starts
 * at the session name's left edge (`SESSION_TEXT_COLUMN_CLASS`). The
 * missing-folder pill lives in the title row, not here.
 * See change: compact-session-card-header.
 */
export function GitInfo({ session }: { session: DashboardSession }) {
  const dirtyStatus = useGitStatus(session.cwd, session.gitStatus);
  const { open: openCommitDialog } = useCommitDialog();
  // On-demand fresh read on mount/focus so the pill is not up-to-30s stale.
  useEffect(() => { void refreshGitStatus(session.cwd); }, [session.cwd]);
  // Fold each broadcast into the shared per-cwd cache so the folder header and
  // a solo card at the same path converge on one value.
  useEffect(() => {
    if (session.gitStatus) setCachedGitStatus(session.cwd, session.gitStatus);
  }, [session.cwd, session.gitStatus]);
  if (!session.gitBranch) return null;

  return (
    <div
      data-testid="session-card-git-row"
      data-card-part="git"
      className={`${SESSION_TEXT_COLUMN_CLASS} text-[11px] mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[var(--text-tertiary)]`}
    >
      <WorktreePill session={session} />
      {session.gitBranchUrl ? (
        // Wrapper owns the slot sizing (no overflow rule → focus ring unclipped);
        // the content-wide link owns the ellipsis, so free row space is not
        // clickable. See change: narrow-branch-link-hit-area.
        <span className="flex grow basis-[6ch] min-w-0">
          <SafeLink href={session.gitBranchUrl} target="_blank" rel="noopener noreferrer" title={session.gitBranch} className="focus-ring text-[var(--link)] hover:underline min-w-0 truncate">
            <Icon path={mdiSourceBranch} size={0.5} className="inline-block align-text-bottom mr-0.5" />
            {session.gitBranch}
          </SafeLink>
        </span>
      ) : (
        <span title={session.gitBranch} className="grow basis-[6ch] min-w-0 truncate">
          <Icon path={mdiSourceBranch} size={0.5} className="inline-block align-text-bottom mr-0.5" />
          {session.gitBranch}
        </span>
      )}
      <PrSegment session={session} className="flex-shrink-0" />
      <GitDirtyPill className="flex-shrink-0" status={dirtyStatus} onClick={() => openCommitDialog(session.cwd, session.id)} />
    </div>
  );
}

/**
 * `worktree` pill that LEADS the header git row (`GitInfo`) when the session's
 * cwd is a git worktree. The branch that follows remains the primary identity;
 * the pill is supplementary. Never shrinks (`flex-shrink-0`).
 *
 * Hover/long-press shows `created from <base>` when the worktree's base
 * ref is known (set at spawn time by the dashboard's worktree dialog),
 * otherwise the generic `git worktree`.
 *
 * BARE LABEL ONLY — the pill deliberately does NOT print `gitWorktree.name`.
 * The name is `slugifyBranch(branch)` by construction, so the suffix repeated
 * the branch link sitting immediately to its left; and being an unshrinkable
 * `inline-flex` inside GitInfo's `flex items-center` row, a long name wrapped
 * to two lines INSIDE the rounded pill. The branch remains the worktree's
 * identity.
 *
 * See change: add-worktree-spawn-dialog.
 */
export function WorktreePill({ session }: { session: DashboardSession }) {
  const wt = session.gitWorktree;
  if (!wt) return null;
  const title = wt.base ? i18nT("worktree.createdFrom", { base: wt.base }, "created from {base}") : i18nT("worktree.gitWorktree", undefined, "git worktree");
  return (
    <span
      data-testid="worktree-pill"
      title={title}
      className="inline-flex flex-shrink-0 items-center px-1.5 py-px rounded-full text-[11px] font-semibold border border-[var(--tint-orange-border)] text-[var(--tint-orange-fg)] bg-[var(--tint-orange-bg)]"
    >
      <span>worktree</span>
    </span>
  );
}

// Simple cache to avoid redundant fetches across re-renders.
// Exported so the BranchSwitchDialog can invalidate on close.
export const branchCache = new Map<string, { branch: string | null; noGit: boolean }>();

interface GroupGitInfoProps {
  sessions: DashboardSession[];
  cwd: string;
  /**
   * Folder's own HEAD branch from the server folder-head poll/watcher
   * (`git_head_update`). Precedence: `undefined` = no folder-HEAD entry yet
   * (fall back to child-session branch / REST seed); a string = the folder's
   * branch (outranks any child-session branch, e.g. a leaked worktree
   * branch); `null` = folder confirmed non-git (render the "Init git" state).
   * See change: refresh-folder-header-branch.
   */
  folderBranch?: string | null;
  onBranchClick?: () => void;
  /**
   * Folder-head working-tree status (from the folder-head poll). Rendered as
   * ONE dirty/drift pill + Commit action for all same-cwd sessions, never
   * duplicated on the child cards. See change:
   * add-session-uncommitted-indicator-and-commit.
   */
  folderStatus?: GitStatus;
}

export function GroupGitInfo({ sessions, cwd, folderBranch, onBranchClick, folderStatus }: GroupGitInfoProps) {
  // Folder status: prefer the explicit folder-head value, else any same-cwd
  // session's broadcast (all share one tree → identical). One on-demand read
  // per cwd erases staleness; no per-session redundancy.
  const seededStatus = folderStatus ?? sessions.find((s) => s.gitStatus)?.gitStatus;
  const dirtyStatus = useGitStatus(cwd, seededStatus);
  const { open: openCommitDialog } = useCommitDialog();
  // The dirty pill + Commit live on the folder header ONLY for GROUPED
  // same-cwd sessions (2+). For a solo session the header still renders (its
  // branch), but the pill belongs to the card's own `GitInfo` — rendering it
  // here too would duplicate it. Worktree sessions have a distinct cwd → own
  // 1-session group → card pill. See change:
  // add-session-uncommitted-indicator-and-commit.
  const showFolderPill = sessions.length > 1;
  // Seed AI-draft from any session sharing this cwd.
  const anySessionId = sessions[0]?.id ?? "";
  useEffect(() => { void refreshGitStatus(cwd); }, [cwd]);
  useEffect(() => {
    if (seededStatus) setCachedGitStatus(cwd, seededStatus);
  }, [cwd, seededStatus]);
  // Only a session ROOTED AT this folder can report this folder's HEAD. A
  // worktree session folded into its parent's group via `gitWorktree.mainPath`
  // describes a different checkout, and `maybeRekeyOrder` puts it at position 0
  // — so a positional `find` leaks its branch into the parent folder header.
  // Eligibility is cwd identity under the shared `pathKey` canonicalization,
  // which keeps the PINNED worktree folder correct (there the session's cwd IS
  // the folder cwd). The whole git-identity tuple comes from this ONE session.
  // See change: fix-folder-header-worktree-branch-leak.
  const platform = inferPlatform([cwd, ...sessions.map((s) => s.cwd)]);
  const folderKey = pathKey(cwd, platform);
  const session = sessions.find((s) => s.gitBranch && pathKey(s.cwd, platform) === folderKey);
  const cached = branchCache.get(cwd);
  const [fetchedBranch, setFetchedBranch] = useState<string | null>(cached?.branch ?? null);
  const [noGitRepo, setNoGitRepo] = useState(cached?.noGit ?? false);

  // When no session has branch info, fetch it directly from the server
  useEffect(() => {
    if (session?.gitBranch) {
      setFetchedBranch(null);
      setNoGitRepo(false);
      return;
    }
    // Use cache if available
    if (branchCache.has(cwd)) return;

    let cancelled = false;
    fetch(`${getApiBase()}/api/git/branches?cwd=${encodeURIComponent(cwd)}`)
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        if (json.success) {
          branchCache.set(cwd, { branch: json.data.current, noGit: false });
          setFetchedBranch(json.data.current);
          setNoGitRepo(false);
        } else {
          branchCache.set(cwd, { branch: null, noGit: true });
          setNoGitRepo(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          branchCache.set(cwd, { branch: null, noGit: true });
          setNoGitRepo(true);
        }
      });
    return () => { cancelled = true; };
  }, [cwd, session?.gitBranch]);

  // Precedence: the folder's own HEAD (when reported) outranks any child
  // session's branch (which may be a worktree branch leaked into the parent
  // folder header). `folderBranch === undefined` means no `git_head_update`
  // has arrived yet — fall back to the child branch, then the REST seed.
  // See change: refresh-folder-header-branch.
  const folderHasEntry = folderBranch !== undefined;
  const branchName = folderHasEntry ? folderBranch : (session?.gitBranch ?? fetchedBranch);
  // A confirmed-null folder HEAD is the non-git signal, same as `noGitRepo`.
  const showInitGit = folderBranch === null ? true : noGitRepo;
  const branchUrl = session?.gitBranchUrl;
  const prNumber = session?.gitPrNumber;
  const prUrl = session?.gitPrUrl;

  // No branch info at all: show dimmed icon (with "Init git" if confirmed not a repo)
  if (!branchName) {
    return (
      <div className="text-[11px] flex items-center gap-1.5 text-[var(--text-secondary)]">
        <button
          onClick={(e) => { e.stopPropagation(); onBranchClick?.(); }}
          className="focus-ring flex items-center gap-1 hover:text-[var(--text-primary)] transition-colors"
          title={showInitGit ? i18nT("git.initializeRepo", undefined, "Initialize git repository") : i18nT("git.gitBranches", undefined, "Git branches")}
          data-testid="git-init-btn"
        >
          <Icon path={mdiSourceBranch} size={0.5} />
          {showInitGit && <span className="text-[12px]">{i18nT("git.initGit", undefined, "Init git")}</span>}
        </button>
      </div>
    );
  }

  return (
    <div className="text-[11px] flex items-center gap-1.5 text-[var(--text-tertiary)]">
      <button
        onClick={(e) => { e.stopPropagation(); onBranchClick?.(); }}
        className="focus-ring flex items-center gap-1 hover:text-[var(--link)] transition-colors"
        title={i18nT("git.switchBranch", undefined, "Switch branch")}
        data-testid="git-branch-btn"
      >
        <Icon path={mdiSourceBranch} size={0.5} />
      </button>
      {branchUrl ? (
        <SafeLink href={branchUrl} target="_blank" rel="noopener noreferrer" className="focus-ring text-[var(--link)] hover:underline truncate">
          {branchName}
        </SafeLink>
      ) : (
        <span className="truncate">{branchName}</span>
      )}
      {prNumber != null && (
        <>
          <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
          {prUrl ? (
            <SafeLink href={prUrl} target="_blank" rel="noopener noreferrer" className="focus-ring text-[var(--link)] hover:underline">
              #{prNumber}
            </SafeLink>
          ) : (
            <span>#{prNumber}</span>
          )}
        </>
      )}
      {showFolderPill && (
        <GitDirtyPill status={dirtyStatus} onClick={() => openCommitDialog(cwd, anySessionId)} />
      )}
      {showFolderPill && (dirtyStatus?.dirtyCount ?? 0) > 0 && (
        <button
          type="button"
          data-testid="group-commit-btn"
          onClick={(e) => { e.stopPropagation(); openCommitDialog(cwd, anySessionId); }}
          className="focus-ring text-[12px] text-[var(--link)] hover:underline"
          title={i18nT("common.commitChanges", undefined, "Commit changes")}
        >
          {i18nT("git.commit", undefined, "Commit")}
        </button>
      )}
    </div>
  );
}


export function SessionCard({
  session,
  selectedId,
  onSelect,
  now,
  showGitInfo,
  isHidden,
  allSessions,
  onArchive,
  contextUsage,
  openspecChanges,
  openspecInitialized,
  openspecPending,
  openspecHasDir,
  openspecGroups,
  openspecAssignments,
  openspecReadiness,
  onSeekToFolderOpenSpec,
  onOpenOpenSpecSettings,
  onSendPrompt,
  onAttachProposal,
  onDetachProposal,
  onReplaceProposal,
  onReadArtifact,
  onBulkArchive,
  onRename,
  onShutdown,
  onResume,
  onSpawnSibling,
  onSpawnWorktree,
  commands,
  processes,
  onKillProcess,
  onSetProcessDrawerCollapsed,
  inflightBashTools,
  historyPhase,
  historyStartedAt,
  onAbortTool,
  hasError,
  isRetrying,
  retryAttempt,
  hasNotice,
}: {
  session: DashboardSession;
  selectedId?: string;
  onSelect: (id: string) => void;
  now: number;
  showGitInfo: boolean;
  isHidden: boolean;
  /** Full session list — forwarded into WorktreeActionsMenu / CloseWorktreeDialog
   *  so the dialog can render active-session names. Optional; safe default `[]`.
   *  See change: add-worktree-lifecycle-actions. */
  allSessions?: DashboardSession[];
  /**
   * Archive this session (ended → immediate; idle-alive → the card asks for
   * confirmation first because archiving ends the pi process). Replaces the
   * removed manual hide. See change: archive-sessions-lazy-load.
   */
  onArchive: (id: string) => void;
  contextUsage?: ContextUsageInfo;
  openspecChanges?: OpenSpecChange[];
  /**
   * Whether `openspec list` returned authoritative data for this cwd.
   * Requires both `openspec/` AND `openspec/changes/` to exist AND CLI to
   * succeed. Does NOT capture the case "openspec project, no changes yet"
   * — see `openspecHasDir` for the broader applicability signal.
   */
  openspecInitialized?: boolean;
  /**
   * Whether the server is still polling OpenSpec for this cwd (cold-boot).
   * Subcard remains visible while pending so the user sees a placeholder
   * rather than a flash of hide-then-show.
   */
  openspecPending?: boolean;
  /**
   * Whether the session's cwd is an OpenSpec project at all (server-confirmed
   * `<cwd>/openspec/` directory exists). Strictly weaker than
   * `openspecInitialized` — `true` when the user has run `openspec init` even
   * before any proposals are authored. This is the primary visibility gate
   * for the OPENSPEC subcard: when `false` (and `openspec.enabled === false`
   * also broadcasts `false`), the subcard hides.
   *
   * `undefined` means the parent hasn't migrated yet; legacy fallback uses
   * `openspecInitialized || openspecPending` to preserve current visibility.
   *
   * See change: auto-hide-empty-session-subcards.
   */
  openspecHasDir?: boolean;
  openspecGroups?: OpenSpecGroup[];
  openspecAssignments?: Record<string, string>;
  /**
   * Server-derived readiness for this cwd (see `OpenSpecReadiness`). When
   * present it GOVERNS the OPENSPEC subcard: GLOBAL_OFF / OPTED_OUT / ABSENT
   * hide it, BROKEN / STALE render the INERT disabled panel, PENDING / READY
   * render the live controls. `undefined` (older server) degrades to the
   * previous `hasDir || initialized || pending` gate and NEVER renders the
   * disabled variant.
   *
   * See change: add-openspec-init-affordances (D6/D7).
   */
  openspecReadiness?: OpenSpecReadiness;
  /**
   * Remediation target for a disabled OPENSPEC subcard whose reason is fixed
   * on the folder card (BROKEN · missing-changes-dir / cli-failed, STALE ·
   * missing-skills): expand + scroll + focus the folder's OpenSpec section.
   * Fulfilled by SessionList. Absent (standalone render) → no control.
   * See change: add-openspec-init-affordances (D7 routing table).
   */
  onSeekToFolderOpenSpec?: (cwd: string) => void;
  /**
   * Remediation target for STALE · profile-stale: open Settings → the
   * OpenSpec Workflow Profile page. Absent → no control.
   * See change: add-openspec-init-affordances (D7 routing table).
   */
  onOpenOpenSpecSettings?: () => void;
  onSendPrompt?: (text: string, images?: ImageContent[]) => void;
  onAttachProposal?: (changeName: string) => void;
  onDetachProposal?: () => void;
  /** Accept/dismiss a suggested proposal replacement (committed changeName).
   *  See change: replace-proposal-dialog-with-race-handling. */
  onReplaceProposal?: (accept: boolean, changeName: string) => void;
  onReadArtifact?: (changeName: string, artifactId: string) => void;
  onBulkArchive?: () => void;
  onRename?: (name: string) => void;
  onShutdown?: (id: string) => void;
  onResume?: (mode: "continue" | "fork") => void;
  /**
   * Spawn a clean sibling session in the parent's cwd, inheriting the
   * parent's `attachedProposal` when set. Always-visible `+Session` button —
   * NOT gated on `status === "ended"` or `sessionFile` (unlike Fork/Resume).
   * See change: session-card-plus-session-button.
   */
  onSpawnSibling?: (session: DashboardSession) => void;
  /**
   * Open the worktree-spawn dialog scoped to this session's cwd. Always-
   * visible `+Worktree` button (gated upstream by `gitWorktreeEnabled`).
   * Reuses `WorktreeSpawnDialog` — create worktree (if needed) + bootstrap
   * + spawn session inside it, pre-attaching the session's proposal.
   * See change: session-card-plus-session-button.
   */
  onSpawnWorktree?: (session: DashboardSession) => void;
  commands?: CommandInfo[];
  processes?: ProcessEntry[];
  onKillProcess?: (pgid: number) => void;
  /**
   * Unresolved `bash` toolCalls for this session, surfaced by
   * `selectInflightBashTools` over the client-side event reducer.
   * Drives the SessionActivityBar inside the PROCESS subcard.
   * See change: redesign-process-list-activity-bar.
   */
  inflightBashTools?: InflightBashTool[];
  /**
   * Invoked when the activity bar's stop button is clicked. Receives the
   * toolCallId for forward-compat; Phase 1 maps every invocation to the
   * session-level abort because no per-toolCall abort message exists yet
   * (design.md Q2 path b). See change: redesign-process-list-activity-bar.
   */
  onAbortTool?: (toolCallId: string) => void;
  /**
   * Persist the per-session background-processes drawer collapse toggle.
   * See change: persist-process-drawer-collapse.
   */
  onSetProcessDrawerCollapsed?: (collapsed: boolean) => void;
  hasError?: boolean;
  /** True iff a synthesized provider retry is in flight (`retryState` set). */
  isRetrying?: boolean;
  /** Attempt number of the in-flight provider retry, rendered in the activity
   *  slot as `↻ Retry N`. Absent → the retry branch is not taken.
   *  See change: unify-retry-visibility. */
  retryAttempt?: number;
  /** True iff the model returned only reasoning, no answer (non-error notice). */
  hasNotice?: boolean;
  /**
   * History-load phase from App's `historyPhaseMap`; drives the status-chip
   * ring. Absent = idle (never loaded / loaded). `historyStartedAt` only while
   * loading. See change: show-session-history-load-state.
   */
  historyPhase?: HistoryLoadPhase;
  historyStartedAt?: number;
}) {
  // dnd-kit drag handle props (attributes + listeners) supplied by
  // SortableSessionCard via context. When non-null, the desktop card's left
  // gutter (status dot + source icon column) becomes the drag zone.
  const dragHandleProps = useSessionCardDragHandle();
  const isSelected = selectedId === session.id;
  const [isRenaming, setIsRenaming] = useState(false);
  const canRename = session.status !== "ended" && !!onRename;
  const isAlive = session.status !== "ended";
  // Archive affordance (archive-sessions-lazy-load): ended OR idle-alive
  // (not streaming, no tool in flight). NEVER on a running card.
  const canArchive =
    !!onArchive &&
    (session.status === "ended" ||
      (isAlive && session.status !== "streaming" && !session.currentTool));
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const isMobile = useMobile();
  const prefs = useDisplayPrefs(session.id);
  // Per-folder / global section visibility, ANDed into each section's existing
  // gate (empty sections still auto-hide). Worktree sessions resolve against
  // their group folder (`gitWorktree.mainPath`).
  // See change: configurable-session-card-sections (D5/D6).
  const showTags = useCardSectionVisible(session, "tags");
  const showSpawn = useCardSectionVisible(session, "spawn");
  const showOpenspec = useCardSectionVisible(session, "openspec");
  const showOpenspecBadge = useCardSectionVisible(session, "openspec-badge");
  const folderKey = folderKeyForSession(session);
  const badgePluginVisible = usePluginSectionFilter("badge", folderKey);
  const actionbarPluginVisible = usePluginSectionFilter("actionbar", folderKey);
  // The action-bar output lives in the actions menu, so the card draws it as the menu trigger: that is
  // the settings preview's outline target for every visible `actionbar-*` row (space-separated ids).
  // See change: settings-fixes-r2 (D6).
  const actionbarPart = useSlotPluginIds("session-card-action-bar")
    .filter(actionbarPluginVisible)
    .map((pid) => pluginSectionId("actionbar", pid))
    .filter((id): id is string => id !== null)
    .join(" ") || undefined;
  // The worktree-slot block is gated by the card sections loaded plugins declare for that slot (manifest
  // `cardSections`; no id is named in core). No declaration → ungated. The ids double as the preview outline marker.
  const worktreeSectionIds = useDeclaredCardSections()
    .filter((s) => s.slot === WORKTREE_CARD_SECTION_SLOT)
    .map((s) => s.id);
  const worktreePart = worktreeSectionIds.join(" ") || undefined;
  const showWorktreeSection = useAnyCardSectionVisible(session, worktreeSectionIds);
  const showGit = useCardSectionVisible(session, "git");
  const showStatus = useCardSectionVisible(session, "status");
  const showProcess = useCardSectionVisible(session, "process");
  const showMemory = useCardSectionVisible(session, "memory");
  const processList = processes ?? EMPTY_PROCESSES;
  // Suppress purple `card-input-stripes` when a widget-bar slot owns the
  // pending prompt. Plugin-agnostic. See change: fix-flows-plugin-polish (B1).
  // Also gates the chat-routed `ask_user` → needs-you color in dot/rail.
  // See change: improve-dashboard-attention-routing.
  const hasWidgetBarPrompt = useHasWidgetBarPrompt(session.id);
  // ONE host-pressure clock for the card: a 5 s re-render tick running only
  // while `session.hostPressure` is present (idle cards never re-render on a
  // timer). `hostNow` is read at render, so the status-row gate and the pill
  // agree. Declared above the `isMobile` early return (Rules of Hooks).
  // See change: compact-session-card-header (D8).
  const hostPressureTicking = session.hostPressure != null;
  const [, setHostTick] = useState(0);
  useEffect(() => {
    if (!hostPressureTicking) return;
    const id = window.setInterval(() => setHostTick((n) => n + 1), HOST_PRESSURE_TICK_MS);
    return () => window.clearInterval(id);
  }, [hostPressureTicking]);
  const hostNow = Date.now();
  const dotColor = deriveDotColorWithFlags(session, { hasError, isRetrying, hasWidgetBarPrompt, hasNotice });
  // One working-state definition on both surfaces (D9), and ONE
  // Merge-emphasis decision per card (D6): threaded to the OpenSpec actions
  // (outlines their primary) and to the worktree actions (fills Merge).
  // See change: redesign-composer-session-strip.
  const working = isComposerWorking(session.status, isRetrying === true);
  // Resolve against active + archived data. Lifecycle state (Merge emphasis)
  // only for a live-active attachment in this session's own cwd.
  // See change: resolve-archived-attached-proposal.
  const attachmentResolution = useAttachmentResolution(session, openspecChanges);
  const attachedChange = attachmentResolution?.kind === "active" && attachmentResolution.cwd === session.cwd
    ? attachmentResolution.change
    : undefined;
  const mergeIsPrimary = isMergePrimary({
    hasWorktree: !!session.gitWorktree,
    prState: session.gitPrState,
    prDraft: session.gitPrDraft,
    prChecks: session.gitPrChecks,
    prCheckedAt: session.gitPrCheckedAt,
    working,
    attached: !!session.attachedProposal,
    attachedChangeState: attachedChange ? deriveChangeState(attachedChange) : undefined,
  });
  // State marker class stays on the <li>; the matching color class drives the
  // compositor-only `.card-stripes-fx` overlay rendered behind card content.
  // See change: throttle-idle-ui-animations.
  const pulseClass = getCardPulseClass(session, hasWidgetBarPrompt);
  const stripeFxClass = getCardStripeFxClass(pulseClass);
  // Pause the card's compositor FX (neon glow/ring when selected, stripe sweep
  // when active) while the card is scrolled off-screen in the sidebar. Only
  // cards that actually carry an animation are observed. See change:
  // reduce-chat-render-cpu-umbrella (Phase 1, task 2.5).
  const cardFxRef = useFxVisibility<HTMLLIElement>();
  // The history ring's loading arc spins too; observe the card so
  // `.fx-offscreen` pauses it offscreen. See change: show-session-history-load-state.
  const hasAnimatedFx = isSelected || !!stripeFxClass || historyPhase === "loading";
  // OpenSpec workflow config gates which action buttons render in the
  // OPENSPEC subcard. See change: redesign-session-card-and-composer
  // (config-driven-workflow).
  const openspecConfig = useOpenSpecConfig(session.cwd);
  // Source-icon text color mirrors the dot's status color so the icon
  // doubles as a status indicator. See `deriveIconStatusColor` for ended /
  // arbitrary-bg-token defenses.
  // See change: add-session-status-to-folder-proposal-rows.
  const iconStatusColor = deriveIconStatusColor(dotColor, session.status);
  // Non-hue state channel: a shape marker (filled/half/ring/✕) so state is
  // distinguishable without color and under reduced motion.
  // See change: improve-dashboard-attention-routing.
  const statusShape = deriveStatusShape(session, { hasError, isRetrying, hasWidgetBarPrompt, hasNotice });
  // Status-tinted background color for the left-gutter mosaic rail. The
  // mosaic shape is carved by an SVG mask asset; the gutter element's
  // background-color supplies the colour. Selected cards use the brighter
  // -400 shade. See change: add-session-card-status-mosaic-rail.

  // ── Session actions menu (desktop) ─────────────────────────────────────────
  // One grouped menu holds every action of the card; four entry points open it
  // (header trigger, hover strip, right-click, Shift+F10). The state lives in
  // `SessionList`'s shared scope so a session menu and a folder menu are never
  // open together. See change: add-session-actions-flyout.
  const cardElRef = useRef<HTMLLIElement | null>(null);
  const setCardEl = useCallback(
    (el: HTMLLIElement | null) => {
      cardElRef.current = el;
      if (hasAnimatedFx) cardFxRef(el);
    },
    [cardFxRef, hasAnimatedFx],
  );
  const menuScope = useSessionMenuScope();
  const menuKey = sessionScopeKey(session.id);
  const menuOpen = !isMobile && menuScope.state.menuFor === menuKey;
  const setMenuOpen = useCallback(
    (open: boolean, req?: { source: "trigger" | "hover" | "contextmenu" | "keyboard"; point?: { x: number; y: number }; opener?: HTMLElement | null }) => {
      if (!open) {
        menuScope.setState({ menuFor: null });
        return;
      }
      menuScope.setState({
        menuFor: menuKey,
        source: req?.source ?? "trigger",
        point: req?.point,
        opener: req?.source === "hover" ? null : (req?.opener ?? (document.activeElement as HTMLElement | null)),
      });
    },
    [menuScope, menuKey],
  );
  const [dialog, setDialog] = useState<SessionDialogKind | null>(null);
  // A dialog that autofocuses an inner field (Explore's textarea) leaves the
  // focus trap's "previously focused" pointing at that field, so closing it drops
  // focus on <body>. Hand focus back to the card's trigger in that case.
  const prevDialogRef = useRef<SessionDialogKind | null>(null);
  useEffect(() => {
    if (prevDialogRef.current && !dialog) {
      const a = document.activeElement;
      if (!a || a === document.body) {
        cardElRef.current?.querySelector<HTMLElement>("[data-testid^='session-actions-trigger-']")?.focus();
      }
    }
    prevDialogRef.current = dialog;
  }, [dialog]);
  const navigate = useTrackedNavigate();
  const showToast = useCardToast();
  const { open: openCommitDialog } = useCommitDialog();
  const dirtyStatus = useGitStatus(session.cwd, session.gitStatus);
  const [ghAvailable, setGhAvailable] = useState<boolean | undefined>(undefined);
  const wantsGh = menuOpen && !!session.gitWorktree;
  useEffect(() => {
    if (!wantsGh || ghAvailable !== undefined) return;
    let cancelled = false;
    void probeGhAvailable().then((v) => { if (!cancelled) setGhAvailable(v); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [wantsGh, ghAvailable]);
  const toastOutcome = useCallback(
    (outcome: { level: "info" | "error" | "success"; text: string } | null) => {
      if (outcome) showToast?.(outcome.text, outcome.level);
    },
    [showToast],
  );
  const pluginNames = usePluginNames();
  // Detached per-card container for the `session-card-action-bar` slot output
  // (D7): the claims stay mounted for the card's lifetime through the portal
  // below; the menu attaches this element into its PLUGINS group while open.
  const pluginContainer = useMemo(() => (isMobile ? null : document.createElement("div")), [isMobile]);
  const wrapPlugin = useCallback(
    (pluginId: string, node: React.ReactNode) => (
      <div data-plugin-group="" role="group" aria-label={pluginNames?.[pluginId] ?? pluginId} className="empty:hidden">
        {node}
      </div>
    ),
    [pluginNames],
  );
  const menuListCtx = useMemo(
    () => ({
      onActivate: () => {
        setMenuOpen(false);
        // An intent action activated with the keyboard must not strand focus on <body>.
        cardElRef.current?.querySelector<HTMLElement>("[data-testid^='session-actions-trigger-']")?.focus();
      },
      // Lets mounted claims refresh on open (flows edit-mode state).
      // See change: stop-flows-edit-mode-project-writes (D4).
      open: menuOpen,
    }),
    [setMenuOpen, menuOpen],
  );

  const attachedName = session.attachedProposal || undefined;
  // The menu CONTEXT (not the derived groups): the lazily loaded panel derives the
  // groups from it on every render while open, so the deriver stays off the entry chunk.
  const menuCtx = useMemo<SessionMenuCtx | undefined>(() => {
    if (!menuOpen) return undefined;
    const wfCfg = openspecConfig.workflows;
    const actions: SessionMenuActions = {
      resume: onResume,
      spawnSibling: onSpawnSibling ? () => onSpawnSibling(session) : undefined,
      spawnWorktree: onSpawnWorktree ? () => onSpawnWorktree(session) : undefined,
      rename: () => setIsRenaming(true),
      archiveSession: () => {
        if (session.status === "ended") onArchive(session.id);
        else setArchiveConfirmOpen(true);
      },
      exit: onShutdown
        ? () => {
            if (session.closing) return;
            if (session.status === "streaming" && !window.confirm(i18nT("session.exitWhileRunningConfirm", undefined, "Session is currently running. Exit anyway?"))) return;
            onShutdown(session.id);
          }
        : undefined,
      openDialog: (kind) => {
        if (kind === "commit") openCommitDialog(session.cwd, session.id);
        else setDialog(kind);
      },
      sendSkill: (skill) => onSendPrompt?.(`/skill:${skill} ${attachedName ?? ""}`),
      detach: () => onDetachProposal?.(),
      readArtifact: onReadArtifact,
      navigate,
      push: () => { void import("../worktree/worktree-runners.js").then((m) => m.runWorktreePush(session.cwd)).then(toastOutcome); },
      openPr: () => setDialog("open-pr"),
      openUrl: (url) => { openExternalUrl(url); },
      // The card menu opens the GLOBAL Session cards page (redesign-settings-ux-and-onboarding, test-plan AF36).
      openCardSections: () => navigate("/settings/session-cards"),
    };
    return {
      working,
      mergeIsPrimary,
      isHidden,
      showSpawn,
      canRename,
      canArchive,
      canExit: !!onShutdown,
      openspecWired: !!(openspecChanges && onSendPrompt && onAttachProposal && onDetachProposal),
      changes: openspecChanges,
      readiness: openspecReadiness,
      hasDir: openspecHasDir,
      initialized: openspecInitialized,
      pending: openspecPending,
      wf: (w) => wfCfg.includes(w),
      resolution: attachmentResolution,
      canBulkArchive: !!onBulkArchive,
      ghAvailable,
      dirtyCount: dirtyStatus?.dirtyCount ?? 0,
      actions,
    };
    // biome-ignore lint/correctness/useExhaustiveDependencies: live re-derive while open
  }, [menuOpen, session, working, mergeIsPrimary, isHidden, showSpawn, canRename, canArchive, openspecChanges, openspecReadiness, openspecHasDir, openspecInitialized, openspecPending, openspecConfig, attachmentResolution, ghAvailable, dirtyStatus, onResume, onSpawnSibling, onSpawnWorktree, onShutdown, onSendPrompt, onAttachProposal, onDetachProposal, onReadArtifact, onBulkArchive, onArchive, attachedName, navigate, toastOutcome, openCommitDialog]);

  const onCardContextMenu = (e: React.MouseEvent) => {
    if (isRenaming) return;
    const target = e.target as Element;
    // Native menu stays for links, text inputs, selected text and drags.
    if (target.closest("a[href], input, textarea, [contenteditable='true']")) return;
    const sel = window.getSelection?.();
    if (sel && !sel.isCollapsed && sel.toString().length > 0 && sel.anchorNode && cardElRef.current?.contains(sel.anchorNode)) return;
    if (document.querySelector("[data-session-dragging]")) return;
    e.preventDefault();
    e.stopPropagation();
    setMenuOpen(true, { source: "contextmenu", point: { x: e.clientX, y: e.clientY }, opener: document.activeElement as HTMLElement | null });
  };
  const onCardKeyDown = (e: React.KeyboardEvent) => {
    const isMenuKey = (e.shiftKey && e.key === "F10") || e.key === "ContextMenu";
    if (!isMenuKey) return;
    const target = e.target as Element;
    if (target.closest("input, textarea, [contenteditable='true']")) return;
    e.preventDefault();
    e.stopPropagation();
    setMenuOpen(true, { source: "keyboard", opener: target as HTMLElement });
  };

  function handleConfirmRename(name: string) {
    setIsRenaming(false);
    onRename?.(name);
  }

  // Simplified mobile card
  if (isMobile) {
    return (
      <li
        ref={hasAnimatedFx ? cardFxRef : undefined}
        data-session-id={session.id}
        onClick={() => onSelect(session.id)}
        className={`relative isolate px-4 py-3 cursor-pointer rounded-xl shadow-[inset_0_1px_0_var(--elevation-rim),0_4px_8px_var(--shadow-card)] border hover:shadow-[inset_0_1px_0_var(--elevation-rim),0_6px_12px_var(--shadow-card)] transition-all duration-200 ${
          isSelected ? "border-[var(--tint-blue-border)] bg-[var(--tint-blue-bg)] ring-1 ring-[var(--tint-blue-border)]" : "border-[var(--border-subtle)] bg-[var(--bg-primary)]"
        } ${isHidden ? "opacity-40" : ""} ${session.closing ? "opacity-50" : ""} ${pulseClass}`}
      >
        {stripeFxClass ? <div className={`card-stripes-fx ${stripeFxClass}`} aria-hidden="true" /> : null}
        {/* Line 1: source icon (colored by status) + name + age */}
        <div className="flex items-center gap-2">
          <SessionStatusChip
            variant="mobile"
            sessionId={session.id}
            baseTitle={`${sourceLabels[session.source] ?? session.source} — ${session.status}`}
            colorClass={iconStatusColor}
            statusShape={statusShape}
            isSelected={isSelected}
            historyPhase={historyPhase}
            historyStartedAt={historyStartedAt}
          >
            <Icon path={sourceIcons[session.source] ?? mdiConsoleLine} size={0.5} />
            <StatusShapeBadge shape={statusShape} colorClass={iconStatusColor} />
          </SessionStatusChip>
          <span className="text-sm font-semibold truncate flex-1">
            {getSessionDisplayName(session)}
          </span>
          <span
            className="text-[11px] text-[var(--text-secondary)] flex-shrink-0"
            title={i18nT("session.startedAtTime", { time: new Date(session.startedAt).toLocaleString() }, "Started {time}")}
          >
            {formatRelativeTime(now - selectBadgeTimestamp(session))}
          </span>
        </div>

        {/* Line 2: model + activity (left) | context bar + cost (right) */}
        <div className="flex items-center mt-1 gap-2 text-[12px]">
          {session.model && (
            <span className="text-[var(--text-tertiary)] truncate">
              {session.model}
            </span>
          )}
          <ActivityIndicator session={session} retryAttempt={retryAttempt} hasWidgetBarPrompt={hasWidgetBarPrompt} hasError={hasError} />
          <HostPressureIndicator session={session} now={hostNow} />
          <MovedBadge session={session} />
          <OriginDeviceChip session={session} />
          {/* Pi-native queue count badge — sum of steering + follow-up depth.
              Hidden when both queues empty. See change: add-followup-edit-and-steer-cancel. */}
          {(() => {
            const totalQueued = (session.pendingQueues?.steering.length ?? 0) + (session.pendingQueues?.followUp.length ?? 0);
            if (totalQueued === 0) return null;
            return (
              <span
                data-testid="queue-count-badge"
                className="flex-shrink-0 inline-flex items-center px-1.5 py-0 text-[11px] font-semibold rounded-full bg-[var(--tint-blue-bg)] text-[var(--tint-blue-fg)] border border-[var(--tint-blue-border)]"
                title={i18nT("session.queuedMessages", { count: totalQueued }, `${totalQueued} queued message${totalQueued === 1 ? "" : "s"}`)}
              >
                {totalQueued}
              </span>
            );
          })()}
          <span className="flex-1" />
          {prefs.contextUsageBar && (
            <ContextUsageBar
              tokens={contextUsage?.tokens ?? null}
              contextWindow={contextUsage?.contextWindow}
              compaction={contextUsage?.compaction}
              compact
            />
          )}
          {session.cost != null && session.cost > 0 && (
            <span className="text-[var(--text-tertiary)] flex-shrink-0">${session.cost.toFixed(2)}</span>
          )}
        </div>

        {/* Mobile attached-proposal chip (read-only) — see change: */}
        {/* fix-mobile-attach-proposal-display. Coexists with OpenSpecActivityBadge */}
        {/* below (which reads openspecPhase/openspecChange, not attachedProposal). */}
        {/* Mirror in SessionHeader.tsx → MobileHeader (mobile-header-attached-chip). */}
        {showOpenspecBadge && session.attachedProposal && (
          <div
            className="mt-1 flex items-center gap-1 text-[11px] text-[var(--link)]"
            data-testid="mobile-card-attached-chip"
            title={i18nT("session.attachedProposal", { proposal: session.attachedProposal }, "Attached: {proposal}")}
          >
            <Icon path={mdiPaperclip} size={0.4} />
            <span className="truncate">{session.attachedProposal}</span>
            <AttachmentTrace resolution={attachmentResolution} sessionCwd={session.cwd} />
          </div>
        )}
        {/* OpenSpec activity badge */}
        {showOpenspecBadge && (session.openspecPhase || session.openspecChange) ? (
          <OpenSpecActivityBadge
            phase={session.openspecPhase ?? undefined}
            changeName={session.openspecChange ?? undefined}
            completedTasks={
              session.openspecChange
                ? openspecChanges?.find((c) => c.name === session.openspecChange)?.completedTasks
                : undefined
            }
            totalTasks={
              session.openspecChange
                ? openspecChanges?.find((c) => c.name === session.openspecChange)?.totalTasks
                : undefined
            }
          />
        ) : null}
        {/* Compact read-only tag strip: user chips + `+N` overflow + read-only
            user tags only — the OpenSpec phase is shown once, by the badge line
            (add-focus-mode-and-card-block-toggles). See change: add-session-tags. */}
        {showTags && (session.tags?.length ?? 0) > 0 ? (
          <div className="mt-1">
            <TagStrip tags={session.tags ?? []} />
          </div>
        ) : null}
        {/* Running pi below the lockstep floor. See change: update-pi-core-1-0-adopt-apis. */}
        {session.piBelowFloor ? (
          <div className="mt-1">
            <PiBelowFloorWarning session={session} />
          </div>
        ) : null}
        {/* PROCESS subcard (mobile compact) — activity bar + drawer.
            See change: redesign-process-list-activity-bar. */}
        {showProcess ? (
          <MobileProcessSubcard
            activity={inflightBashTools ?? EMPTY_BASH_TOOLS}
            processes={processList}
            onKill={onKillProcess}
            onAbortTool={onAbortTool}
            now={now}
            onNavigateToSession={onSelect}
          />
        ) : (
          <ProcessSafetyChip processes={processList} onKill={onKillProcess} onNavigateToSession={onSelect} />
        )}
      </li>
    );
  }

  return (
    <li
      ref={setCardEl}
      data-session-id={session.id}
      data-session-card=""
      onClick={() => onSelect(session.id)}
      onContextMenu={onCardContextMenu}
      onKeyDown={onCardKeyDown}
      /* `group/card` drives the hover-revealed drag bead. The `before:` tick is
         the 9px connector from the folder's directory rail (drawn by
         SessionList on the list container) into this card.
         See change: session-card-directory-rail. */
      className={`group/card relative isolate pl-1.5 pr-[18px] py-2 cursor-pointer rounded-xl shadow-[inset_0_1px_0_var(--elevation-rim),0_4px_8px_var(--shadow-card)] border hover:shadow-[inset_0_1px_0_var(--elevation-rim),0_6px_12px_var(--shadow-card)] hover:-translate-y-0.5 transition-all duration-200 before:content-[''] before:absolute before:-left-[11px] before:top-[19px] before:w-[9px] before:h-0.5 before:rounded-full before:bg-[var(--rail-directory)] ${
        isSelected
          ? "border-[var(--tint-blue-border)] bg-[var(--bg-primary)] ring-1 ring-[var(--tint-blue-border)] card-selected-ring"
          : "border-[var(--border-subtle)] bg-[var(--bg-primary)]"
      } ${isHidden ? "opacity-40" : ""} ${session.closing ? "opacity-50" : ""} ${pulseClass}`}
      data-testid="session-card-desktop"
      data-tour="F-session-card"
    >
      {/* Static `.card-glow-mask` wrappers carve the card interior out so the
          rotating glow shows only OUTSIDE the edge (no wash over content).
          See change: fix-selected-card-light-wash. */}
      {isSelected ? (
        <div className="card-glow-mask card-glow-mask-outer" aria-hidden="true">
          <div className="card-glow-fx card-glow-fx-outer" />
        </div>
      ) : null}
      {isSelected ? (
        <div className="card-glow-mask" aria-hidden="true">
          <div className="card-glow-fx" />
        </div>
      ) : null}
      {stripeFxClass ? <div className={`card-stripes-fx ${stripeFxClass}`} aria-hidden="true" /> : null}
      {isSelected ? <div className="card-ring-fx" aria-hidden="true" /> : null}
      {/* Drag bead: an opaque 15x26 pill parked in the directory-rail band to
          the LEFT of the card, revealed on card hover. Opaque `--bg-primary`
          + border MASKS the 2px rail behind it, so the grip dots never mush
          into the line. Replaces the deleted 20px status gutter as the drag
          zone — keeps `drag-handle-session` for session-drag-reorder tests.
          See change: session-card-directory-rail. */}
      {dragHandleProps && (
        <span
          {...dragHandleProps}
          // `card-drag-bead` re-asserts position:absolute AFTER
          // `.card-selected-ring > *` (index.css) forces relative on every
          // direct child of a SELECTED card — without it the bead falls into
          // normal flow and the selected card grows a blank 26px band.
          className="card-drag-bead absolute -left-[19px] top-1/2 -translate-y-1/2 z-20 flex items-center justify-center w-[15px] h-[26px] rounded-lg bg-[var(--bg-primary)] border border-[var(--border-subtle)] opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100 transition-opacity cursor-grab active:cursor-grabbing hover:bg-[var(--bg-tertiary)]"
          onClick={(e) => e.stopPropagation()}
          title={i18nT("session.dragToReorder", undefined, "Drag to reorder")}
          data-testid="drag-handle-session"
        >
          {/* Exact 7x13 canvas so flex centering centers the GLYPH. A 3px seed
              dot + box-shadow would center the seed, not the 6-dot cluster. */}
          <svg viewBox="0 0 7 13" width="7" height="13" fill="var(--grip-dot)" aria-hidden="true">
            <circle cx="1.5" cy="1.5" r="1.5" /><circle cx="1.5" cy="6.5" r="1.5" /><circle cx="1.5" cy="11.5" r="1.5" />
            <circle cx="5.5" cy="1.5" r="1.5" /><circle cx="5.5" cy="6.5" r="1.5" /><circle cx="5.5" cy="11.5" r="1.5" />
          </svg>
        </span>
      )}
      <div className="flex gap-1.5">
      {/* Card content */}
      <div className="flex-1 min-w-0">
      {/* Line 1: status chip + name + time. The chip is the ONLY status
          carrier now that the gutter capsule is gone. */}
      <div className={`flex items-center ${TITLE_ROW_GAP_CLASS}`} data-testid="session-card-title-row">
        <SessionStatusChip
          variant="desktop"
          sessionId={session.id}
          baseTitle={`${sourceLabels[session.source] ?? session.source} — ${session.status}`}
          colorClass={iconStatusColor}
          statusShape={statusShape}
          isSelected={isSelected}
          historyPhase={historyPhase}
          historyStartedAt={historyStartedAt}
        >
          <Icon path={sourceIcons[session.source] ?? mdiConsoleLine} size={0.45} />
          <StatusShapeBadge shape={statusShape} colorClass={iconStatusColor} />
        </SessionStatusChip>
        {isRenaming ? (
          <InlineRenameInput
            currentName={getSessionDisplayName(session)}
            onConfirm={handleConfirmRename}
            onCancel={() => setIsRenaming(false)}
            className="flex-1"
          />
        ) : (
          <span
            className={`text-sm font-semibold truncate flex-1 ${canRename ? "cursor-text" : ""}`}
            onDoubleClick={(e) => {
              if (canRename) {
                e.stopPropagation();
                setIsRenaming(true);
              }
            }}
          >
            {getSessionDisplayName(session)}
          </span>
        )}
        {/* Workspace membership is DIRECTORY-scoped, so the add-to-workspace
            affordance left this card — rendering it per session produced N
            identical buttons with one effect. It now lives once, in the owning
            folder's actions menu. See change: add-folder-actions-menu (D1). */}
        {/* Missing-folder pill: independent of git; the name shrinks before it.
            See change: compact-session-card-header. */}
        <CwdGonePill session={session} />
        <span
          className="text-[11px] text-[var(--text-secondary)]"
          title={i18nT("session.startedAtTime", { time: new Date(session.startedAt).toLocaleString() }, "Started {time}")}
        >
          {formatRelativeTime(now - selectBadgeTimestamp(session))}
        </span>
        {/* Archive button (archive-sessions-lazy-load). Replaces the removed
            hide/unhide pair: shown on ended and idle-alive cards, NEVER while
            running (streaming or a tool in flight). Ended → immediate;
            idle-alive → confirm (archiving ends the pi process). */}
        {canArchive && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              if (session.status === "ended") onArchive(session.id);
              else setArchiveConfirmOpen(true);
            }}
            className="focus-ring inline-flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] rounded flex-shrink-0 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            title={i18nT("session.archiveSession", undefined, "Archive session")}
            data-testid="session-archive-btn"
          >
            <Icon path={mdiArchiveOutline} size={0.45} />
          </button>
        )}
        {isAlive && onShutdown && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              if (session.closing) return;
              if (session.status === "streaming") {
                if (!window.confirm(i18nT("session.exitWhileRunningConfirm", undefined, "Session is currently running. Exit anyway?"))) return;
              }
              onShutdown(session.id);
            }}
            disabled={session.closing}
            className="focus-ring inline-flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] rounded flex-shrink-0 text-[var(--text-secondary)] hover:bg-[var(--tint-red-bg)] hover:text-[var(--tint-red-fg)] disabled:cursor-default disabled:hover:bg-transparent disabled:hover:text-[var(--text-muted)]"
            title={session.closing ? i18nT("session.closing", undefined, "Closing…") : i18nT("session.exitPiSession", undefined, "Exit pi session")}
            data-testid="session-close-btn"
          >
            <Icon path={session.closing ? mdiLoading : mdiClose} size={0.5} className={session.closing ? "animate-spin" : undefined} />
          </button>
        )}
      </div>

      {/* Header rows 2–4 share ONE text column (the session name's left edge):
          status → git → meta. An empty row is not rendered. The Resume / Fork /
          +Session / +Worktree chips live in the session actions menu.
          See changes: add-session-actions-flyout, compact-session-card-header. */}
      {(() => {
        const activityNode = activityContent(session, retryAttempt, hasWidgetBarPrompt, hasError);
        const pressure = hostPressureLevel(session, hostNow);
        if (activityNode == null && pressure == null) return null;
        return (
          // Status row: the activity container is the shrink victim so a long
          // `currentTool` ellipsizes instead of pushing the pressure pill out.
          <div className={`${SESSION_TEXT_COLUMN_CLASS} flex items-center mt-0.5 text-[11px] gap-2`} data-testid="session-card-status-row">
            <div className="flex-auto min-w-0 flex items-center gap-2" data-testid="session-card-meta">
              {activityNode}
            </div>
            <HostPressureIndicator session={session} now={hostNow} />
          </div>
        );
      })()}

      {/* Git row: gate = the old GitInfo line's gate + the `git` section toggle. */}
      {showGit && (showGitInfo || !!session.gitWorktree) && !!session.gitBranch && <GitInfo session={session} />}

      {(() => {
        const hasCost = session.cost != null && session.cost > 0;
        if (!session.model && !metaChipsVisible(session) && !prefs.contextUsageBar && !hasCost) return null;
        // Provider prefix hidden; the full value stays in `title`.
        const modelLabel = session.model ? parseModelId(session.model).modelId || session.model : null;
        return (
          <div className={`${SESSION_TEXT_COLUMN_CLASS} flex flex-wrap items-center mt-0.5 gap-x-1.5 gap-y-0.5`} data-testid="session-card-meta-row">
            {session.model && (
              <span title={session.model} className="text-xs text-[var(--text-tertiary)] grow basis-[6ch] min-w-0 truncate">
                {modelLabel}{session.thinkingLevel ? ` (${session.thinkingLevel})` : ""}
              </span>
            )}
            <MovedBadge session={session} />
            <OriginDeviceChip session={session} />
            <DriverChip session={session} />
            {(prefs.contextUsageBar || hasCost) && (
              <span className="ml-auto flex flex-shrink-0 items-center gap-2 text-[11px]">
                {prefs.contextUsageBar && (
                  <ContextUsageBar
                    tokens={contextUsage?.tokens ?? null}
                    contextWindow={contextUsage?.contextWindow}
                    compaction={contextUsage?.compaction}
                    compact
                  />
                )}
                {hasCost && <span className="text-[var(--text-tertiary)] flex-shrink-0">${session.cost!.toFixed(2)}</span>}
              </span>
            )}
          </div>
        );
      })()}

      {/* OpenSpec activity badge */}
      {showOpenspecBadge && (session.openspecPhase || session.openspecChange) ? (
        <OpenSpecActivityBadge
          phase={session.openspecPhase ?? undefined}
          changeName={session.openspecChange ?? undefined}
          completedTasks={
            session.openspecChange
              ? openspecChanges?.find((c) => c.name === session.openspecChange)?.completedTasks
              : undefined
          }
          totalTasks={
            session.openspecChange
              ? openspecChanges?.find((c) => c.name === session.openspecChange)?.totalTasks
              : undefined
          }
        />
      ) : null}

      {/* Compact read-only tag strip: user chips + `+N` overflow + read-only
          user tags only — the OpenSpec phase is shown once, by the badge line
            (add-focus-mode-and-card-block-toggles). See change: add-session-tags. */}
      {showTags && (session.tags?.length ?? 0) > 0 ? (
        <div data-card-part="tags" className="mt-1 px-1">
          <TagStrip tags={session.tags ?? []} />
        </div>
      ) : null}

      {/* Running pi below the lockstep floor. See change: update-pi-core-1-0-adopt-apis. */}
      {session.piBelowFloor ? (
        <div className="mt-1 px-1">
          <PiBelowFloorWarning session={session} />
        </div>
      ) : null}

      {/* Subcard stack — see change: redesign-session-card-subcards.
          Flow activity badge has been removed from the shell — it is now
          rendered via SessionCardBadgeSlot (inside WorkspaceSubcard below)
          which receives the FlowActivityBadgeClaim contribution from
          flows-plugin. See change: pluginize-flows-via-registry. */}

      {/* OPENSPEC subcard — visibility governed by the cwd's broadcast
          readiness (see `OpenSpecReadiness`). GLOBAL_OFF / OPTED_OUT / ABSENT
          hide it entirely (ABSENT: initialization is offered once on the
          folder card, not repeated on every session in the directory — D6);
          BROKEN / STALE render the INERT disabled panel (controls removed
          from the DOM, one remediation control — D7); PENDING / READY render
          the live controls. Legacy fallback (readiness absent, older server):
          the previous `hasDir || initialized || pending` heuristic, NEVER a
          disabled variant.
          See change: add-openspec-init-affordances; auto-hide-empty-session-subcards. */}
      {(() => {
        if (!showOpenspec) return null;
        if (!openspecChanges || !onSendPrompt || !onAttachProposal || !onDetachProposal) return null;
        const readiness = openspecReadiness;
        const disabled = readiness?.state === "BROKEN" || readiness?.state === "STALE";
        const open = readiness
          ? !disabled && readiness.state !== "GLOBAL_OFF" && readiness.state !== "OPTED_OUT" && readiness.state !== "ABSENT"
          : openspecHasDir !== undefined
            ? Boolean(openspecHasDir) || Boolean(openspecPending)
            : openspecInitialized === undefined
              ? true
              : Boolean(openspecInitialized) || Boolean(openspecPending);
        // An attached session keeps its trace (archived / not found / in main
        // checkout) even when its own cwd has no openspec dir — e.g. a removed
        // worktree (ABSENT). Only an explicit user opt-out hides it.
        // See change: resolve-archived-attached-proposal.
        const attachedTrace = !!session.attachedProposal && readiness?.state !== "GLOBAL_OFF" && readiness?.state !== "OPTED_OUT";
        if (!open && !disabled && !attachedTrace) return null;
        // BROKEN / STALE normally swaps in the inert panel, but an attachment that
        // is not live-active in this cwd (archived / missing / main-checkout / still resolving) must stay reachable (+ Detach).
        const showAttachmentTrace = attachedTrace && !isLiveActive(attachmentResolution, session.cwd);
        // An unattached session has nothing to show here any more: its attach /
        // new / propose / explore actions are items of the session actions menu.
        // BROKEN / STALE keep the panel (reason + remediation) either way.
        if (!session.attachedProposal && !(disabled && readiness)) return null;
        return (
          <SessionSubcard part="openspec" title={i18nT("session.subcardOpenspec", undefined, "OPENSPEC")}>
            {disabled && readiness && !showAttachmentTrace ? (
              <OpenSpecDisabledPanel
                reason={readiness.reason ?? (readiness.state === "BROKEN" ? "cli-failed" : "missing-skills")}
                onSeekToFolder={onSeekToFolderOpenSpec ? () => onSeekToFolderOpenSpec(session.cwd) : undefined}
                onOpenSettings={onOpenOpenSpecSettings}
              />
            ) : (
              <SessionOpenSpecActions
                session={session}
                changes={openspecChanges}
                onAttach={onAttachProposal}
                onDetach={onDetachProposal}
                onReplaceProposal={onReplaceProposal}
                onSendPrompt={onSendPrompt}
                onReadArtifact={onReadArtifact}
                onBulkArchive={onBulkArchive}
                groups={openspecGroups}
                assignments={openspecAssignments}
                openspecConfig={openspecConfig}
                /* See change: redesign-session-card-and-composer (config-driven-workflow). */
                working={working}
                /* State only: the lifecycle bar + change link; actions are menu items. */
                variant="status"
                onOpenTasks={() => setDialog("tasks")}
                onRequestArchive={() => setDialog("archive")}
              />
            )}
          </SessionSubcard>
        );
      })()}

      {/* WORKTREE folder-scoped sections (KB row) — only for worktree
          sessions, scoped to the worktree's OWN cwd. A worktree groups under
          its `gitWorktree.mainPath` and never gets its own sidebar folder
          card, so this is the only surface that reaches the worktree's KB.
          The plugin claim renders a bare `SlotPill` with no outer margin, so
          the wrapper supplies the same `mt-2.5` every `SessionSubcard` carries
          — without it the KB row butts flush against the OPENSPEC subcard
          above while STATUS below still gets its gap. `flex flex-col gap-2.5`
          spaces the claims (a bare fragment) so a stacked claim's capsule
          legend (-top-2) does not reach into the claim above.
          See change: kb-row-on-worktree-session-card.
          See change: fix-slot-pill-legend-and-stale-overflow. */}
      {showWorktreeSection && session.gitWorktree && (
        <div data-card-part={worktreePart} className="mt-2.5 flex flex-col gap-2.5 empty:hidden" data-testid="worktree-card-section-gap">
          <WorktreeCardSectionSlot folder={{ cwd: session.cwd }} />
        </div>
      )}

      {showStatus && <BadgeSubcard session={session} isPluginVisible={badgePluginVisible} />}

      {/* PROCESS subcard — activity bar (in-flight bash toolCalls) +
          background processes drawer. Subcard hides only when BOTH the
          activity bar's inflight list and the drawer's process list are
          empty. See change: redesign-process-list-activity-bar. */}
      {showProcess ? (
        <ProcessSubcard
          activity={inflightBashTools ?? EMPTY_BASH_TOOLS}
          processes={processList}
          onKill={onKillProcess}
          onAbortTool={onAbortTool}
          now={now}
          collapsed={session.processDrawerCollapsed}
          onSetCollapsed={onSetProcessDrawerCollapsed}
          onNavigateToSession={onSelect}
          reserveAtIdle={prefs.reserveProcessLineAtIdle}
        />
      ) : (
        <ProcessSafetyChip processes={processList} onKill={onKillProcess} onNavigateToSession={onSelect} />
      )}

      {/* Plugin-declared subcards (manifest `cardSections`, e.g. FLOWS): each is gated by its
          section's visibility and by the declaring plugin's own claims in the declared slot.
          See changes: add-flows-subcard, externalize-flows-and-subagents (C2). */}
      <DeclaredSectionSubcards session={session} />

      {/* MEMORY subcard — plugin slot only */}
      {showMemory && <MemorySubcard session={session} />}

      {/* Plugin slot: session-card-action-bar. The claims stay MOUNTED for the
          card's lifetime (their effects, subscriptions and the dialogs they own
          survive the menu closing), but their output never renders on the card:
          it is portaled into a detached container the session actions menu
          attaches into its PLUGINS group while open. The inner wrapper stops
          click propagation so a plugin control never selects the card; the
          `ui:action-list` primitive renders as menu items inside the menu
          context. See change: add-session-actions-flyout (D7). */}
      {pluginContainer &&
        createPortal(
          <ActionListMenuContext.Provider value={menuListCtx}>
            <div data-plugin-group="" className="contents" onClick={(e) => e.stopPropagation()}>
              <SessionCardActionBarSlot session={session} isPluginVisible={actionbarPluginVisible} wrapPlugin={wrapPlugin} />
            </div>
          </ActionListMenuContext.Provider>,
          pluginContainer,
        )}
      </div>{/* end card content */}
      </div>{/* end flex row */}
      {/* Session actions trigger: a centred pill on the card's right edge,
          mirroring the left drag bead. Last card child so it is last in Tab
          order; the `pr-[18px]` gutter keeps its 24px hit box free of controls.
          See change: move-session-actions-trigger-to-card-edge. */}
      <SessionActionsMenu
        cardPart={actionbarPart}
        session={session}
        ctx={menuCtx}
        open={menuOpen}
        source={menuScope.state.source}
        point={menuScope.state.point}
        opener={menuScope.state.opener}
        cardRef={cardElRef}
        onOpenChange={setMenuOpen}
        pluginContainer={pluginContainer}
      />
      {/* Idle-alive archive confirmation (ended archives without a dialog).
          Portalled by Dialog — placement in the tree is irrelevant. */}
      {dialog && (
      <Suspense fallback={null}>
      <LazySessionCardDialogs
        session={session}
        dialog={dialog}
        onClose={() => {
          if (dialog === "switch-branch") branchCache.delete(session.cwd);
          setDialog(null);
        }}
        changes={openspecChanges}
        attachedChange={attachedChange}
        groups={openspecGroups}
        assignments={openspecAssignments}
        allSessions={allSessions ?? []}
        onShutdownSession={onShutdown ?? (() => { /* unwired */ })}
        onSendPrompt={onSendPrompt}
        onAttach={onAttachProposal}
        onBulkArchive={onBulkArchive}
        onWorktreeRemoved={() => showToast?.(i18nT("worktree.worktreeRemoved", undefined, "Worktree removed."), "success")}
        onPrResult={toastOutcome}
      />
      </Suspense>
      )}
      {archiveConfirmOpen && (
        <Confirm
          open
          onClose={() => setArchiveConfirmOpen(false)}
          title={i18nT("session.archiveIdleTitle", undefined, "Archive session?")}
          message={i18nT(
            "session.archiveIdleMessage",
            undefined,
            "This session is still running. Archiving will end it and move it to the folder archive.",
          )}
          confirmLabel={i18nT("session.archiveSession", undefined, "Archive session")}
          onConfirm={() => {
            setArchiveConfirmOpen(false);
            onArchive(session.id);
          }}
          testId="session-archive-confirm"
        />
      )}
    </li>
  );
}

// Module-level stable empty references for default-prop normalization — avoid
// allocating new arrays on every render so React.memo / useMemo equality
// downstream doesn't churn. See change: redesign-process-list-activity-bar.
const EMPTY_BASH_TOOLS: readonly InflightBashTool[] = [];
const EMPTY_PROCESSES: readonly ProcessEntry[] = [];

/**
 * useDrawerExpansion — resolves the background-processes drawer's
 * expanded state from the per-session persisted `processDrawerCollapsed`
 * value (absent ⇒ collapsed by default). A user toggle flips local state
 * optimistically and persists server-side via `onSetCollapsed`; the next
 * `session_updated` broadcast reconciles `persistedCollapsed`.
 *
 * See change: persist-process-drawer-collapse (supersedes Decision 4 of
 * redesign-process-list-activity-bar).
 */
function useDrawerExpansion(
  persistedCollapsed: boolean | undefined,
  onSetCollapsed?: (collapsed: boolean) => void,
) {
  const [collapsed, setCollapsed] = useState(persistedCollapsed ?? true);
  // Reconcile with the authoritative server value when it changes
  // (another client toggled, or our optimistic write echoed back).
  useEffect(() => {
    if (persistedCollapsed !== undefined) setCollapsed(persistedCollapsed);
  }, [persistedCollapsed]);
  const onToggle = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      onSetCollapsed?.(next);
      return next;
    });
  }, [onSetCollapsed]);
  return { expanded: !collapsed, onToggle };
}

interface ProcessSubcardProps {
  activity: readonly InflightBashTool[];
  processes: readonly ProcessEntry[];
  onKill?: (pgid: number) => void;
  onAbortTool?: (toolCallId: string) => void;
  now: number;
  /** Per-session persisted drawer collapse state (absent ⇒ collapsed). */
  collapsed?: boolean;
  /** Persist the user's collapse toggle server-side. */
  onSetCollapsed?: (collapsed: boolean) => void;
  /** Focus/scroll to a referenced session (for `sub-session` rows). */
  onNavigateToSession?: (sessionId: string) => void;
  /**
   * Effective `reserveProcessLineAtIdle` pref. When true the desktop subcard
   * renders a reserved `⏵ idle` line even when both surfaces are empty, so the
   * grid never reflows. Mobile ignores it.
   */
  reserveAtIdle?: boolean;
}

/**
 * Compose the stable-width counts pill for the collapsed process line:
 * `N running`, `⚠M`, or both joined by ` · `. Returns null when neither
 * segment applies. Pure; exported for unit tests.
 * See change: stable-process-line.
 */
export function formatCountsPill(running: number, bg: number): string | null {
  const segs: string[] = [];
  if (running > 0) segs.push(`${running} running`);
  if (bg > 0) segs.push(`⚠${bg}`);
  return segs.length > 0 ? segs.join(" · ") : null;
}

/**
 * Desktop PROCESS subcard — ONE fixed-height summary line that folds the
 * in-flight bash activity and the background-process drawer together. Collapsed
 * height is invariant across tool count (the core goal of stable-process-line):
 * the line shows the newest running command + a counts pill + elapsed, or
 * `⚠ M background process(es)`, or `⏵ idle`. Expanding reveals the activity
 * rows (each `⏹` → session abort) then the bg-process rows (each `✕` → PGID
 * kill). Expand state persists per session via `useDrawerExpansion`.
 *
 * Unmounts (returns null) only when both surfaces are empty AND `reserveAtIdle`
 * is false. See change: stable-process-line.
 */
function ProcessSubcard({ activity, processes, onKill, onAbortTool, now, collapsed, onSetCollapsed, onNavigateToSession, reserveAtIdle }: ProcessSubcardProps) {
  const hasActivity = activity.length > 0;
  const hasProcesses = processes.length > 0;
  const { expanded, onToggle } = useDrawerExpansion(collapsed, onSetCollapsed);
  if (!hasActivity && !hasProcesses && !reserveAtIdle) return null;

  const primary = activity[0];
  // Pill only when a bash is running — in the bg-only case the line text already
  // carries the count, so a `⚠M` pill would duplicate it.
  const pill = hasActivity ? formatCountsPill(activity.length, processes.length) : null;

  let lineIcon = mdiPlay;
  let lineIconClass = "text-[var(--status-working)]";
  let lineText: string;
  if (primary) {
    lineText = truncateCommand(primary.command, 60);
  } else if (hasProcesses) {
    lineIcon = mdiAlertOutline;
    lineIconClass = "text-[var(--severity-warning-fg)]";
    lineText = i18nT(
      "session.backgroundProcessCount",
      { count: processes.length },
      `${processes.length} background process${processes.length === 1 ? "" : "es"}`,
    );
  } else {
    lineText = i18nT("session.processIdle", undefined, "idle");
  }

  return (
    <SessionSubcard part="process" title={i18nT("session.subcardProcess", undefined, "PROCESS")}>
      <CollapseSummary expanded={expanded} onToggle={onToggle} testId="process-summary-line">
        <Icon path={lineIcon} size={0.4} className={`${lineIconClass} flex-shrink-0`} />
        <span className="text-[var(--text-secondary)] truncate flex-1" title={primary?.command ?? lineText}>
          {lineText}
        </span>
        {pill ? (
          <span className="flex-shrink-0 text-[11px] text-[var(--text-tertiary)] tabular-nums" data-testid="process-counts-pill">
            [{pill}]
          </span>
        ) : null}
        {primary ? (
          <span className="flex-shrink-0 text-[var(--text-tertiary)]">{formatElapsed(now - primary.startedAt)}</span>
        ) : null}
      </CollapseSummary>
      {expanded && (hasActivity || hasProcesses) ? (
        <div className="mt-1.5 space-y-0.5" data-testid="process-expanded-body">
          {hasActivity && onAbortTool ? (
            <SessionActivityBar tools={[...activity]} onAbort={onAbortTool} now={now} />
          ) : null}
          {hasProcesses && onKill ? (
            <ProcessList processes={[...processes]} onKill={onKill} onNavigateToSession={onNavigateToSession} />
          ) : null}
        </div>
      ) : null}
    </SessionSubcard>
  );
}

/**
 * Mobile PROCESS subcard — compact activity rows + drawer-as-chip.
 * Tapping the chip opens a sheet (modal overlay) with the full drawer.
 *
 * Implementation note: chip + sheet are inline rather than a separate
 * file because the surface is small and tied to this card's state.
 */
function MobileProcessSubcard({ activity, processes, onKill, onAbortTool, now, onNavigateToSession }: ProcessSubcardProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const hasActivity = activity.length > 0;
  const hasProcesses = processes.length > 0;
  if (!hasActivity && !hasProcesses) return null;
  return (
    <>
      {hasActivity && onAbortTool && (
        <SessionActivityBar tools={[...activity]} onAbort={onAbortTool} now={now} compact />
      )}
      {hasProcesses && onKill && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); setSheetOpen(true); }}
          className="focus-ring mt-1 inline-flex items-center gap-1 px-2.5 tap-target rounded-full text-[12px] border border-[var(--border-subtle)] text-[var(--text-secondary)] bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          data-testid="background-drawer-chip"
          aria-label={i18nT("session.backgroundProcessesTapToView", { count: processes.length }, "{count} background processes — tap to view")}
        >
          ⚠ {processes.length}
        </button>
      )}
      {sheetOpen && hasProcesses && onKill && (
        <div
          className="fixed inset-0 bg-[var(--bg-overlay)] flex items-end justify-center z-dialog"
          onClick={(e) => { e.stopPropagation(); setSheetOpen(false); }}
          data-testid="background-drawer-sheet"
        >
          <div
            className="bg-[var(--bg-secondary)] rounded-t-lg p-4 w-full max-w-lg border-t border-[var(--border-secondary)]"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold mb-2 text-[var(--text-secondary)]">{i18nT("common.backgroundProcesses", undefined, "Background processes")}</h3>
            <ProcessList
              processes={[...processes]}
              onKill={onKill}
              compact
              onNavigateToSession={onNavigateToSession}
            />
          </div>
        </div>
      )}
    </>
  );
}

/**
 * PROCESS safety chip — rendered INSTEAD of the PROCESS section when the
 * section is hidden by preference but background processes are running, so
 * hiding PROCESS can never hide a runaway process. In-flight bash activity is
 * deliberately not surfaced (transient, visible in chat). Activating the chip
 * opens the process list in a portaled sheet (escapes the card's `isolate`).
 * See change: configurable-session-card-sections (D7).
 */
function ProcessSafetyChip({
  processes,
  onKill,
  onNavigateToSession,
}: {
  processes: readonly ProcessEntry[];
  onKill?: (pgid: number) => void;
  onNavigateToSession?: (sessionId: string) => void;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  if (processes.length === 0) return null;
  const label = i18nT(
    "session.backgroundProcessCount",
    { count: processes.length },
    `${processes.length} background process${processes.length === 1 ? "" : "es"}`,
  );
  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setSheetOpen(true); }}
        className="mt-1.5 inline-flex items-center gap-1 px-2.5 tap-target rounded-full text-[12px] font-semibold border border-[var(--severity-warning-border)] text-[var(--severity-warning-fg)] bg-[var(--severity-warning-bg)] hover:bg-[color-mix(in_srgb,var(--severity-warning-bg)_70%,var(--severity-warning-border))] focus-ring"
        data-testid="process-safety-chip"
      >
        <Icon path={mdiAlertOutline} size={0.4} className="flex-shrink-0" />
        {label}
      </button>
      {sheetOpen && (
        <DialogPortal>
          <div
            className="fixed inset-0 bg-[var(--bg-overlay)] flex items-end sm:items-center justify-center z-dialog"
            onClick={(e) => { e.stopPropagation(); setSheetOpen(false); }}
            data-testid="process-safety-sheet"
          >
            <div
              role="dialog"
              aria-label={i18nT("common.backgroundProcesses", undefined, "Background processes")}
              className="bg-[var(--bg-secondary)] rounded-t-lg sm:rounded-lg p-4 w-full max-w-lg border border-[var(--border-secondary)]"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-sm font-semibold mb-2 text-[var(--text-secondary)]">{i18nT("common.backgroundProcesses", undefined, "Background processes")}</h3>
              {onKill ? (
                <ProcessList processes={[...processes]} onKill={onKill} compact onNavigateToSession={onNavigateToSession} />
              ) : (
                <ul className="space-y-0.5 text-[11px] text-[var(--text-secondary)]">
                  {processes.map((p) => <li key={p.pgid} className="truncate">{p.command}</li>)}
                </ul>
              )}
            </div>
          </div>
        </DialogPortal>
      )}
    </>
  );
}

/**
 * Inert disabled variant of the OPENSPEC subcard (readiness BROKEN / STALE).
 *
 * The live subcard's action controls are REMOVED from the DOM — not dimmed —
 * because a focusable button that silently does nothing fails identically to
 * the state this change removes while looking deliberate (D7). In their place:
 * a visible reason line (the accessible explanation, NOT a `title`) and
 * EXACTLY ONE focusable control, routed to the surface that can remediate the
 * specific reason:
 *   - BROKEN (both reasons) + STALE · missing-skills → the folder card's
 *     OpenSpec section (Repair / Update live there; the session card reports
 *     and never acts);
 *   - STALE · profile-stale → Settings → OpenSpec Workflow Profile.
 * A control whose target is absent (standalone render without the callback)
 * is not rendered at all — a dead control is the anti-pattern, not a fallback.
 *
 * Exempt from the subcard empty-content rule: an OPENSPEC panel containing
 * only a reason line + one control is deliberate, not empty (session-card-
 * subcards spec).
 * See change: add-openspec-init-affordances (D7).
 */
function OpenSpecDisabledPanel({
  reason,
  onSeekToFolder,
  onOpenSettings,
}: {
  reason: OpenSpecReadinessReason;
  onSeekToFolder?: () => void;
  onOpenSettings?: () => void;
}) {
  const reasonText =
    reason === "missing-changes-dir"
      ? i18nT("openspec.disabledReasonMissingChangesDir", undefined, "OpenSpec is not initialized properly in this directory")
      : reason === "cli-failed"
        ? i18nT("openspec.disabledReasonCliFailed", undefined, "The OpenSpec command failed in this directory")
        : reason === "missing-skills"
          ? i18nT("openspec.disabledReasonMissingSkills", undefined, "This project’s OpenSpec skills are missing")
          : i18nT("openspec.disabledReasonProfileStale", undefined, "This project’s OpenSpec skills need an update");
  const targetsSettings = reason === "profile-stale";
  const control = targetsSettings ? onOpenSettings : onSeekToFolder;
  return (
    <div className="mt-1 space-y-1" data-testid="session-openspec-disabled">
      <p data-testid="session-openspec-disabled-reason" className="text-[12px] leading-snug text-[var(--text-secondary)]">
        {reasonText}
      </p>
      {control && (
        <button
          type="button"
          data-testid="session-openspec-remediate"
          onClick={(e) => {
            e.stopPropagation();
            control();
          }}
          className="focus-ring rounded-md px-2.5 tap-target text-[12px] border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          {targetsSettings
            ? i18nT("openspec.remediateOpenSettings", undefined, "Open OpenSpec settings")
            : i18nT("openspec.remediateGoToFolder", undefined, "Go to the folder’s OpenSpec section")}
        </button>
      )}
    </div>
  );
}

/**
 * STATUS subcard — session-card-badge slot contributions (goal/automation).
 * Strictly plugin-scoped: never considers git state.
 * See change: redesign-session-card-and-composer (5.1).
 */
function BadgeSubcard({
  session,
  isPluginVisible,
}: {
  session: DashboardSession;
  isPluginVisible?: (pluginId: string) => boolean;
}) {
  const hasBadge = useSlotHasVisibleClaimsForSession("session-card-badge", session, isPluginVisible);
  if (!hasBadge) return null;
  return (
    <SessionSubcard part="status" title={i18nT("session.subcardStatus", undefined, "STATUS")}>
      <SessionCardBadgeSlot session={session} isPluginVisible={isPluginVisible} cardPart={badgeCardPart} />
    </SessionSubcard>
  );
}

/**
 * MEMORY subcard — renders only when a plugin claims session-card-memory.
 * See change: redesign-session-card-subcards (D3).
 */
function MemorySubcard({ session }: { session: DashboardSession }) {
  const hasMemory = useSlotHasClaimsForSession("session-card-memory", session);
  if (!hasMemory) return null;
  return (
    <SessionSubcard part="memory" title={i18nT("session.subcardMemory", undefined, "MEMORY")}>
      <SessionCardMemorySlot session={session} />
    </SessionSubcard>
  );
}

/** Slot of the worktree-session block; declared sections bound to it gate the block. */
const WORKTREE_CARD_SECTION_SLOT = "worktree-card-section";

/** One subcard per declared card section of a loaded plugin. */
function DeclaredSectionSubcards({ session }: { session: DashboardSession }) {
  // Sections bound to the worktree slot gate that slot's block (rendered above), not a subcard of their own.
  const sections = useDeclaredCardSections().filter((s) => s.slot !== WORKTREE_CARD_SECTION_SLOT);
  return (
    <>
      {sections.map((section) => (
        <DeclaredSectionSubcard key={`${section.pluginId}:${section.id}`} section={section} session={session} />
      ))}
    </>
  );
}

/**
 * A plugin-declared subcard: renders only when the section is visible for this
 * card AND the declaring plugin has a claim in `section.slot` whose
 * `shouldRender(session)` is true. See change: externalize-flows-and-subagents (C2).
 */
function DeclaredSectionSubcard({ section, session }: { section: DeclaredCardSection; session: DashboardSession }) {
  const visible = useCardSectionVisible(session, section.id);
  const slot = section.slot as SlotId;
  const hasClaims = useSlotHasVisibleClaimsForSession(slot, session, (pluginId) => pluginId === section.pluginId);
  if (!visible || !hasClaims) return null;
  return (
    <SessionSubcard part={section.id} title={i18nT(`plugin.${section.pluginId}.cardSection.${section.id}`, undefined, section.label)}>
      <PluginCardSectionSlot slot={slot} pluginId={section.pluginId} session={session} />
    </SessionSubcard>
  );
}
