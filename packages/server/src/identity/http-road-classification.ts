/**
 * HTTP road classification (openspec add-multi-user-identity-plane, D10/D14/D24;
 * tasks 18.14 + 18.28). Maps a Fastify route PATTERN (never a concrete URL) to
 * exactly one road:
 *
 *  - `identity`        pre-auth + identity infrastructure — never gated here.
 *  - `session`         carries a session id param — exact owner equality,
 *                      applied centrally by `identity-road-gate.ts`.
 *  - `session-handler` session list / query-param / archive roads whose
 *                      handler applies the owner gate itself (per-item filter
 *                      or live-OR-archived owner lookup).
 *  - `non-session`     `{ action, resource }` for the OPTIONAL host policy (D9).
 *
 * `undefined` = unclassified ⇒ denied fail-closed when a policy is registered.
 * Totality over `ROUTE_TIERS` is asserted by `http-road-classification.test.ts`.
 *
 * Actions: `<family>.read` (GET/HEAD) / `<family>.write` (anything else) for
 * core families; plugin-owned routes are namespaced `plugin:<id>:<read|write>`
 * (D24). Resources are bounded and secret-free: `{ kind, route, pluginId? }`.
 */
import type { HostAction, HostResource } from "@blackbelt-technology/pi-dashboard-shared/identity.js";

export type HttpRoad =
  | { road: "identity" }
  | { road: "session"; param: string }
  | { road: "session-handler" }
  | { road: "non-session"; action: HostAction; resource: HostResource };

type Family =
  | "workspace"
  | "openspec"
  | "branch"
  | "files"
  | "config"
  | "providers"
  | "plugins"
  | "packages"
  | "access"
  | "questions"
  | "gateway"
  | "system";

/** First `/api/<segment>` → core family. */
const FAMILY_BY_SEGMENT: Readonly<Record<string, Family>> = {
  // workspace: folders, directory pickers, pinned dirs
  browse: "workspace",
  // folder project identity (`GET /api/folder/project`); change: add-project-scoped-apps
  folder: "workspace",
  // folder home marker + its file route (`/api/folder-home`, `/api/home/:dirId/*`); change: add-welcome-tutorial
  "folder-home": "workspace",
  home: "workspace",
  "pinned-dirs": "workspace",
  // openspec
  openspec: "openspec",
  "openspec-archive": "openspec",
  // branch / git
  git: "branch",
  // files
  file: "files",
  grep: "files",
  diagram: "files",
  // on-demand AI mermaid repair (change: add-mermaid-ai-repair)
  mermaid: "files",
  "reveal-in-file-manager": "files",
  "open-in-system": "files",
  "pi-resource-file": "files",
  // config / settings / preferences
  config: "config",
  preferences: "config",
  "favorite-models": "config",
  "custom-event-groups": "config",
  "canvas-types": "config",
  "auto-name-outcomes": "config",
  "pi-retry": "config",
  "pi-settings": "config",
  // providers / models
  providers: "providers",
  "provider-auth": "providers",
  // See change: add-provider-advanced-settings.
  "provider-overrides": "providers",
  // See change: package-registered-provider-loading.
  "package-providers": "providers",
  models: "providers",
  "model-proxy": "providers",
  // packages / runtimes / tools
  packages: "packages",
  // Add-ons hub catalog + feature toggle. See change: addons-hub-feature-catalog.
  addons: "packages",
  resources: "packages",
  "pi-resources": "packages",
  "pi-core": "packages",
  pi: "packages",
  node: "packages",
  tools: "packages",
  services: "packages",
  runtime: "packages",
  electron: "packages",
  // access / trust / pairing records
  access: "access",
  auth: "access",
  "paired-devices": "access",
  // openspec-pipeline trust requests + the native approval routes (change: dashboard-grant-pipeline-trust)
  "pipeline-trust": "access",
  // user directory + passkey invites (change: add-passkey-user-auth)
  users: "access",
  "host-gate": "access",
  // credential vault: accounts, grants, import (change: add-credential-vault)
  vault: "access",
  // credential plumbing (change: harden-trust-and-credential-boundaries)
  "device-session": "access",
  "local-proof": "access",
  // open ask_user questions; per-item visibility check in the handler (change: add-pending-question-stack)
  questions: "questions",
  // gateway: tunnel, pairing handshake, discovery, push
  tunnel: "gateway",
  "tunnel-connect": "gateway",
  "tunnel-disconnect": "gateway",
  "tunnel-status": "gateway",
  "tunnel-status-detail": "gateway",
  "tunnel-readiness": "gateway",
  "tunnel-reserved-name": "gateway",
  // built-in HTTPS listener: operator "issue now" (change: add-tailscale-cert-tls)
  tls: "gateway",
  pair: "gateway",
  "known-servers": "gateway",
  "discover-servers": "gateway",
  "network-interfaces": "gateway",
  push: "gateway",
  // system
  acp: "workspace",
  restart: "system",
  shutdown: "system",
  doctor: "system",
  "spawn-failures": "system",
  "live-server": "system",
  // Trusted Types / CSP violation counters + signed navigation intents
  // (change: harden-client-sinks).
  "csp-violations": "system",
  // Operator reset of the persisted baseline CSP report counters (change: harden-cors-and-csp-reporting).
  "csp-reports": "system",
  "nav-intent": "system",
  // Framing probe for web-link previews: one outbound HEAD per operator click (change: rich-chat-links).
  web: "system",
};

