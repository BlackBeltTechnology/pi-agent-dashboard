/**
 * Browser→Server message classification for the identity plane (openspec §7.4 /
 * §8.3 / design D10). Every inbound message type is classified into exactly one
 * scope so the owner-equality gate is applied uniformly and a NEW road cannot
 * silently skip it — a coverage test re-derives the protocol union and fails if
 * any type is unclassified.
 *
 *   - `session`      → owner-equality gated on `msg.sessionId` (D11). Reads or
 *                      mutates ONE specific session's state/transcript/metadata.
 *   - `session-list` → returns a set of sessions; must be per-ITEM owner-filtered
 *                      (§8.2), never authorize-the-container.
 *   - `non-session`  → a global / workspace / terminal / openspec / roles /
 *                      plugin / relay road. Governed by the OPTIONAL host access
 *                      policy when registered (§8.4), else ungated (today's
 *                      behavior). NOT owner-equality gated.
 *
 * Curation note: several `non-session` types carry a `sessionId` only as CONTEXT
 * for a global/workspace operation (e.g. `request_models`, `list_files`) — those are deliberately NOT owner-gated. The inline-terminal
 * commands (`open_inline_terminal`, `close_inline_terminal`) are NOT context-only: they
 * write events into the named session, so their HANDLERS owner-gate that session
 * (`terminal-handler.ts` `mayWriteSession`) while the host policy still decides the
 * terminal road.
 * A few (`remove_tag_globally`, `reorder_sessions`) touch multiple sessions and
 * are left to the policy road; their cross-owner effects are a §8.4 concern.
 */

import type { PluginWsMessageScope, PluginWsMessageScopeEntry } from "@blackbelt-technology/pi-dashboard-shared/plugin-ws-message-scope.js";
import { isTier, type Tier } from "@blackbelt-technology/pi-dashboard-shared/tiers.js";
import {
  registerPluginWsTier,
  unregisterPluginWsTier,
  WS_MESSAGE_TIERS,
} from "@blackbelt-technology/pi-dashboard-shared/ws-message-tiers.js";

export type MessageScope = "session" | "session-list" | "non-session";

/** Owner-equality gated on `msg.sessionId` (single specific session). */
export const SESSION_OWNED_MESSAGES: ReadonlySet<string> = new Set([
  "abort",
  "accept_replace_proposal",
  "archive_session",
  "attach_proposal",
  // Side-thread command: same owner-equality gate as `send_prompt`. See change: add-btw-side-thread.
  "btw_command",
  "clear_followup_entries",
  "clear_steering_entries",
  "cli_sign_in_able",
  "cli_sign_in_cancel",
  "cli_sign_in_renew",
  "cli_sign_in_response",
  "detach_proposal",
  "dismiss_replace_proposal",
  "edit_followup_entry",
  "extension_ui_response",
  "fetch_content",
  "force_kill",
  "history_backfill",
  "kill_process",
  "promote_followup_entry",
  "prompt_response",
  "prompt_resync_request",
  "remove_followup_entry",
  "remove_steering_entry",
  "rename_session",
  "resume_session",
  "retry_session",
  "send_prompt",
  "session_unview",
  "sudo_credential_cancel",
  "sudo_credential_forget",
  "sudo_credential_response",
  "sudo_credential_shown",
  "session_view",
  "setSessionDisplayPrefs",
  "set_model",
  "set_session_process_drawer",
  "set_session_tags",
  "set_thinking_level",
  "shutdown",
  "stop_after_turn",
  "subscribe",
  "unarchive_session",
  "unsubscribe",
]);

/** Returns a set of sessions — must be per-item owner-filtered (§8.2). */
export const SESSION_LIST_MESSAGES: ReadonlySet<string> = new Set([
  "list_sessions",
  "sessions_page",
]);

/** Global / workspace / terminal / openspec / roles / plugin / relay roads. */
export const NON_SESSION_MESSAGES: ReadonlySet<string> = new Set([
  "add_folder_to_workspace",
  "close_inline_terminal",
  "create_terminal",
  "create_workspace",
  "delete_workspace",
  "favorite_model",
  "grant_response",
  "kill_terminal",
  "list_files",
  "live_preview_accept",
  "move_folder_to_workspace",
  "open_inline_terminal",
  "openspec_bulk_archive",
  "openspec_get",
  "openspec_refresh",
  "pin_directory",
  "pipeline_trust_open",
  "pipeline_trust_response",
  "plugin_action",
  "plugin_config_write",
  "provision_response",
  "recovery_dismiss",
  "remove_folder_from_workspace",
  "remove_tag_globally",
  "rename_terminal",
  "rename_workspace",
  "reorder_pinned_dirs",
  "reorder_sessions",
  "reorder_workspace_folders",
  "reorder_workspaces",
  "request_commands",
  "request_models",
  "request_providers",
  "reset_folder_card_sections",
  "set_card_section_visibility",
  "set_default_group_by",
  "set_focus_mode",
  "set_focus_profile",
  "set_folder_collapsed",
  "set_folder_expanded",
  "set_folder_group_by",
  "set_lane_collapsed",
  "set_workspace_collapsed",
  "spawn_session",
  "ui_management",
  "unfavorite_model",
  "unpin_directory",
  "visible_transcripts",
  "watch_files",
  "worktree_init_confirm",
  "worktree_init_subscribe",
  "worktree_init_unsubscribe",
]);

