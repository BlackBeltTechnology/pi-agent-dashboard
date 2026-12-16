/**
 * Route → tier map (see change: expand-mcp-tiered-surface, design D1b/D7).
 *
 * ONE source of truth for the tier a REST route requires. Two consumers read
 * it: the server's REST tier gate (`auth/route-tier-gate.ts`) and the MCP
 * manifest's `rest` rows (their tool tier is the route's tier, or higher for
 * the sanctioned lifecycle actions). One definition, so the two surfaces cannot
 * disagree.
 *
 * Fail-closed: an UNLISTED route resolves to `operate`, the strongest tier.
 * The completeness test fails an /api route missing from this list, so an
 * untriaged route is a build failure rather than a silent `operate`.
 *
 * Scope: `/api/*` only. `/mcp`, `/auth/*` and `/v1/*` have their own
 * admission and are outside this map.
 */
import type { Tier } from "./tiers.js";

export interface RouteTierEntry {
  /** Uppercase HTTP method. */
  method: string;
  /** Fastify path PATTERN (e.g. `/api/session/:id/prompt`), not a concrete URL. */
  path: string;
  tier: Tier;
}

/**
 * Every `/api/*` route and its required tier.
 */
export const ROUTE_TIERS: readonly RouteTierEntry[] = [
  { method: "DELETE", path: "/api/access/bypass-hosts", tier: "operate" },
  { method: "DELETE", path: "/api/packages/queue/:id", tier: "operate" },
  { method: "DELETE", path: "/api/browser/operator-hosts/:hostId", tier: "operate" },
  { method: "DELETE", path: "/api/access/cors-origin", tier: "operate" },
  { method: "DELETE", path: "/api/access/grants", tier: "operate" },
  { method: "DELETE", path: "/api/access/pinned-directory", tier: "operate" },
  { method: "DELETE", path: "/api/access/preview-egress", tier: "operate" },
  { method: "DELETE", path: "/api/access/project-trust", tier: "operate" },
  // add-access-grant-dialog: prompt answers, YOLO and refusals widen trust exactly
  // like a grant write, so every mutation is `operate`; reads are `observe`.
  { method: "DELETE", path: "/api/access/refusals", tier: "operate" },
  { method: "DELETE", path: "/api/access/trusted-network", tier: "operate" },
  { method: "DELETE", path: "/api/access/worktree-trust", tier: "operate" },
  { method: "DELETE", path: "/api/access/yolo", tier: "operate" },
  { method: "GET", path: "/api/access/grants", tier: "observe" },
  // mirror-dashboard-trust-to-pi: read-only pi-trust disclosure; the choice write changes what pi trusts.
  { method: "GET", path: "/api/access/pi-trust", tier: "observe" },
  // add-access-provisioning: reads are observe; the request and the settle are operate
  // (settle additionally needs a live prompt capability, checked in the route).
  { method: "GET", path: "/api/access/provision", tier: "observe" },
  { method: "GET", path: "/api/access/provision/:id", tier: "observe" },
  { method: "GET", path: "/api/access/prompts", tier: "observe" },
  { method: "GET", path: "/api/access/store-stats", tier: "observe" },
  { method: "GET", path: "/api/access/yolo/roots", tier: "observe" },
  // add-pending-question-stack: open ask_user questions. Reads `observe`; the
  // answer is a control action (same tier as answering in the dashboard chat).
  { method: "GET", path: "/api/questions", tier: "observe" },
  { method: "GET", path: "/api/questions/:id", tier: "observe" },
  { method: "POST", path: "/api/questions/:id/answer", tier: "control" },
  // On-demand generated brief (a model call): control, like answering.
  { method: "POST", path: "/api/questions/:id/summarize", tier: "control" },
  // add-acp-session-driver: the spawn picker's `{id, name}` projection. `control`
  // = the tier that may spawn; never exposes command/args/env.
  { method: "GET", path: "/api/acp/agents", tier: "control" },
  { method: "POST", path: "/api/access/grants", tier: "operate" },
  { method: "POST", path: "/api/access/prompts/:promptId", tier: "operate" },
  { method: "POST", path: "/api/access/provision", tier: "operate" },
  { method: "POST", path: "/api/access/provision/:id/settle", tier: "operate" },
  { method: "POST", path: "/api/access/provision/dismiss-all", tier: "operate" },
  { method: "POST", path: "/api/access/yolo", tier: "operate" },
  { method: "DELETE", path: "/api/kb/source-trust", tier: "operate" },
  // add-self-improvement-memory: SIM reads are observe; every write (events, link, dismiss, observe, config) is operate.
  { method: "DELETE", path: "/api/sim/unlinked/:id", tier: "operate" },
  { method: "DELETE", path: "/api/config/auth/providers/:id", tier: "control" },
  { method: "DELETE", path: "/api/device-session", tier: "observe" },
  { method: "DELETE", path: "/api/folders/goals/:id", tier: "control" },
  { method: "DELETE", path: "/api/folders/goals/:id/sessions/:sid", tier: "control" },
  { method: "DELETE", path: "/api/known-servers", tier: "operate" },
  { method: "DELETE", path: "/api/live-server/:id", tier: "operate" },
  { method: "DELETE", path: "/api/mcp-client/servers/:name", tier: "operate" },
  { method: "DELETE", path: "/api/model-proxy/api-keys/:id", tier: "control" },
  { method: "DELETE", path: "/api/openspec/groups/:id", tier: "control" },
  { method: "DELETE", path: "/api/paired-devices/:id", tier: "operate" },
  // device-key-mutual-check (D6, D8): delete-now of a held (revoked) device, and removal of a companion key. Operator-only.
  { method: "DELETE", path: "/api/paired-devices/revoked/:id", tier: "operate" },
  { method: "DELETE", path: "/api/paired-devices/:id/companions/:companionId", tier: "operate" },
  { method: "DELETE", path: "/api/plugins/automation", tier: "control" },
  // decouple-plugins-from-core: removes a plugin's whole trust entry; the matching POST also needs a genuinely local caller.
  { method: "DELETE", path: "/api/plugins/:id/trust", tier: "operate" },
  { method: "DELETE", path: "/api/plugins/gmail/accounts/:sub", tier: "operate" },
  // add-google-connect: Google accounts hold tokens + OAuth clients — every route is `operate`; the two OAuth
  // callbacks accept a code only for a pending sign-in's own state (see `PUBLIC_PLUGIN_CALLBACK_PATHS`).
  { method: "DELETE", path: "/api/plugins/google/accounts/:sub", tier: "operate" },
  { method: "DELETE", path: "/api/plugins/google/clients/:id", tier: "operate" },
  // add-gmail-auto-setup: the automatic setup run drives the dedicated browser and stores a client secret, so every run route is `operate` (and genuinely-local on the plugin side).
  { method: "DELETE", path: "/api/plugins/gmail/setup/run/:id", tier: "operate" },
  { method: "DELETE", path: "/api/plugins/google/setup/run/:id", tier: "operate" },
  { method: "DELETE", path: "/api/plugins/team/agents/:key/conversations/:c", tier: "operate" },
  { method: "DELETE", path: "/api/plugins/team/personas/:key", tier: "operate" },
  { method: "DELETE", path: "/api/plugins/team/projects/:id", tier: "operate" },
  { method: "DELETE", path: "/api/plugins/team/skills/:name", tier: "operate" },
  { method: "DELETE", path: "/api/provider-auth/:provider", tier: "operate" },
  { method: "DELETE", path: "/api/provider-auth/flow/:flowId", tier: "operate" },
  { method: "DELETE", path: "/api/providers/:name", tier: "operate" },
  // add-server-push-notifications (Decision 12): a webhook registration is an
  // outbound-request primitive and the list reveals receiver origins.
  { method: "DELETE", path: "/api/push/register/:tokenId", tier: "operate" },
  { method: "DELETE", path: "/api/sessions/archived/:id", tier: "control" },
  // add-service-registry-core: reads observe; every mutation operate (an
  // attached entry carries argv). The route ALSO refuses trusted-network and
  // below-operate callers itself (canMutateServices).
  { method: "DELETE", path: "/api/services/:id", tier: "operate" },
  { method: "DELETE", path: "/api/tools/:name", tier: "control" },
  // add-acme-dns01-certs: remove one acme certificate source (authorized like `PUT /api/config`).
  { method: "DELETE", path: "/api/tls/acme/:sourceId", tier: "operate" },
  // add-passkey-user-auth: user-directory management is operator-only.
  { method: "DELETE", path: "/api/users/invites/:inviteId", tier: "operate" },
  { method: "DELETE", path: "/api/vault/accounts/:id", tier: "operate" },
  { method: "DELETE", path: "/api/vault/bindings/:name", tier: "operate" },
  { method: "DELETE", path: "/api/vault/confirmations", tier: "operate" },
  { method: "DELETE", path: "/api/vault/grants", tier: "operate" },
  { method: "DELETE", path: "/api/vault/plugin-approvals/:pluginId/:bindingName", tier: "operate" },
  { method: "GET", path: "/api/apple-tools/status", tier: "observe" },
  { method: "GET", path: "/api/auth/diagnostics", tier: "operate" },
  { method: "GET", path: "/api/auto-name-outcomes", tier: "observe" },
  { method: "GET", path: "/api/browse", tier: "observe" },
  { method: "GET", path: "/api/browse/flags", tier: "observe" },
  { method: "GET", path: "/api/canvas-types", tier: "observe" },
  { method: "GET", path: "/api/config", tier: "operate" },
  { method: "GET", path: "/api/cost-estimator/telemetry", tier: "observe" },
  // harden-client-sinks (D8): violation counters are for operators.
  { method: "GET", path: "/api/csp-violations", tier: "operate" },
  { method: "GET", path: "/api/custom-event-groups", tier: "observe" },
  { method: "GET", path: "/api/doctor", tier: "observe" },
  { method: "GET", path: "/api/events/:sessionId/:seq", tier: "observe" },
  // add-agent-event-stream: read-only SSE feed of session/question transitions.
  { method: "GET", path: "/api/events/stream", tier: "observe" },
  { method: "GET", path: "/api/favorite-models", tier: "observe" },
  { method: "GET", path: "/api/file", tier: "observe" },
  { method: "GET", path: "/api/file/digest", tier: "observe" },
  { method: "GET", path: "/api/file/eml", tier: "observe" },
  { method: "GET", path: "/api/file/eml-attachment", tier: "observe" },
  { method: "GET", path: "/api/file/exists", tier: "observe" },
  { method: "GET", path: "/api/file/md-candidates", tier: "observe" },
  { method: "GET", path: "/api/file/md-read", tier: "observe" },
  { method: "GET", path: "/api/file/raw", tier: "observe" },
  { method: "GET", path: "/api/file/render", tier: "observe" },
  { method: "GET", path: "/api/file/rendered-pdf", tier: "observe" },
  { method: "GET", path: "/api/file/sheet", tier: "observe" },
  { method: "GET", path: "/api/file/tree", tier: "observe" },
  { method: "GET", path: "/api/folder/project", tier: "observe" },
  // add-welcome-tutorial: marker read + the marker directory's files (the parent's authenticated fetch). Read-only.
  { method: "GET", path: "/api/folder-home", tier: "observe" },
  { method: "GET", path: "/api/home/:dirId/*", tier: "observe" },
  { method: "GET", path: "/api/folders/goals", tier: "observe" },
  { method: "GET", path: "/api/git/branches", tier: "observe" },
  { method: "GET", path: "/api/git/changed-files", tier: "observe" },
  { method: "GET", path: "/api/git/head", tier: "observe" },
  { method: "GET", path: "/api/git/pull-requests", tier: "observe" },
  { method: "GET", path: "/api/git/status", tier: "observe" },
  { method: "GET", path: "/api/git/worktree/active-inits", tier: "observe" },
  { method: "GET", path: "/api/git/worktree/diff-stat", tier: "observe" },
  { method: "GET", path: "/api/git/worktree/init-status", tier: "observe" },
  { method: "GET", path: "/api/git/worktrees", tier: "observe" },
  { method: "GET", path: "/api/grammar/health", tier: "observe" },
  { method: "GET", path: "/api/grep", tier: "observe" },
  { method: "GET", path: "/api/health", tier: "observe" },
  { method: "GET", path: "/api/host-gate", tier: "operate" },
  { method: "GET", path: "/api/identity/login-config", tier: "observe" },
  { method: "GET", path: "/api/identity/me", tier: "observe" },
  // add-codegraph-code-plane: binary resolution (host-global) + per-worktree index status are read-only.
  { method: "GET", path: "/api/codegraph/binary", tier: "observe" },
  { method: "GET", path: "/api/codegraph/status", tier: "observe" },
  // codegraph-project-config-wizard: reading codegraph.json and the marker-based preset is read-only.
  { method: "GET", path: "/api/codegraph/config", tier: "observe" },
  { method: "GET", path: "/api/codegraph/config/preset", tier: "observe" },
  { method: "GET", path: "/api/kb/config", tier: "observe" },
  // improve-kb-settings-sources-and-search: read-only test search + per-source status
  // mirror /api/kb/config and /stats (observe); the trust GRANT widens what the server
  // may fetch, so it sits at the same tier as the existing revoke (operate).
  { method: "GET", path: "/api/kb/search", tier: "observe" },
  { method: "GET", path: "/api/kb/sources", tier: "observe" },
  // redesign-kb-folder-page-and-stale-resolver: counts-only stale triage is read-only; starting a resolver session is operate.
  { method: "GET", path: "/api/kb/stale-summary", tier: "observe" },
  { method: "GET", path: "/api/kb/stats", tier: "observe" },
  // add-self-improvement-memory: SIM reads are observe; every write (events, link, dismiss, observe, config) is operate.
  { method: "GET", path: "/api/sim/config", tier: "observe" },
  { method: "GET", path: "/api/sim/problems", tier: "observe" },
  { method: "GET", path: "/api/sim/problems/:id", tier: "observe" },
  { method: "GET", path: "/api/sim/unlinked", tier: "observe" },
  { method: "GET", path: "/api/known-servers", tier: "operate" },
  { method: "GET", path: "/api/live-server/list", tier: "operate" },
  { method: "GET", path: "/api/mcp-client/effective", tier: "operate" },
  // Spawns `pi mcp list --json`, which connects to every configured server.
  // See change: migrate-mcp-to-pi-builtin.
  { method: "GET", path: "/api/mcp-client/live", tier: "operate" },
  { method: "GET", path: "/api/mcp-client/schema", tier: "observe" },
  { method: "GET", path: "/api/model-proxy/api-keys", tier: "operate" },
  { method: "GET", path: "/api/model-proxy/diagnostics", tier: "operate" },
  { method: "GET", path: "/api/models", tier: "observe" },
  { method: "GET", path: "/api/network-interfaces", tier: "operate" },
  { method: "GET", path: "/api/node/installs", tier: "observe" },
  { method: "GET", path: "/api/openspec-archive", tier: "observe" },
  { method: "GET", path: "/api/openspec/config", tier: "observe" },
  { method: "GET", path: "/api/openspec/dependencies", tier: "observe" },
  { method: "GET", path: "/api/openspec/groups", tier: "observe" },
  { method: "GET", path: "/api/openspec/tasks", tier: "observe" },
  { method: "GET", path: "/api/openspec/update-status", tier: "observe" },
  { method: "GET", path: "/api/addons/catalog", tier: "observe" },
  { method: "GET", path: "/api/packages/health", tier: "observe" },
  { method: "GET", path: "/api/packages/installed", tier: "observe" },
  { method: "GET", path: "/api/packages/queue", tier: "observe" },
  { method: "GET", path: "/api/packages/readme", tier: "observe" },
  { method: "GET", path: "/api/packages/recommended", tier: "observe" },
  { method: "GET", path: "/api/packages/search", tier: "observe" },
  { method: "GET", path: "/api/pair/payload", tier: "operate" },
  { method: "GET", path: "/api/pair/pending", tier: "operate" },
  { method: "GET", path: "/api/pair/reachable-urls", tier: "operate" },
  { method: "GET", path: "/api/paired-devices", tier: "operate" },
  // device-key-mutual-check (D6, D8): the held (revoked) list names devices that no longer have access.
  { method: "GET", path: "/api/paired-devices/revoked", tier: "operate" },
  // dashboard-grant-pipeline-trust: the status and native reads are operate; the request poll
  // answers only `{ state }` (observe). The two native routes also demand a verified local proof
  // in the handler, and no route settles a request (approval is the WebSocket).
  { method: "GET", path: "/api/pipeline-trust/native/pending", tier: "operate" },
  { method: "GET", path: "/api/pipeline-trust/requests/:id", tier: "observe" },
  { method: "GET", path: "/api/pipeline-trust/status", tier: "operate" },
  { method: "GET", path: "/api/pi-core/changelog", tier: "observe" },
  { method: "GET", path: "/api/pi-core/versions", tier: "observe" },
  // Agent teams read snapshots (see change: add-agent-teams-core).
  { method: "GET", path: "/api/plugins/agent-teams/teams", tier: "observe" },
  { method: "GET", path: "/api/plugins/agent-teams/teams/:id", tier: "observe" },
  // Agent teams templates + plans reads (see change: add-agent-teams-templates-hooks).
  { method: "GET", path: "/api/plugins/agent-teams/templates", tier: "observe" },
  { method: "GET", path: "/api/plugins/agent-teams/teams/:id/plans", tier: "observe" },
  // Runtime overlay (see change: electron-runtime-overlay-updates).
  { method: "GET", path: "/api/plugins/skill-atlas/graph", tier: "observe" },
  { method: "GET", path: "/api/plugins/team/agents", tier: "operate" },
  { method: "GET", path: "/api/plugins/team/agents/:key/conversations", tier: "operate" },
  { method: "GET", path: "/api/plugins/team/agents/:key/conversations/:c/history", tier: "operate" },
  { method: "GET", path: "/api/plugins/team/me", tier: "operate" },
  { method: "GET", path: "/api/plugins/team/personas", tier: "operate" },
  { method: "GET", path: "/api/plugins/team/projects", tier: "operate" },
  { method: "GET", path: "/api/plugins/team/skills", tier: "operate" },
  { method: "GET", path: "/api/plugins/team/skills/available", tier: "operate" },
  { method: "GET", path: "/api/plugins/team/users", tier: "operate" },
  { method: "GET", path: "/api/runtime/status", tier: "observe" },
  { method: "GET", path: "/api/pi-resource-file", tier: "observe" },
  { method: "GET", path: "/api/pi-resources", tier: "observe" },
  { method: "GET", path: "/api/pi-resources/commands", tier: "observe" },
  { method: "GET", path: "/api/pi-retry", tier: "observe" },
  // edit-pi-agent-settings: the raw file may hold secrets (e.g. credentialed
  // proxy URLs) and unlisted keys, so reading it is `operate`, like writing it
  // (code-executing keys: packages, extensions, shellPath, npmCommand).
  { method: "GET", path: "/api/pi-settings", tier: "operate" },
  { method: "GET", path: "/api/pi/installs", tier: "observe" },
  { method: "GET", path: "/api/pinned-dirs", tier: "observe" },
  { method: "GET", path: "/api/plugins", tier: "observe" },
  // decouple-plugins-from-core: admitted runtime plugin clients (URLs under /plugin-assets/<id>/<sha>/).
  { method: "GET", path: "/api/plugins/runtime-clients", tier: "observe" },
  { method: "GET", path: "/api/plugins/automation/actions", tier: "observe" },
  { method: "GET", path: "/api/plugins/automation/definition", tier: "observe" },
  { method: "GET", path: "/api/plugins/automation/git-capable", tier: "observe" },
  { method: "GET", path: "/api/plugins/automation/list", tier: "observe" },
  { method: "GET", path: "/api/plugins/automation/result", tier: "observe" },
  { method: "GET", path: "/api/plugins/automation/runs", tier: "observe" },
  { method: "GET", path: "/api/plugins/automation/trigger-kinds", tier: "observe" },
  { method: "GET", path: "/api/plugins/blackhole/config", tier: "operate" },
  { method: "GET", path: "/api/plugins/blackhole/session/:id", tier: "observe" },
  { method: "GET", path: "/api/plugins/blackhole/status", tier: "observe" },
  // edit-office-in-pane-with-craft-web: per-app availability of the embedded Office editors (read-only).
  { method: "GET", path: "/api/plugins/craft-web/status", tier: "observe" },
  // attach-flow-before-run: read-only flow file access (exact reported files).
  { method: "GET", path: "/api/plugins/gmail/accounts", tier: "operate" },
  { method: "GET", path: "/api/plugins/gmail/state", tier: "operate" },
  { method: "GET", path: "/api/plugins/google/oauth/callback", tier: "operate" },
  { method: "GET", path: "/api/plugins/google/oauth/remote-callback", tier: "operate" },
  { method: "GET", path: "/api/plugins/google/state", tier: "operate" },
  { method: "GET", path: "/api/plugins/gmail/setup/run/:id", tier: "operate" },
  { method: "GET", path: "/api/plugins/google/setup/run/:id", tier: "operate" },
  // add-obs-studio-plugin: instance list + status are reads (never start OBS);
  // the screenshot (desktop / webcam pixels) and every toggle are `operate`,
  // and the plugin additionally requires `identity.hasOperateAuthority`.
  { method: "GET", path: "/api/plugins/obs-studio/instances", tier: "observe" },
  { method: "GET", path: "/api/plugins/obs-studio/:service/status", tier: "observe" },
  { method: "GET", path: "/api/plugins/obs-studio/:service/screenshot", tier: "operate" },
  { method: "GET", path: "/api/plugins/hermes-memory/config", tier: "operate" },
  { method: "GET", path: "/api/plugins/context-mode-settings/config", tier: "operate" },
  { method: "GET", path: "/api/preferences/auto-name", tier: "observe" },
  { method: "GET", path: "/api/preferences/claude-subscription-compat", tier: "observe" },
  { method: "GET", path: "/api/preferences/display", tier: "observe" },
  { method: "GET", path: "/api/preferences/worktree-auto-init", tier: "observe" },
  { method: "GET", path: "/api/provider-auth/catalogue-ready", tier: "observe" },
  // Host gcloud/AWS findings (names only) and key-file project/account: credential-write tier. See change: add-provider-env-config (D6, D7).
  { method: "GET", path: "/api/provider-auth/detect", tier: "operate" },
  { method: "GET", path: "/api/provider-auth/flow/:flowId", tier: "operate" },
  { method: "GET", path: "/api/provider-auth/handlers", tier: "operate" },
  { method: "GET", path: "/api/provider-auth/key-file", tier: "operate" },
  // Names the pi config files still holding a renamed provider id (no values). See change: update-pi-core-1-1-adopt-apis.
  { method: "GET", path: "/api/provider-auth/legacy-provider-ids", tier: "operate" },
  { method: "GET", path: "/api/provider-auth/providers", tier: "operate" },
  { method: "GET", path: "/api/provider-auth/radius/mcp", tier: "operate" },
  { method: "GET", path: "/api/provider-auth/status", tier: "operate" },
  // Completion test: spends provider quota with the server's credentials. See change: add-provider-completion-test (D9).
  { method: "GET", path: "/api/provider-auth/test-models", tier: "operate" },
  // Package-registered providers (no literal keys/headers; credential-adjacent). See change: package-registered-provider-loading.
  { method: "GET", path: "/api/package-providers", tier: "operate" },
  { method: "POST", path: "/api/package-providers/refresh", tier: "operate" },
  // Same tier as PUT /api/provider-auth/api-key (credential-writing). See change: settings-fixes-r2 (D14).
  { method: "POST", path: "/api/package-providers/:id/sign-in", tier: "operate" },
  // Registration view: tier of GET /api/package-providers; credential verbs: tier of PUT /api/provider-auth/api-key.
  // See change: package-provider-setup (D2, D5).
  { method: "GET", path: "/api/package-providers/:id/registration", tier: "operate" },
  { method: "GET", path: "/api/package-providers/:id/credential", tier: "operate" },
  { method: "PUT", path: "/api/package-providers/:id/credential", tier: "operate" },
  { method: "DELETE", path: "/api/package-providers/:id/credential", tier: "operate" },
  { method: "GET", path: "/api/providers", tier: "observe" },
  // See change: add-provider-advanced-settings (masked block; operate: it reveals header/URL structure).
  { method: "GET", path: "/api/provider-overrides/:provider", tier: "operate" },
  { method: "GET", path: "/api/providers/:name", tier: "operate" },
  { method: "GET", path: "/api/push/register", tier: "operate" },
  { method: "GET", path: "/api/push/vapid-public-key", tier: "observe" },
  { method: "GET", path: "/api/quota", tier: "observe" },
  { method: "GET", path: "/api/roles", tier: "observe" },
  { method: "GET", path: "/api/roles/used-by", tier: "observe" },
  { method: "GET", path: "/api/session-change/:sessionId/:toolCallId", tier: "observe" },
  { method: "GET", path: "/api/session-diff", tier: "observe" },
  { method: "GET", path: "/api/session-file", tier: "observe" },
  { method: "GET", path: "/api/session/:id/vault-bindings", tier: "observe" },
  { method: "GET", path: "/api/services", tier: "observe" },
  { method: "GET", path: "/api/services/:id", tier: "observe" },
  { method: "GET", path: "/api/services/:id/logs", tier: "operate" },
  { method: "GET", path: "/api/services/offers", tier: "observe" },
  { method: "GET", path: "/api/services/runtimes", tier: "observe" },
  { method: "GET", path: "/api/sessions", tier: "observe" },
  { method: "GET", path: "/api/sessions/:sessionId/attachments/:attachmentId", tier: "observe" },
  { method: "GET", path: "/api/sessions/:sessionId/entry/:entryId", tier: "observe" },
  { method: "GET", path: "/api/sessions/:sessionId/retained-transcript", tier: "observe" },
  { method: "GET", path: "/api/sessions/:sessionId/tool-result/:toolCallId", tier: "observe" },
  { method: "GET", path: "/api/sessions/archived", tier: "observe" },
  { method: "GET", path: "/api/sessions/archived/:id", tier: "observe" },
  { method: "GET", path: "/api/spawn-failures", tier: "observe" },
  // add-system-one-registry: config/keys/eval/calibration/lifecycle are operate; status reads observe.
  { method: "GET", path: "/api/system-one/config", tier: "operate" },
  { method: "GET", path: "/api/system-one/consumers", tier: "observe" },
  { method: "GET", path: "/api/system-one/keys", tier: "observe" },
  { method: "GET", path: "/api/system-one/managed", tier: "observe" },
  { method: "GET", path: "/api/system-one/managed/:id/log", tier: "operate" },
  { method: "GET", path: "/api/tools", tier: "observe" },
  { method: "GET", path: "/api/tools/:name", tier: "observe" },
  { method: "GET", path: "/api/tunnel-readiness", tier: "observe" },
  { method: "GET", path: "/api/tunnel-status", tier: "observe" },
  { method: "GET", path: "/api/tunnel-status-detail", tier: "observe" },
  { method: "GET", path: "/api/tunnel/block-events", tier: "operate" },
  { method: "GET", path: "/api/tunnel/endpoints", tier: "operate" },
  { method: "GET", path: "/api/users", tier: "operate" },
  { method: "GET", path: "/api/users/credentials/impact", tier: "operate" },
  { method: "GET", path: "/api/vault", tier: "operate" },
  { method: "GET", path: "/api/vault/import/candidates", tier: "operate" },
  { method: "GET", path: "/api/vault/projects", tier: "operate" },
  { method: "PATCH", path: "/api/canvas-types", tier: "control" },
  { method: "PATCH", path: "/api/folders/goals/:id", tier: "control" },
  { method: "PATCH", path: "/api/openspec/groups/:id", tier: "control" },
  { method: "PATCH", path: "/api/plugins/gmail/accounts/:sub", tier: "operate" },
  { method: "PATCH", path: "/api/plugins/google/accounts/:sub", tier: "operate" },
  { method: "PATCH", path: "/api/plugins/google/clients/:id", tier: "operate" },
  { method: "PATCH", path: "/api/users/:id", tier: "operate" },
  { method: "PATCH", path: "/api/plugins/team/agents/:key/conversations/:c", tier: "operate" },
  { method: "PATCH", path: "/api/plugins/team/projects/:id", tier: "operate" },
  { method: "PATCH", path: "/api/plugins/team/skills/:name", tier: "operate" },
  { method: "PATCH", path: "/api/preferences/auto-name", tier: "control" },
  { method: "PATCH", path: "/api/preferences/claude-subscription-compat", tier: "control" },
  { method: "PATCH", path: "/api/preferences/display", tier: "control" },
  { method: "PATCH", path: "/api/preferences/worktree-auto-init", tier: "control" },
  { method: "PATCH", path: "/api/providers/:name", tier: "operate" },
  // D23 break-glass: `local-code` is local-token-only (host control ⇒ operate);
  // `local-exchange` is the pre-auth redemption, the one-time code is its credential.
  { method: "POST", path: "/api/identity/local-code", tier: "operate" },
  { method: "POST", path: "/api/identity/local-exchange", tier: "operate" },
  { method: "POST", path: "/api/browse/create-project", tier: "control" },
  { method: "POST", path: "/api/browse/mkdir", tier: "control" },
  { method: "POST", path: "/api/config/plugins/:id", tier: "operate" },
  // harden-client-sinks (D8): any admitted viewer may report the violations its own page saw.
  { method: "POST", path: "/api/csp-violations", tier: "observe" },
  // harden-cors-and-csp-reporting (D8): resets the persisted baseline report counters — operator-only.
  { method: "POST", path: "/api/csp-reports/reset", tier: "operate" },
  { method: "POST", path: "/api/device-session", tier: "observe" },
  { method: "POST", path: "/api/diagram/render", tier: "control" },
  // add-mermaid-ai-repair: on-demand model call (spend), same tier as answering/summarizing.
  { method: "POST", path: "/api/mermaid/repair", tier: "control" },
  { method: "POST", path: "/api/discover-servers", tier: "operate" },
  { method: "POST", path: "/api/electron/reextract", tier: "operate" },
  { method: "POST", path: "/api/file/resolve-mention", tier: "observe" },
  // rich-chat-links: batch form of resolve-mention (same tier; admission + caps in the handler).
  { method: "POST", path: "/api/file/resolve-mentions", tier: "observe" },
  { method: "POST", path: "/api/file/write", tier: "control" },
  // add-editor-pane-file-handlers: plugin file-handler binary save; same tier as the text write.
  { method: "POST", path: "/api/file/write-binary", tier: "control" },
  // rich-chat-links: framing probe. First dashboard code that makes an outbound request on a click, so
  // `control` (not `observe`); the handler additionally requires an own browser Origin and rate-limits.
  { method: "POST", path: "/api/web/frame-policy", tier: "control" },
  { method: "POST", path: "/api/folders/goals", tier: "control" },
  { method: "POST", path: "/api/folders/goals/:id/sessions", tier: "control" },
  { method: "POST", path: "/api/git/checkout", tier: "control" },
  { method: "POST", path: "/api/git/commit", tier: "control" },
  { method: "POST", path: "/api/git/commit-draft", tier: "control" },
  { method: "POST", path: "/api/git/init", tier: "control" },
  { method: "POST", path: "/api/git/stash-pop", tier: "control" },
  { method: "POST", path: "/api/git/worktree", tier: "control" },
  { method: "POST", path: "/api/git/worktree/from-pr", tier: "control" },
  { method: "POST", path: "/api/git/worktree/init", tier: "control" },
  { method: "POST", path: "/api/git/worktree/merge", tier: "control" },
  { method: "POST", path: "/api/git/worktree/orphan-cleanup", tier: "control" },
  { method: "POST", path: "/api/git/worktree/pr", tier: "control" },
  { method: "POST", path: "/api/git/worktree/pr/suggest", tier: "control" },
  { method: "POST", path: "/api/git/worktree/prune", tier: "control" },
  { method: "POST", path: "/api/git/worktree/push", tier: "control" },
  { method: "POST", path: "/api/git/worktree/remove", tier: "control" },
  { method: "POST", path: "/api/git/worktree/remove-batch", tier: "control" },
  { method: "POST", path: "/api/grammar/check", tier: "observe" },
  // add-codegraph-code-plane: install runs `npm install -g` on the host; init/sync/index spawn the indexer in a folder.
  { method: "POST", path: "/api/codegraph/binary/install", tier: "operate" },
  { method: "POST", path: "/api/codegraph/index", tier: "operate" },
  { method: "POST", path: "/api/codegraph/init", tier: "operate" },
  { method: "POST", path: "/api/codegraph/sync", tier: "operate" },
  // codegraph-project-config-wizard: the dry scan walks the project; PUT writes <root>/codegraph.json (never starts a job).
  { method: "POST", path: "/api/codegraph/config/scan", tier: "operate" },
  { method: "PUT", path: "/api/codegraph/config", tier: "operate" },
  { method: "POST", path: "/api/kb/reindex", tier: "operate" },
  { method: "POST", path: "/api/kb/reindex/cancel", tier: "operate" },
  { method: "POST", path: "/api/kb/resolve-stale", tier: "operate" },
  { method: "POST", path: "/api/kb/source-trust", tier: "operate" },
  { method: "POST", path: "/api/known-servers", tier: "operate" },
  { method: "POST", path: "/api/known-servers/accept-move", tier: "operate" },
  { method: "POST", path: "/api/known-servers/probe", tier: "operate" },
  // improve-canvas-html-and-url-ux: the mint route sits at the raw-file-read tier so an
  // observe-tier viewer can mint a STATIC target; a PORT-target mint still needs `control`
  // (checked in the handler, `portMintRefused`). `start-static` is the raw-read gate; `policy`
  // is the exposure posture; `touch` extends only the caller's OWN token (minting principal).
  { method: "POST", path: "/api/live-server/:id/capability", tier: "observe" },
  { method: "POST", path: "/api/live-server/:id/touch", tier: "observe" },
  // D9: reserve / release a stable tier-5 base for a loopback port. See change: serve-live-previews-on-capability-origin.
  { method: "POST", path: "/api/live-server/preview-path", tier: "control" },
  { method: "DELETE", path: "/api/live-server/preview-path/:pid", tier: "control" },
  // Agent teams: revoking a recorded hook confirmation (see change: add-agent-teams-templates-hooks).
  { method: "DELETE", path: "/api/plugins/agent-teams/hook-trust", tier: "operate" },
  // Egress state is private to the preview's owner: control tier AND the minting principal (handler).
  { method: "GET", path: "/api/live-server/:id/egress", tier: "control" },
  { method: "POST", path: "/api/live-server/:id/allow-once", tier: "control" },
  { method: "POST", path: "/api/live-server/:id/egress-grant-request", tier: "control" },
  { method: "GET", path: "/api/live-server/policy", tier: "observe" },
  { method: "POST", path: "/api/live-server/start", tier: "operate" },
  { method: "POST", path: "/api/live-server/start-static", tier: "observe" },
  { method: "POST", path: "/api/local-proof", tier: "operate" },
  { method: "POST", path: "/api/mcp-client/servers/:name/convert", tier: "operate" },
  { method: "POST", path: "/api/mcp-client/servers/:name/convert-to-override", tier: "operate" },
  { method: "POST", path: "/api/model-proxy/api-keys", tier: "operate" },
  { method: "POST", path: "/api/model-proxy/api-keys/:id/revoke", tier: "operate" },
  { method: "POST", path: "/api/model-proxy/refresh", tier: "operate" },
  // harden-client-sinks (D10): mint / verify a navigation intent for the caller's own principal.
  { method: "POST", path: "/api/nav-intent", tier: "observe" },
  { method: "POST", path: "/api/nav-intent/verify", tier: "observe" },
  { method: "POST", path: "/api/node/installs/select", tier: "operate" },
  { method: "POST", path: "/api/open-in-system", tier: "operate" },
  { method: "POST", path: "/api/openspec/config", tier: "control" },
  { method: "POST", path: "/api/openspec/groups", tier: "control" },
  { method: "POST", path: "/api/openspec/init", tier: "control" },
  { method: "POST", path: "/api/openspec/tasks/toggle", tier: "control" },
  { method: "POST", path: "/api/openspec/update", tier: "control" },
  { method: "POST", path: "/api/openspec/workflow-schema", tier: "control" },
  { method: "POST", path: "/api/packages/check-updates", tier: "operate" },
  { method: "POST", path: "/api/packages/cleanup", tier: "operate" },
  { method: "POST", path: "/api/packages/install", tier: "operate" },
  { method: "POST", path: "/api/packages/move", tier: "operate" },
  { method: "POST", path: "/api/packages/remove", tier: "operate" },
  // pi-settings-full-coverage: moves a plain-text API key into auth.json (a credential write).
  { method: "POST", path: "/api/pipeline-trust/requests", tier: "operate" },
  { method: "POST", path: "/api/pipeline-trust/requests/:id/native-result", tier: "operate" },
  { method: "POST", path: "/api/pi-settings/legacy-credentials", tier: "operate" },
  { method: "POST", path: "/api/pi-settings/sync-defaults", tier: "operate" },
  { method: "POST", path: "/api/packages/reset-to-npm", tier: "operate" },
  { method: "POST", path: "/api/packages/update", tier: "operate" },
  { method: "POST", path: "/api/pair/approve", tier: "operate" },
  { method: "POST", path: "/api/pair/approve-pending", tier: "operate" },
  // device-key-mutual-check (D8): a paired device asks about ITS OWN pairing, so no tier may be refused
  // (the gate only looks at bearer/session-admitted requests; anonymous callers are unaffected).
  { method: "POST", path: "/api/pair/challenge", tier: "observe" },
  { method: "POST", path: "/api/pair/deny", tier: "operate" },
  { method: "POST", path: "/api/pair/device-key", tier: "observe" },
  { method: "POST", path: "/api/pair/device-status", tier: "observe" },
  { method: "POST", path: "/api/pair/poll", tier: "operate" },
  { method: "POST", path: "/api/pair/redeem", tier: "operate" },
  { method: "POST", path: "/api/pair/request", tier: "operate" },
  { method: "POST", path: "/api/paired-devices", tier: "operate" },
  { method: "POST", path: "/api/paired-devices/:id/restore", tier: "operate" },
  // A browser-held bearer rotates ITSELF (bearer-only auth; observe so every device can).
  // See change: harden-auth-credentials (D5).
  { method: "POST", path: "/api/paired-devices/rotate", tier: "observe" },
  { method: "POST", path: "/api/pi-core/update", tier: "operate" },
  // Runtime overlay mutations: stage / activate / roll back the dashboard
  // runtime (Electron-only). See change: electron-runtime-overlay-updates.
  { method: "POST", path: "/api/plugins/blackhole/bindings/reattach", tier: "operate" },
  // Agent teams user controls: supervision of running work is `control` (see change: add-agent-teams-ui).
  { method: "POST", path: "/api/plugins/agent-teams/teams/:id/members/:name/stop", tier: "control" },
  { method: "POST", path: "/api/plugins/agent-teams/teams/:id/shutdown", tier: "control" },
  // Agent teams (add-agent-teams-templates-hooks): start spawns sessions, plan decisions widen a tool scope,
  // hook trust grants code execution — all `operate`.
  { method: "POST", path: "/api/plugins/agent-teams/teams/start", tier: "operate" },
  { method: "POST", path: "/api/plugins/agent-teams/teams/:id/members/:name/plan-decision", tier: "operate" },
  { method: "POST", path: "/api/plugins/agent-teams/hook-trust", tier: "operate" },
  // Agent teams (add-agent-teams-openspec): relaunch of a failed/lost group launch spawns a session — `operate`, team owner rule.
  { method: "POST", path: "/api/plugins/agent-teams/openspec-relaunch", tier: "operate" },
  // edit-office-in-pane-with-craft-web: prepare downloads a build (control, like spawning); csp-report only bumps a counter.
  { method: "POST", path: "/api/plugins/craft-web/csp-report", tier: "control" },
  // extend-craft-web-to-all-apps: open-outcome / validator-reject counters (log only, like csp-report).
  { method: "POST", path: "/api/plugins/craft-web/telemetry", tier: "control" },
  { method: "POST", path: "/api/plugins/craft-web/prepare/:app", tier: "control" },
  { method: "POST", path: "/api/plugins/team/agents/:key/conversations", tier: "operate" },
  { method: "POST", path: "/api/plugins/team/agents/:key/conversations/:c/restart", tier: "operate" },
  { method: "POST", path: "/api/plugins/team/agents/:key/conversations/:c/session", tier: "operate" },
  { method: "POST", path: "/api/plugins/team/personas", tier: "operate" },
  { method: "POST", path: "/api/plugins/team/personas/:key/fork", tier: "operate" },
  { method: "POST", path: "/api/plugins/team/projects", tier: "operate" },
  { method: "POST", path: "/api/plugins/team/projects/match", tier: "operate" },
  { method: "POST", path: "/api/plugins/team/skills", tier: "operate" },
  { method: "POST", path: "/api/plugins/team/skills/:name/impact", tier: "operate" },
  { method: "POST", path: "/api/runtime/activate", tier: "operate" },
  { method: "POST", path: "/api/runtime/rollback", tier: "operate" },
  { method: "POST", path: "/api/runtime/source", tier: "operate" },
  { method: "POST", path: "/api/runtime/update", tier: "operate" },
  { method: "POST", path: "/api/pi/runtime", tier: "operate" },
  // pi-runtime-install-registry: add/remove a user pi install (a path later executed as pi).
  { method: "POST", path: "/api/pi/installs", tier: "operate" },
  { method: "DELETE", path: "/api/pi/installs/:id", tier: "operate" },
  { method: "POST", path: "/api/addons/:featureId/toggle", tier: "operate" },
  { method: "POST", path: "/api/plugins/:id/toggle", tier: "operate" },
  // Pins a client bundle hash or grants pi-package server trust: operate AND isLocallyTrusted (a remote operate bearer is refused).
  { method: "POST", path: "/api/plugins/:id/trust", tier: "operate" },
  { method: "POST", path: "/api/plugins/automation/create", tier: "control" },
  { method: "POST", path: "/api/plugins/automation/run", tier: "control" },
  { method: "POST", path: "/api/plugins/automation/stop", tier: "control" },
  { method: "POST", path: "/api/plugins/automation/update", tier: "control" },
  { method: "POST", path: "/api/plugins/gmail/accounts", tier: "operate" },
  { method: "POST", path: "/api/plugins/obs-studio/:service/record", tier: "operate" },
  { method: "POST", path: "/api/plugins/obs-studio/:service/scene", tier: "operate" },
  { method: "POST", path: "/api/plugins/obs-studio/:service/virtualcam", tier: "operate" },
  { method: "POST", path: "/api/plugins/gmail/accounts/:sub/filters", tier: "operate" },
  { method: "POST", path: "/api/plugins/gmail/accounts/:sub/level", tier: "operate" },
  { method: "POST", path: "/api/plugins/gmail/accounts/:sub/reauth", tier: "operate" },
  { method: "POST", path: "/api/plugins/gmail/setup/run", tier: "operate" },
  { method: "POST", path: "/api/plugins/gmail/setup/run/:id/continue", tier: "operate" },
  { method: "POST", path: "/api/plugins/gmail/setup/run/:id/takeover", tier: "operate" },
  { method: "POST", path: "/api/plugins/google/accounts", tier: "operate" },
  { method: "POST", path: "/api/plugins/google/accounts/:sub/products", tier: "operate" },
  { method: "POST", path: "/api/plugins/google/accounts/:sub/reauth", tier: "operate" },
  { method: "POST", path: "/api/plugins/google/picker-token", tier: "operate" },
  { method: "POST", path: "/api/plugins/google/setup/run", tier: "operate" },
  { method: "POST", path: "/api/plugins/google/setup/run/:id/continue", tier: "operate" },
  { method: "POST", path: "/api/plugins/google/setup/run/:id/takeover", tier: "operate" },
  { method: "POST", path: "/api/provider-auth/flow/:flowId/input", tier: "operate" },
  { method: "POST", path: "/api/provider-auth/radius/mcp", tier: "operate" },
  { method: "POST", path: "/api/provider-auth/start", tier: "operate" },
  { method: "POST", path: "/api/provider-auth/test", tier: "operate" },
  { method: "POST", path: "/api/providers/:name/refresh", tier: "operate" },
  { method: "POST", path: "/api/providers/test", tier: "operate" },
  { method: "POST", path: "/api/push/register", tier: "operate" },
  { method: "POST", path: "/api/push/test", tier: "operate" },
  { method: "POST", path: "/api/resources/reload", tier: "operate" },
  { method: "POST", path: "/api/resources/toggle", tier: "operate" },
  { method: "POST", path: "/api/resources/trust", tier: "operate" },
  { method: "POST", path: "/api/restart", tier: "operate" },
  { method: "POST", path: "/api/reveal-in-file-manager", tier: "operate" },
  { method: "POST", path: "/api/session/:id/abort", tier: "control" },
  { method: "POST", path: "/api/session/:id/archive", tier: "control" },
  { method: "POST", path: "/api/session/:id/attach-proposal", tier: "control" },
  { method: "POST", path: "/api/session/:id/detach-proposal", tier: "control" },
  { method: "POST", path: "/api/session/:id/extension-ui-response", tier: "control" },
  { method: "POST", path: "/api/session/:id/lifecycle", tier: "control" },
  { method: "POST", path: "/api/session/:id/model", tier: "control" },
  { method: "POST", path: "/api/session/:id/prompt", tier: "control" },
  { method: "POST", path: "/api/session/:id/rename", tier: "control" },
  { method: "POST", path: "/api/session/:id/resume", tier: "control" },
  { method: "POST", path: "/api/session/:id/shutdown", tier: "control" },
  { method: "POST", path: "/api/session/:id/thinking-level", tier: "control" },
  { method: "POST", path: "/api/session/:id/unarchive", tier: "control" },
  { method: "POST", path: "/api/services", tier: "operate" },
  { method: "POST", path: "/api/services/prune", tier: "operate" },
  { method: "POST", path: "/api/services/:id/ensure", tier: "operate" },
  { method: "POST", path: "/api/services/:id/heartbeat", tier: "operate" },
  { method: "POST", path: "/api/services/:id/pin", tier: "operate" },
  { method: "POST", path: "/api/services/:id/prefetch", tier: "operate" },
  { method: "POST", path: "/api/services/:id/reset-data", tier: "operate" },
  { method: "POST", path: "/api/services/:id/release", tier: "operate" },
  { method: "POST", path: "/api/services/:id/retry", tier: "operate" },
  { method: "POST", path: "/api/services/:id/start", tier: "operate" },
  { method: "POST", path: "/api/services/:id/stop", tier: "operate" },
  { method: "POST", path: "/api/services/:id/unpin", tier: "operate" },
  { method: "POST", path: "/api/session/spawn", tier: "control" },
  { method: "POST", path: "/api/shutdown", tier: "operate" },
  // add-self-improvement-memory: SIM reads are observe; every write (events, link, dismiss, observe, config) is operate.
  { method: "POST", path: "/api/sim/events", tier: "operate" },
  { method: "POST", path: "/api/sim/observe", tier: "operate" },
  { method: "POST", path: "/api/sim/unlinked/:id/link", tier: "operate" },
  { method: "POST", path: "/api/system-one/calibration", tier: "operate" },
  { method: "POST", path: "/api/system-one/eval", tier: "operate" },
  { method: "POST", path: "/api/system-one/keys/:keyRef", tier: "operate" },
  { method: "POST", path: "/api/system-one/managed/:id/:action", tier: "operate" },
  // add-tailscale-cert-tls: operator "issue now" for the TLS certificate manager;
  // authorized exactly like `PUT /api/config`.
  { method: "POST", path: "/api/tls/issue", tier: "operate" },
  { method: "POST", path: "/api/tools/diagnostics", tier: "operate" },
  { method: "POST", path: "/api/tools/rescan", tier: "operate" },
  { method: "POST", path: "/api/tunnel-connect", tier: "operate" },
  { method: "POST", path: "/api/tunnel-disconnect", tier: "operate" },
  { method: "POST", path: "/api/tunnel-reserved-name", tier: "operate" },
  { method: "POST", path: "/api/tunnel/block-events", tier: "operate" },
  { method: "POST", path: "/api/tunnel/enroll", tier: "operate" },
  { method: "POST", path: "/api/users", tier: "operate" },
  { method: "POST", path: "/api/users/:id/invites", tier: "operate" },
  { method: "POST", path: "/api/users/:id/revoke", tier: "operate" },
  { method: "POST", path: "/api/vault/accounts", tier: "operate" },
  { method: "POST", path: "/api/vault/bindings", tier: "operate" },
  { method: "POST", path: "/api/vault/confirmations", tier: "operate" },
  { method: "POST", path: "/api/vault/grants", tier: "operate" },
  { method: "POST", path: "/api/vault/import/confirm", tier: "operate" },
  { method: "POST", path: "/api/vault/import/propose", tier: "operate" },
  // Live pi-trust query: a device that may run a bridge may ask (same tier as the ticket mint).
  // See change: mirror-dashboard-trust-live-remote.
  { method: "POST", path: "/api/pi-trust/query", tier: "operate" },
  { method: "POST", path: "/api/ws-ticket", tier: "operate" },
  { method: "PUT", path: "/api/access/pi-trust/choice", tier: "operate" },
  { method: "PUT", path: "/api/config", tier: "operate" },
  { method: "PUT", path: "/api/kb/config", tier: "operate" },
  // add-self-improvement-memory: SIM reads are observe; every write (events, link, dismiss, observe, config) is operate.
  { method: "PUT", path: "/api/sim/config", tier: "operate" },
  { method: "PUT", path: "/api/mcp-client/servers/:name", tier: "operate" },
  { method: "PUT", path: "/api/mcp-client/servers/:name/enabled", tier: "operate" },
  { method: "PUT", path: "/api/mcp-client/servers/:name/project-override", tier: "operate" },
  { method: "PUT", path: "/api/openspec/dependencies", tier: "control" },
  { method: "PUT", path: "/api/openspec/groups/assignments", tier: "control" },
  { method: "PUT", path: "/api/openspec/groups/change-order", tier: "control" },
  { method: "PUT", path: "/api/pi-retry", tier: "control" },
  { method: "PUT", path: "/api/pi-settings", tier: "operate" },
  { method: "PUT", path: "/api/pi-settings/raw", tier: "operate" },
  { method: "PUT", path: "/api/plugins/blackhole/config", tier: "operate" },
  { method: "PUT", path: "/api/plugins/gmail/client", tier: "operate" },
  { method: "PUT", path: "/api/plugins/gmail/setup", tier: "operate" },
  { method: "PUT", path: "/api/plugins/google/clients", tier: "operate" },
  { method: "PUT", path: "/api/plugins/google/disclosure", tier: "operate" },
  { method: "PUT", path: "/api/plugins/hermes-memory/config", tier: "operate" },
  { method: "PUT", path: "/api/plugins/context-mode-settings/config", tier: "operate" },
  { method: "PUT", path: "/api/plugins/team/personas/:key", tier: "operate" },
  { method: "PUT", path: "/api/provider-auth/api-key", tier: "operate" },
  { method: "PUT", path: "/api/providers", tier: "operate" },
  { method: "PUT", path: "/api/provider-overrides/:provider", tier: "operate" },
  { method: "PUT", path: "/api/system-one/config", tier: "operate" },
  { method: "PUT", path: "/api/services/:id/secrets/:name", tier: "operate" },
  { method: "PUT", path: "/api/tools/:name", tier: "operate" },
  // add-acme-dns01-certs: upsert one acme certificate source; its vault-backed solver credentials.
  { method: "PUT", path: "/api/tls/acme/:sourceId", tier: "operate" },
  { method: "PUT", path: "/api/tls/acme/:sourceId/credentials", tier: "operate" },
  { method: "PUT", path: "/api/vault/accounts/:id/value", tier: "operate" },
  { method: "PUT", path: "/api/vault/bindings/:name/default", tier: "operate" },
  { method: "PUT", path: "/api/vault/plugin-approvals/:pluginId/:bindingName", tier: "operate" },
];

