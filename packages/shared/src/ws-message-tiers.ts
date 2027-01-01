/**
 * Browser→Server WS message → required tier (change: add-passkey-user-auth).
 *
 * The WS half of the tier model whose REST half is `route-tiers.ts`. A login
 * session carries a tier (JWT claim, or the passkey directory's live tier);
 * the browser gateway drops a message whose tier is above the socket's.
 * Semantics mirror the REST map:
 *  - `observe` — read/subscribe; nothing persisted beyond this socket.
 *  - `control` — drive sessions (prompt, abort, model, rename, archive,
 *    spawn), shared layout/workspace state, openspec actions.
 *  - `operate` — process kill, terminals, trust grants, real-browser input,
 *    role/plugin configuration.
 *
 * Fail-closed: an UNLISTED type is `operate`. A plugin's own frame types are not
 * listed here: the plugin declares them at load (`registerPluginWsTier`, fed by
 * the server's `registerPluginWsMessageScope`). A coverage test asserts every
 * core protocol type is listed.
 */
import type { Tier } from "./tiers.js";

export const WS_MESSAGE_TIERS: Readonly<Record<string, Tier>> = {
  // ── observe: reads / subscriptions ──
  fetch_content: "observe",
  history_backfill: "observe",
  live_preview_accept: "observe",
  list_files: "observe",
  list_sessions: "observe",
  openspec_get: "observe",
  prompt_resync_request: "observe",
  request_commands: "observe",
  request_models: "observe",
  request_providers: "observe",
  session_unview: "observe",
  session_view: "observe",
  sessions_page: "observe",
  subscribe: "observe",
  unsubscribe: "observe",
  visible_transcripts: "observe",
  watch_files: "observe",
  worktree_init_subscribe: "observe",
  worktree_init_unsubscribe: "observe",

  // ── control: drive sessions + shared layout/workspace state ──
  abort: "control",
  accept_replace_proposal: "control",
  add_folder_to_workspace: "control",
  archive_session: "control",
  attach_proposal: "control",
  btw_command: "control",
  clear_followup_entries: "control",
  clear_steering_entries: "control",
  create_workspace: "control",
  delete_workspace: "control",
  detach_proposal: "control",
  dismiss_replace_proposal: "control",
  edit_followup_entry: "control",
  extension_ui_response: "control",
  favorite_model: "control",
  move_folder_to_workspace: "control",
  openspec_bulk_archive: "control",
  openspec_refresh: "control",
  pin_directory: "control",
  promote_followup_entry: "control",
  prompt_response: "control",
  cli_sign_in_able: "control",
  cli_sign_in_cancel: "control",
  cli_sign_in_renew: "control",
  cli_sign_in_response: "control",
  sudo_credential_cancel: "control",
  sudo_credential_forget: "control",
  sudo_credential_response: "control",
  sudo_credential_shown: "control",
  recovery_dismiss: "control",
  remove_folder_from_workspace: "control",
  remove_followup_entry: "control",
  remove_steering_entry: "control",
  remove_tag_globally: "control",
  rename_session: "control",
  rename_workspace: "control",
  reorder_pinned_dirs: "control",
  reorder_sessions: "control",
  reorder_workspace_folders: "control",
  reorder_workspaces: "control",
  reset_folder_card_sections: "control",
  resume_session: "control",
  retry_session: "control",
  send_prompt: "control",
  setSessionDisplayPrefs: "control",
  set_card_section_visibility: "control",
  set_default_group_by: "control",
  set_focus_mode: "control",
  set_focus_profile: "control",
  set_folder_collapsed: "control",
  set_folder_expanded: "control",
  set_folder_group_by: "control",
  set_lane_collapsed: "control",
  set_model: "control",
  set_session_process_drawer: "control",
  set_session_tags: "control",
  set_thinking_level: "control",
  set_workspace_collapsed: "control",
  shutdown: "control",
  spawn_session: "control",
  stop_after_turn: "control",
  ui_management: "control",
  unarchive_session: "control",
  unfavorite_model: "control",
  unpin_directory: "control",

  // ── operate: processes, terminals, trust, configuration ──
  close_inline_terminal: "operate",
  create_terminal: "operate",
  force_kill: "operate",
  grant_response: "operate",
  kill_process: "operate",
  kill_terminal: "operate",
  open_inline_terminal: "operate",
  pipeline_trust_open: "operate",
  pipeline_trust_response: "operate",
  plugin_action: "operate",
  plugin_config_write: "operate",
  provision_response: "operate",
  rename_terminal: "operate",
  worktree_init_confirm: "operate",
};

/** Live dev-server preview (`/live/*` HTTP proxy + WS upgrade). */
export const LIVE_PREVIEW_TIER: Tier = "control";
/** Terminal PTY WebSocket (shell I/O). */
export const TERMINAL_TIER: Tier = "operate";

/** Plugin-declared tiers (change: decouple-browser-plugin-protocol). Core entries always win. */
const PLUGIN_WS_TIERS = new Map<string, Tier>();

/** Record a plugin frame type's tier. A core entry in `WS_MESSAGE_TIERS` always wins. */
export function registerPluginWsTier(type: string, tier: Tier): void {
  PLUGIN_WS_TIERS.set(type, tier);
}

/** Drop a plugin frame type's tier (back to fail-closed `operate`). */
export function unregisterPluginWsTier(type: string): void {
  PLUGIN_WS_TIERS.delete(type);
}

/** Required tier for a browser→server message type. Unlisted → `operate`. */
export function wsMessageTier(type: string): Tier {
  if (Object.hasOwn(WS_MESSAGE_TIERS, type)) return WS_MESSAGE_TIERS[type]!;
  return PLUGIN_WS_TIERS.get(type) ?? "operate";
}
