/**
 * Event wiring: connects pi gateway events to browser gateway and session management.
 * Extracted from server.ts for clarity.
 */

import type { BrowserNotifyMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { loadConfig } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import { normalizeNotifyLevel } from "@blackbelt-technology/pi-dashboard-shared/notify.js";
import { detectOpenSpecActivity, isValidOpenSpecChangeSlug } from "@blackbelt-technology/pi-dashboard-shared/openspec-activity-detector.js";
import { type ExtensionToServerMessage, type PluginRequestMessage, REPLAY_PLAN_FEATURE, type ReplayPlan } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { mergeSessionMeta, readSessionMeta, type SessionMeta, writeSessionMeta } from "@blackbelt-technology/pi-dashboard-shared/session-meta.js";
import { extractTurnStats, type StatsData } from "@blackbelt-technology/pi-dashboard-shared/stats-extractor.js";
import { CLI_SIGN_IN_FEATURE } from "@blackbelt-technology/pi-dashboard-shared/cli-sign-in.js";
import { SUDO_CREDENTIAL_FEATURE } from "@blackbelt-technology/pi-dashboard-shared/sudo-credential.js";
import type { DashboardSession, NotifyLogEntry } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { usageToTotals } from "@blackbelt-technology/pi-dashboard-shared/usage-totals.js";
import { VAULT_DELIVERY_FEATURE } from "@blackbelt-technology/pi-dashboard-shared/vault-delivery.js";
import { createAgentConfirmRegistry } from "./access/agent-confirm-registry.js";
import { handlePathGrantRequest } from "./access/agent-grant.js";
import { handlePathGateRefusal, handlePathYoloRequest } from "./access/agent-yolo.js";
import { announceableGrantStoreId } from "./access/grant-store-id.js";
import { recordRefusal } from "./access/refusal-ledger.js";
import { type PendingAttachment, prepareEventForIngest } from "./attachments/attachment-ingest.js";
import { createAttachmentResolver } from "./attachments/attachment-resolver.js";
import { AUTO_NAME_OUTCOMES, autoNameOutcomes } from "./auto-name-outcome-store.js";
import { choiceToSpawnOptions, resolveSpawnChoice } from "./browser-handlers/spawn-choice.js";
import { sendPromptExplainingBtwRefusal as sendPromptWithBtwGate } from "./btw-gate.js";
import { createCanvasAccumulator } from "./canvas/canvas-accumulator.js";
import { handleCanvasServerDeclare } from "./canvas/canvas-server-declare.js";
import { readEffectiveCanvasTypes } from "./canvas/canvas-settings.js";
import type { DirectoryService } from "./directory-service.js";
import { captureLifecycleTimestamp } from "./embed-lifecycle/lifecycle-event-capture.js";
import { noteBridgeClosed, noteBridgeConnected, noteHeartbeat, noteLiveLifecycle } from "./rpc-keeper/reload-liveness.js";
import { composeWorktreePayload } from "./git-worktree/git-worktree-compose.js";
import { decideDashboardSource } from "./lifecycle/dashboard-source-decision.js";
import { bridgeReserverKey, handlePreviewPathRelease, handlePreviewPathRequest } from "./live-server/preview-path-bridge.js";
import { attachRenameTarget, isNameAutoSetFromAttachment } from "./openspec/proposal-attach-naming.js";
import {
  dropCatalogueForSession,
  invalidateCatalogue,
  setCatalogueForSession,
  setModelsForSession,
} from "./package/provider-catalogue-cache.js";
import type { BrowserGateway } from "./pairing/browser-gateway.js";
import { fromLegacyPromptRequest } from "./pairing/notify-log.js";
import type { PendingForkRegistry } from "./pending/pending-fork-registry.js";
import type { EventStore } from "./persistence/memory-event-store.js";
import type { PreferencesStore } from "./persistence/preferences-store.js";
import type { GatewayConn, PiGateway } from "./pi/pi-gateway.js";
import { computePiBelowFloor, serverPiMinimum } from "./pi/pi-version-skew.js";
import { sessionCommandRegistry } from "./pi/session-skill-registry.js";
import { createPluginOwnership, type PluginOwnership } from "./plugin-ownership.js";
import { getPluginPolicyRegistry } from "./plugin-policy-registry.js";
import { buildPreferencesUpdate } from "./preferences-relay.js";
import { scheduleProjectSeed } from "./project-seed.js";
import { routeReloadFeedback } from "./rpc-keeper/dispatch-reload.js";
import { normalizeWindow, reconcileWindow, type WindowFields, windowFieldsOf } from "./session/context-window.js";
import {
  customEventTypeOfEvent,
  isGroupableCustomEvent,
  stampEventGroup,
} from "./session/custom-event-group-annotation.js";
import type { UnreadTriggerSnapshot } from "./session/event-status-extraction.js";
import { classifyUnreadReason, extractSessionUpdates, isActivityEvent, isUnreadTrigger, reconcileAgentLiveness } from "./session/event-status-extraction.js";
import { createReplayState, decideSkipWipe, type ReplayState, validLeafEntryId } from "./session/hydration-state.js";
import { createInFlightToolCalls, type InFlightToolCalls } from "./session/in-flight-tool-calls.js";
import type { SessionManager } from "./session/memory-session-manager.js";
import { buildAutoNameRestore, guardBridgeNameClaim, systemRenameUpdates } from "./session/name-provenance.js";
import { findOpenToolCalls, synthesizeSessionEndedEnd } from "./session/open-tool-calls.js";
import {
  attachedStillExistsInCandidateRoots,
  localityGateAllows,
  resolveChangeLocality,
} from "./session/openspec-locality.js";
import { resolvePidTarget, sanitizePidNamespace } from "./session/pid-target.js";
import { applyPluginRef } from "./session/plugin-refs.js";
import type { RemoteTranscriptStore } from "./session/remote-transcript-store.js";
import type { ReplayExitCause } from "./session/replay-exit-controller.js";
import { resolveOrderKey } from "./session/resolve-order-key.js";
import { seedDiscoveredHistory } from "./session/seed-discovered-history.js";
import { getServerPidContext } from "./session/server-pid-context.js";
import type { SessionOrderManager } from "./session/session-order-manager.js";
import type { ViewedSessionTracker } from "./session/viewed-session-tracker.js";
import { keeperOptsFromSpawnResult } from "./spawn-process/headless-pid-registry.js";
import { linkRegisterToSpawn } from "./spawn-process/link-register.js";
import { buildPidIndex, classifyProcesses } from "./spawn-process/process-classifier.js";
import { spawnPiSession } from "./spawn-process/process-manager.js";
import { armSpawnWatchdog } from "./spawn-process/spawn-register-watchdog.js";
import {
  buildEmptyActionableLogLine,
  buildModelErrorLogLine,
  extractModelTurnError,
} from "./spawn-process/spawned-turn-log.js";

/**
 * `true` iff `changeName` appears in the cwd's authoritative OpenSpec poll
 * cache. Returns `true` when the poll cache is absent / not yet initialized
 * (unknown → conservative: keep manual-attachment semantics). Returns
 * `false` only when poll data is authoritative AND omits the name
 * (archived/deleted) — the deleted-proposal bypass. Reads in-memory cache;
 * never triggers a poll.
 * See change: replace-proposal-dialog-with-race-handling.
 */
function openSpecChangeExistsInCache(
  directoryService: DirectoryService,
  cwd: string,
  changeName: string,
): boolean {
  const data = directoryService.getOpenSpecData(cwd);
  if (!data || !data.initialized) return true;
  return data.changes.some((c) => c.name === changeName);
}

/**
 * Server-side opt-in flag (`STRICT_SPAWN_CORRELATION=1`) that suppresses
 * the legacy cwd-FIFO source-stamp fallback. Read once at module init
 * because env vars don't change at runtime in normal operation; tests
 * that need to flip it should re-import or use vi.stubEnv before module
 * load.
 * See change: fix-dashboard-spawn-correlation-by-token.
 */
const STRICT_SPAWN_CORRELATION =
  process.env.STRICT_SPAWN_CORRELATION === "1";

export interface EventWiringDeps {
  sessionManager: SessionManager;
  /**
   * Replay-mode controller + hydration/register bookkeeping shared with the
   * browser gateway. Created internally when absent.
   * See change: fix-large-session-resume-replay.
   */
  replayState?: ReplayState;
  /**
   * Live-only in-flight tool-call hint shared with the tool-result route
   * (`202` vs `404`). Created internally when absent.
   * See change: distinguish-tool-result-pending-vs-gone (D2).
   */
  inFlightToolCalls?: InFlightToolCalls;
  /**
   * Lazy YOLO verdict for an agent-path-gate would-prompt call. Absent (YOLO not
   * constructed yet) → every `path_yolo_request` declines.
   * See change: yolo-covers-agent-path-gate.
   */
  decideAgentPath?: (path: string) => "auto-allow" | "refused-by-prior-refusal" | null;
  /**
   * Retention for remote sessions' transcripts (D12). Optional: a wiring
   * without it simply does not retain, which is the correct degradation for
   * tests and minimal wirings — never a crash on an unexpected chunk.
   * See change: add-pi-gateway-transport-identity (task 11.6).
   */
  remoteTranscriptStore?: RemoteTranscriptStore;
  eventStore: EventStore;
  /**
   * Optional display-fit pool. When provided, inline image attachments are
   * stripped to a bounded placeholder before the row event is stored, and the
   * fitted derivative follows as its own `attachment_fitted` event. When
   * absent (tests, minimal wirings) events pass through untouched.
   * See change: fit-attachments-for-display (tasks 5.2, 5.3).
   */
  fitWorkerPool?: import("./attachments/fit-worker-pool.js").FitWorkerPool;
  piGateway: PiGateway;
  browserGateway: BrowserGateway;
  sessionOrderManager: SessionOrderManager;
  /** Source of pinned directories so order-map keys resolve via
   *  `resolveOrderKey` (parent repo for worktree sessions).
   *  See change: simplify-session-card-ordering. */
  preferencesStore: PreferencesStore;
  /** Live gate accessors for status-transition placement. Read fresh per
   *  event so Settings toggles apply without restart.
   *  See change: simplify-session-card-ordering. */
  isCompletedFirst?: () => boolean;
  isQuestionFirst?: () => boolean;
  pendingForkRegistry: PendingForkRegistry;
  directoryService: DirectoryService;
  knownSessionIds: Set<string>;
  pendingDashboardSpawns: Map<string, number>;
  /**
   * Optional pending-attach registry. When provided, the wiring consumes a
   * pending intent on each `session_register` and applies the attach +
   * auto-rename. See change: add-folder-task-checker-and-spawn-attach.
   */
  pendingAttachRegistry?: import("./pending/pending-attach-registry.js").PendingAttachRegistry;
  /**
   * Optional pending-initial-prompt registry. When provided, the wiring
   * consumes a pending prompt on each `session_register` and dispatches it as
   * the session's first `send_prompt` (e.g. `/skill:project-init` from the
   * no-hook Initialize button). See change: project-init-skill-and-profiles.
   */
  pendingInitialPromptRegistry?: import("./pending/pending-initial-prompt-registry.js").PendingInitialPromptRegistry;
  /**
   * Optional pending-worktree-base registry. When provided, the wiring
   * consumes a pending base ref on each `session_register` and persists
   * it to the session's `.meta.json` sidecar + stamps the in-memory
   * `DashboardSession.gitWorktreeBase` so a later `git_info_update`
   * composes `gitWorktree.base` correctly.
   * See change: add-worktree-spawn-dialog.
   */
  pendingWorktreeBaseRegistry?: import("./pending/pending-worktree-base-registry.js").PendingWorktreeBaseRegistry;
  /**
   * Optional unified token-keyed pending-plugin-ref registry. When provided, a
   * `session_register` resolves (by spawn token) the opaque `pluginRef` a
   * plugin (or a first-party feature spawning in core) filed before the spawn
   * await, promotes it onto the linked `headlessPidRegistry` entry, merges its
   * owned keys onto the session (+ `.meta.json`), applies the core-owned
   * lifecycle (`recover` / `finalizeOnSocketClose`), then notifies the owning
   * plugin. cwd never confers ownership. See change: detach-automation-goal-from-core.
   */
  pendingPluginRefRegistry?: import("./pending/pending-plugin-ref-registry.js").PendingPluginRefRegistry;
  /**
   * Optional token-keyed pending principal-owner registry (§6.2 / D11). When
   * provided, a `session_register` resolves (by spawn token) the human owner a
   * trusted spawn road filed before the spawn await, stamps the in-memory
   * `DashboardSession.principalOwner`, and persists it to `.meta.json`. Token-
   * keyed only — cwd never confers ownership.
   */
  pendingPrincipalOwnerRegistry?: import("./pending/pending-principal-owner-registry.js").PendingPrincipalOwnerRegistry;
  /**
   * Owner-notify seam. When provided, a resolved session's owning plugin is
   * handed its own `pluginRef` + sessionId — BEFORE first-event forwarding and
   * pending-prompt dispatch. See change: detach-automation-goal-from-core.
   */
  dispatchPluginSessionResolved?: (
    ownerId: string,
    sessionId: string,
    pluginRef: Record<string, unknown>,
  ) => void;
  /**
   * Optional viewed-session tracker. When provided, the wiring evaluates
   * `isUnreadTrigger(...)` on each forwarded event and stamps
   * `session.unread = true` for sessions no browser is currently viewing.
   * See change: session-card-unread-stripes.
   */
  viewedSessionTracker?: ViewedSessionTracker;
  /**
   * Optional push fan-out. Called from `stampUnreadIfTriggered` on every
   * qualifying live trigger (fire-and-forget, never awaited). Push requires
   * `viewedSessionTracker` too: the helper returns early without it.
   * See change: add-server-push-notifications.
   */
  pushDispatcher?: import("./push/push-dispatcher.js").PushDispatcher;
  /**
   * Optional client-correlation registry. When provided, the wiring
   * consumes the requestId for the resolved spawnToken after a successful
   * three-tier link and surfaces it on `session_added` as `spawnRequestId`,
   * letting the client auto-select / dismiss its placeholder by exact
   * correlation. See change: spawn-correlation-token.
   */
  pendingClientCorrelations?: import("./pending/pending-client-correlations.js").PendingClientCorrelations;
  /**
   * Optional pending-prompt-ack registry. When provided, a bridge
   * `prompt_received` carrying a `promptId` marks that REST prompt delivered,
   * and a `session_unregister` evicts everything still in flight for the id.
   * See change: fix-spawn-correlation-ttl-coupling (D7).
   */
  pendingPromptAcks?: import("./pending/pending-prompt-acks.js").PendingPromptAcks;
  /**
   * Optional plugin pi-message dispatcher. When provided, every
   * `plugin_pi_message` envelope forwarded from a plugin bridge entry is
   * routed to plugin-server handlers registered via
   * `ServerPluginContext.registerPiHandler(messageType, handler)`.
   * See change: add-goal-continuation-plugin.
   */
  dispatchPluginPiMessage?: (messageType: string, msg: unknown, sessionId: string) => void;
  /** Bridge reserve-path pair (D9); absent ⇒ a request is answered "no reservation". */
  previewPathBridge?: () => import("./live-server/preview-path-bridge.js").PreviewPathBridgeDeps | undefined;
  /** Private plugin request lane. See change: expose-plugin-credential-and-oauth-seams (D7). */
  dispatchPluginRequest?: (sessionId: string, msg: PluginRequestMessage, conn?: GatewayConn) => void;
  /**
   * Optional raw pi-event fan-out. When provided, every forwarded
   * `event_forward` event is delivered to plugin-server subscribers
   * registered via `ServerPluginContext.onEvent(handler)`.
   * See change: add-goal-continuation-plugin.
   */
  dispatchPluginRawEvent?: (sessionId: string, event: unknown) => void;
  /**
   * Manifest-derived plugin ownership (event types + claimed tools); `server.ts`
   * passes the loaded plugin manifests. Absent ⇒ nothing is owned (unit rigs).
   * See change: move-subagents-to-plugin (D1).
   */
  pluginOwnership?: PluginOwnership;
  /**
   * Fan a session-end (unregister) out to plugin
   * `ServerPluginContext.onSessionEnded` subscribers. Fired from
   * `sessionManager.onUnregister` — the transport-independent death signal.
   * See change: finalize-automation-run-on-session-death.
   */
  dispatchPluginSessionEnded?: (sessionId: string) => void;
  /**
   * Fan EVERY end transition of `sessionManager.onEnded` (unregister, status set
   * to ended, end-reason re-fire; never a `movedTo` relocation) out to plugin
   * `ServerPluginContext.onSessionStatusEnded` subscribers. Handlers are
   * idempotent. See change: move-subagents-to-plugin (D4).
   */
  dispatchPluginSessionStatusEnded?: (sessionId: string) => void;
  /**
   * A session's bridge registered with `cwd` — drives local-scope plugin detection for a cwd not
   * yet scanned. See change: decouple-plugins-from-core (task 5.9).
   */
  dispatchSessionRegisteredCwd?: (cwd: string) => void;
  /**
   * Optional eager liveness stamping. When both provided, the wiring stamps
   * `{ live:true, liveEpoch }` into a session's `.meta.json` once per
   * activation (first live activity event under the current epoch), via the
   * eager (non-debounced) write path, so an unclean host shutdown leaves a
   * recoverable marker on disk. See change: reopen-sessions-after-shutdown.
   */
  metaPersistence?: import("./persistence/meta-persistence.js").MetaPersistence;
  liveEpoch?: number;
  /**
   * Settles pending `/api/git/commit-draft` requests when the bridge replies
   * with `git_commit_draft_result`. See change:
   * add-session-uncommitted-indicator-and-commit.
   */
  commitDraftRelay?: import("./commit-draft-relay.js").CommitDraftRelay;
  /**
   * Optional resolver for custom chat rows: the wiring stamps the resolved
   * `groupId` onto `custom_entry` / custom `message_end` events BEFORE ingest
   * so the persisted + broadcast events carry it (design D1). Resolution runs
   * off-thread (design D3); absent → rows are treated as `other` by the
   * client. When omitted (minimal wirings/tests) events pass unannotated.
   * See change: add-custom-event-group-filters.
   */
  customEventGroupResolver?: import("./session/custom-event-group-resolver.js").CustomEventGroupResolver;
  /**
   * Archive index. Consumed in `onUnregister` to complete an idle-alive
   * archive on the ended transition. See change: archive-sessions-lazy-load.
   */
  sessionArchive?: import("./session/session-archive.js").SessionArchive;
  /** One-shot idle-alive archive intents. See change: archive-sessions-lazy-load. */
  pendingArchiveIntents?: import("./pending/pending-archive-intent-registry.js").PendingArchiveIntentRegistry;
  /**
   * Auto-archive sweeper. The `onEnded` owner hands every ended transition to
   * `scheduleServiceArchive` (graced on-end archive of `archiveOnEnd`
   * sessions). See change: archive-service-sessions-on-end.
   */
  archiveSweeper?: Pick<import("./session/archive-sweeper.js").ArchiveSweeper, "scheduleServiceArchive">;
  /**
   * Every bridge (re-)register with its reported extension identity — the D8
   * convergent-reload guard. See change: electron-runtime-overlay-updates.
   */
  onBridgeRegister?: (
    sessionId: string,
    identity: import("@blackbelt-technology/pi-dashboard-shared/protocol.js").BridgeExtensionIdentity | undefined,
    sessionFile?: string,
  ) => void;
  /**
   * Hub half of credential-vault env delivery. Absent in minimal wirings: the
   * hub then advertises no `vault-delivery` feature and ignores vault frames.
   * See change: add-credential-vault.
   */
  vaultDelivery?: import("./vault/vault-delivery-hub.js").VaultDeliveryHub;
  /**
   * In-memory sudo credential relay. Absent in minimal wirings: a helper
   * request is then refused at once (never left to wait out its timeout).
   * See change: add-sudo-credential-prompt.
   */
  sudoCredential?: import("./sudo-credential/relay.js").SudoCredentialRelay;
  /** In-memory relay of command-line sign-ins. Absent in minimal wirings: not advertised. See change: add-mid-turn-tool-oauth. */
  cliSignIn?: import("./cli-sign-in/relay.js").CliSignInRelay;
}

/** A bridge-supplied notify `ts` is kept only when finite and > 0. See change: collapse-and-order-notify-rows. */
function isValidNotifyTs(ts: unknown): ts is number {
  return typeof ts === "number" && Number.isFinite(ts) && ts > 0;
}

/**
 * Wire up all event forwarding from pi gateway to browser gateway.
 * Sets piGateway.onEvent and sessionManager.onUnregister.
 */

const NO_PLUGINS: readonly never[] = [];

export function wireEvents(deps: EventWiringDeps): void {
  const {
    sessionManager,
    remoteTranscriptStore,
    eventStore,
    fitWorkerPool,
    dispatchPluginSessionEnded,
    dispatchPluginSessionStatusEnded,
    dispatchSessionRegisteredCwd,
    piGateway,
    browserGateway,
    sessionOrderManager,
    preferencesStore,
    isCompletedFirst,
    isQuestionFirst,
    pendingForkRegistry,
    directoryService,
    knownSessionIds,
    pendingDashboardSpawns,
    pendingAttachRegistry,
    pendingInitialPromptRegistry,
    pendingWorktreeBaseRegistry,
    pendingPluginRefRegistry,
    pendingPrincipalOwnerRegistry,
    dispatchPluginSessionResolved,
    viewedSessionTracker,
    pushDispatcher,
    pendingClientCorrelations,
    pendingPromptAcks,
    dispatchPluginPiMessage,
    dispatchPluginRequest,
    dispatchPluginRawEvent,
    metaPersistence,
    liveEpoch,
    commitDraftRelay,
    sessionArchive,
    pendingArchiveIntents,
    archiveSweeper,
    customEventGroupResolver,
  } = deps;
  const inFlightToolCalls = deps.inFlightToolCalls ?? createInFlightToolCalls();
  const pluginOwnership = deps.pluginOwnership ?? createPluginOwnership(() => NO_PLUGINS);
  const replayState = deps.replayState ?? createReplayState();
  const replayController = replayState.controller;
  const hydration = replayState.hydration;
  // Session removal (archive) frees the hint; the store frees its own record.
  sessionManager.onRemoved = (sessionId) => {
    inFlightToolCalls.clear(sessionId);
    replayController.release(sessionId);
    hydration.forget(sessionId);
    browserGateway.breakdownRelay.forget(sessionId);
  };

  // Once-per-activation guard for the eager liveness marker: maps sessionId
  // → epoch already stamped. Prevents a fresh atomic write on every event.
  // See change: reopen-sessions-after-shutdown.
  const stampedLiveEpoch = new Map<string, number>();

  // Agent path gate (change: ask-agent-file-access-in-chat).
  // Confirm registry: first-sight record of `agent-path-gate-confirm` prompts a
  // later `path_grant_request` must bind to.
  const agentConfirmRegistry = createAgentConfirmRegistry({
    getTtlMs: () => {
      try {
        return Math.max(1, loadConfig().agentPathGate.timeoutSeconds) * 1000;
      } catch {
        return 120_000;
      }
    },
  });
  const FILE_ACCESS_KINDS = ["agent-path-gate", "agent-path-gate-confirm"] as const;
  /**
   * Re-derive `awaitingFileAccess` from the pending-prompt registry (live,
   * replayed and resynced prompts all land there) and broadcast only on change.
   * `currentTool` is deliberately untouched (D7).
   */
  function syncAwaitingFileAccess(sessionId: string): void {
    const session = sessionManager.get(sessionId);
    if (!session) return;
    const awaiting = browserGateway.hasPendingPromptKind(sessionId, FILE_ACCESS_KINDS);
    if ((session.awaitingFileAccess ?? false) === awaiting) return;
    sessionManager.update(sessionId, { awaitingFileAccess: awaiting });
    browserGateway.broadcastSessionUpdated(sessionId, { awaitingFileAccess: awaiting });
  }

  /**
   * Deferred order-key re-resolution. A worktree session registers BEFORE
   * its group identity (`gitWorktree.mainPath`)
   * arrives, so its id is inserted under the raw cwd key. Once a later
   * `git_info_update` establishes that identity, the
   * resolved key changes from the raw cwd to the parent key. This moves the
   * id to the FRONT of the resolved key (matching the "new session at top"
   * intent \u2014 the just-spawned session takes the placeholder's slot), prunes
   * the stale key when empty, and broadcasts a single `sessions_reordered`.
   * No-op when the key is unchanged (guarded by `rekey`).
   * See change: fix-worktree-spawn-placeholder-and-ordering.
   */
  function maybeRekeyOrder(sessionId: string, oldOrderKey: string | undefined): void {
    if (!oldOrderKey) return;
    const session = sessionManager.get(sessionId);
    if (!session) return;
    const pinned = preferencesStore.getPinnedDirectories();
    const newOrderKey = resolveOrderKey(session, pinned);
    if (newOrderKey === oldOrderKey) return;
    sessionOrderManager.rekey(oldOrderKey, newOrderKey, sessionId, { toFront: true });
    const validIds = new Set(
      sessionManager.listAll()
        .filter((s) => resolveOrderKey(s, pinned) === newOrderKey)
        .map((s) => s.id),
    );
    browserGateway.broadcastToAll({
      type: "sessions_reordered",
      cwd: newOrderKey,
      sessionIds: sessionOrderManager.getOrder(newOrderKey, validIds),
    });
    // This is where a worktree's PARENT folder key first becomes known — it was
    // not derivable at registration time. Refresh its HEAD rather than waiting
    // a full poll interval. See change: fix-folder-header-worktree-branch-leak.
    directoryService.refreshFolderHeadsForEnteringKeys?.();
  }

  // Phase 2 of the two-phase attachment render. Shared with the replay path
  // (subscription-handler) so the two cannot drift.
  // See change: fit-attachments-for-display (task 5.3, test-plan #F3 #X7).
  const attachmentResolver = fitWorkerPool
    ? createAttachmentResolver({
        eventStore,
        fitWorkerPool,
        emit: (sessionId, seq, event) => browserGateway.broadcastEvent(sessionId, seq, event),
      })
    : null;

  async function resolvePendingAttachments(
    sessionId: string,
    pending: PendingAttachment[],
  ): Promise<void> {
    await attachmentResolver?.resolve(sessionId, pending);
  }

  // Broadcast placeholder session to browsers when auto-created from early events
  piGateway.onSessionCreated = (sessionId) => {
    const session = sessionManager.get(sessionId);
    if (session) {
      browserGateway.broadcastSessionAdded(session);
    }
  };

  // Consume any pending spawn-with-attach intent for the registering session.
  // See change: add-folder-task-checker-and-spawn-attach.
  //
  // Also consume any pending worktree-base intent (set by the
  // WorktreeSpawnDialog after a successful POST /api/git/worktree) and
  // persist it to the session's .meta.json. See change:
  // add-worktree-spawn-dialog.
  // D5 — when the LAST bridge disconnects, the held catalogue snapshot is no
  // longer backed by a connected session and is invalidated, so the
  // catalogue-ready signal (GET /api/provider-auth/catalogue-ready) stays
  // truthful: `latest` used to be assigned-only and reported ready forever
  // after the first push. `getConnectedSessionIds` filters on OPEN readyState,
  // so a closed socket stops counting even while its reconnect-grace session
  // is still registered. One session remaining keeps the snapshot.
  // See change: redesign-providers-settings-page.
  // Catalogues are held per connection: a disconnect drops that connection's
  // entry (the reconnect state sync restores it). See change:
  // package-registered-provider-loading (D6).
  piGateway.onDisconnect = (disconnectedSessionId) => {
    const remaining = piGateway.getConnectedSessionIds();
    if (remaining.length === 0) {
      invalidateCatalogue();
    } else if (disconnectedSessionId) {
      dropCatalogueForSession(disconnectedSessionId, remaining);
    }
    // Arm the side-thread bridge-lost grace (10 s, then the in-flight turn is
    // marked interrupted). See change: add-btw-side-thread (D8).
    if (disconnectedSessionId) browserGateway.btwRelay.onBridgeLost(disconnectedSessionId);
    // Observed socket close: the 120 s disconnected-busy window of the reload
    // busy rule is measured from here. See change: fix-reload-during-run (D4).
    if (disconnectedSessionId) {
      noteBridgeClosed(
        disconnectedSessionId,
        Date.now(),
        browserGateway.headlessPidRegistry.getPid(disconnectedSessionId) !== undefined,
      );
    }
    // A gate prompt cannot be answered through a closed bridge: drop the derived
    // flag now; the replay exit re-derives it from the replayed prompts.
    // See change: ask-agent-file-access-in-chat (D7).
    // The prompt cannot be answered through a closed bridge: dismiss it on every
    // browser and clear the cache metadata. See change: add-sudo-credential-prompt (D9).
    if (disconnectedSessionId) deps.sudoCredential?.onBridgeDisconnect(disconnectedSessionId);
    // A sign-in waits 60 s for its session. See change: add-mid-turn-tool-oauth (D4).
    if (disconnectedSessionId) deps.cliSignIn?.onBridgeDisconnect(disconnectedSessionId);
    // An unbound base reservation dies with its bridge session (D9).
    if (disconnectedSessionId) deps.previewPathBridge?.()?.reserve.store.dropReservationsBy(bridgeReserverKey(disconnectedSessionId));
    if (disconnectedSessionId && sessionManager.get(disconnectedSessionId)?.awaitingFileAccess) {
      sessionManager.update(disconnectedSessionId, { awaitingFileAccess: false });
      browserGateway.broadcastSessionUpdated(disconnectedSessionId, { awaitingFileAccess: false });
    }
  };

  piGateway.onSessionRegistered = (sessionId, cwd) => {
    // Registration wins over the archive: a bridge reattaching an archived id
    // drops its index row + broadcasts the decremented count before the live
    // registration is reflected. See change: archive-sessions-lazy-load.
    sessionArchive?.onBridgeRegister(sessionId);
    dispatchSessionRegisteredCwd?.(cwd);
    // A session's cwd is a project the dashboard now knows about: seed the pi
    // project defaults it lacks (deferred, gap-fill only, memoized per config
    // root). Local registrations only: a remote bridge's cwd names a path on
    // ANOTHER host. See change: auto-seed-project-defaults.
    if (!sessionManager.get(sessionId)?.originDeviceId) scheduleProjectSeed(cwd);
    // ── attachProposal arm ───────────────────────────────────────────────
    let attachConsumed = false;
    if (pendingAttachRegistry) {
      const changeName = pendingAttachRegistry.consume(cwd);
      if (changeName) {
        attachConsumed = true;
        // Lazy import to avoid a circular type dep at module load.
        void import("./browser-handlers/session-meta-handler.js").then(({ applyAttachProposal }) => {
          applyAttachProposal(sessionId, changeName, {
            sessionManager,
            piGateway,
            broadcast: (msg) => {
              if (msg.type === "session_updated") {
                browserGateway.broadcastSessionUpdated(msg.sessionId, msg.updates);
              }
            },
          });
        });
      }
    }

    // ── attachProposal replay arm ─────────────────────────────────────────
    // When no pending spawn-with-attach intent fired (the common
    // dashboard-restart reattach case), replay the in-memory session's
    // current attachedProposal so the reattaching bridge syncs state. Push
    // the explicit value INCLUDING null: a detach that happened while no
    // bridge owned the session no-oped its push, so a reattaching bridge with
    // a stale persisted attachedChange must be cleared. The registry branch
    // above already pushed for the spawn-with-attach case, so skip then to
    // avoid a redundant send. See change: inject-session-context-into-agent.
    if (!attachConsumed) {
      const session = sessionManager.get(sessionId);
      if (session) {
        const attached =
          typeof session.attachedProposal === "string" && session.attachedProposal.length > 0
            ? session.attachedProposal
            : null;
        void import("./browser-handlers/session-meta-handler.js").then(({ pushAttachProposalChanged }) => {
          pushAttachProposalChanged({ piGateway }, sessionId, attached);
        });
      }
    }

    // ── gitWorktreeBase arm ───────────────────────────────────────────────
    if (pendingWorktreeBaseRegistry) {
      const base = pendingWorktreeBaseRegistry.consume(cwd);
      if (base) {
        // Stamp the in-memory session so a later git_info_update composes
        // gitWorktree.base correctly (see composeWorktreePayload).
        sessionManager.update(sessionId, { gitWorktreeBase: base });
        // Persist to .meta.json so the value survives server restart.
        // best-effort: a missing/unwritable sidecar should not break the
        // session register flow.
        const session = sessionManager.get(sessionId);
        if (session?.sessionFile) {
          try {
            mergeSessionMeta(session.sessionFile, { gitWorktreeBase: base });
          } catch (err) {
            console.warn(
              `[event-wiring] failed to persist gitWorktreeBase to .meta.json for ${sessionId}:`,
              err,
            );
          }
        }
        // Broadcast immediately so the WORKSPACE-subcard pill picks up the
        // `base` even before the next git_info_update arrives. We don't
        // know gitWorktree.mainPath / .name yet (bridge sends those
        // separately in git_info_update), but stamping gitWorktreeBase on
        // the wire is harmless — clients ignore it (see composeWorktreePayload).
        browserGateway.broadcastSessionUpdated(sessionId, { gitWorktreeBase: base });
      }
    }

    // NOTE: the initial-prompt arm AND plugin-ref resolution (automation
    // classification, goal linking, any third-party ownership) both moved to
    // the onEvent `session_register` branch. Resolution must run AFTER
    // `linkByToken` binds the registry entry's sessionId (a prerequisite for
    // the token-keyed unified pending store); the initial-prompt dispatch
    // moved with it so owner-notify + ref resolution precede any pending-prompt
    // dispatch (task 3.1). See change: detach-automation-goal-from-core.

    // Push the current auto-naming preference to the freshly-registered bridge
    // so it gates naming on the right value from its first turn (config push,
    // register arm). Change arm is the PATCH route broadcast.
    // See change: add-auto-session-naming.
    // Full snapshot (auto-naming + Claude subscription compat).
    // See change: retire-anthropic-messages-bridge (design D3).
    piGateway.sendToSession(sessionId, buildPreferencesUpdate(preferencesStore));

    // Announce which grant store this dashboard writes (re-read every time, never
    // cached) so the bridge's path gate can decide whether "Always allow" is
    // honest. See change: ask-agent-file-access-in-chat (D3).
    {
      // Always sent: `features` advertises server capabilities (`path-yolo`);
      // `grantStoreId` only when announceable. See change: yolo-covers-agent-path-gate.
      const grantStoreId = announceableGrantStoreId();
      piGateway.sendToSession(sessionId, {
        type: "dashboard_identity",
        ...(grantStoreId ? { grantStoreId } : {}),
        features: ["path-yolo", ...(deps.vaultDelivery ? [VAULT_DELIVERY_FEATURE] : []), SUDO_CREDENTIAL_FEATURE, ...(deps.cliSignIn ? [CLI_SIGN_IN_FEATURE] : []), REPLAY_PLAN_FEATURE],
      });
    }

    // Restore the persisted auto-namer stop state AND the session-owned name
    // provenance to the bridge, so a permanent stop and the auto/system/user
    // provenance survive a PROCESS restart / session resume. Provenance comes
    // from the SESSION (never the bridge-persisted state fields), and a stop
    // without `stopCause` (a `user`-latch artefact) is cleared when provenance
    // is not `user`. See change: fix-auto-naming-reasoning-model (design D7);
    // investigate-auto-name-provenance-relabel (D4).
    const restoreMsg = buildAutoNameRestore(sessionManager.get(sessionId));
    if (restoreMsg) piGateway.sendToSession(sessionId, restoreMsg);

    // NOTE: goal-driver linking moved to the onEvent `session_register` branch
    // (after `linkByToken`) so the strong token→goalId path can run — the
    // registry entry's `sessionId` is only set by `linkByToken`, which fires
    // AFTER this `onSessionRegistered` callback. See change:
    // add-goal-session-supervisor (Correlation).
  };


  // Broadcast session ended to browsers when sessions are unregistered
  sessionManager.onEnded = (sessionId) => {
    const session = sessionManager.get(sessionId);
    // A dead session keeps no host-pressure tracking. The gateway's own exit
    // paths clear themselves, but a MANAGER-driven ending with the bridge
    // socket still open (reload-spawn failure, zombie normalization, move)
    // reaches none of them, and would leave the entry plus both timers alive.
    // Fires on the EXACT transition from BOTH seams, like the write below.
    // See change: fix-false-unresponsive-badge.
    piGateway.clearHostPressure(sessionId);
    // The eager, durable write point for the terminal `closedReason` (design
    // D2). Fires on the EXACT transition from BOTH seams, so an `update()`-based
    // ending (reload-spawn failure, zombie normalization, move) persists its
    // reason too — `onUnregister` below only covers the unregister seam, and the
    // routine `onChange` save is a full `.meta.json` overwrite that does not
    // enumerate the field. See change: stop-discarding-known-session-state.
    if (metaPersistence && session?.sessionFile) {
      const closedReason = session.closedReason ?? "unknown";
      // Shutdown-window evidence: an explicit bridge unregister (pi exited
      // gracefully — possibly because the host is shutting down) records the
      // boot it ENDED in plus `endedAt`, atomically, so cold start can match it
      // against that boot's exit. Any other ending (heartbeat, history,
      // manual, spawn failure, relocation) or a refined reason writes no
      // `liveEpoch`. See change: fix-recovery-pi-signal-unregister (D2).
      const evidence =
        liveEpoch !== undefined &&
        closedReason === "unknown" &&
        session.movedTo === undefined &&
        session.endedAt !== undefined &&
        sessionManager.wasEndedByBridgeUnregister(sessionId);
      metaPersistence.setLiveness(session.sessionFile, {
        live: false,
        closedReason,
        ...(evidence ? { liveEpoch, endedAt: session.endedAt } : {}),
      });
    }

    // Terminate every tool card the dying session left open, by writing
    // synthesized terminal events into its own stream (design D1): the
    // reducer's existing arms then heal live AND on every replay, and a second
    // `onEnded` (a later `closedReason` change) finds nothing open, so
    // idempotence comes from the store rather than a flag. A claimed tool's
    // identity fields come from its plugin's store policy; open background
    // work of a plugin is healed by that plugin through
    // `ctx.onSessionStatusEnded` below (move-subagents-to-plugin D3/D4).
    //
    // A relocation is not a death: `movedTo` means the calls are still running
    // on the destination instance, which could never correct the lie.
    // See change: heal-orphaned-tool-cards-on-session-end.
    if (session && session.movedTo === undefined) {
      const stored = eventStore.getEvents(sessionId, 1);
      const now = Date.now();
      const healEvents = findOpenToolCalls(stored, (toolName, update) =>
        getPluginPolicyRegistry().resolveToolStorePolicy(toolName)?.identity?.(update),
      ).map((call) => synthesizeSessionEndedEnd(call, now));
      for (const healEvent of healEvents) {
        const seq = eventStore.insertEvent(sessionId, healEvent);
        if (!replayingSessions.has(sessionId)) {
          browserGateway.broadcastEvent(sessionId, seq, healEvent);
        }
      }
      // Every end transition of this seam (also status-ended, reason re-fire):
      // plugins heal their own open work. Skipped for a relocation (movedTo).
      // See change: move-subagents-to-plugin (D4).
      dispatchPluginSessionStatusEnded?.(sessionId);
    }
    // Nothing is running in an ended session. See change:
    // distinguish-tool-result-pending-vs-gone (D2).
    inFlightToolCalls.clear(sessionId);

    // Graced on-end archive of a session its plugin declared disposable. The
    // sweeper re-validates at fire time and is idempotent per id, so a
    // `closedReason` re-fire is harmless. See change: archive-service-sessions-on-end.
    archiveSweeper?.scheduleServiceArchive(sessionId);
  };

  sessionManager.onUnregister = (sessionId) => {
    // A dead session has no env to withdraw from and must not receive pushes.
    deps.vaultDelivery?.forget(sessionId);
    deps.sudoCredential?.forgetSession(sessionId);
    deps.cliSignIn?.onSessionEnded(sessionId);
    // Turn-boundary reset (change: auto-canvas): a terminated session must not
    // leave stale candidates behind. No settle broadcast on termination.
    canvasAccumulator.resetTurn(sessionId);
    // Nothing can acknowledge an in-flight prompt for a session that just died.
    // This is the TRANSPORT-INDEPENDENT death signal, so it also covers the
    // manager-driven unregister paths (heartbeat expiry, run termination,
    // reap) that never produce an inbound `session_unregister` message.
    // See change: fix-spawn-correlation-ttl-coupling (D7).
    pendingPromptAcks?.evictSession(sessionId);
    // The side-thread cache (and its grace timer) dies with the session.
    // See change: add-btw-side-thread (D8).
    browserGateway.btwRelay.forget(sessionId);
    browserGateway.breakdownRelay.forget(sessionId);
    const session = sessionManager.get(sessionId);
    if (session) {
      // Liveness + the death reason are written eagerly by `onEnded` above (the
      // shared terminal-transition write point for both seams).
      browserGateway.broadcastSessionUpdated(sessionId, {
        status: "ended",
        endedAt: session.endedAt,
        closedReason: session.closedReason,
        currentTool: null,
        // Explicit `null` for the same reason as `currentTool`: the client
        // merges with `{ ...existing, ...updates }`, so an omitted key would
        // leave the last verdict in browser state for a dead session. The
        // ended card does not render it, but the row should not carry a
        // liveness claim about a bridge that is gone.
        // See change: fix-false-unresponsive-badge.
        hostPressure: null,
      });
    }
    // Drop both pending registries. `pendingPromptRequests` and
    // `pendingUiRequests` are removed from only by their per-id clear paths, so
    // a session that dies holding a request leaks its entry for the process
    // lifetime. That entry is a permanent `hasPendingAsk: true` at the reaper
    // (D5), i.e. a session that can never be reclaimed.
    // See change: restore-ask-user-tool-state-on-reconnect (D6b).
    browserGateway.clearPendingRequestsForSession(sessionId);
    agentConfirmRegistry.clearSession(sessionId);
    syncAwaitingFileAccess(sessionId);
    replayPromptIds.delete(sessionId);
    // Ends a replay in flight (cause `unregister`), stops waiting subscribers'
    // keepalives and drops the per-session replay state.
    // See change: fix-large-session-resume-replay (D2).
    replayController.release(sessionId);
    hydration.release(sessionId);
    // Fan the death out to plugin onSessionEnded subscribers regardless of
    // whether a session record still exists — the automation plugin finalizes
    // any run wedged by a lost terminal event.
    // See change: finalize-automation-run-on-session-death.
    dispatchPluginSessionEnded?.(sessionId);
    // Idle-alive archive: the process was just ended, so complete the archive
    // the user asked for. Consuming the one-shot intent here (rather than in a
    // generic onChange) keeps "archived as a consequence of MY request"
    // distinct from every other death path. See change:
    // archive-sessions-lazy-load.
    if (pendingArchiveIntents?.consume(sessionId)) {
      sessionArchive?.archiveSession(sessionId, "manual");
    }
  };

  // Per-event cap for `Session.uiDataMap[event]`. Phase-1 spec contract:
  // last-write-wins on overflow; oldest items are discarded.
  // See change: add-extension-ui-modal, design.md §5.
  const UI_DATA_PER_EVENT_CAP = 1000;

  // Track sessions replaying history — suppress status broadcasts to avoid card flicker
  // Membership is owned by the replay controller (session/replay-exit-controller.ts).
  const replayingSessions = replayController.replayingSessions;
  /**
   * A forward is "replayed" when the bridge marked it (`replay: true`) OR the
   * session is in bridge replay mode (old, unmarked bridges). A marked event is
   * replayed whatever the timers say. See change: fix-large-session-resume-replay (D1).
   */
  function isReplayedForward(sessionId: string, msg: { replay?: true }): boolean {
    return msg.replay === true || replayingSessions.has(sessionId);
  }

  /**
   * The session waits for the user: shown as `ask_user`, whatever asked, so that the
   * session card, unread marks, push and question-first ordering need one rule.
   */
  function requestInput(sessionId: string, eventType: string): void {
    const session = sessionManager.get(sessionId);
    if (!session) return;
    const before = { status: session.status, currentTool: session.currentTool };
    sessionManager.update(sessionId, { currentTool: "ask_user" });
    browserGateway.broadcastSessionUpdated(sessionId, { currentTool: "ask_user" });
    stampUnreadIfTriggered(sessionId, eventType, before, { ...before, currentTool: "ask_user" });
    if (isQuestionFirst?.() && session.status !== "ended" && before.currentTool !== "ask_user") moveSessionToFrontAndBroadcast(sessionId, session);
  }
  // Auto-canvas driver (change: auto-canvas). Per-session per-turn candidate
  // buffer + eager/settle/reset lifecycle. Broadcasts ride the existing
  // browser fan-out; settings are read fresh per detect (no cache).
  const canvasAccumulator = createCanvasAccumulator({
    readCanvasTypes: (cwd) => readEffectiveCanvasTypes(cwd),
    broadcastIntent: (sessionId, phase, target, mode, title, sourceCallId) => {
      browserGateway.broadcastToAll({
        type: "canvas_intent",
        sessionId,
        phase,
        target,
        ...(mode ? { mode } : {}),
        ...(title ? { title } : {}),
        ...(sourceCallId ? { sourceCallId } : {}),
      });
    },
    broadcastServerChip: (sessionId, port, title, extra) => {
      browserGateway.broadcastToAll({
        type: "canvas_server_chip",
        sessionId,
        port,
        ...(title ? { title } : {}),
        ...(extra?.path ? { path: extra.path } : {}),
        ...(extra?.declarationId ? { declarationId: extra.declarationId } : {}),
      });
    },
    broadcastServerChipExpire: (sessionId, port) => {
      browserGateway.broadcastToAll({
        type: "canvas_server_chip",
        sessionId,
        port,
        expire: true,
      });
    },
  });
  // Prompt ids re-sent by the bridge inside a session's replay window. Ephemeral
  // and per-replay: it exists only to drive one `reconcilePromptRequests` call at
  // the replay exit, and is drained there. Distinct from the durable
  // `pendingPromptRequests` registry, which also backs browser-refresh dialog
  // replay and must NOT be drained.
  // See change: restore-ask-user-tool-state-on-reconnect (D4).
  const replayPromptIds = new Map<string, Set<string>>();

  /**
   * Stamp `unread` when the before/after edge qualifies and no browser is
   * viewing. Shared by the `event_forward` path and the `prompt_request` branch,
   * which must evaluate the same trigger (D6a) because it writes `currentTool`
   * without ever reaching the extractor.
   */
  if (deps.cliSignIn) {
    deps.cliSignIn.onWaitingChange = (sessionId, waiting) => {
      if (waiting) return requestInput(sessionId, "cli_sign_in_step");
      if (sessionManager.get(sessionId)?.currentTool !== "ask_user") return;
      sessionManager.update(sessionId, { currentTool: "cli_sign_in" }); // its tool call still runs, or the session is gone
      browserGateway.broadcastSessionUpdated(sessionId, { currentTool: "cli_sign_in" });
    };
  }

  function stampUnreadIfTriggered(
    sessionId: string,
    eventType: string,
    before: UnreadTriggerSnapshot,
    after: UnreadTriggerSnapshot,
    payload?: unknown,
  ): void {
    if (!viewedSessionTracker) return;
    if (!isUnreadTrigger(eventType, before, after, payload)) return;
    if (viewedSessionTracker.isViewedByAnyone(sessionId)) return;
    const session = sessionManager.get(sessionId);
    const unreadEdge = !!session && !session.unread;
    if (session) {
      // Reason + time ride along with EVERY qualifying unviewed trigger; one
      // broadcast either way. See change: add-review-rows-to-question-stack (D1).
      const unreadReason = classifyUnreadReason(eventType, after, payload);
      const unreadAt = Date.now();
      const updates = unreadEdge ? { unread: true, unreadReason, unreadAt } : { unreadReason, unreadAt };
      sessionManager.update(sessionId, updates);
      browserGateway.broadcastSessionUpdated(sessionId, updates);
    }
    // Single push hook: fire-and-forget, the dispatcher applies the hybrid
    // cadence. See change: add-server-push-notifications (Decision 10).
    if (session) pushDispatcher?.fanout(sessionId, { eventType, after, payload, unreadEdge });
  }

  /**
   * Deliver one notification: append to the bounded per-session notify log
   * (transcript durability across a browser refresh / server restart) and send
   * it to subscribers. Writes NO session state — no `currentTool`, no unread
   * stamp, no reorder, no `session_updated` broadcast.
   * See change: split-notify-from-prompt-request.
   */
  function handleNotify(
    sessionId: string,
    incoming: Omit<NotifyLogEntry, "ts"> & { ts?: unknown },
  ): void {
    // Keep a valid bridge `ts` (bridge clock = transcript clock); otherwise
    // stamp receipt time, so every logged entry carries one.
    // See change: collapse-and-order-notify-rows (D1).
    const ts = isValidNotifyTs(incoming.ts) ? incoming.ts : Date.now();
    const entry: NotifyLogEntry = {
      notifyId: incoming.notifyId,
      message: incoming.message,
      ...(incoming.level === undefined ? {} : { level: incoming.level }),
      ts,
    };
    browserGateway.appendNotify(sessionId, entry);
    browserGateway.sendToSubscribers(sessionId, {
      type: "notify",
      sessionId,
      notifyId: entry.notifyId,
      message: entry.message,
      ...(entry.level === undefined ? {} : { level: entry.level }),
      ts,
    } satisfies BrowserNotifyMessage);
  }

  /**
   * Move a session to the front of its ordering tier and broadcast only on a
   * real change (`moveToFront` is idempotent). Shared by the `event_forward`
   * ordering block and the `prompt_request` branch (D6a). Reads only
   * `sessionManager` + `preferencesStore`, so it is safe to call from outside
   * the `event_forward` block — no `eventStore` sequence dependency.
   */
  function moveSessionToFrontAndBroadcast(sessionId: string, placed: DashboardSession): void {
    const key = resolveOrderKey(placed, preferencesStore.getPinnedDirectories());
    const before = sessionOrderManager.getOrder(key) ?? [];
    sessionOrderManager.moveToFront(key, sessionId);
    const after = sessionOrderManager.getOrder(key) ?? [];
    const changed =
      before.length !== after.length || before.some((id, i) => id !== after[i]);
    if (changed) {
      browserGateway.broadcastToAll({
        type: "sessions_reordered",
        cwd: key,
        sessionIds: after,
      });
    }
  }

  /**
   * Replay exit: reconcile the registry against the bridge's re-sent snapshot,
   * recompute `currentTool` from the reconciled registry, then drain the
   * collected set. The order is fixed — a drain that ran first would leave the
   * recompute reading an empty registry and null a live prompt.
   *
   * Recompute is deliberately one-directional: registry non-empty ⇒ `"ask_user"`;
   * registry empty ⇒ leave the event-derived value untouched (a session whose
   * last replayed event was `tool_execution_start("Read")` keeps `"Read"`).
   * This is well-defined only because the fold is live-only, so after replay
   * `currentTool` is exactly what the events say.
   * See change: restore-ask-user-tool-state-on-reconnect (D4).
   */
  function reconcileAndRecomputeOnReplayExit(sessionId: string): void {
    const collected = replayPromptIds.get(sessionId);
    browserGateway.reconcilePromptRequests(sessionId, [...(collected ?? [])]);
    // File-access prompts are excluded from the fold: they must never overwrite the
    // in-flight tool (`awaitingFileAccess` carries them). See change: ask-agent-file-access-in-chat.
    // A waiting sign-in outlives the reconnect like an open prompt. See change: add-mid-turn-tool-oauth.
    if (browserGateway.hasPendingPromptOtherThan(sessionId, FILE_ACCESS_KINDS) || deps.cliSignIn?.isWaiting(sessionId)) {
      sessionManager.update(sessionId, { currentTool: "ask_user" });
    }
    // Re-derive from the reconciled registry (flag only; `currentTool` keeps its
    // replay discipline). See change: ask-agent-file-access-in-chat (D7).
    syncAwaitingFileAccess(sessionId);
    replayPromptIds.delete(sessionId);
  }
  /**
   * The ONE replay exit, for every cause (`complete` / `idle` / `cap` /
   * `unregister`), run by the controller exactly once per replay: clear the
   * OpenSpec activity state, reconcile + recompute (not on unregister — the
   * session is dying and its registries are cleared by `onUnregister`), one
   * status broadcast, and the windowed exit flush when one is pending.
   * See change: fix-large-session-resume-replay (D2, D4).
   */
  function exitReplay(sessionId: string, cause: ReplayExitCause): void {
    const line = `[replay] exit ${sessionId} cause=${cause}`;
    if (cause === "idle" || cause === "cap") console.warn(line);
    else console.log(line);
    const pre = sessionManager.get(sessionId);
    if (pre?.openspecPhase || pre?.openspecChange) {
      sessionManager.update(sessionId, { openspecPhase: null as any, openspecChange: null as any });
    }
    if (cause !== "unregister") {
      // Reconcile → recompute BEFORE the status broadcast, so the recomputed
      // `currentTool` rides it with no extra broadcast site (R10).
      reconcileAndRecomputeOnReplayExit(sessionId);
      const session = sessionManager.get(sessionId);
      if (session) {
        browserGateway.broadcastSessionUpdated(sessionId, {
          status: session.status,
          currentTool: session.currentTool ?? null,
          // A live (unmarked) model_select inside the replay window updated the
          // record without a broadcast; publish it here, since clients prefer
          // live session metadata over the transcript.
          model: session.model,
          thinkingLevel: session.thinkingLevel,
          // The same live selection may also have re-resolved the window (D3).
          ...windowFieldsOf(session),
          openspecPhase: null,
          openspecChange: null,
        });
      }
    }
    if (!replayController.isFlushPending(sessionId)) return;
    // Unregister drops the record right after this returns, so its (tiny,
    // terminal) flush must not poll a probe that record's removal would trip.
    const flush = cause === "unregister" ? { isStale: () => false, finish: () => {} } : replayController.startFlush(sessionId);
    browserGateway
      .replayStoreToSubscribers(sessionId, flush.isStale)
      .then(flush.finish)
      .catch((err: unknown) => {
        console.error(`[replay] exit flush failed for ${sessionId}:`, err);
      });
  }
  replayController.setOnExit(exitReplay);

  // Per-session timestamp of the most recent `lastActivityAt` broadcast.
  // In-memory state updates on every activity event; the WebSocket broadcast
  // is throttled to at most one per `LAST_ACTIVITY_BROADCAST_INTERVAL_MS` per
  // session. The client's local `now` ticker handles label refreshes between
  // broadcasts. See change: session-card-last-activity-badge.
  const lastActivityBroadcastAt = new Map<string, number>();

  /**
   * Per-session locality-rejection bookkeeping.
   * `localityNoticesSent` tracks notices ACTUALLY EMITTED (never rejections
   * seen) so a suppressed rejection cannot swallow a later meaningful one.
   * `locallyEvidencedChanges` tracks change names whose detection evidence
   * looked local in this session — their rejections stay silent.
   * Both are cleared on unregister.
   * See change: scope-openspec-auto-attach-to-session-cwd (design D4a/D5).
   */
  const localityNoticesSent = new Map<string, Set<string>>();
  const locallyEvidencedChanges = new Map<string, Set<string>>();
  /**
   * Latest locally evidenced, actively worked-on change the gate rejected
   * because the poll cache does not list it yet; retried by
   * `flushPendingLocalAttach`. Cleared on unregister.
   */
  const pendingLocalAttach = new Map<string, { changeName: string; attachedAtRejection: string | null }>();

  /**
   * Locality gate (design D1/D2/D6/D7/D8): `false` when the detected change
   * name is positively absent from EVERY candidate root of this session's own
   * project. Unknown (cold cache / unresolved worktree state) allows. On a
   * rejection, emits at most one `info` notice per (session, change name),
   * suppressed entirely when the evidence looked local (D4a).
   */
  function passesLocalityGate(
    sessionId: string,
    detected: { changeName?: string; localEvidence?: boolean; isActive?: boolean },
  ): boolean {
    const name = detected.changeName;
    const session = sessionManager.get(sessionId);
    if (!name || !session) return true;
    if (detected.localEvidence) {
      let seen = locallyEvidencedChanges.get(sessionId);
      if (!seen) {
        seen = new Set();
        locallyEvidencedChanges.set(sessionId, seen);
      }
      seen.add(name);
    }
    if (localityGateAllows(directoryService, session, name)) {
      // Active work on a listed change supersedes an older pending one.
      if (detected.isActive) pendingLocalAttach.delete(sessionId);
      return true;
    }
    if (detected.isActive && detected.localEvidence) {
      pendingLocalAttach.set(sessionId, {
        changeName: name,
        attachedAtRejection: session.attachedProposal ?? null,
      });
    }
    if (locallyEvidencedChanges.get(sessionId)?.has(name) !== true) {
      let sent = localityNoticesSent.get(sessionId);
      if (!sent) {
        sent = new Set();
        localityNoticesSent.set(sessionId, sent);
      }
      if (!sent.has(name)) {
        sent.add(name);
        handleNotify(sessionId, {
          notifyId: crypto.randomUUID(),
          level: "info",
          message: `Detected OpenSpec change "${name}" outside this folder — not attached.`,
        });
      }
    }
    return false;
  }
  /**
   * Auto-attach branches for an actively worked-on change that passed the
   * locality gate. Mutates session state; returns the updates to broadcast.
   *
   * Auto-detect parallel path — see change: fix-mobile-attach-proposal-display
   * (design.md §"Auto-detect parallel path"). Mirrors the witness rule in
   * session-meta-handler.ts: re-attach when the previous attachment was
   * auto-tracked (name === attachedProposal) AND a different changeName
   * is now detected. Inner rename guard reuses attachRenameTarget.
   */
  function applyAutoAttach(sessionId: string, changeName: string): Partial<DashboardSession> {
    const attachUpdates: Partial<DashboardSession> = {};
    const updatedSession = sessionManager.get(sessionId);
    if (!updatedSession) return attachUpdates;
    const attached = updatedSession.attachedProposal;
    const isManualAttachment =
      !!attached && !isNameAutoSetFromAttachment(updatedSession);
    // Deleted-proposal bypass (design.md D5): a manual attachment
    // whose change no longer appears in the OpenSpec poll cache has
    // nothing to "replace" — treat it as auto-tracked so the new
    // changeName auto-attaches directly (no dialog). Reuses the
    // in-memory poll cache; never triggers a fresh poll.
    // See change: replace-proposal-dialog-with-race-handling.
    // Candidate-root resolution (design D9): consult the session cwd
    // AND its worktree main path, so a main-only change is not read
    // as deleted. Fail-open on unknown, as before.
    const attachedStillExists =
      isManualAttachment &&
      attachedStillExistsInCandidateRoots(directoryService, updatedSession, attached!);
    const attachmentWasAutoTracked =
      !attached ||
      isNameAutoSetFromAttachment(updatedSession) ||
      (isManualAttachment && !attachedStillExists);
    const differentChangeDetected = attached !== changeName;
    if (attachmentWasAutoTracked && differentChangeDetected) {
      // Branches 1 / 2 / 4: auto-attach (no attachment, auto-tracked,
      // or deleted-proposal bypass) + auto-rename.
      attachUpdates.attachedProposal = changeName;
      const newName = attachRenameTarget(updatedSession, changeName);
      if (newName !== undefined) {
        Object.assign(attachUpdates, systemRenameUpdates(updatedSession, newName));
        piGateway.sendToSession(sessionId, {
          type: "rename_session",
          sessionId,
          name: newName,
          origin: "system",
        });
      }
      sessionManager.update(sessionId, attachUpdates);
    } else if (isManualAttachment && attachedStillExists && differentChangeDetected) {
      // Branch 3: manual attachment to a live proposal, LLM pivoted
      // to a different change — surface the replace dialog via the
      // coalescing `pendingReplaceProposal` slot. Latest wins;
      // same name = no-op; rejected name = ignored.
      // See change: replace-proposal-dialog-with-race-handling.
      const rejected = updatedSession.rejectedReplaceProposals ?? [];
      if (
        !rejected.includes(changeName) &&
        updatedSession.pendingReplaceProposal !== changeName
      ) {
        attachUpdates.pendingReplaceProposal = changeName;
        sessionManager.update(sessionId, attachUpdates);
      }
    }
    return attachUpdates;
  }

  /**
   * Attach a locally created change once the poll cache lists it. Its creating
   * tool call always precedes the poll, so the gate rejects it, and the agent
   * may never emit another detectable call (e.g. it writes files by heredoc).
   * Runs on every live bridge message (heartbeats included); cache reads only.
   * Never stamps `openspecChange`: the turn that produced it may be over.
   */
  function flushPendingLocalAttach(sessionId: string): void {
    const pending = pendingLocalAttach.get(sessionId);
    if (!pending || replayingSessions.has(sessionId)) return;
    const session = sessionManager.get(sessionId);
    if (!session) return;
    // The attachment changed meanwhile (user or another change): that wins.
    if ((session.attachedProposal ?? null) !== pending.attachedAtRejection) {
      pendingLocalAttach.delete(sessionId);
      return;
    }
    if (resolveChangeLocality(directoryService, session, pending.changeName) !== "present") return;
    pendingLocalAttach.delete(sessionId);
    const updates = applyAutoAttach(sessionId, pending.changeName);
    if (Object.keys(updates).length > 0) browserGateway.broadcastSessionUpdated(sessionId, updates);
  }

  const LAST_ACTIVITY_BROADCAST_INTERVAL_MS = 30_000;

  /**
   * THE one write path for a session's context window. Called after every register,
   * `model_update`, `model_select` and non-replayed `turn_end`. It reads the session's
   * CURRENT model (whoever wrote it first), applies a validated bridge/live window as
   * a bridge-tier candidate, and otherwise re-resolves a stale or empty binding from the
   * registry then the name heuristic. Persists only on change and returns the current
   * window fields so the caller can add them to its `session_updated` broadcast.
   * See change: authoritative-context-window (design D3).
   */
  function reconcileSessionWindow(sessionId: string, liveWindow?: unknown): { fields: WindowFields; changed: boolean } {
    const session = sessionManager.get(sessionId);
    const stored = windowFieldsOf(session);
    const next = session ? reconcileWindow(stored, session.model, liveWindow) : null;
    if (!next) return { fields: stored, changed: false };
    // Persisted by the session manager's change hook (`sessionToMeta`).
    sessionManager.update(sessionId, next);
    return { fields: next, changed: true };
  }

  /**
   * One accumulator for every live usage source (assistant `turn_end`,
   * tool-result `message_end`, bridge-drained `usage_recorded`): adds all five
   * totals to the session record, then synthesizes a `stats_update` (stored +
   * broadcast). A non-turn source carries `usageKind` and no `contextUsage`,
   * so the client adds it to totals without turn bookkeeping.
   * See change: count-non-message-usage.
   */
  function accumulateUsage(sessionId: string, stats: StatsData, usageKind?: string, replayedForward = false): void {
    const session = sessionManager.get(sessionId);
    const statsUpdates: Partial<DashboardSession> = {
      tokensIn: (session?.tokensIn ?? 0) + stats.tokensIn,
      tokensOut: (session?.tokensOut ?? 0) + stats.tokensOut,
      cacheRead: (session?.cacheRead ?? 0) + (stats.turnUsage?.cacheRead ?? 0),
      cacheWrite: (session?.cacheWrite ?? 0) + (stats.turnUsage?.cacheWrite ?? 0),
      cost: (session?.cost ?? 0) + stats.cost,
    };
    // The window is NOT copied from the event: a live value is validated and reconciled
    // below; a replayed `turn_end` (ACP reconnect) never sets it. Tokens still apply.
    if (stats.contextUsage) {
      statsUpdates.contextTokens = stats.contextUsage.tokens;
    }
    sessionManager.update(sessionId, statsUpdates);
    let resolvedWindow: number | undefined;
    if (stats.contextUsage) {
      const live = replayedForward ? undefined : normalizeWindow(stats.contextUsage.contextWindow);
      const { fields } = reconcileSessionWindow(sessionId, live);
      Object.assign(statsUpdates, fields);
      resolvedWindow = live ?? fields.contextWindow;
    }

    // Synthesize a stats_update event for client replay compatibility
    const statsEvent = {
      eventType: "stats_update",
      timestamp: Date.now(),
      data: {
        ...(usageKind ? { usageKind } : {}),
        tokensIn: stats.tokensIn,
        tokensOut: stats.tokensOut,
        cost: stats.cost,
        turnUsage: stats.turnUsage,
        // The validated live window, else the resolved one; no window → no gauge
        // (never a malformed or heuristic-only guess from the wire).
        ...(usageKind || !stats.contextUsage || resolvedWindow === undefined
          ? {}
          : { contextUsage: { tokens: stats.contextUsage.tokens, contextWindow: resolvedWindow } }),
      },
    };
    const statsSeq = eventStore.insertEvent(sessionId, statsEvent);
    if (!replayingSessions.has(sessionId) && !replayedForward) {
      browserGateway.broadcastEvent(sessionId, statsSeq, statsEvent);
      browserGateway.broadcastSessionUpdated(sessionId, statsUpdates);
    }
  }

  /** `StatsData` for a non-turn usage (no `contextUsage`). */
  function nonTurnStats(usage: Record<string, unknown>): StatsData {
    const t = usageToTotals(usage);
    return {
      tokensIn: t.tokensIn,
      tokensOut: t.tokensOut,
      cost: t.cost,
      turnUsage: { input: t.tokensIn, output: t.tokensOut, cacheRead: t.cacheRead, cacheWrite: t.cacheWrite },
    };
  }

  /**
   * Registration-time `send_prompt` (initial prompt, pending resume): a `/btw`
   * prompt for a session without the capability is explained in its chat
   * instead of being dropped silently. See change: add-btw-side-thread (D2).
   */
  const sendPromptExplainingBtwRefusal = (
    sessionId: string,
    msg: Extract<import("@blackbelt-technology/pi-dashboard-shared/protocol.js").ServerToExtensionMessage, { type: "send_prompt" }>,
  ): void => {
    sendPromptWithBtwGate(
      { sessionManager, piGateway, eventStore, broadcastEvent: (sid, seq, ev) => browserGateway.broadcastEvent(sid, seq, ev) },
      sessionId,
      msg,
    );
  };

  const coreGatewayEventHandler = (sessionId: string, msg: ExtensionToServerMessage, conn?: GatewayConn): void => {
    // Any processed bridge message keeps a replaying session out of the idle
    // exit (prompt re-sends count, not only event_forward).
    // See change: fix-large-session-resume-replay (D2).
    replayController.touch(sessionId);
    flushPendingLocalAttach(sessionId);
    // Generic plugin bridge→server channel. Routed to plugin-server
    // handlers by messageType; never touches core session state.
    // See change: add-goal-continuation-plugin.
    if (msg.type === "plugin_pi_message") {
      // `sessionId` is the gateway's own socket key, passed through so a
      // plugin can attribute the message without trusting its body.
      // See change: add-dashboard-mcp-server.
      dispatchPluginPiMessage?.(msg.messageType, msg, sessionId);
      return;
    }

    // Private request/reply lane: answered with `plugin_reply` on this socket.
    // See change: expose-plugin-credential-and-oauth-seams (D7).
    if (msg.type === "plugin_request") {
      // `conn` is the SENDING socket's own origin + channel (never the session record's).
      // See change: harden-bridge-session-claim (D3).
      dispatchPluginRequest?.(sessionId, msg, conn);
      return;
    }

    // Side thread (D8): cache + fan out, never stored as chat events. Early
    // and allocation-light — one frame per streamed delta.
    // See change: add-btw-side-thread.
    if (msg.type === "btw_delta") {
      browserGateway.btwRelay.onDelta(msg);
      return;
    }
    if (msg.type === "btw_state") {
      browserGateway.btwRelay.onState(sessionId, msg.state);
      return;
    }
    // Context breakdown: the gateway already bound/validated it; cache + fan
    // out under the connection's own session, never stored.
    // See change: add-context-breakdown-view (D8).
    if (msg.type === "context_breakdown") {
      browserGateway.breakdownRelay.set(sessionId, msg);
      return;
    }

    // Agent path gate: persist an "Always allow" grant bound to a raised confirm
    // prompt of THIS connection's session. `sessionId` is the gateway's socket key.
    // See change: ask-agent-file-access-in-chat (D3).
    // Bridge reserve-path pair: the server decides (control tier, a tier-5 viewer, bounds); the bridge forwards.
    // See change: serve-live-previews-on-capability-origin (D9).
    if (msg.type === "preview_path_request") {
      const bridge = deps.previewPathBridge?.();
      piGateway.sendToSession(
        sessionId,
        bridge
          ? handlePreviewPathRequest(sessionId, msg, conn, bridge)
          : { type: "preview_path_result", requestId: String(msg.requestId ?? ""), path: null, tier5Viewers: false },
      );
      return;
    }
    if (msg.type === "preview_path_release") {
      const bridge = deps.previewPathBridge?.();
      if (bridge) handlePreviewPathRelease(sessionId, msg, bridge);
      return;
    }
    // Serve-tool announcement (R4): the bridge forwards `mockup:served`; the session is the CONNECTION's `sessionId`
    // (the gateway's ownership gate already refuses a frame naming another session), the port is checked against the
    // dashboard-own / pool set, and the SAME confirm chip as a `canvas` server declare surfaces — no probe before the tap.
    // See change: enable-remote-preview-origins-by-default (D5).
    if (msg.type === "canvas_server_declare") {
      piGateway.sendToSession(
        sessionId,
        handleCanvasServerDeclare(sessionId, msg, {
          portRefusal: deps.previewPathBridge?.()?.reserve.portRefusal,
          declareServer: canvasAccumulator.declareServer,
        }),
      );
      return;
    }
    if (msg.type === "path_grant_request") {
      piGateway.sendToSession(sessionId, handlePathGrantRequest(sessionId, msg, { registry: agentConfirmRegistry }));
      return;
    }

    // Credential vault env delivery: the bridge asks for the values granted to
    // its session's project; the answer (and every later push) is the complete
    // set. See change: add-credential-vault (D2).
    if (msg.type === "vault_sync_request") {
      deps.vaultDelivery?.handleSyncRequest(sessionId, msg).catch((err: unknown) => {
        console.warn(`[vault] sync request failed: ${(err as Error)?.name ?? "error"}`);
      });
      return;
    }
    if (msg.type === "vault_report") {
      deps.vaultDelivery?.handleReport(sessionId, msg);
      return;
    }

    // Sudo credential prompt: explicit branches for a dedicated in-memory road.
    // Never the event store, `QuestionStore` or `prompt_*` replay; keyed by the
    // gateway's socket key, never by a `sessionId` the frame claims. A relay-less
    // wiring refuses the request so the helper exits 1 at once.
    // See change: add-sudo-credential-prompt (D6, D9).
    if (msg.type === "sudo_credential_request") {
      if (deps.sudoCredential) deps.sudoCredential.handleRequest(sessionId, msg);
      else if (typeof msg.callId === "string") {
        piGateway.sendToSession(sessionId, { type: "sudo_credential_cancel", sessionId, callId: msg.callId, reason: "unanswerable" });
      }
      return;
    }
    if (msg.type === "sudo_credential_cache") {
      deps.sudoCredential?.handleCache(sessionId, msg);
      return;
    }
    if (msg.type === "sudo_credential_dismiss") {
      deps.sudoCredential?.handleDismiss(sessionId, msg);
      return;
    }

    // Command-line sign-in: its own in-memory road for the same reasons, keyed by
    // the gateway's socket. See change: add-mid-turn-tool-oauth (D4).
    if (msg.type === "cli_sign_in_open" || msg.type === "cli_sign_in_step" || msg.type === "cli_sign_in_settled") {
      deps.cliSignIn?.handleBridgeMessage(sessionId, msg);
      return;
    }

    // Agent path gate × YOLO (change: yolo-covers-agent-path-gate): the bridge
    // asks at its would-prompt point and reports operator denies.
    if (msg.type === "path_yolo_request") {
      piGateway.sendToSession(
        sessionId,
        handlePathYoloRequest(sessionId, msg, {
          decideAgentPath: deps.decideAgentPath,
          registry: agentConfirmRegistry,
          recordRefusal,
        }),
      );
      return;
    }
    if (msg.type === "path_gate_refusal") {
      handlePathGateRefusal(sessionId, msg, {
        registry: agentConfirmRegistry,
        recordRefusal,
      });
      return;
    }

    if (msg.type === "event_forward") {
      // An event of a manifest-owned type must carry the owning pluginId (the
      // bridge registry stamps it); a mis-stamped one is dropped and counted.
      // See change: move-subagents-to-plugin (D1).
      if (!pluginOwnership.acceptForward(msg.event.eventType, msg.pluginId)) return;
      // A marked event after the replay exited (early idle/cap, slow link)
      // re-enters replay mode so the next exit flushes it; it is replayed
      // whatever the timers say. See change: fix-large-session-resume-replay (D1).
      if (msg.replay === true && !replayingSessions.has(sessionId)) replayController.reopen(sessionId);
      const replayed = isReplayedForward(sessionId, msg);
      // Raw-event fan-out to plugin onEvent subscribers (live + replay).
      // Fired before the core handling so plugins see every forwarded event.
      // See change: add-goal-continuation-plugin.
      dispatchPluginRawEvent?.(sessionId, msg.event);
      // Legacy queue_state event no longer emitted (bridge removed PromptQueue).
      // See change: add-followup-edit-and-steer-cancel.
      if (msg.event.eventType === "queue_state") return;
      // Forwarded-reload settle, BEFORE the replay-skip early return so a
      // terminal `/reload` feedback inside a replay window still settles and
      // still reaches the client. Late feedback after the server's own
      // deadline error is dropped. See change: fix-terminal-session-dashboard-reload (D5).
      const reloadRoute = routeReloadFeedback(sessionId, msg.event, {
        inReplaySkipWindow: replayed && replayController.isSkipped(sessionId),
        persistAndBroadcast: () => {
          const seq = eventStore.insertEvent(sessionId, msg.event);
          browserGateway.broadcastEvent(sessionId, seq, eventStore.getEvent(sessionId, seq) ?? msg.event);
        },
      });
      if (reloadRoute === "handled") return;
      // When canSkipWipe was true, the event store already has all events —
      // don't insert replayed events again (would cause exponential duplication)
      if (replayed && replayController.isSkipped(sessionId)) {
        // Still process status updates so session state stays accurate
        const updates = extractSessionUpdates(msg.event, false, msg.replay === true);
        if (updates) {
          sessionManager.update(sessionId, updates as Partial<DashboardSession>);
          // A live model_select inside the skip window still re-resolves the window;
          // the replay-exit broadcast publishes it. See change: authoritative-context-window.
          if (updates.model !== undefined) reconcileSessionWindow(sessionId);
        }
        // Skip insert + broadcast — events are already in store
        // Still need to continue to the rest of the handler for openspec/stats
        // but those are only for non-replay events, so we can return early
        return;
      }
      // Two-phase attachment render (D3/D12): strip full-resolution image bytes
      // to a bounded placeholder so the ROW is stored and broadcast now, then
      // resolve the fitted derivative asynchronously. Without this, a pasted
      // screenshot pushes the event past the per-event ceiling and the whole
      // message collapses to {__truncated} — the user's row vanishes silently.
      // No-op (same reference) for the overwhelmingly common no-image event.
      // See change: fit-attachments-for-display (tasks 5.2, 5.3).
      const prepared = fitWorkerPool
        ? prepareEventForIngest(msg.event)
        : { event: msg.event, pending: [] as PendingAttachment[] };
      const seq = eventStore.insertEvent(sessionId, prepared.event);
      // Live-only in-flight hint + eviction-record invalidation. A replayed
      // end/`agent_settled` can describe a still-running call (the reconnect
      // orphan-close), so replay never feeds either. See change:
      // distinguish-tool-result-pending-vs-gone (D1, D2).
      if (!replayed) {
        inFlightToolCalls.observeLive(sessionId, msg.event);
        if (msg.event.eventType === "tool_execution_start") {
          const startData = msg.event.data;
          const startId = startData?.toolCallId;
          if (
            typeof startId === "string" &&
            !(typeof startData.parentToolCallId === "string" && startData.parentToolCallId !== "")
          ) {
            eventStore.forgetEvictedToolEnd(sessionId, startId);
          }
        }
      }
      // Skip broadcasting during replay — browser gets events via subscribe replay
      if (!replayed) {
        const storedEvent = eventStore.getEvent(sessionId, seq) ?? prepared.event;
        browserGateway.broadcastEvent(sessionId, seq, storedEvent);
      }
      // Phase 2 runs detached: the row is already durable, so a fit failure can
      // only degrade an attachment, never the message.
      if (prepared.pending.length > 0) {
        // The catch is what makes the sentence above true. `resolve` guards the
        // FIT, but its publish calls (`insertEvent`/`broadcastEvent`) sit
        // outside that guard — and on a detached promise an escaping rejection
        // is an UNHANDLED one, which terminates the process by default. Degrade
        // the attachment, never the server.
        void resolvePendingAttachments(sessionId, prepared.pending).catch((err) => {
          console.error(`[attachments] resolve failed for session ${sessionId}:`, err);
        });
      }

      // Spawned-session turn-outcome surfacing to server.log (live only).
      // Two invisible-until-now outcomes get a redacted stdout line:
      //  1. empty-actionable turn (non-error) — the bridge forwards
      //     `empty_actionable_surface`; card render rides the broadcast above.
      //  2. genuine model-turn error — the terminal agent_end assistant
      //     message carries `stopReason === "error"`.
      // The empty-actionable case (clean `stop`) never matches the error
      // extractor, keeping the two paths distinct (spec req).
      // See change: fix-gemini-subagent-silent-tool-schema-failure.
      if (!replayed) {
        if (msg.event.eventType === "empty_actionable_surface") {
          const d = msg.event.data ?? {};
          console.log(
            buildEmptyActionableLogLine({
              sessionId,
              model: typeof d.model === "string" ? d.model : undefined,
              message: typeof d.message === "string" ? d.message : "model returned only reasoning, no answer",
            }),
          );
        } else if (msg.event.eventType === "agent_end") {
          const turnError = extractModelTurnError(msg.event.data ?? {});
          if (turnError) {
            console.error(buildModelErrorLogLine({ sessionId, ...turnError }));
          }
        }
      }

      // Snapshot pre-update fields used by `isUnreadTrigger`. Captured here
      // so the trigger sees the before/after edges of `status` and
      // `currentTool` cleanly. See change: session-card-unread-stripes.
      const sessionBefore = sessionManager.get(sessionId);
      const beforeSnapshot = {
        status: sessionBefore?.status,
        currentTool: sessionBefore?.currentTool,
      };

      // Fold the PromptBus registry into the derivation for LIVE events only.
      // During replay `currentTool` stays purely event-derived and the replay
      // exit is the single place the registry is consulted — folding here would
      // let a stale registry contaminate a replayed `agent_end` with a value the
      // post-reconcile recompute could no longer distinguish from a real one.
      // See change: restore-ask-user-tool-state-on-reconnect (D1/D4).
      const hasPendingPrompt =
        !replayed &&
        browserGateway.hasPendingPromptOtherThan(sessionId, FILE_ACCESS_KINDS);
      // The replay window can also contain live model selections. Only the
      // bridge's explicit marker makes a selection historical.
      const updates = extractSessionUpdates(msg.event, hasPendingPrompt, msg.replay === true);
      if (updates) {
        sessionManager.update(sessionId, updates as Partial<DashboardSession>);
        // A model_select changes the window's model binding: re-resolve and publish it
        // with the same broadcast. See change: authoritative-context-window.
        const windowFields = updates.model !== undefined ? reconcileSessionWindow(sessionId).fields : {};
        // During replay, accumulate in sessionManager but don't broadcast
        // to avoid rapid status flickers on the session card
        if (!replayed) {
          browserGateway.broadcastSessionUpdated(sessionId, { ...updates, ...windowFields });
        }
      }

      // Unread-trigger evaluation. Only fires for live (non-replay) events
      // and only stamps when no browser is currently viewing the session.
      // The viewedSessionTracker dep is optional for backward compatibility
      // (and to keep tests that don't need it lean).
      // See change: session-card-unread-stripes.
      if (!replayed && viewedSessionTracker) {
        const sessionAfter = sessionManager.get(sessionId);
        stampUnreadIfTriggered(
          sessionId,
          msg.event.eventType,
          beforeSnapshot,
          { status: sessionAfter?.status, currentTool: sessionAfter?.currentTool },
          msg.event.data,
        );
      }

      // Gated status-transition placement for session-card ordering.
      //   questionFirst: alive session whose currentTool flips to
      //     "ask_user" → move to top of active tier.
      //   completedFirst: alive session emitting `agent_end` (turn done,
      //     still idle) → move to top of active tier.
      // Both gated by the live config flags, idempotent (moveToFront is a
      // no-op when already at front, and we broadcast only on real change),
      // and skipped during replay / for ended sessions (alive→ended is
      // handled in server.ts onChange). See change:
      // simplify-session-card-ordering.
      if (!replayed) {
        const placed = sessionManager.get(sessionId);
        if (placed && placed.status !== "ended") {
          const askTrigger =
            !!isQuestionFirst?.() &&
            placed.currentTool === "ask_user" &&
            beforeSnapshot.currentTool !== "ask_user";
          const endTrigger =
            !!isCompletedFirst?.() && msg.event.eventType === "agent_end";
          if (askTrigger || endTrigger) {
            moveSessionToFrontAndBroadcast(sessionId, placed);
          }
        }
      }

      // Stamp `session.lastActivityAt` on every live activity event.
      // Skipped during replay — historical events should not retroactively
      // bump the badge. In-memory updates always; broadcasts throttled per
      // session. See change: session-card-last-activity-badge.
      if (!replayed && isActivityEvent(msg.event.eventType)) {
        const now = Date.now();
        sessionManager.update(sessionId, { lastActivityAt: now });
        // Stamp the eager liveness marker once per activation. Guarded so an
        // unchanged `{ live:true, liveEpoch }` is not rewritten per event.
        // See change: reopen-sessions-after-shutdown.
        if (metaPersistence && liveEpoch !== undefined && stampedLiveEpoch.get(sessionId) !== liveEpoch) {
          const sf = sessionManager.get(sessionId)?.sessionFile;
          if (sf) {
            metaPersistence.setLiveness(sf, { live: true, liveEpoch });
            stampedLiveEpoch.set(sessionId, liveEpoch);
          }
        }
        const lastBroadcast = lastActivityBroadcastAt.get(sessionId) ?? 0;
        if (now - lastBroadcast >= LAST_ACTIVITY_BROADCAST_INTERVAL_MS) {
          lastActivityBroadcastAt.set(sessionId, now);
          browserGateway.broadcastSessionUpdated(sessionId, { lastActivityAt: now });
        }
      }

      // Capture the lifecycle run-boundary timestamps (`agent_start` →
      // lastRunStartedAt, bridge-normalized `agent_settled` → lastSettledAt) so
      // the disabled-by-default reaper's quiescence gate can read a version-
      // agnostic "at rest" signal instead of an inferred `status` (D3). Passive:
      // feeds only the reaper; no runtime behavior change when the feature is
      // off. Skipped during replay so historical events do not reclassify a
      // live session. See change: add-embed-session-lifecycle.
      if (!replayed) {
        const lifecycleTs = captureLifecycleTimestamp(msg.event.eventType, Date.now());
        if (lifecycleTs) sessionManager.update(sessionId, lifecycleTs);
        // Reload busy rule: settling + last settle (bridge clock) from LIVE
        // events only. See change: fix-reload-during-run (D2).
        noteLiveLifecycle(sessionId, msg.event.eventType, msg.event.timestamp ?? Date.now());
        // A turn started: the session is alive, so a pending idle-alive archive
        // intent must be discarded (spec: turn start clears the intent).
        // See change: archive-sessions-lazy-load.
        if (msg.event.eventType === "agent_start") pendingArchiveIntents?.clear(sessionId);
      }

      // Auto-canvas accumulation (change: auto-canvas). Mirrors the replay +
      // queue_state guards internally; drives eager/settle/reset off the same
      // forwarded tool-event stream `detectOpenSpecActivity` reads. cwd comes
      // from server session state, never the model (anti-traversal).
      canvasAccumulator.onEvent(sessionId, msg.event, {
        replaying: replayed,
        cwd: sessionManager.get(sessionId)?.cwd ?? "",
      });

      // Server-side OpenSpec activity detection from forwarded events
      // Skip during replay — replayed events from a forked session would set stale phase/change
      if (msg.event.eventType === "tool_execution_start" && !replayed) {
        // cwd comes from server session state, never the model (anti-traversal).
        // See change: scope-openspec-auto-attach-to-session-cwd.
        const detectedRaw = detectOpenSpecActivity(
          msg.event.data.toolName as string,
          msg.event.data.args as Record<string, unknown> | undefined,
          sessionManager.get(sessionId)?.cwd ?? "",
        );
        // Defense-in-depth (see change: fix-uuid-rename-bug). Even if a future
        // detector regression returns a junk-shaped `changeName` (UUID, mixed
        // case, etc.), refuse to stamp openspecChange / attachedProposal /
        // name. Manual attach paths (browser handler, REST) bypass this and
        // accept any name from a server-curated list.
        const detected =
          detectedRaw && (!detectedRaw.changeName || isValidOpenSpecChangeSlug(detectedRaw.changeName))
            ? detectedRaw
            : null;
        // The locality gate runs BEFORE the `openspecChange` stamp so the
        // activity badge and the attach share one precondition (design D2).
        if (detected && passesLocalityGate(sessionId, detected)) {
          const session = sessionManager.get(sessionId);
          const activityUpdates: Partial<DashboardSession> = {};
          let changed = false;
          if (detected.phase && detected.phase !== session?.openspecPhase) {
            activityUpdates.openspecPhase = detected.phase;
            changed = true;
          }
          if (detected.changeName && detected.changeName !== session?.openspecChange) {
            activityUpdates.openspecChange = detected.changeName;
            changed = true;
          }
          if (changed) {
            sessionManager.update(sessionId, activityUpdates);
            // Auto-attach proposal when changeName is detected via active operations
            // (write/CLI). Reads are passive (browsing/analysis) and don't trigger attach.
            // Phase is optional — skills loaded via prompt templates don't emit a SKILL.md read event.
            const activeChange = detected.isActive ? sessionManager.get(sessionId)?.openspecChange : undefined;
            const attachUpdates = activeChange ? applyAutoAttach(sessionId, activeChange) : {};
            if (!replayed) {
              browserGateway.broadcastSessionUpdated(sessionId, {
                ...activityUpdates,
                ...attachUpdates,
              });
            }
          }
        }
      }
      if (msg.event.eventType === "agent_end" && !replayed) {
        const session = sessionManager.get(sessionId);
        // Clear OpenSpec tracking AND the replace-proposal lifecycle on every
        // turn end. agent_end = fresh intent slate: the pending suggestion and
        // the per-name rejection memory both reset so a new turn re-prompts.
        // See change: replace-proposal-dialog-with-race-handling.
        if (
          session?.openspecPhase ||
          session?.openspecChange ||
          session?.pendingReplaceProposal ||
          (session?.rejectedReplaceProposals?.length ?? 0) > 0
        ) {
          const clearUpdates: Partial<DashboardSession> = {
            openspecPhase: null as any,
            openspecChange: null as any,
            pendingReplaceProposal: null as any,
            rejectedReplaceProposals: [],
          };
          sessionManager.update(sessionId, clearUpdates);
          browserGateway.broadcastSessionUpdated(sessionId, clearUpdates);
        }
      }

      // Server-side stats extraction from forwarded turn_end events
      if (msg.event.eventType === "turn_end") {
        const ctxUsage = msg.event.data.contextUsage as { tokens: number | null; contextWindow: number } | undefined;
        const stats = extractTurnStats(msg.event.data, ctxUsage);
        if (stats) accumulateUsage(sessionId, stats, undefined, replayed);
      }
      // Tool-result usage (codemode models.classify()/generateImages()): its
      // ONE live source is the forwarded tool-result `message_end`, read from
      // the in-flight event (never the stored, possibly truncated copy). An
      // assistant `message_end` is never counted (`turn_end` is its source),
      // and `turn_end.toolResults` is never counted.
      // See change: count-non-message-usage.
      if (msg.event.eventType === "message_end") {
        const m = (msg.event.data as { message?: { role?: unknown; usage?: unknown } } | undefined)?.message;
        if (m?.role === "toolResult" && m.usage && typeof m.usage === "object") {
          accumulateUsage(sessionId, nonTurnStats(m.usage as Record<string, unknown>), "tool", replayed);
        }
      }
    }

    // Entry usage drained by the bridge (`usage` entries, compaction /
    // branch-summary usage). Same accumulator + kind-marked synthesis.
    // See change: count-non-message-usage.
    if (msg.type === "usage_recorded") {
      if (typeof msg.kind === "string" && msg.usage && typeof msg.usage === "object") {
        accumulateUsage(sessionId, nonTurnStats(msg.usage), msg.kind);
      }
      return;
    }

    // Heartbeat-carried agent liveness. `status: "streaming"` is otherwise a
    // one-way latch (`agent_end` is the only path back to `idle`), so a single
    // dropped `agent_end` sticks the card on `Thinking…` until a restart. The
    // bridge holds the truth and now reports it on every beat; here it is
    // reconciled against the stored status.
    //
    // Deliberately NOT routed through `stampUnreadIfTriggered`: the exemption
    // is by CALL PATH, not by a flag — a correction is not a finished turn, so
    // it must not stamp unread, append an `agent_end`, or fire any other
    // run-boundary consumer (design D3).
    //
    // See change: fix-stuck-streaming-status-latch.
    if (msg.type === "session_heartbeat") {
      // Reload liveness (settling / backgroundWork / sampledAt) is recorded
      // OUTSIDE the replay guard: it is the bridge's current truth, not history.
      // See change: fix-reload-during-run (D2/D3).
      noteHeartbeat(sessionId, msg);
      // `typeof === "boolean"`, not `!== undefined`: this arrives off a socket,
      // so a `null` would falsely settle a streaming session and a truthy
      // `"false"` string would falsely set an idle one to `streaming`. Anything
      // that is not a real boolean carries no liveness truth and is ignored,
      // which is exactly the old-bridge degradation path (D5).
      //
      // A `settling` not-running beat is skipped: the bridge sends it just AHEAD
      // of the `agent_end` it belongs to, so correcting to `idle` here would
      // consume the `streaming -> idle` edge that stamps `unread` and fans out
      // push. A truly lost `agent_end` heals on the settle-closing beat.
      const agentEndInFlight = msg.agentRunning === false && msg.settling === true;
      if (typeof msg.agentRunning === "boolean" && !agentEndInFlight && !replayingSessions.has(sessionId)) {
        const session = sessionManager.get(sessionId);
        if (session) {
          const updates = reconcileAgentLiveness(session.status, msg.agentRunning);
          if (updates) {
            // A live `ask_user` is real truth the correction must not erase —
            // the same gate `extractSessionUpdates` applies via
            // `hasPendingPrompt` (design D10).
            const applied =
              updates.currentTool === null && browserGateway.hasPendingPromptOtherThan(sessionId, FILE_ACCESS_KINDS)
                ? { status: updates.status }
                : updates;
            // `streaming`/`idle` disagreements mean a run-boundary event was
            // lost in transport — this log is the loss-rate signal the WS-churn
            // follow-up needs. `active → streaming` is NOT that: a re-register
            // unconditionally writes `active`, so no event need have been lost.
            // Saying so would skew the very analysis the log exists for.
            const cause =
              session.status === "active"
                ? "post-register status did not reflect the live turn"
                : "a run-boundary event was lost in transport";
            console.log(
              `[reconcile] session ${sessionId}: ${session.status} -> ${applied.status} (bridge agentRunning=${msg.agentRunning}; ${cause})`,
            );
            sessionManager.update(sessionId, applied as Partial<DashboardSession>);
            browserGateway.broadcastSessionUpdated(sessionId, applied);
          }
        }
      }
    }

    if (msg.type === "replay_complete") {
      // The controller runs `exitReplay` once per replay (first exit wins), so
      // a late `replay_complete` after an idle/cap exit is a no-op.
      // Clear any stale OpenSpec activity state that may have leaked (e.g.
      // from events forwarded before the replay flag was set). Deliberately
      // OUTSIDE the once-only exit: idempotent, so a duplicate is harmless.
      const preSession = sessionManager.get(sessionId);
      if (preSession?.openspecPhase || preSession?.openspecChange) {
        sessionManager.update(sessionId, {
          openspecPhase: null as any,
          openspecChange: null as any,
        });
      }
      replayController.complete(sessionId);
      hydration.completeReplay(sessionId);
    }

    if (msg.type === "session_register") {
      // A live bridge again: ends the disconnected window. Does NOT clear a
      // settling run (reconnect during retry backoff). See change: fix-reload-during-run (D2/D4).
      noteBridgeConnected(sessionId, Date.now());
      if (!msg.provisional) deps.onBridgeRegister?.(sessionId, msg.extensionIdentity, msg.sessionFile);
      // A bridge back within the grace cancels the side-thread interruption; its
      // follow-up `btw_state` resynchronizes. See change: add-btw-side-thread (D8).
      if (!msg.provisional) browserGateway.btwRelay.onBridgeBack(sessionId);
      // Release the bridge's held plugin declarations: manifest ownership table.
      // See change: move-subagents-to-plugin (D1).
      piGateway.sendToSession(sessionId, pluginOwnership.table());
      // Reset the once-per-activation liveness guard on every (re)register so
      // a resumed session re-stamps `{ live:true, liveEpoch }` on its next
      // activity event. Without this, a session manually closed (sidecar
      // `{ live:false, closedReason:"manual" }`) then resumed in the SAME
      // server run (same epoch, same sessionId via `pi --continue`) keeps the
      // guard entry, so `setLiveness` never re-fires — its `closedReason`
      // clear is unreachable and a resumed-then-crashed session is wrongly
      // excluded from recovery. See change: reopen-sessions-after-shutdown.
      stampedLiveEpoch.delete(sessionId);
      // A call running across the reconnect answers `404` until it ends:
      // re-seeding from replayed events would reintroduce the orphan-close
      // hazard. See change: distinguish-tool-result-pending-vs-gone (D2).
      inFlightToolCalls.clear(sessionId);
      // A register supersedes any cold hydration still loading or about to
      // insert, and decides the wipe. See change: fix-large-session-resume-replay (D5, D6).
      hydration.bumpRegister(sessionId);
      directoryService.cancelLoad?.(sessionId);
      // Skip the wipe only for a register that provably carries the SAME branch:
      // bridge-learned (count + leaf of the previous register) or learned from a
      // cold hydration (count + leaf + not mid-turn + store untouched since).
      // Compare entry counts (apples to apples) — not entries vs stored events.
      const leafEntryId = validLeafEntryId(msg.leafEntryId);
      const skipDecision = decideSkipWipe({
        eventCount: msg.eventCount,
        leafEntryId,
        liveTailOpen: msg.liveTailOpen,
        hasEvents: eventStore.hasEvents(sessionId),
        storeMaxSeq: eventStore.getMaxSeq(sessionId),
        bridgeLearned: hydration.getBridgeLearned(sessionId),
        storeComplete: hydration.storeComplete(sessionId),
        fingerprint: hydration.getFingerprint(sessionId),
      });
      const canSkipWipe = skipDecision.skip;
      // `none` only when the replay could change nothing here: a skipped replay is
      // still shown to plugins and still updates the record. See change:
      // negotiate-bridge-replay (D1).
      const held = hydration.beginReplay(sessionId, skipDecision);
      const plan: ReplayPlan =
        held && skipDecision.reason === "bridge-learned" && msg.liveTailOpen === false ? "none" : "full";
      const asked = msg.awaitsReplayPlan === true;
      if (asked) piGateway.sendToSession(sessionId, { type: "replay_plan", sessionId, plan });
      console.log(
        `[replay] register ${sessionId} skipWipe=${canSkipWipe} reason=${skipDecision.reason} plan=${asked ? plan : "not-asked"}`,
      );
      hydration.clearFingerprint(sessionId);
      // Store the bridge's entry count + leaf for future reconnect comparisons
      if (msg.eventCount !== undefined) {
        sessionManager.update(sessionId, { lastEntryCount: msg.eventCount });
        hydration.setBridgeLearned(sessionId, { entryCount: msg.eventCount, leafEntryId });
      }
      // Replay mode + one timer set per session; the previous register's timers
      // (and a still-draining exit flush) are cancelled here.
      replayController.begin(sessionId, { skipped: canSkipWipe });
      if (!canSkipWipe) {
        eventStore.deleteEventsForSession(sessionId);
        browserGateway.broadcastSessionStateReset(sessionId);
      }
      // NOTE: do NOT reset `hidden` here. The auto-hide decision is the sole
      // responsibility of `memorySessionManager.register` (first register vs
      // reattach-preserve). Resetting `hidden: false` on every register would
      // both defeat the auto-hide heuristic and wipe a manual hide on reattach.
      // See change: auto-hide-headless-worker-sessions.
      sessionManager.update(sessionId, { dataUnavailable: false });

      // The register carries the model (and, from a new bridge, its real window): reconcile
      // the window against it, whoever wrote `model` first. Provisional registers carry no model.
      // See change: authoritative-context-window.
      if (!msg.provisional && msg.model) {
        const { fields, changed } = reconcileSessionWindow(sessionId, msg.contextWindow);
        if (changed) browserGateway.broadcastSessionUpdated(sessionId, fields);
      }

      // Apply + persist the tri-state git-repo signal carried on register.
      // Register is the authority (arrival-independent, no git_info_update
      // race); persisting to .meta.json lets sessionFromMeta restore it on
      // cold start so an ended git-repo session keeps its +Worktree button.
      // See change: gate-session-worktree-button-on-git.
      if (msg.isGitRepo !== undefined) {
        sessionManager.update(sessionId, { isGitRepo: msg.isGitRepo });
        if (msg.sessionFile) {
          try {
            mergeSessionMeta(msg.sessionFile, { isGitRepo: msg.isGitRepo });
          } catch { /* best-effort */ }
        }
      }

      if (msg.sessionFile) {
        for (const other of sessionManager.listAll()) {
          if (other.id !== sessionId && other.sessionFile === msg.sessionFile) {
            // An ENDED holder has no bridge: the new registrant now owns the
            // transcript, so evict the predecessor instead of leaving a
            // fileless, un-archivable orphan. A non-ended holder is the
            // two-live-bridges case and keeps the clear-and-broadcast.
            // See change: fix-orphaned-ended-session-archive.
            // Same transcript path on a DIFFERENT origin device is a
            // different transcript: never evict across origins.
            const sameOrigin = other.originDeviceId === sessionManager.get(sessionId)?.originDeviceId;
            if (other.status === "ended" && sameOrigin) {
              if (sessionArchive) {
                sessionArchive.evictSuperseded(other.id, sessionId);
                continue;
              }
              console.info("[archive] supersede skipped: archive unavailable");
            }
            sessionManager.update(other.id, { sessionFile: undefined });
            browserGateway.broadcastSessionUpdated(other.id, { sessionFile: null });
          }
        }
      }

      // Dedup: clean up ghost sessions in the same cwd that were auto-created
      // by duplicate bridge connections (e.g. extension loaded twice).
      // A ghost is active, has no sessionFile, no events, is not connected
      // to the pi-gateway, and was created very recently.
      const now = Date.now();
      for (const other of sessionManager.listAll()) {
        if (
          other.id !== sessionId &&
          other.cwd === msg.cwd &&
          other.status !== "ended" &&
          !other.sessionFile &&
          !piGateway.isSessionConnected(other.id) &&
          !eventStore.hasEvents(other.id) &&
          Math.abs(now - other.startedAt) < 30_000
        ) {
          console.error(`[event-wiring] Cleaning up ghost session ${other.id} (dup of ${sessionId} in ${msg.cwd})`);
          sessionManager.unregister(other.id);
          browserGateway.broadcastSessionRemoved(other.id);
        }
      }

      // Three-tier link: token → pid → cwd-FIFO. Each tier is independently
      // correct; `linkByToken` is the strong identity introduced by
      // `spawn-correlation-token`. cwd-FIFO is the legacy fallback for old
      // bridges that send neither token nor pid (and is logged so we can see
      // when it actually triggers).
      // Tiers 2–3 are gated by the register's pid target, resolved WITHOUT
      // own-entry evidence (never circular). See change: scope-pids-to-namespace.
      const registered = sessionManager.get(sessionId) ?? {
        pid: msg.pid,
        cwd: msg.cwd,
        pidNamespace: sanitizePidNamespace(msg.pidNamespace),
      };
      linkRegisterToSpawn(
        browserGateway.headlessPidRegistry,
        { sessionId, spawnToken: msg.spawnToken, pid: msg.pid, cwd: msg.cwd },
        msg.pid !== undefined ? resolvePidTarget(registered, getServerPidContext()) : undefined,
      );

      // ── generic plugin-ref resolution ────────────────────────────────
      // A plugin (or a first-party feature spawning in core) filed an opaque
      // identity/config ref against this session's spawn TOKEN before the
      // spawn await. Now that `linkByToken` bound the entry's sessionId,
      // resolve the ref, promote it onto the (persisted) entry, merge its
      // owned keys onto the session (+ `.meta.json`), apply the core-owned
      // lifecycle, and notify the owning plugin — all BEFORE first-event
      // forwarding / pending-prompt dispatch (task 3.1). Core carries the blob;
      // it never parses the interior. cwd never confers ownership (task 3.3).
      // See change: detach-automation-goal-from-core.
      {
        const reg = browserGateway.headlessPidRegistry;
        let ref: Record<string, unknown> | undefined;
        let ownerId: string | undefined;
        let lifecycle:
          | {
              recover?: boolean;
              finalizeOnSocketClose?: boolean;
              hidden?: boolean;
              archiveOnEnd?: boolean;
              close?: { idle?: { afterMs: number }; mode?: "sleep" | "archive" };
            }
          | undefined;
        const resolved = msg.spawnToken ? pendingPluginRefRegistry?.resolve(msg.spawnToken) : null;
        if (resolved) {
          // First register: consumed from the token store. Promote onto the
          // persisted entry so a reconnect / keeper respawn re-resolves it.
          ref = resolved.ref;
          ownerId = resolved.ownerId;
          lifecycle = resolved.lifecycle;
          if (Object.keys(ref).length > 0) reg.setPluginRef(sessionId, ref);
        } else {
          // Reconnect / cold-start restore: the token was already consumed;
          // read the ref promoted onto the entry. No owner-notify (owner
          // already knew; ownerId is not persisted) and no lifecycle re-apply
          // (`recover` was persisted to `.meta.json`; `finalizeOnSocketClose`
          // is re-declared only on a fresh spawn). Merge stays idempotent.
          ref = reg.getPluginRef(sessionId);
        }
        if (ref && Object.keys(ref).length > 0) {
          // First register (owner known): record the ref in the owner's durable
          // `pluginRefs` bag. Reattach (owner not persisted on the entry): the
          // bag already came back via the register carry-over / boot scan, so
          // only re-apply the top-level keys (idempotent).
          if (resolved && ownerId && pendingPluginRefRegistry) {
            ref = applyPluginRef(
              { sessionManager, sanitize: pendingPluginRefRegistry.sanitize },
              sessionId, ownerId, ref, { persist: true },
            );
          } else {
            sessionManager.update(sessionId, ref as Partial<DashboardSession>);
          }
        }
        if (ref && Object.keys(ref).length > 0) {
          const refUpdate = ref as Partial<DashboardSession>;
          const session = sessionManager.get(sessionId);
          const sessionFile = session?.sessionFile ?? msg.sessionFile;
          if (sessionFile) {
            try {
              mergeSessionMeta(sessionFile, {
                ...ref,
                ...(session?.pluginRefs ? { pluginRefs: session.pluginRefs } : {}),
              } as Partial<SessionMeta>);
            } catch (err) {
              console.warn(
                `[event-wiring] failed to persist pluginRef to .meta.json for ${sessionId}:`,
                err,
              );
            }
          }
          browserGateway.broadcastSessionUpdated(sessionId, refUpdate);
        }
        if (lifecycle) {
          // Core-owned lifecycle from the DECLARATION (never the ref body).
          // `recover` persists to `.meta.json` only when explicitly false
          // (additive opt-out byte); `finalizeOnSocketClose` is in-memory only
          // (read at the pi-gateway socket-close finalize branch).
          const inMemory: Partial<DashboardSession> = {};
          if (lifecycle.recover !== undefined) inMemory.recover = lifecycle.recover;
          if (lifecycle.finalizeOnSocketClose !== undefined) {
            inMemory.finalizeOnSocketClose = lifecycle.finalizeOnSocketClose;
          }
          if (Object.keys(inMemory).length > 0) sessionManager.update(sessionId, inMemory);
          // Plugin-declared hide (e.g. chat-gateway Discord sessions): the same
          // `hidden` flag the headless auto-hide sets, persisted via the routine
          // `.meta.json` save. Fresh resolution only — this block never re-runs
          // on reattach, so a later unhide survives. Broadcast, or every open
          // board keeps the card until a full refresh.
          // See change: hide-chat-gateway-sessions.
          if (lifecycle.hidden === true) {
            // `pluginHidden` persists the INTENT so a post-restart respawn
            // re-register keeps it hidden. See change: fix-plugin-hidden-across-restart.
            sessionManager.update(sessionId, { hidden: true, pluginHidden: true });
            browserGateway.broadcastSessionUpdated(sessionId, { hidden: true });
          }
          if (lifecycle.recover === false) {
            const session = sessionManager.get(sessionId);
            if (session?.sessionFile) {
              try {
                mergeSessionMeta(session.sessionFile, { recover: false });
              } catch { /* best-effort */ }
            }
          }
          // Disposable-on-end declaration: memory + its OWN sidecar write (the
          // ref merge above is skipped for an empty ref, so a declaration-only
          // filing would otherwise never reach disk before a routine save).
          // See change: archive-service-sessions-on-end.
          if (lifecycle.archiveOnEnd !== undefined) {
            sessionManager.update(sessionId, { archiveOnEnd: lifecycle.archiveOnEnd });
            const file = sessionManager.get(sessionId)?.sessionFile ?? msg.sessionFile;
            if (file) {
              try {
                mergeSessionMeta(file, { archiveOnEnd: lifecycle.archiveOnEnd });
              } catch { /* best-effort */ }
            }
          }
          // Plugin-declared close policy (validated when filed). `owner` routes
          // the plugin's closer + authorizes its close requests only; the
          // reaper's governance reads only the declared fields. Persisted so a
          // restart keeps the session governed. See change: add-session-close-plugin-hook.
          if (lifecycle.close && ownerId) {
            const closePolicy = {
              owner: ownerId,
              ...(lifecycle.close.idle ? { idleAfterMs: lifecycle.close.idle.afterMs } : {}),
              mode: lifecycle.close.mode ?? "sleep",
            } as const;
            sessionManager.update(sessionId, { closePolicy });
            const file = sessionManager.get(sessionId)?.sessionFile ?? msg.sessionFile;
            if (file) {
              try {
                mergeSessionMeta(file, { closePolicy });
              } catch { /* best-effort */ }
            }
          }
        }
        // Owner-notify: only on a fresh resolution (carries ownerId), BEFORE
        // first-event forwarding / pending-prompt dispatch (task 3.1).
        if (ownerId && ref) dispatchPluginSessionResolved?.(ownerId, sessionId, ref);
      }

      // ── principalOwner arm (§6.2 / D11) ──────────────────────────────
      // Resolve the human owner a trusted spawn road filed against this spawn
      // token BEFORE the spawn await. Token-keyed only — cwd never confers
      // ownership. Consumed once on first register; a reconnect / cold-start
      // restore reads the owner back from `.meta.json` via `sessionFromMeta`,
      // so no re-resolution is needed here.
      // Re-register of a session the boot scan could not restore (no transcript
      // yet): bring the persisted owner back into memory BEFORE any full
      // `.meta.json` save can overwrite it. Never overrides an in-memory owner.
      if (!sessionManager.get(sessionId)?.principalOwner && msg.sessionFile) {
        const persisted = readSessionMeta(msg.sessionFile)?.principalOwner;
        if (persisted) sessionManager.update(sessionId, { principalOwner: persisted });
      }
      if (pendingPrincipalOwnerRegistry && msg.spawnToken) {
        const owner = pendingPrincipalOwnerRegistry.resolve(msg.spawnToken);
        if (owner) {
          sessionManager.update(sessionId, { principalOwner: owner });
          // A fresh spawn registers before the in-memory session carries its
          // file; the register message itself does (same source as the
          // `source: "dashboard"` stamp below). Without the fallback the owner
          // never reaches `.meta.json` and a restart makes the session ownerless.
          const ownerFile = sessionManager.get(sessionId)?.sessionFile ?? msg.sessionFile;
          if (ownerFile) {
            try {
              mergeSessionMeta(ownerFile, { principalOwner: owner });
            } catch (err) {
              console.warn(
                `[event-wiring] failed to persist principalOwner to .meta.json for ${sessionId}:`,
                err,
              );
            }
          }
          browserGateway.broadcastSessionUpdated(sessionId, { principalOwner: owner });
        }
      }


      // ── initial-prompt arm ──────────────────────────────────────────
      // Consume any pending initial-prompt intent queued by the no-hook
      // Initialize button's spawn (e.g. `/skill:project-init`) or a goal
      // driver's reprime, and dispatch it as the session's first prompt.
      // Runs AFTER ref resolution + owner-notify so an owned session's owner is
      // always notified before its first prompt is dispatched (task 3.1).
      // Moved here from `onSessionRegistered`. See change:
      // detach-automation-goal-from-core (was project-init-skill-and-profiles).
      if (pendingInitialPromptRegistry) {
        const prompt = pendingInitialPromptRegistry.consume(msg.cwd);
        if (prompt) {
          // The preferences snapshot must reach the bridge before its first
          // prompt: `onSessionRegistered` pushes it too, but its order relative
          // to this branch is not guaranteed. Same socket → FIFO, so the bridge
          // applies the compat switch before the run starts.
          // See change: retire-anthropic-messages-bridge (design D3, #E10).
          piGateway.sendToSession(sessionId, buildPreferencesUpdate(preferencesStore));
          sendPromptExplainingBtwRefusal(sessionId, { type: "send_prompt", sessionId, text: prompt });
        }
      }

      // Resolve the originating browser `requestId` (when known) so the
      // upcoming session_added broadcast can carry spawnRequestId and the
      // client can auto-select / dismiss its placeholder.
      // See change: spawn-correlation-token.
      const spawnRequestId = (msg.spawnToken && pendingClientCorrelations)
        ? pendingClientCorrelations.consume(msg.spawnToken)
        : undefined;

      const isNewSession = !knownSessionIds.has(sessionId);
      knownSessionIds.add(sessionId);
      // Decision matrix delegated to `decideDashboardSource` — strong
      // signal (`msg.dashboardSpawned`, sent on every register from
      // bridges that have `PI_DASHBOARD_SPAWN_TOKEN`) wins, with the
      // legacy `pendingDashboardSpawns` FIFO as fallback for older
      // bridges. See change: fix-dashboard-source-mislabelling.
      const pendingCount = pendingDashboardSpawns.get(msg.cwd) ?? 0;
      const decision = decideDashboardSource({
        dashboardSpawned: msg.dashboardSpawned,
        pendingCount,
        isNewSession,
        strictCorrelation: STRICT_SPAWN_CORRELATION,
      });
      if (decision.shouldStamp) {
        if (decision.consumeLegacyCounter) {
          if (pendingCount <= 1) pendingDashboardSpawns.delete(msg.cwd);
          else pendingDashboardSpawns.set(msg.cwd, pendingCount - 1);
          // Single-line warning so we can observe how often the weak
          // cwd-only signal still fires in the wild. Mirrors the
          // existing fallback log in headlessPidRegistry.linkSession.
          // See change: fix-dashboard-spawn-correlation-by-token.
          console.log(
            `[event-wiring] cwd-FIFO source-stamp fallback sessionId=${sessionId} cwd=${msg.cwd}`,
          );
        }
        const currentSource = sessionManager.get(sessionId)?.source;
        if (currentSource !== "dashboard") {
          sessionManager.update(sessionId, { source: "dashboard" });
          browserGateway.broadcastSessionUpdated(sessionId, { source: "dashboard" });
        }
        // Only persist to the .meta.json sidecar on the strong-signal
        // branch. The cwd-FIFO fallback is too weak to corrupt the
        // on-disk record — a CLI register that races a recent
        // dashboard spawn in the same cwd would otherwise persist
        // the wrong tag across restarts.
        // See change: fix-dashboard-spawn-correlation-by-token.
        if (decision.persistMeta && msg.sessionFile) {
          try {
            // Merge, not overwrite, so any other fields already written
            // synchronously by sibling onSessionRegistered handlers
            // (notably `gitWorktreeBase` from add-worktree-spawn-dialog)
            // survive this stamp. Previously a `writeSessionMeta` here
            // clobbered prior writes.
            mergeSessionMeta(msg.sessionFile, { source: "dashboard" });
          } catch { /* best-effort */ }
        }
      }

      // Fork-parent lookup is keyed by spawn token (was: cwd, racy on
      // multi-fork-in-same-cwd). See change: spawn-correlation-token.
      const forkParent = msg.spawnToken
        ? pendingForkRegistry.consumeFork(msg.spawnToken)
        : undefined;
      // Key the order map by the RESOLVED group path (parent repo for
      // worktree sessions) so the entry lands under the key the client
      // reads. Falls back to msg.cwd when the session isn't in the manager
      // yet (plain checkout → resolved path == cwd anyway).
      // See change: simplify-session-card-ordering.
      const pinned = preferencesStore.getPinnedDirectories();
      const registeredSession = sessionManager.get(sessionId);
      const orderKey = registeredSession
        ? resolveOrderKey(registeredSession, pinned)
        : msg.cwd;
      sessionOrderManager.insert(orderKey, sessionId);

      if (forkParent) {
        const session = sessionManager.get(sessionId);
        if (session && !session.attachedProposal) {
          // Use the actual parent session's proposal, not any random ended session
          const parent = sessionManager.get(forkParent);
          if (parent?.attachedProposal) {
            sessionManager.update(sessionId, { attachedProposal: parent.attachedProposal });
          }
        }
      }

      // validIds = sessions sharing the same resolved group key (not raw
      // cwd), so worktree siblings count toward the same order list.
      const validIds = new Set(
        sessionManager.listAll()
          .filter((s) => resolveOrderKey(s, pinned) === orderKey)
          .map((s) => s.id),
      );
      const order = sessionOrderManager.getOrder(orderKey, validIds);
      browserGateway.broadcastToAll({ type: "sessions_reordered", cwd: orderKey, sessionIds: order });

      const updatedSession = sessionManager.get(sessionId);
      if (updatedSession) {
        browserGateway.broadcastSessionAdded(updatedSession, spawnRequestId ? { spawnRequestId } : undefined);
      }

      // UNGATED by `isNewCwd` below: that check is false whenever an ENDED
      // session already carries this cwd, while the folder-HEAD key set skips
      // ended sessions — exactly the ended-only-folder case entry refresh must
      // cover. See change: fix-folder-header-worktree-branch-leak.
      directoryService.refreshFolderHeadsForEnteringKeys?.();

      const isNewCwd = !sessionManager.listAll().some(
        (s) => s.id !== sessionId && s.cwd === msg.cwd,
      );
      if (isNewCwd) {
        directoryService.onDirectoryAdded(msg.cwd).then(({ sessions, openspecData }) => {
          // Shared guard + `restore()` seed: never resurrects an archived id,
          // never writes a sidecar. See change: fix-discovery-resurrects-archived.
          for (const s of seedDiscoveredHistory(sessions, { sessionManager, sessionArchive })) {
            browserGateway.broadcastSessionAdded(s);
          }
          browserGateway.broadcastToAll({
            type: "openspec_update",
            cwd: msg.cwd,
            data: openspecData,
          } as any);
        }).catch(() => {});
      }

      const pendingResume = browserGateway.pendingResumeRegistry.consume(msg.cwd);
      if (pendingResume) {
        sendPromptExplainingBtwRefusal(sessionId, {
          type: "send_prompt",
          sessionId,
          text: pendingResume.text,
          images: pendingResume.images,
        });
        // Clear `resuming` on the OLD session that triggered the auto-resume,
        // not the new session that just registered. The new session never had
        // `resuming: true`; clearing it there was a no-op and left the old
        // session permanently stuck. The 30s onTimeout was also cancelled by
        // `consume()`, so without this fix the old session stays frozen forever.
        sessionManager.update(pendingResume.oldSessionId, { resuming: false });
        browserGateway.broadcastSessionUpdated(pendingResume.oldSessionId, { resuming: false });
      }
    }

    // Pi's queue mirror (steer + follow-up) forwarded from the bridge.
    // Caches `pendingQueues` on the session and broadcasts to subscribed browsers.
    // See change: add-followup-edit-and-steer-cancel.
    if (msg.type === "queue_update") {
      const steering = Array.isArray(msg.steering) ? msg.steering : [];
      const followUp = Array.isArray(msg.followUp) ? msg.followUp : [];
      const update = { pendingQueues: { steering, followUp } } as Partial<DashboardSession>;
      sessionManager.update(sessionId, update);
      if (!replayingSessions.has(sessionId)) {
        browserGateway.broadcastSessionUpdated(sessionId, update);
      }
      return;
    }

    // Bridge ack for a `send_prompt` (capture-before-send streaming verdict).
    // Forwarded verbatim to subscribed browsers so the optimistic
    // `pendingPrompt` bubble can transition to "sent" (fresh:true) or drop
    // (fresh:false, raced mid-turn). Transient signal — not cached on the
    // session. See change: optimistic-prompt-progress.
    if (msg.type === "prompt_received") {
      // `sessionId` here is the OWNING connection's attribution (the gateway
      // already refuses a frame whose named id belongs to another socket), so a
      // displaced bridge cannot acknowledge the current owner's prompt.
      // See change: fix-spawn-correlation-ttl-coupling (D7).
      if (msg.promptId) pendingPromptAcks?.acknowledge(msg.promptId, sessionId);
      browserGateway.sendToSubscribers(sessionId, {
        type: "prompt_received",
        sessionId,
        fresh: msg.fresh,
        ...(msg.promptId ? { promptId: msg.promptId } : {}),
      });
      return;
    }

    // A message the bridge THREW AWAY. Its only prior record was a
    // `console.error` written to /dev/null whenever `capturePiOutput` is false
    // (the default). See change: fix-spawn-correlation-ttl-coupling (D6).
    if (msg.type === "inbound_drop_report") {
      console.error(
        `[bridge-drop] session=${sessionId} class=${msg.dropClass} ` +
          `messageType=${msg.messageType ?? "unknown"} ` +
          `droppedSessionId=${msg.droppedSessionId ?? "none"}` +
          (msg.suppressed ? ` suppressed=${msg.suppressed}` : ""),
      );
      return;
    }


    // A slice of a remote session's transcript (D12, task 11.6). Retained on
    // disk because the origin host will leave and the transcript has to
    // outlive it (11.10), at full fidelity the 4 KB-capped in-memory store
    // cannot provide (11.9).
    if (msg.type === "transcript_chunk") {
      if (msg.refused) {
        console.error(
          `[transcript] session=${sessionId} refused by bridge: ${msg.refused.cause} — ${msg.refused.reason}`,
        );
        return;
      }
      try {
        if (!remoteTranscriptStore) return;
        // Keyed on the ROUTING id, never `msg.sessionId`: the payload id is a
        // bridge-supplied field, and honouring it would let one bridge
        // overwrite another session's retained transcript.
        remoteTranscriptStore.append(sessionId, msg.entries, {
          restarted: msg.restarted,
          complete: msg.complete,
        });
      } catch (err) {
        // A rejected session id is the store refusing to build a path from
        // untrusted input; that is a refusal to record, never a crash.
        console.error(`[transcript] session=${sessionId} not retained: ${String(err)}`);
      }
      return;
    }

    // How the bridge chose its endpoint, and every refusal to move off it.
    // Written to the SERVER's stdout because the bridge's own log is discarded
    // under the default `capturePiOutput:false` (task 10.5).
    if (msg.type === "bridge_diagnostic") {
      console.error(`[bridge-transport] session=${sessionId} ${msg.event}: ${msg.detail}`);
      return;
    }

    // The session left for another instance (D11, task 9.3). Recorded as an
    // ENDED session carrying a destination rather than a new status value: it
    // did end here, and every existing consumer already handles `ended`. What
    // it must not look like is a crash, which is precisely an `ended` with no
    // explanation.
    if (msg.type === "session_moved") {
      const movedTo = { instanceId: msg.instanceId, endpoint: msg.endpoint, at: Date.now() };
      sessionManager.update(sessionId, { movedTo, status: "ended", endedAt: movedTo.at });
      browserGateway.broadcastSessionUpdated(sessionId, {
        movedTo,
        status: "ended",
        endedAt: movedTo.at,
      });
      console.error(
        `[gateway] session moved away: ${sessionId} -> instance=${msg.instanceId}${msg.endpoint ? ` (${msg.endpoint})` : ""}`,
      );
      return;
    }

    if (msg.type === "first_message_update") {
      sessionManager.update(sessionId, { firstMessage: msg.firstMessage });
      browserGateway.broadcastSessionUpdated(sessionId, { firstMessage: msg.firstMessage });
    }

    if (msg.type === "session_unregister") {
      // Drop the per-session debounce entry so a future re-register with the
      // same id does not silently suppress its first activity broadcast.
      lastActivityBroadcastAt.delete(sessionId);
      // Locality bookkeeping is per-session-life: a re-registered id must be
      // able to notify again. See change: scope-openspec-auto-attach-to-session-cwd.
      localityNoticesSent.delete(sessionId);
      locallyEvidencedChanges.delete(sessionId);
      pendingLocalAttach.delete(sessionId);
      sessionCommandRegistry.remove(sessionId);
      browserGateway.broadcastSessionRemoved(sessionId);
    }

    if (msg.type === "commands_list") {
      // Retain the latest list so `/api/pi-resources` can tell a skill the
      // session loaded from one merely present on disk. The registry's own
      // settling rule keeps a transitional reload list from emptying it.
      // See change: fix-skill-discovery-parity.
      sessionCommandRegistry.retain(sessionId, msg.commands);
      // A reload can reveal skill changes no watcher sees (body edits, npm
      // packages): let pi-resource subscribers (skill-atlas) re-check. Unknown
      // session → no cwd → nothing to emit. See change: add-skill-atlas-screen (D5).
      const reportingCwd = sessionManager.get(sessionId)?.cwd;
      if (reportingCwd) directoryService.notifyPiResourcesInvalidated?.(reportingCwd);
      browserGateway.sendToSubscribers(sessionId, {
        type: "commands_list",
        sessionId,
        commands: msg.commands,
      });
    }

    // An older bridge's legacy flow-list message falls through unhandled: the
    // flow list is plugin-owned (flows plugin catalog event). See change:
    // flows-dock-chip-and-panel-actions (D8).

    if (msg.type === "git_info_update") {
      // Compose live worktree state from bridge + server-cached base ref
      // (loaded earlier from .meta.json by session-scanner / spawn flow).
      // `null` clears unless parentage is already resolved (worktree removed
      // underneath a live session — parentage is immutable once known);
      // `undefined` leaves existing value untouched.
      // See changes: add-worktree-spawn-dialog,
      //               fix-worktree-grouping-lost-on-remove.
      const composedWorktree = composeWorktreePayload(
        msg.gitWorktree,
        sessionManager.get(sessionId)?.gitWorktreeBase,
        sessionManager.get(sessionId)?.gitWorktree,
      );
      const gitUpdates: Record<string, unknown> = {
        gitBranch: msg.gitBranch,
        gitBranchUrl: msg.gitBranchUrl,
        gitPrNumber: msg.gitPrNumber,
        gitPrUrl: msg.gitPrUrl,
      };
      // Working-tree dirtiness + drift (broadcast half of the hybrid).
      // Omitted by the bridge on an inconclusive probe, so a missing field
      // leaves the last known status untouched rather than clearing it.
      // See change: add-session-uncommitted-indicator-and-commit.
      if (msg.gitStatus !== undefined) {
        gitUpdates.gitStatus = msg.gitStatus;
      }
      // PR status tuple (async bridge probe). Guarded: `null` clears (known
      // no PR / branch change), absent (older bridge, or unknown after a
      // fork) leaves the stored value untouched. Number/url above stay
      // unconditional — the new bridge always sends them when known.
      // See change: redesign-composer-session-strip (D5).
      // The tuple is ATOMIC with the number: when no PR number is known
      // (absent = unknown after a fork/resume, or null = no PR) the status
      // fields are cleared too, so a stale "open · passing" can never outlive
      // its PR. Cleared as `null` (not `undefined`) so the broadcast carries
      // the clear. See change: redesign-composer-session-strip (doubt-review #1).
      // A known number WITHOUT any status field comes from an older bridge
      // (the new bridge always sends the whole tuple): drop any stored status
      // so a stale rich tuple never pairs with a different PR number.
      // See change: redesign-composer-session-strip (review round 1).
      const PR_STATUS_KEYS = ["gitPrState", "gitPrDraft", "gitPrChecks", "gitPrCheckedAt"] as const;
      const prKnown = msg.gitPrNumber != null;
      const legacyNumberOnly = prKnown && PR_STATUS_KEYS.every((k) => msg[k] === undefined);
      const stored = sessionManager.get(sessionId);
      for (const key of PR_STATUS_KEYS) {
        if (!prKnown) gitUpdates[key] = null;
        else if (legacyNumberOnly) {
          if (stored?.[key] != null) gitUpdates[key] = null;
        } else if (msg[key] !== undefined) gitUpdates[key] = msg[key];
      }
      // Refresh + persist the tri-state git-repo signal when the bridge
      // includes it (confirmed repo). Register remains the authority.
      // See change: gate-session-worktree-button-on-git.
      if (msg.isGitRepo !== undefined) {
        gitUpdates.isGitRepo = msg.isGitRepo;
        const gitSessionFile = sessionManager.get(sessionId)?.sessionFile;
        if (gitSessionFile) {
          try {
            mergeSessionMeta(gitSessionFile, { isGitRepo: msg.isGitRepo });
          } catch { /* best-effort */ }
        }
      }
      if (composedWorktree !== undefined) {
        // Map wire `null` → in-memory `undefined` so the field clears
        // cleanly on the DashboardSession (only reached when no prior
        // parentage — a resolved value is retained by the composer).
        gitUpdates.gitWorktree = composedWorktree ?? undefined;
      }
      // Server-internal resolution signal: the bridge has reported worktree
      // state at least once — INCLUDING the cleared-`null` case, which is what
      // makes a non-worktree session reject-capable. Store-only: applied via a
      // separate `update` so it never enters the broadcast payload.
      // See change: scope-openspec-auto-attach-to-session-cwd (design D8).
      const worktreeReported = composedWorktree !== undefined;
      // Capture the resolved order key BEFORE applying the update — at this
      // point `gitWorktree` is not yet set, so the key is the raw worktree
      // cwd the id was inserted under at register time.
      const beforeWtSession = sessionManager.get(sessionId);
      const oldOrderKey = beforeWtSession ? resolveOrderKey(beforeWtSession, preferencesStore.getPinnedDirectories()) : undefined;
      sessionManager.update(sessionId, gitUpdates);
      if (worktreeReported) {
        sessionManager.update(sessionId, { gitWorktreeReported: true } as Partial<DashboardSession>);
      }
      browserGateway.broadcastSessionUpdated(sessionId, gitUpdates);
      maybeRekeyOrder(sessionId, oldOrderKey);
    }

    if (msg.type === "git_commit_draft_result") {
      // Bridge replied to a `/api/git/commit-draft` relay. Settle the pending
      // HTTP request. See change: add-session-uncommitted-indicator-and-commit.
      commitDraftRelay?.resolve(msg);
    }

    if (msg.type === "cwd_missing") {
      // Bridge detected `existsSync(cwd) === false`. Stamp + broadcast.
      // Idempotent: re-emitting on a stamped session is harmless.
      // See change: add-worktree-lifecycle-actions.
      sessionManager.update(sessionId, { cwdMissing: true });
      browserGateway.broadcastSessionUpdated(sessionId, { cwdMissing: true });
    }

    if (msg.type === "pi_version_update") {
      // Bridge reports the pi version its session actually runs (ground truth
      // from inside pi's process). Store + broadcast, mirroring git_info_update.
      // The below-floor flag replaces per-feature pi version gates: one generic
      // signal, `null` when in-floor so a stale flag is cleared.
      // See change: restore-pi-version-skew-surface, update-pi-core-1-0-adopt-apis.
      const piBelowFloor = computePiBelowFloor(msg.version, serverPiMinimum());
      sessionManager.update(sessionId, { piVersion: msg.version, piBelowFloor });
      browserGateway.broadcastSessionUpdated(sessionId, { piVersion: msg.version, piBelowFloor });
    }

    if (msg.type === "files_list") {
      browserGateway.sendToSubscribers(sessionId, {
        type: "files_list",
        sessionId,
        query: msg.query,
        files: msg.files,
      });
    }

    if (msg.type === "models_list") {
      // Kept per connection: the models a session-reported (folder) provider lists.
      // See change: package-registered-provider-loading (D6).
      setModelsForSession(sessionId, msg.models);
      // Broadcast to all browsers (not just subscribers) so model selector
      // is available even before the user opens the session
      browserGateway.broadcastToAll({
        type: "models_list",
        sessionId,
        models: msg.models,
        // Forwarded verbatim; absent on a clean refresh and on older bridges.
        // See change: upgrade-model-selector-primitives.
        ...(msg.refreshErrors ? { refreshErrors: msg.refreshErrors } : {}),
      } as any);
    }

    if (msg.type === "providers_list") {
      // Cache the bridge-pushed catalogue. Browsers don't subscribe to it
      // directly; they read via GET /api/provider-auth/status.
      // Broadcast `models_refreshed` ONLY when the catalogue contents
      // actually changed. Routine state-syncs (every fork/resume/reconnect/
      // subscribe) re-send identical content; broadcasting unconditionally
      // wipes every browser's modelsMap and — because App.tsx's
      // auto-subscribe effect skips re-requesting models for any session
      // that's already in `subscribedRef`, leaves previously-visited
      // sessions with an empty model selector until reconnect.
      //
      // The catalogue cache is now a pure read consumer for the Settings
      // UI (`GET /api/provider-auth/status`). No broadcast: the model-
      // selector dropdown lives on the independent `models_list` channel
      // which is per-session-broadcast already; per-session updates are
      // self-healing without a global wipe.
      // See changes: replace-hardcoded-provider-lists,
      //              fix-providers-list-spurious-models-refreshed,
      //              simplify-model-selection-channels.
      // Per connection, with the session's folder (origin `session` providers).
      // See change: package-registered-provider-loading (D6).
      setCatalogueForSession(sessionId, msg.providers, {
        cwd: sessionManager.get(sessionId)?.cwd,
        connected: piGateway.getConnectedSessionIds(),
      });
    }

    if (msg.type === "model_update") {
      const modelUpdates: Partial<DashboardSession> = {
        model: msg.model,
      };
      if (msg.thinkingLevel !== undefined) {
        modelUpdates.thinkingLevel = msg.thinkingLevel;
      }
      sessionManager.update(sessionId, modelUpdates);
      // `model` is bound to the window: re-resolve it (the bridge value wins, else the
      // registry, else the heuristic) and publish it in the same broadcast.
      // See change: authoritative-context-window.
      const { fields: windowFields } = reconcileSessionWindow(sessionId, msg.contextWindow);
      browserGateway.broadcastSessionUpdated(sessionId, { ...modelUpdates, ...windowFields });
    }

    // Legacy extension_ui_request/dismiss removed — replaced by PromptBus protocol.

    // ── PromptBus protocol messages (extension → browser) ──
    // M2 — direct `currentTool` writes. These are sibling branches OUTSIDE the
    // `event_forward` block, so they never reach `extractSessionUpdates`; the
    // fold (M1) cannot cover them and they must write for themselves.
    // They are also trigger-complete (D6a): the `prompt_request` branch
    // evaluates the unread trigger and the `questionFirst` reorder itself, so
    // correctness does not depend on whether `prompt_request` or the matching
    // `tool_execution_start` wins the race.
    // See change: restore-ask-user-tool-state-on-reconnect (D1/D6a).
    if (msg.type === "prompt_request") {
      // Only track for a session the server still owns. `trackPromptRequest`
      // creates an entry for ANY id, while every clear path only removes an
      // entry that already exists — so a `prompt_request` that races or trails
      // `onUnregister` would recreate the registry after the unregister cleanup
      // has run, with nothing left to clear it. Under the reaper's pending-ask
      // union (D5) that is a permanent `hasPendingAsk: true`: a dead session
      // that can never be reclaimed, i.e. exactly the leak D6b closes.
      // `unregister` keeps the record and flips it to `"ended"`, so a bare
      // existence check is not enough — the dead session is still `get`-able.
      // See change: restore-ask-user-tool-state-on-reconnect.
      const owner = sessionManager.get(sessionId);
      if (!owner || owner.status === "ended") return;
      // Version-skew guard: a pre-split bridge ships `ctx.ui.notify` as a
      // `prompt_request { prompt.type: "notify" }`. A notification is not an
      // unanswered ask, so it must not reach `trackPromptRequest` — everything
      // downstream of the phantom "Needs you" flows from that one call. The
      // guard normalizes the legacy shape and delivers it on the notify
      // channel, so a browser never sees the raw frame.
      // See change: split-notify-from-prompt-request (Decision 2).
      if ((msg as any).prompt?.type === "notify") {
        handleNotify(sessionId, fromLegacyPromptRequest(msg as any));
        return;
      }
      browserGateway.trackPromptRequest(sessionId, msg as any);
      const promptId = (msg as any).promptId as string | undefined;
      {
        const meta = (msg as any).prompt?.metadata as { kind?: unknown; path?: unknown; subject?: unknown } | undefined;
        if (
          meta?.kind === "agent-path-gate-confirm" &&
          promptId &&
          typeof meta.path === "string" &&
          typeof meta.subject === "string"
        ) {
          // First sight only: a replayed prompt neither re-registers nor extends the TTL.
          agentConfirmRegistry.observe(sessionId, promptId, { path: meta.path, subject: meta.subject }, "confirm");
        } else if (
          meta?.kind === "agent-path-gate" &&
          promptId &&
          typeof meta.path === "string" &&
          typeof meta.subject === "string"
        ) {
          // The gate's select prompt: lets a later `path_gate_refusal` bind to it.
          agentConfirmRegistry.observe(sessionId, promptId, { path: meta.path, subject: meta.subject }, "select");
        }
      }
      if (!replayingSessions.has(sessionId)) syncAwaitingFileAccess(sessionId);
      if (replayingSessions.has(sessionId)) {
        // Inside the replay window the bridge's re-sent burst is a snapshot;
        // collect the id for the exit reconcile and write nothing — the replay
        // exit owns `currentTool` for a replaying session, and writing here
        // would also mean a `session_updated` broadcast the spec forbids (R10).
        if (promptId) {
          let ids = replayPromptIds.get(sessionId);
          if (!ids) {
            ids = new Set();
            replayPromptIds.set(sessionId, ids);
          }
          ids.add(promptId);
        }
      } else {
        // Snapshot BEFORE our own write, exactly as the event path does at the
        // top of `event_forward` — otherwise the edge this branch is here to
        // preserve would compare the new value against itself.
        const sessionBefore = sessionManager.get(sessionId);
        const beforeSnapshot = {
          status: sessionBefore?.status,
          currentTool: sessionBefore?.currentTool,
        };
        // Precedence (D3): a genuine in-flight tool wins; only an empty field
        // is folded to "ask_user".
        const promptKind = (msg as any).prompt?.metadata?.kind;
        const isFileAccessPrompt = typeof promptKind === "string" && (FILE_ACCESS_KINDS as readonly string[]).includes(promptKind);
        if (sessionBefore && !sessionBefore.currentTool && !isFileAccessPrompt) {
          sessionManager.update(sessionId, { currentTool: "ask_user" });
          browserGateway.broadcastSessionUpdated(sessionId, { currentTool: "ask_user" });
        }
        const sessionAfter = sessionManager.get(sessionId);
        const afterSnapshot = {
          status: sessionAfter?.status,
          currentTool: sessionAfter?.currentTool,
        };
        stampUnreadIfTriggered(sessionId, msg.type, beforeSnapshot, afterSnapshot);
        if (
          !!isQuestionFirst?.() &&
          sessionAfter &&
          sessionAfter.status !== "ended" &&
          afterSnapshot.currentTool === "ask_user" &&
          beforeSnapshot.currentTool !== "ask_user"
        ) {
          moveSessionToFrontAndBroadcast(sessionId, sessionAfter);
        }
      }
      // Requester-scoped delivery of a resync reply (D4): a token-carrying
      // re-emission goes to the ONE browser that asked, as a critical frame —
      // the guarded fan-out is exactly what shed the original prompt frame.
      // Every side effect above already ran; only the final delivery swaps.
      // No/expired token → deliverPromptResyncReply returns false → fan-out.
      // See change: fix-pending-prompt-lost-on-replay (task 2.4).
      if (!browserGateway.deliverPromptResyncReply(msg as any, sessionId)) {
        browserGateway.sendToSubscribers(sessionId, msg as any);
      }
    }

    // Notify: render + log only. Deliberately no `trackPromptRequest`, no
    // `currentTool` write, no unread stamp, no `questionFirst` reorder and no
    // `session_updated` broadcast — a notification is not a request.
    // See change: split-notify-from-prompt-request.
    if (msg.type === "notify") {
      const owner = sessionManager.get(sessionId);
      if (!owner || owner.status === "ended") return;
      // Validate before it reaches the log: a malformed frame would persist a
      // non-string message or a duplicate/absent row key. `level` keeps the
      // omitted-stays-omitted contract but is normalized when supplied — the
      // send site cannot be trusted to have done it (older bridge, plugin).
      const notifyId = (msg as any).notifyId;
      const message = (msg as any).message;
      if (typeof notifyId !== "string" || !notifyId || typeof message !== "string") return;
      const level = (msg as any).level;
      handleNotify(sessionId, {
        notifyId,
        message,
        ...(level === undefined ? {} : { level: normalizeNotifyLevel(level) }),
        ts: (msg as any).ts,
      });
      return;
    }

    if (msg.type === "prompt_dismiss" || msg.type === "prompt_cancel") {
      browserGateway.clearPromptRequest(sessionId, (msg as any).promptId);
      if (msg.type === "prompt_cancel") agentConfirmRegistry.cancel(sessionId, (msg as any).promptId);
      else agentConfirmRegistry.settle(sessionId, (msg as any).promptId);
      if (!replayingSessions.has(sessionId)) syncAwaitingFileAccess(sessionId);
      // Clear only when the registry is now empty AND the field still holds the
      // derived value — a real tool that started meanwhile must not be stomped.
      if (
        !replayingSessions.has(sessionId) &&
        !browserGateway.hasPendingPromptOtherThan(sessionId, FILE_ACCESS_KINDS) &&
        sessionManager.get(sessionId)?.currentTool === "ask_user"
      ) {
        sessionManager.update(sessionId, { currentTool: null });
        browserGateway.broadcastSessionUpdated(sessionId, { currentTool: null });
      }
      browserGateway.sendToSubscribers(sessionId, msg as any);
    }

    // ── Extension UI System (Phase 1): cache + broadcast ──
    // See change: add-extension-ui-modal.
    if (msg.type === "ui_modules_list") {
      sessionManager.update(sessionId, { uiModules: msg.modules });
      browserGateway.sendToSubscribers(sessionId, {
        type: "ui_modules_list",
        sessionId,
        modules: msg.modules,
      } as any);
    }

    if (msg.type === "ui_data_list") {
      const session = sessionManager.get(sessionId);
      const dataMap = { ...(session?.uiDataMap ?? {}) };
      // Per-event item cap (default N = 1000). Last-write-wins on overflow.
      const items = Array.isArray(msg.items) ? msg.items : [];
      const capped = items.length > UI_DATA_PER_EVENT_CAP
        ? items.slice(items.length - UI_DATA_PER_EVENT_CAP)
        : items;
      dataMap[msg.event] = capped;
      sessionManager.update(sessionId, { uiDataMap: dataMap });
      browserGateway.sendToSubscribers(sessionId, {
        type: "ui_data_list",
        sessionId,
        event: msg.event,
        items: capped,
      } as any);
    }

    // ── Asset register: per-session image asset cache + broadcast ──
    // See change: chat-markdown-local-images-and-math.
    if (msg.type === "asset_register") {
      const { hash, mimeType, data } = msg;
      // Reject malformed messages defensively. The bridge always populates
      // these fields; this guard is purely defense-in-depth so a
      // misbehaving extension cannot inject placeholder asset entries.
      if (typeof hash === "string" && hash.length > 0 &&
          typeof mimeType === "string" && mimeType.length > 0 &&
          typeof data === "string" && data.length > 0) {
        const session = sessionManager.get(sessionId);
        if (session) {
          const next = { ...(session.assets ?? {}) };
          next[hash] = { data, mimeType };
          sessionManager.update(sessionId, { assets: next });
        }
        // Broadcast verbatim regardless of whether the session is known —
        // mirrors the Phase-1 / Phase-2 contract for extension UI messages.
        browserGateway.sendToSubscribers(sessionId, {
          type: "asset_register",
          sessionId,
          hash,
          mimeType,
          data,
        } as any);
      }
    }

    // ── Extension UI System (Phase 2): live decorator cache + broadcast ──
    // See change: add-extension-ui-decorations.
    if (msg.type === "ext_ui_decorator") {
      const session = sessionManager.get(sessionId);
      if (session) {
        const descriptor = msg.descriptor;
        if (descriptor && typeof descriptor.kind === "string" && typeof descriptor.namespace === "string" && typeof descriptor.id === "string") {
          const key = `${descriptor.kind}:${descriptor.namespace}:${descriptor.id}`;
          const next = { ...(session.uiDecorators ?? {}) };
          if (msg.removed === true) delete next[key];
          else next[key] = descriptor;
          sessionManager.update(sessionId, { uiDecorators: next });
        }
      }
      // Broadcast verbatim regardless of whether the session is known — mirrors
      // the Phase-1 contract for `ui_modules_list` / `ui_data_list`.
      browserGateway.sendToSubscribers(sessionId, {
        type: "ext_ui_decorator",
        sessionId,
        descriptor: msg.descriptor,
        ...(msg.removed === true ? { removed: true } : {}),
      } as any);
    }

    if (msg.type === "session_name_update") {
      // Persist provenance when the bridge attributes the change (auto-name or
      // an in-pi rename it did not originate). Absent → keep existing provenance.
      // See change: add-auto-session-naming.
      // Guarded against the server-owned witness (D2): a restart relabel / old-bridge
      // echo cannot downgrade provenance; an `auto` claim racing a server rename is dropped.
      // See change: investigate-auto-name-provenance-relabel.
      const nameUpdates = guardBridgeNameClaim(sessionManager.get(sessionId), msg.name, msg.nameSource);
      if (nameUpdates) {
        sessionManager.update(sessionId, nameUpdates);
        browserGateway.broadcastSessionUpdated(sessionId, nameUpdates);
      }
    }

    if (msg.type === "auto_name_outcome") {
      // The gateway casts raw JSON, so a malformed frame would otherwise reach
      // the retention map, the REST route and every subscriber. Validate the
      // whole contract, including the outcome VALUE — an unknown outcome would
      // render as a raw string in Diagnostics and defeat the starved/waiting
      // distinction the readout exists to make.
      if (!AUTO_NAME_OUTCOMES.has(msg.outcome as string)) return;
      if (typeof msg.reason !== "string") return;
      if (msg.modelRef !== undefined && typeof msg.modelRef !== "string") return;
      // Retained so a stop that happened with nobody subscribed is still
      // discoverable when an operator opens Settings → Diagnostics later.
      // See change: fix-auto-naming-reasoning-model (design D9).
      autoNameOutcomes.record({
        sessionId,
        outcome: msg.outcome,
        reason: msg.reason,
        modelRef: msg.modelRef,
        at: typeof msg.at === "number" ? msg.at : Date.now(),
      });
      browserGateway.sendToSubscribers(sessionId, {
        type: "auto_name_outcome",
        sessionId,
        outcome: msg.outcome,
        reason: msg.reason,
        modelRef: msg.modelRef,
        at: msg.at,
      });
    }

    if (msg.type === "auto_name_state") {
      // The stop must survive a PROCESS restart, not only an extension reload,
      // or a cold start re-spends a full budget and re-emits the error.
      // See change: fix-auto-naming-reasoning-model (design D7).
      sessionManager.update(sessionId, { autoNamerState: msg.state } as any);
    }

    if (msg.type === "auto_name_error") {
      // Forward the bridge's one-shot auto-naming failure to browser
      // subscribers as a toast, and log one diagnostic line so "why unnamed"
      // is answerable from the server log. See change: add-auto-session-naming.
      console.error(`[dashboard] auto_name_error session=${sessionId}: ${msg.reason}`);
      browserGateway.sendToSubscribers(sessionId, {
        type: "auto_name_error",
        sessionId,
        reason: msg.reason,
      });
    }

    if (msg.type === "spawn_new_session") {
      const bridgeConfig = loadConfig();
      const spawnStrategy = bridgeConfig.spawnStrategy;
      // Inherit the requesting session's model/thinking through the shared
      // resolver. No reply channel, so a drop is log-only (the resolver warns).
      // See change: add-spawn-model-choice (D2, D5).
      const { choice: bridgeChoice } = resolveSpawnChoice(
        { model: msg.model, thinkingLevel: msg.thinkingLevel },
        { defaultModel: bridgeConfig.defaultModel || undefined },
      );
      spawnPiSession(msg.cwd, { strategy: spawnStrategy, ...choiceToSpawnOptions(bridgeChoice) }).then((result) => {
        // Bridge-initiated spawn is a spawn entry point too: without the arm, a
        // duplicate refused for contention here is never reclaimed.
        // See change: fix-duplicate-bridge-registration (D0/D2).
        armSpawnWatchdog(msg.cwd, spawnStrategy as any, result);
        if (result.process && result.pid) {
          browserGateway.headlessPidRegistry.register(
            result.pid,
            msg.cwd,
            result.process,
            result.spawnToken,
            keeperOptsFromSpawnResult(result),
          );
        }
        browserGateway.broadcastToAll({
          type: "spawn_result",
          cwd: msg.cwd,
          success: result.success,
          message: result.message,
        } as any);
      }).catch(() => { /* ignore spawn errors */ });
    }

    if (msg.type === "sessions_list") {
      // Origin binding (D1): a history record is bound to the REPORTING socket's origin.
      // Without `conn` (a hop that dropped it) nothing is seeded or rewritten.
      for (const piSession of conn ? msg.sessions : []) {
        const existing = sessionManager.get(piSession.id);
        if (!existing) {
          sessionManager.register({
            id: piSession.id,
            // Hub-local stays undefined; a remote reporter's origin is recorded.
            originDeviceId: conn?.originDeviceId,
            cwd: piSession.cwd,
            name: piSession.name,
            source: "unknown",
            sessionFile: piSession.path,
            sessionDir: piSession.cwd,
            firstMessage: piSession.firstMessage,
          });
          // Historical sessions pi reported; their endings were never observed.
          // See change: fix-ended-session-missing-endedat.
          sessionManager.unregister(piSession.id, { witnessed: false });
        } else if (existing.sessionFile !== piSession.path && existing.originDeviceId === conn?.originDeviceId) {
          // Rewritten only by a reporter of the SAME origin as the record.
          sessionManager.update(piSession.id, {
            sessionFile: piSession.path,
            sessionDir: piSession.cwd,
          });
        }
      }
      browserGateway.broadcastToAll({
        type: "sessions_list",
        sessionId,
        cwd: msg.cwd,
        sessions: msg.sessions,
      });
    }

    // Forward process list from bridge to subscribed browsers, enriched with
    // per-entry classification. See change: classify-process-list-entries.
    if (msg.type === "process_list") {
      const pidIndex = buildPidIndex(sessionManager.listActive(), getServerPidContext());
      const enriched = classifyProcesses(msg.processes, pidIndex);
      // Store enriched entries so late subscribers replay with classification.
      sessionManager.update(sessionId, { processes: enriched });
      browserGateway.sendToSubscribers(sessionId, {
        type: "process_list_update",
        sessionId,
        processes: enriched,
      });
    }

    // Tombstone for `dispatch_extension_command` (one release). The bridge
    // dispatches extension slash commands in-process now
    // (`sendUserMessage({expandPromptTemplates:true})`), so nothing sends this
    // except a bridge that was NOT reloaded after this server restarted. It is
    // answered with a TERMINAL `command_feedback` error so the chat pill
    // converges instead of hanging on the bridge's persisted `started`.
    // Both halves matter: `eventStore.insertEvent` persists AND
    // `broadcastEvent` fans out — a broadcast-only terminal re-creates the
    // stuck pill on browser reattach (the reason the now-deleted
    // `dispatch-router.ts` stored first). No keeper socket is written.
    // See change: retire-slash-dispatch-via-expand-prompt-templates (design D4).
    if (msg.type === "dispatch_extension_command") {
      const { sessionId: tombstoneSid, command } = msg;
      console.warn(
        `[event-wiring] tombstone: dispatch_extension_command sid=${tombstoneSid} ` +
          `cmd=${command} — bridge outdated, reload the session`,
      );
      try {
        const event = {
          eventType: "command_feedback",
          timestamp: Date.now(),
          data: { command, status: "error", message: "bridge outdated — reload the session" },
        };
        const seq = eventStore.insertEvent(tombstoneSid, event);
        const stored = eventStore.getEvent(tombstoneSid, seq) ?? event;
        browserGateway.broadcastEvent(tombstoneSid, seq, stored);
      } catch (err) {
        // Best-effort: a store failure must not reject out of the WS handler
        // (the retired router was invoked via `void` and would have produced an
        // unhandled rejection). No seq ⇒ nothing safe to broadcast.
        console.warn("[event-wiring] tombstone: failed to persist command_feedback", err);
      }
    }

  };

  // Custom-row group annotation (design D1/D3): resolution is async (a
  // worker-thread round trip per distinct customType, memoized thereafter),
  // so groupable custom events fork: the group id is awaited, stamped onto
  // the event, THEN the shared ingest tail runs — insert + broadcast see the
  // annotated event, so store replay is annotated too. The first sight of
  // each type pays one round trip; every later row resolves from the memo.
  // Ordering trade-off (D3): events ingested during a first-sight round trip
  // take lower store sequences — bounded at once per distinct customType per
  // process (~a dozen types), and only near a server's first sight of each.
  piGateway.onEvent = (sessionId, msg, conn) => {
    if (
      customEventGroupResolver &&
      msg.type === "event_forward" &&
      isGroupableCustomEvent(msg.event)
    ) {
      const customType = customEventTypeOfEvent(msg.event) ?? "";
      const annotateAndIngest = async () => {
        try {
          stampEventGroup(msg.event, await customEventGroupResolver.resolve(customType));
        } catch {
          // Resolution failure must never swallow the row: unannotated →
          // the client treats it as `other` (fail-visible).
        }
        // Exactly once, and OUTSIDE the try: the ingest tail is not
        // re-entrant — a throw after insertEvent must never re-run the
        // insert on the same (half-handled) event.
        coreGatewayEventHandler(sessionId, msg, conn);
      };
      void annotateAndIngest().catch((err) => {
        console.error(`[custom-event-groups] ingest failed for session ${sessionId}:`, err);
      });
      return;
    }
    coreGatewayEventHandler(sessionId, msg, conn);
  };
}