const TIER_BY_ROUTE = new Map<string, Tier>(
  ROUTE_TIERS.map((e) => [`${e.method} ${e.path}`, e.tier]),
);

/**
 * Tiers declared by plugin manifests (`routeTiers`), keyed by plugin id. Filled
 * by the plugin loader before a plugin's routes mount; never read for core
 * routes (the static table wins) and never widened beyond the plugin's own
 * `/api/plugins/<id>/` prefix. See change: externalize-flows-and-subagents (C1).
 */
const PLUGIN_TIERS = new Map<string, Map<string, Tier>>();

const PLUGIN_TIER_METHODS: ReadonlySet<string> = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const TIER_VALUES: ReadonlySet<string> = new Set(["observe", "control", "operate"]);

/** The route prefix a plugin may declare tiers (and MCP denylist entries) under. */
export function pluginRoutePrefix(pluginId: string): string {
  return `/api/plugins/${pluginId}/`;
}

/**
 * Whether `p` lies under `/api/plugins/<pluginId>/` (no traversal or empty
 * segments; the bare prefix itself only with `allowBare`, for denylist prefixes). Shared by the manifest validator, the registry and the MCP denylist.
 */
export function isUnderPluginPrefix(pluginId: string, p: unknown, opts: { allowBare?: boolean } = {}): p is string {
  if (typeof p !== "string" || !pluginId) return false;
  const prefix = pluginRoutePrefix(pluginId);
  if (!p.startsWith(prefix)) return false;
  if (p.length === prefix.length) return opts.allowBare === true;
  // Raw-string check: refuse forms a consumer could decode or split differently (`%2e%2e`, query, fragment, `\`).
  if (/[%?#\\]/.test(p)) return false;
  return !p.slice(prefix.length).split("/").some((seg, i, all) => seg === ".." || seg === "." || (seg === "" && i !== all.length - 1));
}

/**
 * Register one plugin's declared tiers (replacing any earlier rows of the same
 * plugin). Fail closed: a row outside the plugin's own prefix, with an unknown
 * method or an unknown tier is rejected and contributes nothing.
 */
export function registerPluginRouteTiers(
  pluginId: string,
  rows: readonly RouteTierEntry[],
): { accepted: number; rejected: RouteTierEntry[] } {
  const map = new Map<string, Tier>();
  const rejected: RouteTierEntry[] = [];
  for (const row of rows) {
    const method = typeof row?.method === "string" ? row.method.toUpperCase() : "";
    if (!isUnderPluginPrefix(pluginId, row?.path) || !PLUGIN_TIER_METHODS.has(method) || !TIER_VALUES.has(row.tier)) {
      rejected.push(row);
      continue;
    }
    map.set(`${method} ${row.path}`, row.tier);
  }
  if (map.size > 0) PLUGIN_TIERS.set(pluginId, map);
  else PLUGIN_TIERS.delete(pluginId);
  return { accepted: map.size, rejected };
}

/** Drop a plugin's declared tiers (disabled, refused or failed activation). */
export function unregisterPluginRouteTiers(pluginId: string): void {
  PLUGIN_TIERS.delete(pluginId);
}

/** Drop every plugin-declared tier (tests). */
export function clearPluginRouteTiers(): void {
  PLUGIN_TIERS.clear();
}

function pluginTier(key: string): Tier | undefined {
  for (const map of PLUGIN_TIERS.values()) {
    const t = map.get(key);
    if (t !== undefined) return t;
  }
  return undefined;
}

/**
 * Required tier for a REST route pattern. Core row, else a loaded plugin's
 * declared row, else `operate` (fail closed).
 */
export function routeTier(method: string, path: string): Tier {
  const key = `${method.toUpperCase()} ${path}`;
  return TIER_BY_ROUTE.get(key) ?? pluginTier(key) ?? "operate";
}

/** Whether the map (core or a loaded plugin's declared rows) has an explicit entry for a route. */
export function hasRouteTier(method: string, path: string): boolean {
  const key = `${method.toUpperCase()} ${path}`;
  return TIER_BY_ROUTE.has(key) || pluginTier(key) !== undefined;
}