/** A plugin-declared frame classification (see `registerPluginWsMessageScope`). */
export interface RegisteredPluginWsMessage {
  pluginId: string;
  scope: PluginWsMessageScope;
  tier: Tier;
  access: "read" | "write";
}

const PLUGIN_MESSAGES = new Map<string, RegisteredPluginWsMessage>();

const isCoreMessage = (type: string): boolean =>
  SESSION_OWNED_MESSAGES.has(type) ||
  SESSION_LIST_MESSAGES.has(type) ||
  NON_SESSION_MESSAGES.has(type) ||
  Object.hasOwn(WS_MESSAGE_TIERS, type);

/**
 * Declare a plugin's browser→server frame types (scope + minimum tier). Core
 * tables stay free of plugin literals; unregistered types remain fail-closed.
 *
 * Atomic: every entry is validated first, a bad one throws and registers none.
 * Re-registering the same plugin replaces its entries (idempotent on reload).
 * A core type, or a type another plugin owns, is refused — a plugin can never
 * reclassify a core road or take over a peer's frame.
 */
export function registerPluginWsMessageScope(pluginId: string, entries: readonly PluginWsMessageScopeEntry[]): void {
  for (const e of entries) assertRegistrable(pluginId, e);
  unregisterPluginWsMessageScope(pluginId);
  for (const e of entries) {
    PLUGIN_MESSAGES.set(e.type, { pluginId, scope: e.scope, tier: e.tier, access: e.access ?? "write" });
    registerPluginWsTier(e.type, e.tier);
  }
}

/** Throw when `e` is malformed, a core frame type, or owned by another plugin. */
function assertRegistrable(pluginId: string, e: PluginWsMessageScopeEntry): void {
  const bad = (why: string): never => {
    throw new Error(`plugin ${pluginId}: ws message ${JSON.stringify(e.type)}: ${why}`);
  };
  if (typeof e.type !== "string" || e.type.length === 0) bad('needs a non-empty "type"');
  if (e.scope !== "session" && e.scope !== "non-session") bad(`invalid scope ${JSON.stringify(e.scope)}`);
  if (!isTier(e.tier)) bad(`invalid tier ${JSON.stringify(e.tier)}`);
  if (e.access !== undefined && e.access !== "read" && e.access !== "write") bad(`invalid access ${JSON.stringify(e.access)}`);
  if (isCoreMessage(e.type)) bad("is a core frame type and cannot be reclassified");
  const owner = PLUGIN_MESSAGES.get(e.type)?.pluginId;
  if (owner !== undefined && owner !== pluginId) bad(`is already registered by plugin ${owner}`);
}

/** Drop every frame classification a plugin registered (explicit teardown / test cleanup; handler registrations are not swept on disable either). */
export function unregisterPluginWsMessageScope(pluginId: string): void {
  for (const [type, reg] of [...PLUGIN_MESSAGES]) {
    if (reg.pluginId !== pluginId) continue;
    PLUGIN_MESSAGES.delete(type);
    unregisterPluginWsTier(type);
  }
}

/** The plugin registration for a frame type, if a loaded plugin declared it. */
export function getPluginWsMessageScope(type: string): RegisteredPluginWsMessage | undefined {
  return PLUGIN_MESSAGES.get(type);
}

/**
 * Classify a Browser→Server message type, or `undefined` when the type is
 * unknown/unclassified (the coverage test forbids this for any core protocol
 * member). An unknown runtime type is treated as `non-session` by callers, but
 * the classifier itself does not guess. Plugin-registered frames classify by
 * their declared scope.
 */
export function classifyBrowserMessage(type: string): MessageScope | undefined {
  if (SESSION_OWNED_MESSAGES.has(type)) return "session";
  if (SESSION_LIST_MESSAGES.has(type)) return "session-list";
  if (NON_SESSION_MESSAGES.has(type)) return "non-session";
  return PLUGIN_MESSAGES.get(type)?.scope;
}

/** True when a type is owner-equality gated on its `sessionId` (§8.3). */
export function isSessionOwnedMessage(type: string): boolean {
  return SESSION_OWNED_MESSAGES.has(type) || PLUGIN_MESSAGES.get(type)?.scope === "session";
}