// `/api/pi-trust/query` is the bridge's own credentialed call, classified like the ticket mint
// (change: mirror-dashboard-trust-live-remote).
const IDENTITY_ROUTES: ReadonlySet<string> = new Set(["/api/health", "/api/ws-ticket", "/api/pi-trust/query"]);

const verbOf = (method: string): "read" | "write" =>
  method.toUpperCase() === "GET" || method.toUpperCase() === "HEAD" ? "read" : "write";

const core = (family: Family, method: string, route: string): HttpRoad => ({
  road: "non-session",
  action: `${family}.${verbOf(method)}`,
  resource: { kind: family === "plugins" ? "plugin" : family, route },
});

const plugin = (pluginId: string, method: string, route: string): HttpRoad => ({
  road: "non-session",
  action: `plugin:${pluginId}:${verbOf(method)}`,
  resource: { kind: "plugin", pluginId, route },
});

/**
 * Classify an `/api/*` route pattern, plus the proxied `/editor/` + `/live/` roads.
 * Any other route returns `undefined`.
 * `ownerOf` = the plugin that registered the route (`route-owner-registry.ts`),
 * so plugin routes outside `/api/plugins/<id>/` are namespaced without core
 * naming any plugin.
 */
export function classifyHttpRoad(
  method: string,
  route: string,
  ownerOf?: (route: string) => string | undefined,
): HttpRoad | undefined {
  // Proxied roads. `/editor/` is code-server: any access is a write capability.
  if (route.startsWith("/editor/")) {
    return { road: "non-session", action: "editor.write", resource: { kind: "editor", route } };
  }
  if (route.startsWith("/live/") || route.startsWith("/preview/")) {
    return { road: "non-session", action: `live.${verbOf(method)}`, resource: { kind: "live", route } };
  }
  if (!route.startsWith("/api/")) return undefined;
  if (IDENTITY_ROUTES.has(route) || route.startsWith("/api/identity/")) return { road: "identity" };

  const segs = route.slice("/api/".length).split("/");
  const [seg, second] = segs;

  // ── session roads ────────────────────────────────────────────────────────
  if (seg === "session") {
    if (second === ":id") return { road: "session", param: "id" };
    if (second === "spawn") return core("workspace", method, route);
    return undefined;
  }
  if (seg === "sessions") {
    if (second === ":sessionId") return { road: "session", param: "sessionId" };
    return { road: "session-handler" }; // list, archived list, archived/:id
  }
  if (seg === "events" || seg === "session-change") {
    // The agent event stream filters every event by owner itself (change: add-agent-event-stream).
    if (seg === "events" && second === "stream") return { road: "session-handler" };
    return second === ":sessionId" ? { road: "session", param: "sessionId" } : undefined;
  }
  if (seg === "session-diff" || seg === "session-file") return { road: "session-handler" };

  // ── plugins ──────────────────────────────────────────────────────────────
  if (seg === "plugins") {
    if (second === undefined) return core("plugins", method, route);
    if (second === ":id") return core("plugins", method, route);
    // The runtime-client listing is core plugin management, not a plugin named "runtime-clients".
    if (second === "runtime-clients") return core("plugins", method, route);
    return plugin(second, method, route);
  }
  if (seg === "config" && second === "plugins") return core("plugins", method, route);
  const owner = ownerOf?.(route);
  if (owner) return plugin(owner, method, route);

  // ── core families ────────────────────────────────────────────────────────
  const family = FAMILY_BY_SEGMENT[seg];
  return family ? core(family, method, route) : undefined;
}
