/**
 * Inbound dashboard→bridge WebSocket message dispatch.
 *
 * Extracted from `bridge.ts` (change: test-trust-audit, design D2). Receives the per-incarnation
 * `BridgeInstance`; holds no module-level mutable state and never imports the bridge entry point.
 */

import type { ServerToExtensionMessage, TranscriptRequestMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { decideTranscriptRequest } from "@blackbelt-technology/pi-dashboard-shared/transcript-request-guard.js";
import { applyAutoNameRestore } from "../auto-session-namer.js";
import { routeGitInfoRefresh } from "../bridge-polling.js";
import { btwOpDrawsAllowance, detachBtwOp } from "../btw-controller.js";
import type { McpTokenMintedPayload } from "../mcp-token-delivery.js";
import { refreshAfterCredentialsReload } from "../model-refresh.js";
import { emitPendingPrompts } from "../pending-prompt-emitter.js";
import { buildProviderCatalogue, hasRegisteredCopies, reloadProviders, toModelInfo } from "../provider-register.js";
import { filterByEnabledModels } from "../session-sync.js";
import { readTranscriptChunk, type TranscriptCursor } from "../transcript-backfill.js";
import { handleUiManagement } from "../ui-modules.js";
import type { BridgeInstance } from "./instance.js";

/** Handle one inbound server message. Called by the connection's `onMessage` (wrapped in `safe`). */
/**
 * Name of the turn-starting inbound command carried by `msg`, or `undefined`.
 * Every entry here spends one token of the per-PROCESS prompt bucket;
 * the list is exhaustive for commands that can start a turn or fan out into
 * one (D17). Keep in step with the `Inbound command bounds` spec.
 */
export function turnStartingCommand(msg: { type?: unknown; action?: unknown }): string | undefined {
  switch (msg.type) {
    case "send_prompt":
    case "retry_session":
    case "git_commit_draft":
    case "plugin_emit_event":
    case "promote_followup_entry":
      return msg.type;
    default:
      return undefined;
  }
}

/** Refuse an over-rate command visibly: route a `command_feedback` error to the sender. */
function refuseOverRate(inst: BridgeInstance, command: string): void {
  const { promptBurst, promptRefillPerSec } = inst.inboundLimits;
  const message = `${command} refused: inbound command rate limit reached (burst ${promptBurst}, refill ${promptRefillPerSec}/s) — retry shortly`;
  // A refused send_prompt must settle its optimistic bubble first, exactly like
  // the other non-turn refusals in command-handler.
  if (command === "send_prompt") {
    inst.connection.send({ type: "prompt_received", sessionId: inst.sessionId, fresh: false } as never);
  }
  inst.connection.send({
    type: "event_forward",
    sessionId: inst.sessionId,
    event: {
      eventType: "command_feedback",
      timestamp: Date.now(),
      data: { command, status: "error", message },
    },
  } as never);
}

export async function handleInboundMessage(inst: BridgeInstance, data: unknown): Promise<void> {
  const pi = inst.pi;
  if (!inst.isActive()) return; // Stale listener guard
  const msg = data as ServerToExtensionMessage;
  // Prompt-rate bound (B21): ONE bucket per bridge PROCESS across every
  // turn-starting command, spent before the command does any work. Keyed by the
  // process-global `shared` state, not the `ConnectionManager`: `/reload` builds a
  // new manager, so a connection key would hand the server a fresh allowance by
  // sending `/reload` itself.
  // See change: harden-bridge-inbound-and-discovery (D17).
  // Side-thread operations (design D2 "Rate bound"): only the ones that call a
  // model or start a main-agent turn (ask, new with a question, summary draft,
  // hand-off confirm) spend a token, before any work; clear / abort / inject
  // preparation never do. A refusal is visible: command_feedback + a btw_state
  // notice. See change: add-btw-side-thread.
  if (msg.type === "btw_command") {
    const cmd = msg as { sessionId?: unknown; op?: unknown; text?: unknown; mode?: unknown };
    if (cmd.sessionId !== undefined && cmd.sessionId !== inst.sessionId) return;
    if (btwOpDrawsAllowance(cmd) && !inst.inboundLimits.takePrompt(inst.shared)) {
      refuseOverRate(inst, "btw_command");
      inst.btw?.noteRefusal("rate_limited", "side thread: inbound command rate limit reached — retry shortly");
      return;
    }
    // Detached: never hold the serialized inbound pump for a whole model call.
    if (inst.btw) detachBtwOp(inst.btw.handleCommand(msg as never, "browser"));
    return;
  }
  const gated = turnStartingCommand(msg as { type?: unknown; action?: unknown });
  if (gated && !inst.inboundLimits.takePrompt(inst.shared)) {
    refuseOverRate(inst, gated);
    return;
  }
  // D12: the dashboard asking for a slice of THIS session's transcript.
  // Guarded before any filesystem touch — a request naming a path, or
  // another session, never reaches the reader. See change:
  // add-pi-gateway-transport-identity (tasks 11.3/11.4/11.6).
  if ((msg as any).type === "transcript_request") {
    const req = msg as unknown as TranscriptRequestMessage;
    const verdict = decideTranscriptRequest({
      request: req as never,
      ownSessionId: inst.sessionId,
    });
    if (!verdict.allow) {
      console.warn(`[dashboard] transcript request refused: ${verdict.reason}`);
      inst.connection.send({
        type: "transcript_chunk",
        // Echo the caller's id: routing is the connection, and the server
        // must be able to correlate a refusal with what it asked for.
        sessionId: req.sessionId,
        entries: [],
        complete: false,
        restarted: false,
        refused: { cause: verdict.cause, reason: verdict.reason },
      });
      return;
    }
    if (!inst.lastSessionFile) return;
    const chunk = readTranscriptChunk(
      inst.lastSessionFile,
      req.cursor as TranscriptCursor | undefined,
      { maxBytes: req.maxBytes },
    );
    inst.connection.send({
      type: "transcript_chunk",
      sessionId: req.sessionId,
      entries: chunk.entries,
      cursor: chunk.cursor,
      complete: chunk.complete,
      restarted: chunk.restarted,
    });
    return;
  }
  // Extension UI System (Phase 1): browser-originated action / data
  // request. Re-emit on pi.events; the listener either populates
  // data.items synchronously or calls _reply asynchronously.
  // See change: add-extension-ui-modal.
  if ((msg as any).type === "ui_management") {
    handleUiManagement(inst.uiModulesBridgeCtx, msg as any);
    return;
  }
  // Server announced a deliberate restart/shutdown. Pause the auto-start
  // spawn step in `server-auto-start.ts` for `quiesceMs` so we don't
  // race the orchestrator that's about to bring up the replacement.
  // Discovery + reconnection still run via the normal backoff path.
  // See change: fix-restart-bridge-auto-start-race.
  if ((msg as any).type === "server_restarting") {
    const reason = (msg as any).reason;
    const quiesceMs = (msg as any).quiesceMs;
    // `pauseAutoStart` normalizes + bounds (invalid -> 0 = ignored).
    // See change: harden-bridge-inbound-and-discovery (D17).
    const applied = inst.connection.pauseAutoStart(quiesceMs);
    if (applied > 0) {
      console.log(`[dashboard] server announced restart (reason=${reason} quiesceMs=${applied})`);
    }
    return;
  }
  // Legacy extension_ui_response removed — now handled by prompt_response → promptBus.respond()
  if (msg.type === "plugin_reply") {
    // Resolves the caller's Promise only — never re-emitted on pi.events.
    inst.pluginRequests.handleReply(msg);
    return;
  }
  // Credential vault: `vault_snapshot` is consumed here (never re-emitted, never
  // logged); `dashboard_identity` is only observed so the other consumers below
  // still see it. See change: add-credential-vault.
  if (inst.vaultDelivery.onServerMessage(msg)) return;
  // Agent path gate: grant-store identity + grant results (never re-emitted).
  if (inst.pathGate.onServerMessage(msg as { type?: string })) return;
  // Reserve-path answer (never re-emitted). See change: serve-live-previews-on-capability-origin (D9).
  if (inst.previewPathLink?.handleResult(msg as { type?: string; requestId?: unknown; path?: unknown; error?: unknown })) return;
  if (msg.type === "mcp_token_minted") {
    // The minted MCP bearer (+ /mcp url) arrives on the session-private
    // lane and is registered with pi's built-in MCP — never placed in
    // process.env, a log line, or pi.events.
    // See change: migrate-mcp-to-pi-builtin (D1).
    inst.mcpRegistrar.onMinted(msg as McpTokenMintedPayload);
    return;
  }
  // Reload auth credentials when dashboard notifies of changes
  if (msg.type === "credentials_updated") {
    try {
      // Hot-reload providers.json diff BEFORE refreshing the registry,
      // so any newly added providers are registered before getAvailable() runs.
      // Explicit Settings → Refresh models: force-re-register the named
      // providers so their /models list is re-fetched. Older servers omit the
      // field. See change: add-provider-models-refresh.
      // Reload stored credentials first: a shared-key copy fingerprints the base key.
      inst.cachedModelRegistry?.authStorage?.reload?.();
      const force = Array.isArray(msg.refreshProviders)
        ? msg.refreshProviders.filter((n: unknown): n is string => typeof n === "string")
        : [];
      if (force.length) console.log(`[dashboard] refreshing provider models: ${JSON.stringify(force)}`);
      const diff = await (force.length ? reloadProviders(pi, { force }) : reloadProviders(pi)).catch((err) => {
        console.error("[dashboard] reloadProviders failed:", err);
        return { added: [], removed: [], changed: [] };
      });
      if (diff.added.length || diff.removed.length || diff.changed.length) {
        console.log(
          `[dashboard] hot-reloaded providers: added=${JSON.stringify(diff.added)} removed=${JSON.stringify(diff.removed)} changed=${JSON.stringify(diff.changed)}`,
        );
      }
      // pi 0.84.0: await + inspect refresh() so getAvailable() below sees
      // the refreshed catalogue. Scoped to touched providers; an empty diff
      // (credential-only change) runs a local full refresh.
      // See changes: update-pi-core-0-84-adopt-apis, refresh-models-on-provider-change.
      await refreshAfterCredentialsReload(inst.cachedModelRegistry, diff);
      // Copies take the base's effective models: re-register them once more after the
      // refresh so a changed base models.json block / model list lands without a write.
      // Snapshot-diffed, so a no-op when nothing changed. See change: add-provider-advanced-settings (D6).
      if (hasRegisteredCopies()) {
        await reloadProviders(pi).catch((err) => console.error("[dashboard] copy re-registration failed:", err));
      }
    } catch (err) { console.error("[dashboard] credentials reload failed:", err); }
    // Push updated models list to dashboard client
    if (inst.cachedModelRegistry && inst.sessionReady) {
      try {
        const models = filterByEnabledModels(inst.cachedModelRegistry.getAvailable().map(toModelInfo));
        inst.connection.send({ type: "models_list", sessionId: inst.sessionId, models });
        // See change: replace-hardcoded-provider-lists.
        inst.connection.send({ type: "providers_list", sessionId: inst.sessionId, providers: buildProviderCatalogue() });
      } catch (err) { console.error("[dashboard] models_list push failed:", err); }
    }
    return;
  }
  // Auto-naming toggle relay: store the pushed value so the namer gates on
  // the current preference. See change: add-auto-session-naming.
  if (msg.type === "preferences_update") {
    if (typeof (msg as any).autoNameSessions === "boolean") {
      inst.autoNameSessions = (msg as any).autoNameSessions;
    }
    // Claude subscription compat switch: applied only when boolean, so an
    // older server (no field) never resets it. See change:
    // retire-anthropic-messages-bridge (design D3).
    if (typeof (msg as any).claudeSubscriptionCompat === "boolean") {
      inst.claudeSubscriptionCompat = (msg as any).claudeSubscriptionCompat;
      // Mirror for subagent children. See change: seed-claude-compat-on-upgrade.
      inst.shared.claudeSubscriptionCompat = inst.claudeSubscriptionCompat;
    }
    return;
  }
  // Persisted stop state + session-owned provenance pushed at register, so a
  // permanent stop AND the `auto`/`system`/`user` provenance survive a
  // PROCESS restart / session resume. With no namer yet the adopted state
  // seeds it; a namer that an observation already created gets the
  // provenance via `restoreProvenance` (it replaces a live `user` only when
  // the live name equals the restored witness).
  // See change: fix-auto-naming-reasoning-model (design D7);
  // investigate-auto-name-provenance-relabel (D4).
  if (msg.type === "auto_name_state_restore") {
    const adopted = applyAutoNameRestore(msg as any, inst.autoNamer, pi.getSessionName());
    if (adopted) {
      inst.namerState = adopted;
      inst.shared.namerState = adopted;
    }
    return;
  }
  // Graceful stop-after-turn: latch a per-session flag; the next turn_end
  // shuts the session down cleanly. Idempotent. See change:
  // adopt-pi-071-072-073-features.
  if (msg.type === "stop_after_turn") {
    inst.shared.shouldStopAfterTurn = true;
    return;
  }
  // Forced PR-status probe after a worktree Push / Open PR. The server
  // only targets bridges whose cwd is inside the worktree. See change:
  // redesign-composer-session-strip (D5).
  if (routeGitInfoRefresh(msg, { prStatus: inst.prStatus, gitTracker: inst.polling.gitTracker })) return;
  // Route role management from dashboard
  if (msg.type === "role_set" && pi.events) {
    const data: any = { role: (msg as any).role, modelId: (msg as any).modelId };
    if ((msg as any).preset !== undefined) data.preset = (msg as any).preset;
    pi.events.emit("roles:set", data);
    if (data.success) {
      const rolesData: any = {};
      pi.events.emit("roles:get-all", rolesData);
      inst.connection.send({
        type: "roles_list",
        sessionId: inst.sessionId,
        roles: rolesData.roles ?? {},
        presets: rolesData.presets ?? [],
        activePreset: rolesData.activePreset ?? null,
        builtinRoleNames: rolesData.builtinRoleNames ?? [],
      });
    }
    return;
  }
  if (msg.type === "role_preset_load" && pi.events) {
    const data: any = { name: (msg as any).presetName };
    pi.events.emit("roles:preset-load", data);
    if (data.success) {
      const rolesData: any = {};
      pi.events.emit("roles:get-all", rolesData);
      inst.connection.send({
        type: "roles_list",
        sessionId: inst.sessionId,
        roles: rolesData.roles ?? {},
        presets: rolesData.presets ?? [],
        activePreset: rolesData.activePreset ?? null,
        builtinRoleNames: rolesData.builtinRoleNames ?? [],
      });
    }
    return;
  }
  if (msg.type === "role_preset_save" && pi.events) {
    const data: any = { name: (msg as any).presetName };
    if ((msg as any).fromPreset !== undefined) data.fromPreset = (msg as any).fromPreset;
    pi.events.emit("roles:preset-save", data);
    if (data.success) {
      const rolesData: any = {};
      pi.events.emit("roles:get-all", rolesData);
      inst.connection.send({
        type: "roles_list",
        sessionId: inst.sessionId,
        roles: rolesData.roles ?? {},
        presets: rolesData.presets ?? [],
        activePreset: rolesData.activePreset ?? null,
        builtinRoleNames: rolesData.builtinRoleNames ?? [],
      });
    }
    return;
  }
  if (msg.type === "role_preset_delete" && pi.events) {
    const data: any = { name: (msg as any).presetName };
    pi.events.emit("roles:preset-delete", data);
    if (data.success) {
      const rolesData: any = {};
      pi.events.emit("roles:get-all", rolesData);
      inst.connection.send({
        type: "roles_list",
        sessionId: inst.sessionId,
        roles: rolesData.roles ?? {},
        presets: rolesData.presets ?? [],
        activePreset: rolesData.activePreset ?? null,
        builtinRoleNames: rolesData.builtinRoleNames ?? [],
      });
    }
    return;
  }
  // Remove a CUSTOM role: purge from schema + active map + every preset.
  // Built-ins are rejected server-side in the roles:remove handler.
  // Mirrors the role_set routing block. See change: add-custom-roles-ui.
  if (msg.type === "role_remove" && pi.events) {
    const data: any = { role: (msg as any).role };
    pi.events.emit("roles:remove", data);
    if (data.success) {
      const rolesData: any = {};
      pi.events.emit("roles:get-all", rolesData);
      inst.connection.send({
        type: "roles_list",
        sessionId: inst.sessionId,
        roles: rolesData.roles ?? {},
        presets: rolesData.presets ?? [],
        activePreset: rolesData.activePreset ?? null,
        builtinRoleNames: rolesData.builtinRoleNames ?? [],
      });
    }
    return;
  }
  if (msg.type === "request_roles" && pi.events) {
    const rolesData: any = {};
    pi.events.emit("roles:get-all", rolesData);
    inst.connection.send({
      type: "roles_list",
      sessionId: inst.sessionId,
      roles: rolesData.roles ?? {},
      presets: rolesData.presets ?? [],
      activePreset: rolesData.activePreset ?? null,
      builtinRoleNames: rolesData.builtinRoleNames ?? [],
    });
    return;
  }
  // Route PromptBus responses from dashboard client
  if (msg.type === "prompt_response" && inst.promptBus) {
    inst.promptBus.respond({
      id: (msg as any).promptId,
      answer: (msg as any).answer,
      cancelled: (msg as any).cancelled,
      source: (msg as any).source ?? "dashboard-default",
      // Optional pasted images for method:"input".
      // See change: add-ask-user-input-multiline-paste.
      images: (msg as any).images,
    });
    return;
  }
  // Legacy architect_prompt_response routing REMOVED: PromptBus handles
  // prompt_response (bus calls respond(), adapters get onResponse() for
  // cross-cancellation). Flow control is handled by the flows plugin.
  // Generic plugin-registered event emission. A dashboard plugin action
  // (e.g. automation) emits a configured event INTO this session; the
  // bridge relays it onto pi.events. Decoupled: the bridge does not know
  // which events exist. See change: automation-emit-configured-event.
  if (msg.type === "plugin_emit_event" && pi.events) {
    const eventType = (msg as { eventType?: unknown }).eventType;
    if (typeof eventType === "string" && eventType.length > 0) {
      const data = (msg as { data?: unknown }).data;
      pi.events.emit(eventType, data && typeof data === "object" ? (data as Record<string, unknown>) : {});
    }
    return;
  }
  // Plugin ownership table (D1): manifest event-type + tool-renderer ownership,
  // sent by the server on every session_register. Releases held plugin
  // declarations. See change: move-subagents-to-plugin.
  if (msg.type === "plugin_ownership") {
    inst.pluginForwardRegistry.setOwnership(msg);
    inst.toolUpdateFilters.setClaims(msg.toolClaims);
    return;
  }
  // Prompt resync (fix B, extension half): a browser asked the bridge to
  // re-emit every prompt it is still awaiting an answer for — the bus's
  // pending set is the source of truth, NOT the server's derived registry
  // (D6). Each frame echoes the requester token so the server unicasts it
  // back to the asking browser as a critical frame. Empty pending set →
  // zero frames, no error (E10); a malformed token degrades to tokenless.
  // See change: fix-pending-prompt-lost-on-replay (design D5/D6/D7).
  if (msg.type === "prompt_resync_request") {
    const echoId = (msg as { requestId?: unknown }).requestId;
    const token = typeof echoId === "string" && echoId.length > 0 ? echoId : undefined;
    if (inst.promptBus) {
      emitPendingPrompts(inst.promptBus, (m) => inst.connection.send(m as any), inst.sessionId, token);
    }
    return;
  }
  // ── Follow-up queue mutation (bridge-owned buffer) ─────────────────
  //
  // These four handlers mutate `bridgeFollowUp` only. NONE of them
  // call pi.sendUserMessage, pi.clear*Queue, or any other pi method.
  // The bridge owns the buffer; pi never sees these entries until the
  // drain loop ships them on agent_end as fresh-turn sendUserMessage.
  //
  // The OLD pi-mutation handler set from Phase 3 (clear_steering_queue,
  // clear_followup_slot, edit_followup_slot) is GONE forever — pi's
  // ExtensionAPI exposes no clear*Queue primitives (verified through
  // pi 1.5.0). Steers are cancellable only while the BRIDGE holds them
  // (`remove_steering_entry` / `clear_steering_entries` below).
  //
  // See change: rework-mid-turn-prompt-queue (design.md D3),
  // bridge-owned-cancellable-steer.
  if (msg.type === "edit_followup_entry") {
    const { index, text } = msg as { type: string; index: number; text: string };
    // Text-only edit: the entry's images are PRESERVED (design D5). Gated
    // on the byte ceiling because the inline editor can grow text without
    // bound; a refused edit leaves the entry untouched and emits no
    // `queue_update`. See change: fix-bridge-followup-image-drop.
    const edited = inst.bridgeFollowUp.editText(index, text);
    if (!edited.ok) {
      inst.sendCommandFeedback("edit_followup_entry", edited.message);
      return;
    }
    inst.emitQueueUpdate();
    return;
  }
  if (msg.type === "remove_followup_entry") {
    const { index } = msg as { type: string; index: number };
    if (!inst.bridgeFollowUp.removeAt(index)) {
      inst.sendCommandFeedback("remove_followup_entry", "Index out of range");
      return;
    }
    inst.emitQueueUpdate();
    return;
  }
  if (msg.type === "promote_followup_entry") {
    const { index } = msg as { type: string; index: number };
    // Silent no-op for index 0 or invalid — no emit (D3). Carries images.
    if (inst.bridgeFollowUp.promote(index)) inst.emitQueueUpdate();
    return;
  }
  if (msg.type === "clear_followup_entries") {
    const { indices } = msg as { type: string; indices: number[] | "all" };
    const mutated =
      indices === "all" ? inst.bridgeFollowUp.clearAll() : inst.bridgeFollowUp.clearIndices(indices);
    if (mutated) inst.emitQueueUpdate();
    return;
  }
  // ── Steer buffer mutation (bridge-held steers only) ─────────────────
  // A steer handed to pi left the buffer in the same synchronous step, so an
  // unknown id means "already sent or cancelled" — refused with feedback,
  // never silently ignored. No pi call. A frame addressed to another session
  // (stale, processed after a session switch) is dropped: the buffer now holds
  // the new session's steers. See change: bridge-owned-cancellable-steer.
  if (
    (msg.type === "remove_steering_entry" || msg.type === "clear_steering_entries") &&
    msg.sessionId !== inst.sessionId
  ) {
    return;
  }
  if (msg.type === "remove_steering_entry") {
    const { id } = msg as { type: string; id?: unknown };
    if (typeof id !== "string" || !inst.bridgeSteer.removeById(id)) {
      inst.sendCommandFeedback("remove_steering_entry", "Steer already sent or cancelled");
      return;
    }
    inst.emitQueueUpdate();
    return;
  }
  if (msg.type === "clear_steering_entries") {
    if (inst.bridgeSteer.clear()) inst.emitQueueUpdate();
    return;
  }
  const response = await inst.commandHandler.handle(msg);
  if (response) inst.connection.send(response);
  // Immediately send model/thinking update after handling set_thinking_level
  if (msg.type === "set_thinking_level") {
    // Small delay to let pi process the level change
    setTimeout(() => inst.sendModelUpdateIfChanged(), 50);
  }
}
