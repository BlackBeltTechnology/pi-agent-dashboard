/**
 * The reviewed MCP tool manifest (change: expand-mcp-tiered-surface, D3).
 *
 * ONE row per advertised tool. The generated artefact
 * (`src/server/generated/tools.ts`) carries the JSON Schema, transport binding
 * metadata and param split; this table carries the human decisions — name,
 * tier, annotations and which route/verb/context member it binds.
 *
 * Tiers: a `rest` row derives its tier from `ROUTE_TIERS` unless it declares
 * one explicitly (allowed to be HIGHER than the route's, never lower — e.g. the
 * four lifecycle rows). `context`/`session` rows declare their tier.
 *
 * See `src/server/tools.denylist.ts` for everything deliberately NOT exposed.
 */
import type { Tier } from "@blackbelt-technology/pi-dashboard-shared/tiers.js";
import type { AllowlistedMember } from "./tools.js";

type RestMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface ToolRow {
  name: string;
  description: string;
  /** Explicit tier. Required for context/session rows; optional (>= route) for rest. */
  tier?: Tier;
  annotations: { readOnlyHint: boolean; destructiveHint: boolean };
  /** Exported type name in packages/shared — the schema source. */
  input: string;
  sessionTargeting?: true;
  /**
   * Arguments the generated schema marks REQUIRED on top of the `input` type (and the path params).
   * Used for the permissive `ToolJsonBody` rows whose route needs a folder: the schema then lists
   * the arg as a required string and dispatch refuses a call without it before any REST request.
   * See change: harden-git-terminal-plugin-boundaries (S1r).
   */
  requiredArgs?: readonly string[];
  bind:
    | { kind: "rest"; method: RestMethod; path: string; fixed?: Record<string, unknown> }
    | { kind: "session"; message: string }
    | { kind: "context"; member: AllowlistedMember };
}

