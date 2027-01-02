/**
 * Routes and browser-WS verbs deliberately NOT exposed over MCP (change:
 * expand-mcp-tiered-surface, D6). Each entry carries a reason; the completeness
 * test fails a route/verb that is neither bound in the manifest nor listed here.
 */
import { findMonorepoRoot, readWorkspaceDeclarations } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { listPluginMcpDenylist } from "@blackbelt-technology/pi-dashboard-shared/plugin-mcp-denylist.js";

export interface DenylistEntry {
  /** A route PATH (exact) or path PREFIX (trailing `/`), or a WS verb name. */
  pattern: string;
  reason: string;
}

export const DENYLIST: readonly DenylistEntry[] = [
  { pattern: "/api/auth/", reason: "auth internals" },
  { pattern: "/api/packages/queue/reload", reason: "answers the held add-on reload question; reloading every session is a human decision" },
  // See change: add-ai-pr-description.
  { pattern: "/api/git/worktree/pr/suggest", reason: "UI-only PR-dialog prefill via a credential-backed model call; agents write PR text themselves" },
  { pattern: "/api/identity/", reason: "identity-plane pre-auth login config; not an MCP tool" },
  { pattern: "/api/model-proxy/", reason: "model-proxy; host-local only" },
  { pattern: "/api/provider-auth/", reason: "provider auth + API-key material" },
  {
    pattern: "/api/providers/:name",
    reason:
      "single-provider credential write; the whole-map set_providers row remains the MCP surface",
  },
  // See change: add-provider-advanced-settings.
  { pattern: "/api/provider-overrides/", reason: "per-provider models.json block (headers, apiKey, baseUrl); credential-adjacent, UI-only like /api/providers/:name" },
  // See change: add-provider-models-refresh.
  { pattern: "/api/providers/:name/refresh", reason: "UI-only Settings → Refresh models trigger" },
  // See change: package-registered-provider-loading.
  { pattern: "/api/package-providers", reason: "package provider list; credential-adjacent (key sources), UI-only like /api/provider-auth/status" },
  { pattern: "/api/package-providers/refresh", reason: "UI-only Settings → Refresh package providers trigger" },
  // See change: settings-fixes-r2 (D14).
  { pattern: "/api/package-providers/:id/sign-in", reason: "runs a package's own login and writes the credential (credential-writing); UI-only like /api/provider-auth/start" },
  // See change: package-provider-setup (D2, D5).
  { pattern: "/api/package-providers/:id/registration", reason: "a package's registration (masked config); credential-adjacent, UI-only Settings JSON view" },
  { pattern: "/api/package-providers/:id/credential", reason: "reads / writes / removes a package provider's stored credential (credential-writing); UI-only like /api/provider-auth/api-key" },
  { pattern: "/api/browse/create-project", reason: "UI-only first-run convenience; agents use file_mkdir" },
  // See change: gate-changed-on-disk-by-content.
  { pattern: "/api/file/digest", reason: "internal editor-pane changed-on-disk verification; no agent use (agents use file_read)" },
  // See change: add-editor-pane-file-handlers.
  // See change: rich-chat-links.
  { pattern: "/api/file/resolve-mentions", reason: "internal chat-link pre-confirmation batch (client-side flush); agents use file_resolve_mention" },
  { pattern: "/api/web/frame-policy", reason: "internal web-link framing probe (browser-Origin gated, SSRF-hardened outbound HEAD); never an agent action" },
  { pattern: "/api/file/write-binary", reason: "internal editor-pane plugin file-handler save (octet-stream, conflict-token flow); no agent use" },
  { pattern: "/api/electron/", reason: "Electron-only" },
  // Stages, activates and rolls back the dashboard runtime (downloads + runs
  // code; Electron-only). Never an LLM action. See change: electron-runtime-overlay-updates.
  { pattern: "/api/runtime/", reason: "Electron-only runtime update/activation; downloads and runs code" },
  { pattern: "/api/mcp-client/", reason: "MCP client config; UI-only" },
  { pattern: "/api/live-server/", reason: "live-server preview UI" },
  { pattern: "/api/node/", reason: "node runtime UI" },
  { pattern: "/api/preferences/", reason: "UI preferences" },
  { pattern: "/api/addons/", reason: "Add-ons hub catalog + combined feature toggle (rewrites ~/.pi/agent/settings.json packages[]); Settings UI-only. See change: addons-hub-feature-catalog" },
  { pattern: "/api/packages/health", reason: "packages[] rot diagnostics; Settings UI-only. See change: add-package-health-cleanup" },
  { pattern: "/api/packages/cleanup", reason: "rewrites ~/.pi/agent/settings.json packages[]; user-mediated Settings UI-only. See change: add-package-health-cleanup" },
  { pattern: "/api/packages/restore-bridges", reason: "rewrites ~/.pi/agent/settings.json packages[]; user-mediated Settings UI-only. See change: warn-missing-plugin-bridges" },
  { pattern: "/api/grammar/", reason: "UI-only" },
  { pattern: "/api/pi-resources/commands", reason: "composer `/` list for sessionless UIs (folder home, ended session); agents use getpi_resources. See change: redesign-directory-home-split" },
  { pattern: "/api/pi-settings", reason: "pi global settings.json editor (code-executing keys); Settings UI-only. See change: edit-pi-agent-settings" },
  { pattern: "/api/pi-settings/", reason: "pi global settings.json raw write + default-model drift repair; Settings UI-only. See change: edit-pi-agent-settings" },
  { pattern: "/api/roles/used-by", reason: "Model roles page \"used by\" overview; informational, UI-only" },
  { pattern: "/api/kb/", reason: "kb engine admin" },
  // add-codegraph-code-plane: agents use the codegraph_explore pi tool; the routes are the plugin's settings UI (host binary install, per-worktree index jobs).
  { pattern: "/api/codegraph/", reason: "codegraph settings UI (binary install, index jobs); agents use codegraph_explore" },
  // add-self-improvement-memory: agents read/write SIM through the `sim` pi tool and `pi-sim`; the routes are the plugin's review UI (manual verdicts, approvals, merges stay human).
  { pattern: "/api/sim/", reason: "SIM review UI (human verdicts / approvals); agents use the sim tool. See change: add-self-improvement-memory" },
  // add-acp-session-driver: the spawn picker's {id,name} list; UI-only.
  { pattern: "/api/acp/", reason: "ACP new-session picker agent list; UI-only" },
  // add-server-push-notifications (Decision 12).
  { pattern: "/api/push/", reason: "push management is UI/REST-only in v1" },
  // add-tailscale-cert-tls: operator "issue now" for the built-in HTTPS listener; Gateway UI-only.
  { pattern: "/api/tls/", reason: "TLS certificate issue trigger; Gateway UI-only (operator action on a network-facing listener)" },
  // Access-grant review + creation (change: add-access-grants-and-review). The
  // tab is a local operator surface, and `POST /api/access/grants` is a
  // TRUST-WIDENING action bound to a denial the operator saw (design D12/D15).
  // Exposing it over MCP would hand an LLM client the ability to satisfy that
  // binding from the denial body it can already read, which is precisely the
  // limit D15 states rather than widens.
  { pattern: "/api/access/", reason: "operator-only grant review; trust-widening action" },
  // add-passkey-user-auth: people + passkey invites. Creating users and
  // minting invites widens who can sign in — an operator UI action, never an
  // LLM tool.
  { pattern: "/api/users", reason: "user directory + passkey invites; operator-only, trust-widening" },
  { pattern: "/api/users/", reason: "user directory + passkey invites; operator-only, trust-widening" },
  { pattern: "/api/cost-estimator/", reason: "billing telemetry UI" },
  // See change: decouple-plugins-from-core (6.11, 6.12).
  { pattern: "/api/plugins/runtime-clients", reason: "runtime plugin client listing for the dashboard page loader; UI-only" },
  { pattern: "/api/plugins/:id/trust", reason: "grants/revokes operator trust of plugin code (client hash pin, pi-package server entry); a host-owner decision, never an MCP/LLM action" },
  { pattern: "/api/plugins/blackhole/", reason: "plugin-internal" },
  // add-team-plugin: per-user, owner-gated persona/conversation surface for the team app; not an LLM action.
  { pattern: "/api/plugins/skill-atlas/", reason: "derived UI view over getpi_resources (skill relation graph); agents read skills directly" },
  // add-agent-teams-core: team state and mail bodies; team control is the lead's tool surface, never an MCP/LLM REST action.
  { pattern: "/api/plugins/agent-teams/", reason: "team/mail/task state of live sessions; read-only UI snapshot, control is via the lead's in-session tools" },
  { pattern: "/api/plugins/team/", reason: "per-user team app API (personas, projects, conversations); owner-gated, UI-only" },
  { pattern: "/api/plugins/gmail/", reason: "Google account sign-in, levels and revoke; credential-bearing, UI-only" },
  { pattern: "/api/plugins/google/", reason: "Google accounts, OAuth clients, consent and token leases; credential-bearing, UI-only" },
  // add-dictation-plugin: a person speaking into the composer; nothing for a model to call.
  { pattern: "/api/plugins/dictation/", reason: "speech keys, short-lived tickets and model files for the composer microphone; credential-bearing, UI-only" },
  // add-obs-studio-plugin: mirrors /api/services.
  { pattern: "/api/plugins/obs-studio/", reason: "desktop/webcam pixels and live-production toggles; UI and CLI only" },
  { pattern: "/api/system-one/", reason: "decision-model config, key entry and managed-process control; UI-only" },
  { pattern: "/api/plugins/hermes-memory/", reason: "plugin-internal config" },
  { pattern: "/api/plugins/context-mode-settings/", reason: "plugin-internal config; writes a file under ~/.pi and alters session env" },
  { pattern: "/api/tools/", reason: "tool-registry UI" },
  // add-service-registry-core: service mutations start processes and write
  // secrets; core keeps the whole surface out of MCP (skills use the CLI).
  { pattern: "/api/services/", reason: "managed services: lifecycle + secrets; CLI/REST only in core" },
  { pattern: "/api/services", reason: "managed services: lifecycle + secrets; CLI/REST only in core" },
  // add-credential-vault: secret store management. Never an LLM action: the
  // vault decides which secrets reach which project, and holds the values.
  { pattern: "/api/vault/", reason: "credential vault: accounts, grants, import; operator-only, secret-bearing" },
  { pattern: "/api/vault", reason: "credential vault: accounts, grants, import; operator-only, secret-bearing" },
  { pattern: "/api/session/:id/vault-bindings", reason: "vault binding state for the session view; UI-only" },
  { pattern: "/api/ws-ticket", reason: "transport credential" },
  { pattern: "/api/pi-trust/query", reason: "bridge-to-server trust query at project_trust; authenticated by the bridge's own credential, not an agent action" },
  // dashboard-grant-pipeline-trust: the request create / poll / status and the two verified-proof native routes.
  // An agent must never be able to ask for, or shape, the human trust approval it needs (self-approval risk).
  { pattern: "/api/pipeline-trust/", reason: "openspec-pipeline trust requests + native approval routes; operator-only, self-approval risk (change: dashboard-grant-pipeline-trust)" },
  { pattern: "/api/local-proof", reason: "mints a one-time local-proof bootstrap code; host-local credential" },
  { pattern: "/api/device-session", reason: "exchanges the device bearer for an httpOnly cookie; browser credential plumbing" },
  { pattern: "/api/paired-devices/rotate", reason: "browser device-bearer rotation; bearer-only credential plumbing (change: harden-auth-credentials)" },
  { pattern: "/api/pair/challenge", reason: "pairing ceremony" },
  { pattern: "/api/pair/device-status", reason: "device-key check answered to the key holder only (change: device-key-mutual-check)" },
  { pattern: "/api/pair/device-key", reason: "binds a device's own key with its own credential (change: device-key-mutual-check)" },
  { pattern: "/api/paired-devices/revoked", reason: "held (revoked) device list; operator UI (change: device-key-mutual-check)" },
  { pattern: "/api/paired-devices/revoked/:id", reason: "delete-now of a held device; operator UI (change: device-key-mutual-check)" },
  { pattern: "/api/paired-devices/:id/restore", reason: "Undo of a revoke; operator UI (change: device-key-mutual-check)" },
  { pattern: "/api/paired-devices/:id/companions/:companionId", reason: "removes a status-only companion key; operator UI (change: device-key-mutual-check)" },
  { pattern: "/api/pair/payload", reason: "pairing ceremony" },
  { pattern: "/api/pair/poll", reason: "pairing ceremony" },
  { pattern: "/api/pair/redeem", reason: "pairing ceremony" },
  { pattern: "/api/pair/request", reason: "pairing ceremony" },
  { pattern: "/api/pair/approve", reason: "pairing ceremony" },
  { pattern: "/api/pair/pending", reason: "pairing ceremony" },
  { pattern: "/api/pair/approve-pending", reason: "pairing ceremony" },
  { pattern: "/api/pair/deny", reason: "pairing ceremony" },
  { pattern: "/api/discover-servers", reason: "fleet discovery UI" },
  { pattern: "/api/known-servers", reason: "fleet discovery UI" },
  { pattern: "/api/known-servers/accept-move", reason: "fleet discovery UI; operator-only" },
  { pattern: "/api/known-servers/probe", reason: "fleet discovery UI; operator-only" },
  { pattern: "/api/pi/runtime", reason: "pi runtime UI" },
  // pi-runtime-install-registry: removing a user-added pi install is a Settings UI action.
  { pattern: "/api/pi/installs/:id", reason: "pi runtime UI (registry remove)" },
  { pattern: "/api/tools", reason: "tool-registry UI" },
  { pattern: "/api/open-in-system", reason: "UI-only" },
  { pattern: "/api/reveal-in-file-manager", reason: "UI-only" },
  { pattern: "/api/pinned-dirs", reason: "UI-only" },
  { pattern: "/api/favorite-models", reason: "UI-only" },
  { pattern: "/api/custom-event-groups", reason: "UI-only" },
  { pattern: "/api/canvas-types", reason: "UI-only" },
  // add-project-scoped-apps: backs the client folder-project cache (claim predicates); not an LLM action.
  { pattern: "/api/folder/project", reason: "UI-only: folder project identity for claim predicates" },
  // add-welcome-tutorial: client HomeFrame fetches (marker + the marker directory's files); not an LLM action.
  { pattern: "/api/folder-home", reason: "UI-only: folder home marker read for the client home frame" },
  { pattern: "/api/home/:dirId/*", reason: "UI-only: parent-authenticated file fetch for the home frame" },
  { pattern: "/api/diagram/render", reason: "UI-only" },
  { pattern: "/api/mermaid/repair", reason: "UI-only; one-click AI repair of a rendered diagram. See change: add-mermaid-ai-repair" },
  { pattern: "/api/csp-violations", reason: "browser telemetry channel (Trusted Types / CSP violation counters); not an agent tool. See change: harden-client-sinks" },
  { pattern: "/api/csp-reports/reset", reason: "operator-only reset of the persisted baseline CSP report counters; the soak signal an agent must not zero. See change: harden-cors-and-csp-reporting" },
  { pattern: "/api/nav-intent", reason: "browser navigation-intent capability for operator-opened overlays; not an agent tool. See change: harden-client-sinks" },
  { pattern: "/api/nav-intent/verify", reason: "browser navigation-intent verification for route-backed overlays; not an agent tool. See change: harden-client-sinks" },
  { pattern: "/api/host-gate", reason: "host admission internals" },
  { pattern: "/api/network-interfaces", reason: "fleet enumeration UI" },
  { pattern: "/api/auto-name-outcomes", reason: "UI diagnostics" },
  { pattern: "/api/spawn-failures", reason: "UI diagnostics" },
  { pattern: "/api/quota", reason: "UI quota widget" },
  { pattern: "/api/sessions", reason: "duplicate-of:list_sessions" },
  { pattern: "/api/session/spawn", reason: "duplicate-of:spawn_session" },
  { pattern: "/api/session/:id/prompt", reason: "duplicate-of:send_prompt" },
  { pattern: "/api/session/:id/abort", reason: "duplicate-of:abort" },
  { pattern: "abort", reason: "duplicate-of:abort" },
  { pattern: "accept_replace_proposal", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "add_folder_to_workspace", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "archive_session", reason: "duplicate-of:archive_session" },
  { pattern: "attach_proposal", reason: "duplicate-of:attach_proposal" },
  // add-pending-question-stack: answers stay human-in-the-loop.
  { pattern: "/api/questions", reason: "agent prompt answers stay human-in-the-loop; follow-up" },
  { pattern: "/api/questions/", reason: "agent prompt answers stay human-in-the-loop; follow-up" },
  // add-agent-event-stream: an endless SSE response, not a request/response tool.
  { pattern: "/api/events/stream", reason: "transport: long-lived SSE stream, not a tool call. See change: add-agent-event-stream" },
  { pattern: "browser_host_connect_result", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "browser_host_ext_close", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "browser_host_ext_data", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "browser_host_ext_open", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "browser_host_hello", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "browser_host_register", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "browser_relay_input", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "browser_relay_subscribe", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "browser_relay_unsubscribe", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "btw_command", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "clear_followup_entries", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "clear_steering_entries", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "close_inline_terminal", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "create_terminal", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "create_workspace", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "delete_workspace", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "detach_proposal", reason: "duplicate-of:detach_proposal" },
  { pattern: "dismiss_replace_proposal", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "extension_ui_response", reason: "agent prompt answers stay human-in-the-loop; broken session bind" },
  { pattern: "favorite_model", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "fetch_content", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "force_kill", reason: "duplicate-of:force_kill" },
  // An operator's answer to an access-grant prompt (change: add-access-grant-dialog).
  // NEVER an MCP tool: an agent able to send it could approve its own denied
  // access, including an allow-always that persists a grant. The answering side
  // is already the accepted residual R-A (design D1b); exposing it to agents
  // would turn that residual into a one-call self-escalation.
  { pattern: "grant_response", reason: "operator-only answer to an access prompt; self-approval risk" },
  // Agent prompt answers stay human-in-the-loop (change: close-security-map-high-findings, D2).
  // `prompt_response` / `extension_ui_response` never worked over MCP (the session
  // bind injected a malformed send_prompt) and were one bind fix from a
  // cross-session self-approval road. The REST route stays registered + tiered for
  // the browser; the chat gateway answers via its own chat-local tier entry.
  { pattern: "prompt_response", reason: "agent prompt answers stay human-in-the-loop; broken session bind" },
  { pattern: "sudo_credential_cancel", reason: "operator-only sudo password answer; an agent must never answer its own sudo prompt" },
  { pattern: "sudo_credential_forget", reason: "operator-only sudo password answer; an agent must never answer its own sudo prompt" },
  { pattern: "sudo_credential_response", reason: "operator-only sudo password answer; an agent must never answer its own sudo prompt" },
  { pattern: "sudo_credential_shown", reason: "operator-only sudo password answer; an agent must never answer its own sudo prompt" },
  { pattern: "cli_sign_in_able", reason: "operator-only sign-in answer; an agent must never answer its own sign-in card" },
  { pattern: "cli_sign_in_cancel", reason: "operator-only sign-in answer; an agent must never answer its own sign-in card" },
  { pattern: "cli_sign_in_renew", reason: "operator-only sign-in answer; an agent must never answer its own sign-in card" },
  { pattern: "cli_sign_in_response", reason: "operator-only sign-in answer; an agent must never answer its own sign-in card" },
  { pattern: "/api/session/:id/extension-ui-response", reason: "agent prompt answers stay human-in-the-loop; inert (the bridge drops the legacy message)" },
  { pattern: "kill_process", reason: "duplicate-of:kill_process" },
  { pattern: "kill_terminal", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "live_preview_accept", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "list_files", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "list_sessions", reason: "duplicate-of:list_sessions" },
  { pattern: "move_folder_to_workspace", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "open_inline_terminal", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "openspec_bulk_archive", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "openspec_get", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "openspec_refresh", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "pin_directory", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  // An operator's open / answer for a pipeline-trust request (change:
  // dashboard-grant-pipeline-trust). Never an MCP tool, or an agent could approve
  // the config trust it asked for.
  { pattern: "pipeline_trust_open", reason: "operator-only pipeline-trust surface; self-approval risk" },
  { pattern: "pipeline_trust_response", reason: "operator-only answer to a pipeline-trust request; self-approval risk" },
  { pattern: "plugin_action", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "plugin_config_write", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "promote_followup_entry", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "prompt_resync_request", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  // An operator's per-line answer to an access PROVISIONING request (change:
  // add-access-provisioning). Same reason as `grant_response`: never an MCP tool,
  // or an agent could approve the access it asked for.
  { pattern: "provision_response", reason: "operator-only answer to an access provisioning request; self-approval risk" },
  { pattern: "recovery_dismiss", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "remove_folder_from_workspace", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "remove_followup_entry", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "remove_steering_entry", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "remove_tag_globally", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "rename_session", reason: "duplicate-of:rename_session" },
  { pattern: "rename_terminal", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "rename_workspace", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "reorder_pinned_dirs", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "reorder_sessions", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "reorder_workspace_folders", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "reorder_workspaces", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "request_commands", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "request_models", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "request_providers", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "reset_folder_card_sections", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "resume_session", reason: "duplicate-of:resume_session" },
  { pattern: "retry_session", reason: "duplicate-of:retry_session" },
  { pattern: "send_prompt", reason: "duplicate-of:send_prompt" },
  { pattern: "session_unview", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "session_view", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "sessions_page", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "setSessionDisplayPrefs", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "set_default_group_by", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "set_card_section_visibility", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "set_focus_mode", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "set_focus_profile", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "set_folder_collapsed", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "set_folder_expanded", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "set_folder_group_by", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "set_lane_collapsed", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "set_model", reason: "duplicate-of:set_model" },
  { pattern: "set_session_process_drawer", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "set_thinking_level", reason: "duplicate-of:set_thinking_level" },
  { pattern: "set_workspace_collapsed", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "shutdown", reason: "duplicate-of:shutdown" },
  { pattern: "spawn_session", reason: "duplicate-of:spawn_session" },
  { pattern: "stop_after_turn", reason: "duplicate-of:stop_after_turn" },
  { pattern: "subscribe", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "ui_management", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "unarchive_session", reason: "duplicate-of:unarchive_session" },
  { pattern: "unfavorite_model", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "unpin_directory", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "unsubscribe", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "visible_transcripts", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "watch_files", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  // The operator's approval of a repository's setup script (change:
  // worktree-init-confirm-over-ws). Never an MCP tool, or an agent could approve
  // the shell command it wants to run.
  { pattern: "worktree_init_confirm", reason: "operator-only approval of a worktree setup script; self-approval risk" },
  { pattern: "worktree_init_subscribe", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
  { pattern: "worktree_init_unsubscribe", reason: "not-advertised: UI-only, transport, or bridge-internal verb" },
];

/**
 * Entries plugins declare in their manifest `mcpDenylist`, read from the
 * workspace manifests (never from loaded-plugin state, so tool generation does
 * not depend on which plugins are loaded). Memoised; absent outside a checkout.
 * See change: externalize-flows-and-subagents (C8).
 */
let workspaceEntries: readonly DenylistEntry[] | undefined;
function workspaceDeclaredEntries(): readonly DenylistEntry[] {
  if (workspaceEntries) return workspaceEntries;
  try {
    const root = findMonorepoRoot();
    workspaceEntries = root ? readWorkspaceDeclarations(root).mcpDenylist : [];
  } catch {
    // Not memoised: a transient read failure must not drop the declared rows for the process lifetime.
    return [];
  }
  return workspaceEntries;
}

/** Static entries plus the entries declared by workspace and loaded plugins. */
function allDenylistEntries(): readonly DenylistEntry[] {
  return [...DENYLIST, ...workspaceDeclaredEntries(), ...listPluginMcpDenylist()];
}

/**
 * Whether a route path or WS verb is denylisted. A trailing `/` marks a path
 * PREFIX; otherwise the match is EXACT (so `/api/sessions` does not deny
 * `/api/sessions/archived`). Includes plugin-declared entries.
 */
export function isDenylisted(name: string): boolean {
  return allDenylistEntries().some((e) =>
    e.pattern.endsWith("/") ? name.startsWith(e.pattern) : name === e.pattern,
  );
}