export const MANIFEST: readonly ToolRow[] = [
  { name: "list_sessions", description: "List sessions. Bounded, filterable, cursor-paged; default 25, max 200, hidden excluded.", tier: "observe", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ListSessionsToolArgs", bind: { kind: "context", member: "sessionManager" } },
  { name: "send_prompt", description: "Send prompt to a session; steer = mid-turn (ACP: queued), followUp/absent = after the turn.", tier: "control", annotations: { readOnlyHint: false, destructiveHint: false }, input: "SendPromptRequest", sessionTargeting: true, bind: { kind: "context", member: "sendToSession" } },
  { name: "spawn_session", description: "Spawn a new pi session in a working directory.", tier: "control", annotations: { readOnlyHint: false, destructiveHint: false }, input: "SpawnSessionRequest", bind: { kind: "context", member: "spawnSession" } },
  { name: "abort", description: "Abort the running turn of a session.", tier: "control", annotations: { readOnlyHint: false, destructiveHint: false }, input: "SessionIdRequest", sessionTargeting: true, bind: { kind: "context", member: "abortSession" } },
  { name: "resume_session", description: "POST /api/session/:id/resume", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "POST", path: "/api/session/:id/resume" } },
  { name: "shutdown_session", description: "POST /api/session/:id/shutdown", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "POST", path: "/api/session/:id/shutdown" } },
  { name: "archive_session", description: "POST /api/session/:id/archive", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "POST", path: "/api/session/:id/archive" } },
  { name: "unarchive_session", description: "POST /api/session/:id/unarchive", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "POST", path: "/api/session/:id/unarchive" } },
  { name: "rename_session", description: "POST /api/session/:id/rename", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "POST", path: "/api/session/:id/rename" } },
  { name: "set_model", description: "POST /api/session/:id/model", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "POST", path: "/api/session/:id/model" } },
  { name: "set_thinking_level", description: "POST /api/session/:id/thinking-level", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "POST", path: "/api/session/:id/thinking-level" } },
  { name: "attach_proposal", description: "POST /api/session/:id/attach-proposal", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "POST", path: "/api/session/:id/attach-proposal" } },
  { name: "detach_proposal", description: "POST /api/session/:id/detach-proposal", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "POST", path: "/api/session/:id/detach-proposal" } },
  { name: "list_archived_sessions", description: "GET /api/sessions/archived", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/sessions/archived" } },
  { name: "get_archived_session", description: "GET /api/sessions/archived/:id", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/sessions/archived/:id" } },
  { name: "get_attachment", description: "GET /api/sessions/:sessionId/attachments/:attachmentId", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "GET", path: "/api/sessions/:sessionId/attachments/:attachmentId" } },
  { name: "get_tool_result", description: "GET /api/sessions/:sessionId/tool-result/:toolCallId", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "GET", path: "/api/sessions/:sessionId/tool-result/:toolCallId" } },
  { name: "get_custom_entry", description: "GET /api/sessions/:sessionId/entry/:entryId", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "GET", path: "/api/sessions/:sessionId/entry/:entryId" } },
  { name: "get_transcript", description: "GET /api/sessions/:sessionId/retained-transcript", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "GET", path: "/api/sessions/:sessionId/retained-transcript" } },
  { name: "get_session_events", description: "GET /api/events/:sessionId/:seq", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "GET", path: "/api/events/:sessionId/:seq" } },
  { name: "get_session_change", description: "GET /api/session-change/:sessionId/:toolCallId", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "GET", path: "/api/session-change/:sessionId/:toolCallId" } },
  { name: "get_session_diff", description: "GET /api/session-diff", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/session-diff" } },
  { name: "get_session_file", description: "GET /api/session-file", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/session-file" } },
  { name: "get_git_status", description: "GET /api/git/status", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/git/status" } },
  { name: "get_git_branches", description: "GET /api/git/branches", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/git/branches" } },
  { name: "get_git_changed_files", description: "GET /api/git/changed-files", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/git/changed-files" } },
  { name: "get_git_pull_requests", description: "GET /api/git/pull-requests", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/git/pull-requests" } },
  { name: "git_checkout", description: "POST /api/git/checkout", annotations: { readOnlyHint: false, destructiveHint: true }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/git/checkout" } },
  { name: "git_commit", description: "POST /api/git/commit", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/git/commit" } },
  { name: "git_commit_draft", description: "POST /api/git/commit-draft", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/git/commit-draft" } },
  { name: "git_worktree_create", description: "POST /api/git/worktree", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/git/worktree" } },
  { name: "git_worktree_init", description: "POST /api/git/worktree/init", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/git/worktree/init" } },
  { name: "git_worktree_merge", description: "POST /api/git/worktree/merge", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/git/worktree/merge" } },
  { name: "git_worktree_pr", description: "POST /api/git/worktree/pr", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/git/worktree/pr" } },
  { name: "file_read", description: "GET /api/file", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/file" } },
  { name: "file_resolve_mention", description: "POST /api/file/resolve-mention", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/file/resolve-mention" } },
  { name: "file_tree", description: "GET /api/file/tree", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/file/tree" } },
  { name: "file_grep", description: "GET /api/grep", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/grep" } },
  { name: "file_write", description: "POST /api/file/write", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/file/write" } },
  { name: "file_mkdir", description: "POST /api/browse/mkdir", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/browse/mkdir" } },
  { name: "get_openspec_tasks", description: "GET /api/openspec/tasks", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/openspec/tasks" } },
  { name: "get_openspec_config", description: "GET /api/openspec/config", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/openspec/config" } },
  { name: "get_openspec_dependencies", description: "GET /api/openspec/dependencies", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/openspec/dependencies" } },
  { name: "toggle_openspec_task", description: "POST /api/openspec/tasks/toggle", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/openspec/tasks/toggle" } },
  { name: "set_openspec_config", description: "POST /api/openspec/config", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/openspec/config" } },
  { name: "list_goals", description: "GET /api/folders/goals", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/folders/goals" } },
  { name: "create_goal", description: "POST /api/folders/goals", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/folders/goals" } },
  { name: "update_goal", description: "PATCH /api/folders/goals/:id", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "PATCH", path: "/api/folders/goals/:id" } },
  { name: "delete_goal", description: "DELETE /api/folders/goals/:id", annotations: { readOnlyHint: false, destructiveHint: true }, input: "ToolJsonBody", bind: { kind: "rest", method: "DELETE", path: "/api/folders/goals/:id" } },
  { name: "attach_goal_session", description: "POST /api/folders/goals/:id/sessions", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/folders/goals/:id/sessions" } },
  { name: "detach_goal_session", description: "DELETE /api/folders/goals/:id/sessions/:sid", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "DELETE", path: "/api/folders/goals/:id/sessions/:sid" } },
  { name: "list_automation_runs", description: "GET /api/plugins/automation/runs", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", requiredArgs: ["cwd"], bind: { kind: "rest", method: "GET", path: "/api/plugins/automation/runs" } },
  { name: "list_automation", description: "GET /api/plugins/automation/list", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/plugins/automation/list" } },
  { name: "run_automation", description: "POST /api/plugins/automation/run", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/plugins/automation/run" } },
  { name: "stop_automation", description: "POST /api/plugins/automation/stop", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/plugins/automation/stop" } },
  { name: "list_models", description: "GET /api/models", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/models" } },
  { name: "list_providers", description: "GET /api/providers", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/providers" } },
  { name: "set_providers", description: "PUT /api/providers", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "PUT", path: "/api/providers" } },
  { name: "list_roles", description: "GET /api/roles", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/roles" } },
  { name: "list_plugins", description: "GET /api/plugins", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/plugins" } },
  { name: "toggle_plugin", description: "POST /api/plugins/:id/toggle", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/plugins/:id/toggle" } },
  { name: "list_packages", description: "GET /api/packages/installed", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/packages/installed" } },
  { name: "search_packages", description: "GET /api/packages/search", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/packages/search" } },
  { name: "install_package", description: "POST /api/packages/install. Queued; 202 { operationId, position, deduped? }, completion async.", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/packages/install" } },
  { name: "list_package_queue", description: "GET /api/packages/queue. Running and queued package jobs.", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/packages/queue" } },
  { name: "cancel_package_job", description: "DELETE /api/packages/queue/:id. Cancel a queued package job.", annotations: { readOnlyHint: false, destructiveHint: true }, input: "ToolJsonBody", bind: { kind: "rest", method: "DELETE", path: "/api/packages/queue/:id" } },
  { name: "remove_package", description: "POST /api/packages/remove", annotations: { readOnlyHint: false, destructiveHint: true }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/packages/remove" } },
  { name: "update_package", description: "POST /api/packages/update", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/packages/update" } },
  { name: "reload_resources", description: "POST /api/resources/reload", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/resources/reload" } },
  { name: "toggle_resource", description: "POST /api/resources/toggle", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/resources/toggle" } },
  { name: "set_config", description: "PUT /api/config", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "PUT", path: "/api/config" } },
  { name: "get_health", description: "GET /api/health", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/health" } },
  { name: "run_doctor", description: "GET /api/doctor", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/doctor" } },
  { name: "get_tunnel_status", description: "GET /api/tunnel-status", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/tunnel-status" } },
  { name: "get_tunnel_endpoints", description: "GET /api/tunnel/endpoints", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/tunnel/endpoints" } },
  { name: "tunnel_connect", description: "POST /api/tunnel-connect", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/tunnel-connect" } },
  { name: "tunnel_disconnect", description: "POST /api/tunnel-disconnect", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/tunnel-disconnect" } },
  { name: "list_paired_devices", description: "GET /api/paired-devices", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/paired-devices" } },
  { name: "mint_device_token", description: "POST /api/paired-devices", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/paired-devices" } },
  { name: "revoke_device", description: "DELETE /api/paired-devices/:id", annotations: { readOnlyHint: false, destructiveHint: true }, input: "ToolJsonBody", bind: { kind: "rest", method: "DELETE", path: "/api/paired-devices/:id" } },
  { name: "get_reachable_urls", description: "GET /api/pair/reachable-urls", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/pair/reachable-urls" } },
  { name: "update_pi_core", description: "POST /api/pi-core/update", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/pi-core/update" } },
  { name: "restart_server", description: "POST /api/restart", annotations: { readOnlyHint: false, destructiveHint: true }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/restart" } },
  { name: "shutdown_server", description: "POST /api/shutdown", annotations: { readOnlyHint: false, destructiveHint: true }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/shutdown" } },
  { name: "stop_after_turn", description: "Session lifecycle: stop_after_turn", tier: "control", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "POST", path: "/api/session/:id/lifecycle", fixed: {"action":"stop_after_turn"} } },
  { name: "retry_session", description: "Session lifecycle: retry", tier: "control", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "POST", path: "/api/session/:id/lifecycle", fixed: {"action":"retry"} } },
  { name: "force_kill", description: "Session lifecycle: force_kill", tier: "operate", annotations: { readOnlyHint: false, destructiveHint: true }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "POST", path: "/api/session/:id/lifecycle", fixed: {"action":"force_kill"} } },
  { name: "kill_process", description: "Session lifecycle: kill_process", tier: "operate", annotations: { readOnlyHint: false, destructiveHint: true }, input: "ToolJsonBody", sessionTargeting: true, bind: { kind: "rest", method: "POST", path: "/api/session/:id/lifecycle", fixed: {"action":"kill_process"} } },
  { name: "set_session_tags", description: "Bridge verb: set_session_tags", tier: "control", annotations: { readOnlyHint: false, destructiveHint: false }, input: "SessionToolArgs", sessionTargeting: true, bind: { kind: "session", message: "set_session_tags" } },
  { name: "edit_followup_entry", description: "Bridge verb: edit_followup_entry", tier: "control", annotations: { readOnlyHint: false, destructiveHint: false }, input: "SessionToolArgs", sessionTargeting: true, bind: { kind: "session", message: "edit_followup_entry" } },
  { name: "history_backfill", description: "Bridge verb: history_backfill", tier: "observe", annotations: { readOnlyHint: true, destructiveHint: false }, input: "SessionToolArgs", sessionTargeting: true, bind: { kind: "session", message: "history_backfill" } },
  { name: "config_auth_providers_id", description: "DELETE /api/config/auth/providers/:id", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "DELETE", path: "/api/config/auth/providers/:id" } },
  { name: "openspec_groups_id", description: "DELETE /api/openspec/groups/:id", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "DELETE", path: "/api/openspec/groups/:id" } },
  { name: "plugins_automation", description: "DELETE /api/plugins/automation", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", requiredArgs: ["cwd"], bind: { kind: "rest", method: "DELETE", path: "/api/plugins/automation" } },
  { name: "sessions_archived_id", description: "DELETE /api/sessions/archived/:id", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "DELETE", path: "/api/sessions/archived/:id" } },
  { name: "getapple_tools_status", description: "GET /api/apple-tools/status", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/apple-tools/status" } },
  { name: "getbrowse", description: "GET /api/browse", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/browse" } },
  { name: "getbrowse_flags", description: "GET /api/browse/flags", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/browse/flags" } },
  { name: "getconfig", description: "GET /api/config", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/config" } },
  { name: "getfile_eml", description: "GET /api/file/eml", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/file/eml" } },
  { name: "getfile_eml_attachment", description: "GET /api/file/eml-attachment", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/file/eml-attachment" } },
  { name: "getfile_exists", description: "GET /api/file/exists", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/file/exists" } },
  { name: "getfile_md_candidates", description: "GET /api/file/md-candidates", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/file/md-candidates" } },
  { name: "getfile_md_read", description: "GET /api/file/md-read", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/file/md-read" } },
  { name: "getfile_raw", description: "GET /api/file/raw", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/file/raw" } },
  { name: "getfile_render", description: "GET /api/file/render", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/file/render" } },
  { name: "getfile_rendered_pdf", description: "GET /api/file/rendered-pdf", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/file/rendered-pdf" } },
  { name: "getfile_sheet", description: "GET /api/file/sheet", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/file/sheet" } },
  { name: "getgit_head", description: "GET /api/git/head", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/git/head" } },
  { name: "getgit_worktree_active_inits", description: "GET /api/git/worktree/active-inits", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/git/worktree/active-inits" } },
  { name: "getgit_worktree_diff_stat", description: "GET /api/git/worktree/diff-stat", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/git/worktree/diff-stat" } },
  { name: "getgit_worktree_init_status", description: "GET /api/git/worktree/init-status", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/git/worktree/init-status" } },
  { name: "getgit_worktrees", description: "GET /api/git/worktrees", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/git/worktrees" } },
  { name: "getopenspec_archive", description: "GET /api/openspec-archive", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/openspec-archive" } },
  { name: "getopenspec_groups", description: "GET /api/openspec/groups", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/openspec/groups" } },
  { name: "getopenspec_update_status", description: "GET /api/openspec/update-status", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/openspec/update-status" } },
  { name: "getpackages_readme", description: "GET /api/packages/readme", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/packages/readme" } },
  { name: "getpackages_meta", description: "GET /api/packages/meta", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/packages/meta" } },
  { name: "getpackages_recommended", description: "GET /api/packages/recommended", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/packages/recommended" } },
  { name: "getpi_core_changelog", description: "GET /api/pi-core/changelog", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/pi-core/changelog" } },
  { name: "getpi_core_versions", description: "GET /api/pi-core/versions", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/pi-core/versions" } },
  { name: "getpi_resource_file", description: "GET /api/pi-resource-file", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/pi-resource-file" } },
  { name: "getpi_resources", description: "GET /api/pi-resources", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/pi-resources" } },
  { name: "getpi_retry", description: "GET /api/pi-retry", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/pi-retry" } },
  { name: "getpi_installs", description: "GET /api/pi/installs", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/pi/installs" } },
  { name: "getplugins_automation_actions", description: "GET /api/plugins/automation/actions", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/plugins/automation/actions" } },
  { name: "getplugins_automation_definition", description: "GET /api/plugins/automation/definition", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", requiredArgs: ["cwd"], bind: { kind: "rest", method: "GET", path: "/api/plugins/automation/definition" } },
  { name: "getplugins_automation_git_capable", description: "GET /api/plugins/automation/git-capable", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/plugins/automation/git-capable" } },
  { name: "getplugins_automation_result", description: "GET /api/plugins/automation/result", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", requiredArgs: ["cwd"], bind: { kind: "rest", method: "GET", path: "/api/plugins/automation/result" } },
  { name: "getplugins_automation_trigger_kinds", description: "GET /api/plugins/automation/trigger-kinds", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/plugins/automation/trigger-kinds" } },
  { name: "gettunnel_readiness", description: "GET /api/tunnel-readiness", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/tunnel-readiness" } },
  { name: "gettunnel_status_detail", description: "GET /api/tunnel-status-detail", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/tunnel-status-detail" } },
  { name: "gettunnel_block_events", description: "GET /api/tunnel/block-events", annotations: { readOnlyHint: true, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "GET", path: "/api/tunnel/block-events" } },
  { name: "openspec_groups_id_patch", description: "PATCH /api/openspec/groups/:id", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "PATCH", path: "/api/openspec/groups/:id" } },
  { name: "config_plugins_id", description: "POST /api/config/plugins/:id", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/config/plugins/:id" } },
  { name: "git_init", description: "POST /api/git/init", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/git/init" } },
  { name: "git_stash_pop", description: "POST /api/git/stash-pop", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/git/stash-pop" } },
  { name: "git_worktree_from_pr", description: "POST /api/git/worktree/from-pr", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/git/worktree/from-pr" } },
  { name: "git_worktree_orphan_cleanup", description: "POST /api/git/worktree/orphan-cleanup", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/git/worktree/orphan-cleanup" } },
  { name: "git_worktree_prune", description: "POST /api/git/worktree/prune", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/git/worktree/prune" } },
  { name: "git_worktree_push", description: "POST /api/git/worktree/push", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/git/worktree/push" } },
  { name: "git_worktree_remove", description: "POST /api/git/worktree/remove", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/git/worktree/remove" } },
  { name: "git_worktree_remove_batch", description: "POST /api/git/worktree/remove-batch", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/git/worktree/remove-batch" } },
  { name: "openspec_groups", description: "POST /api/openspec/groups", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/openspec/groups" } },
  { name: "openspec_init", description: "POST /api/openspec/init", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/openspec/init" } },
  { name: "openspec_update", description: "POST /api/openspec/update", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/openspec/update" } },
  { name: "openspec_workflow_schema", description: "POST /api/openspec/workflow-schema", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/openspec/workflow-schema" } },
  { name: "packages_check_updates", description: "POST /api/packages/check-updates", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/packages/check-updates" } },
  { name: "packages_move", description: "POST /api/packages/move", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/packages/move" } },
  { name: "packages_reset_to_npm", description: "POST /api/packages/reset-to-npm", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/packages/reset-to-npm" } },
  { name: "plugins_automation_create", description: "POST /api/plugins/automation/create", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", requiredArgs: ["cwd"], bind: { kind: "rest", method: "POST", path: "/api/plugins/automation/create" } },
  { name: "plugins_automation_update", description: "POST /api/plugins/automation/update", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", requiredArgs: ["cwd"], bind: { kind: "rest", method: "POST", path: "/api/plugins/automation/update" } },
  { name: "providers_test", description: "POST /api/providers/test", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/providers/test" } },
  { name: "resources_trust", description: "POST /api/resources/trust", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/resources/trust" } },
  { name: "tunnel_reserved_name", description: "POST /api/tunnel-reserved-name", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/tunnel-reserved-name" } },
  { name: "tunnel_enroll", description: "POST /api/tunnel/enroll", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "POST", path: "/api/tunnel/enroll" } },
  { name: "openspec_dependencies", description: "PUT /api/openspec/dependencies", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "PUT", path: "/api/openspec/dependencies" } },
  { name: "openspec_groups_assignments", description: "PUT /api/openspec/groups/assignments", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "PUT", path: "/api/openspec/groups/assignments" } },
  { name: "openspec_groups_change_order", description: "PUT /api/openspec/groups/change-order", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "PUT", path: "/api/openspec/groups/change-order" } },
  { name: "pi_retry", description: "PUT /api/pi-retry", annotations: { readOnlyHint: false, destructiveHint: false }, input: "ToolJsonBody", bind: { kind: "rest", method: "PUT", path: "/api/pi-retry" } },
];
