/**
 * Network access guard for Fastify routes.
 * Supports loopback, trusted networks (CIDR/wildcard/exact), and authenticated users.
 */

import fs from "node:fs";
import { isIPv4, isIPv6 } from "node:net";
import os from "node:os";
import path from "node:path";
import type { ClientLocalityBasis } from "@blackbelt-technology/pi-dashboard-shared/client-locality.js";
import { GENERIC_NETWORK_DENIED_HINT, NETWORK_NOT_ALLOWED } from "@blackbelt-technology/pi-dashboard-shared/network-denial-signal.js";
import { routeTier } from "@blackbelt-technology/pi-dashboard-shared/route-tiers.js";
import type { FastifyReply, FastifyRequest } from "fastify";
import { redactCapability } from "../live-server/capability-redact.js";
import { blockEvents } from "../tunnel/tunnel-block-events.js";
import { isBypassed } from "./bypass-urls.js";
import { capabilityScopeOf, capabilityStampOf } from "./capability-stamp.js";
import { hasLocalCredential } from "./local-credential.js";
import { hasLocalProof, type LocalTrustContext } from "./local-proof.js";
import { isLoopback, isLoopbackRange } from "./loopback.js";
import { type NetworkOnlySource, noteNetworkOnlyAdmission } from "./network-trust-telemetry.js";

/**
 * Request headers a reverse proxy / tunnel injects. Their presence on a
 * loopback-sourced request proves the connection traversed a proxy hop (e.g. a
 * zrok public frontend) rather than originating on this host. (D10, narrowed:
 * close the tunnel-as-127.0.0.1 bypass without forcing same-desktop browser
 * auth.) This is a heuristic — a marker-less reverse tunnel (`ssh -R`) injects
 * none of these; affirmative genuine-local trust for process callers is granted
 * separately by the local-token allowlist (see `local-token.ts`).
 */
const PROXY_FORWARDING_HEADERS = [
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-real-ip",
  "forwarded",
] as const;

/**
 * The same list EXTENDED with `via`, `x-forwarded-server`, `x-forwarded-port`
 * — used ONLY for plugin-registered WS scopes (change: add-browser-relay D1).
 * Core callers keep the 5-header list above: widening the shared constant
 * would change core admission; plugin scopes get the stricter set.
 */
export const PLUGIN_PROXY_FORWARDING_HEADERS = [
  ...PROXY_FORWARDING_HEADERS,
  "via",
  "x-forwarded-server",
  "x-forwarded-port",
] as const;

type HeaderBag = Record<string, unknown> | undefined;

/**
 * NAMES of the proxy-forwarding headers present (extended list, a superset of
 * the core list). Never reads values — for diagnostics lines only.
 * See change: harden-ios-safari-memory-and-ws-diagnostics (design D4).
 */
export function forwardingHeaderNamesPresent(headers: HeaderBag): string[] {
  if (!headers) return [];
  return PLUGIN_PROXY_FORWARDING_HEADERS.filter((h) => headers[h] != null);
}

/**
 * True if the request carries any proxy/tunnel forwarding header. Pass
 * `{ extended: true }` for the plugin-scope 8-header list (see
 * {@link PLUGIN_PROXY_FORWARDING_HEADERS}); the default is the core list.
 */
export function hasProxyForwardingHeaders(
  headers: HeaderBag,
  opts?: { extended?: boolean },
): boolean {
  if (!headers) return false;
  const list = opts?.extended ? PLUGIN_PROXY_FORWARDING_HEADERS : PROXY_FORWARDING_HEADERS;
  for (const h of list) {
    if (headers[h] != null) return true;
  }
  return false;
}

/**
 * True only for a request that is BOTH from a loopback address AND free of any
 * proxy-forwarding header — i.e. genuinely originated on this host, not relayed
 * through a tunnel that merely presents as `127.0.0.1`.
 */
export function isGenuinelyLocal(ip: string, headers: HeaderBag): boolean {
  return isLoopback(ip) && !hasProxyForwardingHeaders(headers);
}

/**
 * The ONE admission predicate for "this request originates on this host".
 * Default (no ctx, or `requireLocalProof` off): exactly {@link isGenuinelyLocal}.
 * Strict: additionally requires local proof (cookie or local token), so a
 * marker-less relay presenting as bare loopback is not admitted.
 * See change: harden-trust-and-credential-boundaries (D2).
 */
export function isLocallyTrusted(
  input: { ip: string; headers: HeaderBag },
  ctx?: LocalTrustContext,
): boolean {
  if (!isGenuinelyLocal(input.ip, input.headers)) return false;
  if (!ctx || !ctx.strict()) return true;
  return hasLocalProof(input.headers, ctx);
}

/**
 * Is this a genuinely-local caller that the strict default refuses ONLY for want
 * of proof — i.e. the remedy is `pi-dashboard open`? Built from the one shared
 * predicate: the call without ctx means "genuinely local", the call with ctx
 * means "trusted now". A signed-in or paired caller is not asked for proof.
 * See change: close-container-loopback-impersonation (D3).
 */
export function needsLocalProof(
  request: { ip: string; headers: unknown; isAuthenticated?: boolean },
  ctx: LocalTrustContext | undefined,
): boolean {
  const input = { ip: request.ip, headers: request.headers as HeaderBag };
  return isLocallyTrusted(input) && !isLocallyTrusted(input, ctx) && request.isAuthenticated !== true;
}

/**
 * May this request see the access-prompting posture (host-gate mode, whether
 * prompting is on, why a denial was not asked about)? Authenticated OR
 * genuinely local — stricter than the network guard, because a trusted-CIDR or
 * local-token caller with no credential must not learn it. One predicate for
 * `/api/health`'s `accessGrants` block and every denial body's `promptOutcome`.
 * See change: surface-denial-remedy-in-previews (design D5).
 */
export function canDiscloseAccessPosture(request: { ip: string; headers: unknown }): boolean {
  return (
    (request as { isAuthenticated?: boolean }).isAuthenticated === true ||
    isGenuinelyLocal(request.ip, request.headers as Record<string, unknown>)
  );
}

/**
 * Is the request `Host` header a loopback host name — `localhost`,
 * `127.0.0.1`, `[::1]` (or bare `::1`), any port? Fail-closed on anything
 * unparseable (no port stripping unless the suffix is all digits, so
 * `127.0.0.1.evil` stays whole and is refused).
 */
function isLoopbackHostHeader(host: string | undefined): boolean {
  if (!host) return false;
  let name = host.trim().toLowerCase();
  if (name.startsWith("[")) {
    const end = name.indexOf("]");
    if (end < 0) return false;
    return name.slice(1, end) === "::1";
  }
  const colon = name.lastIndexOf(":");
  if (colon >= 0 && /^\d+$/.test(name.slice(colon + 1))) name = name.slice(0, colon);
  return name === "localhost" || name === "127.0.0.1" || name === "::1";
}

/**
 * Deterministic genuinely-local predicate for plugin-registered WS scopes
 * (change: add-browser-relay D1): loopback peer AND loopback `Host` AND none
 * of the 8 plugin-scope forwarding headers. Stricter than
 * {@link isGenuinelyLocal} on purpose — tunnel reachability for a plugin
 * endpoint must not depend on whether the tunnel happens to inject markers,
 * so the non-loopback `Host` itself is a refusal regardless of peer IP.
 */
export function isPluginScopePeerLocal(
  ip: string,
  hostHeader: string | undefined,
  headers: HeaderBag,
  ctx?: LocalTrustContext,
  /**
   * `peerCredential: "plugin"` scope: the plugin authenticates the peer itself (a ticket in the URL), so
   * ONLY the strict local-proof requirement is skipped here; loopback peer, loopback Host and
   * no-forwarding-header still hold. See change: close-container-loopback-impersonation (D10).
   */
  opts: { pluginAuthenticatesPeer?: boolean } = {},
): boolean {
  return (
    isLoopback(ip) &&
    isLoopbackHostHeader(hostHeader) &&
    !hasProxyForwardingHeaders(headers, { extended: true }) &&
    // Strict: a marker-less relay is indistinguishable here; require proof (unless the plugin
    // authenticates the peer with its own credential).
    (opts.pluginAuthenticatesPeer === true || !ctx || !ctx.strict() || hasLocalProof(headers, ctx))
  );
}

/**
 * Returns true if the source IP matches any trusted host entry.
 * Supports exact match, wildcard (e.g. "10.0.0.*"), and CIDR notation (e.g. "192.168.1.0/24").
 */
export function isBypassedHost(sourceIp: string, bypassHosts: string[]): boolean {
  // Strip IPv4-mapped IPv6 prefix (e.g. ::ffff:192.168.1.1 → 192.168.1.1)
  const ip = sourceIp.startsWith("::ffff:") ? sourceIp.slice(7) : sourceIp;
  for (const entry of bypassHosts) {
    if (entry.includes("/")) {
      if (matchCidr(ip, entry)) return true;
    } else if (entry.includes("*")) {
      // Escape ALL regex metacharacters (including backslash — a config-supplied
      // entry is data, not a pattern), then map `*` to a digit run. Escaping
      // only `.` let `\` and the other metacharacters through (CodeQL
      // "incomplete string escaping").
      const escaped = entry.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(`^${escaped.replace(/\*/g, "\\d+")}$`);
      if (pattern.test(ip)) return true;
    } else {
      if (ip === entry) return true;
    }
  }
  return false;
}

/**
 * A loopback-RANGE socket peer carrying a core proxy-forwarding header: a
 * tunnel agent (zrok, ngrok, `tailscale serve`) or same-host reverse proxy
 * relaying someone else's request. Never trusted by a network entry.
 * See change: fix-trusted-network-tunnel-bypass (D1, D4).
 */
export function isRelayedLoopback(ip: string, headers: HeaderBag): boolean {
  return isLoopbackRange(ip) && hasProxyForwardingHeaders(headers);
}

/**
 * The ONE peer-IP trust predicate. Every trusted-network / bypass-host decision
 * on a socket peer goes through here, never through {@link isBypassedHost}
 * directly (enforced by `trusted-source-single-predicate.test.ts`). A relayed
 * loopback peer is refused even when the list covers loopback / `0.0.0.0/0`:
 * genuine local traffic is admitted by `isGenuinelyLocal` instead.
 * See change: fix-trusted-network-tunnel-bypass (D1).
 */
export function isTrustedSource(
  ip: string,
  headers: HeaderBag,
  trusted: string[],
  ctx?: LocalTrustContext,
): boolean {
  if (trusted.length === 0) return false;
  if (isRelayedLoopback(ip, headers)) return false;
  // Strict: a loopback-range peer without proof cannot be re-admitted by a
  // `127.0.0.1` trusted entry (a marker-less relay looks identical).
  if (ctx?.strict() && isLoopbackRange(ip) && !hasLocalProof(headers, ctx)) return false;
  return isBypassedHost(ip, trusted);
}

const LOOPBACK_PROBES = ["127.0.0.1", "::1", "::ffff:127.0.0.1"] as const;

/**
 * Entries of a trusted list that cover loopback - inert for tunnel traffic,
 * redundant for local traffic. An entry counts when the matcher admits a
 * loopback probe, OR its base (`/n` stripped, `*` -> `0`, a short dotted form
 * padded to four octets) is in the loopback range (catches `127.0.0.5`,
 * `127.0.0.4/30`, `::1/128`, and `127.*` - whose single `*` spans one
 * octet, so the matcher itself never admits a real loopback address).
 * See change: fix-trusted-network-tunnel-bypass (D3).
 */
export function loopbackCoveringEntries(list: readonly string[]): string[] {
  return list.filter((entry) => {
    if (LOOPBACK_PROBES.some((probe) => isBypassedHost(probe, [entry]))) return true;
    let base = entry.split("/")[0].replace(/\*/g, "0");
    if (!base.includes(":")) {
      const octets = base.split(".");
      while (octets.length < 4) octets.push("0");
      base = octets.join(".");
    }
    return isLoopbackRange(base);
  });
}

/**
 * Build a trusted-list observer that warns ONCE per distinct set of
 * loopback-covering entries. Memoized on the array REFERENCE: the config
 * snapshot hands back the same array until a reparse, so a hot-path call on an
 * unchanged list is one reference compare. The dedup key is the sorted
 * covering-entry signature (not the config stamp, which changes on every
 * unrelated write). A factory so the matcher is injectable in tests.
 * See change: fix-trusted-network-tunnel-bypass (D3).
 */
export function createTrustedListNoter(covering: (list: readonly string[]) => string[] = loopbackCoveringEntries) {
  let lastRef: readonly string[] | null = null;
  let lastSignature = "";
  return function noteTrustedList(list: readonly string[]): void {
    if (list === lastRef) return;
    lastRef = list;
    const entries = [...covering(list)].sort();
    const signature = entries.join("\n");
    if (signature !== "" && signature !== lastSignature) {
      console.warn(
        `[trusted-networks] ${entries.map((e) => `"${e}"`).join(", ")} ${entries.length === 1 ? "covers" : "cover"} loopback — ignored for tunnel-relayed requests; local requests are already trusted`,
      );
    }
    lastSignature = signature;
  };
}

/** Process-wide noter, fed by the guard's trusted read and once at boot. */
export const noteTrustedList = createTrustedListNoter();

export function matchCidr(ip: string, cidr: string): boolean {
  const [base, bitsStr] = cidr.split("/");
  const bits = parseInt(bitsStr, 10);
  if (isNaN(bits) || bits < 0 || bits > 32) return false;
  const ipNum = ipToNum(ip);
  const baseNum = ipToNum(base);
  if (ipNum === null || baseNum === null) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipNum & mask) === (baseNum & mask);
}

export function ipToNum(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    const n = parseInt(p, 10);
    if (isNaN(n) || n < 0 || n > 255) return null;
    num = (num << 8) | n;
  }
  return num >>> 0;
}

/**
 * The denied request's `Origin` header, when it is a string.
 *
 * Recorded additively on the ledger entry so a CORS-refused origin becomes
 * observable rather than surfacing only as an opaque browser failure. The
 * `@fastify/cors` origin callback receives no request, so the guard — the one
 * request-path module that sees both the socket peer and the header — supplies
 * it. Attacker-controlled; `BlockEventBuffer.record` bounds and sanitizes it.
 * See change: add-access-grants-and-review.
 */
function readRequestOrigin(headers: FastifyRequest["headers"]): string | undefined {
  const origin = (headers as Record<string, unknown>).origin;
  return typeof origin === "string" ? origin : undefined;
}

/**
 * Record a denial into the bounded, anti-poisoning block-event buffer that feeds
 * `GET /api/tunnel/block-events` (so the UI can offer "Trust this network?"), then
 * send the self-describing `network_not_allowed` body clients branch on.
 *
 * Shared by the per-route guard (`createNetworkGuard`) and the universal hook
 * (`createNetworkGuardHook`) so the two denial shapes CANNOT drift. The hook
 * denies before Fastify reaches a route's `preHandler`, so if the hook's shape
 * differed, every already-guarded route would change its 403 body and the
 * trust-this-network UI would go dark.
 * See change: add-universal-network-guard.
 */
/**
 * Observer told about every network-policy denial, after it is recorded and
 * before the unchanged 403 is sent (design D6). The access-grant coordinator
 * hangs off this ONE shared denial path rather than any individual hook.
 * Best-effort: an observer that throws never blocks or alters the denial.
 * See change: add-access-grant-dialog (task 6.1).
 */
let networkDenialObserver: ((request: FastifyRequest) => void) | null = null;

/**
 * Observer told about every REST refusal whose only fault is missing local proof
 * (`local_proof_required`). The server installs its rate-limited logger here and
 * clears it on stop. Best-effort: a throwing observer never alters the refusal.
 * See change: close-container-loopback-impersonation (D6).
 */
let localProofRefusalObserver: ((request: FastifyRequest) => void) | null = null;

/** Install (or clear, with `null`) the local-proof refusal observer. */
export function setLocalProofRefusalObserver(observer: ((request: FastifyRequest) => void) | null): void {
  localProofRefusalObserver = observer;
}

/** Install (or clear, with `null`) the network-denial observer. */
export function setNetworkDenialObserver(observer: ((request: FastifyRequest) => void) | null): void {
  networkDenialObserver = observer;
}

function sendNetworkDenied(request: FastifyRequest, reply: FastifyReply, localTrust?: LocalTrustContext): void {
  // A GET/HEAD the capability verifier refused is not a network-policy event: it never enters the denial
  // ring buffer and never raises a trust-network prompt (a probing share-link guess must not be able to
  // prompt the operator). See change: add-plugin-capability-routes (D3).
  const capabilityRefused = capabilityScopeOf(request)?.refused === true;
  // The recorded IP is the SOCKET PEER (`request.ip`) only — never a forwarding
  // header; a proxy-terminated peer is flagged non-trustable. See change: add-tunnel-providers.
  if (!capabilityRefused) {
    try {
      blockEvents.record(request.ip, {
        proxied: hasProxyForwardingHeaders(request.headers as Record<string, unknown>),
        // Additive context: which origin the denied request named, if any. It is
        // NOT a dedupe key. See change: add-access-grants-and-review.
        origin: readRequestOrigin(request.headers),
      });
    } catch { /* recording is best-effort, never blocks the denial */ }
  }
  // No grant prompt for a relayed-loopback peer: "trust 127.0.0.1?" would name
  // the tunnel agent, and the resulting entry is inert under isTrustedSource
  // (grant->deny loop). See change: fix-trusted-network-tunnel-bypass (D4).
  // Nor for a bare-loopback caller that merely lacks proof: the remedy is `pi-dashboard open`,
  // and an unproven local caller must not be able to raise an operator prompt.
  // See change: close-container-loopback-impersonation (D3, D8).
  const proofNeeded = needsLocalProof(request as unknown as { ip: string; headers: unknown; isAuthenticated?: boolean }, localTrust);
  if (!capabilityRefused && !proofNeeded && !isRelayedLoopback(request.ip, request.headers as Record<string, unknown>)) {
    try {
      networkDenialObserver?.(request);
    } catch { /* observing is best-effort, never blocks the denial */ }
  }
  // Strict mode: a bare-loopback caller lacking proof gets an actionable denial.
  if (proofNeeded) {
    try {
      localProofRefusalObserver?.(request);
    } catch { /* logging is best-effort, never blocks the refusal */ }
    reply.code(403).send({
      success: false,
      error: "network_not_allowed",
      reason: "local_proof_required",
      hint: "requireLocalProof is on: open the dashboard with `pi-dashboard open` (or use the desktop app).",
    });
    return;
  }
  // Self-describing denial so clients can branch on policy-denial vs
  // transport failure. `error` is the stable machine-readable literal;
  // `reason`/`hint` are human copy. See change:
  // distinguish-offline-from-network-denied.
  reply.code(403).send({
    success: false,
    error: NETWORK_NOT_ALLOWED,
    // Identical in every trust mode: this body goes to credential-less callers
    // and must not disclose the mode or point at a trusted list.
    reason: "Source IP is not loopback and the request is not authenticated.",
    hint: GENERIC_NETWORK_DENIED_HINT,
  });
}

/**
 * The network-policy pass conditions, in order: genuine-local → local-IPC token
 * → source IP in the trusted set → already authenticated.
 *
 * Shared by `createNetworkGuard` (per-route `preHandler`) and
 * `createNetworkGuardHook` (universal `onRequest`) so the two CANNOT drift. The
 * design leans on the per-route guards as redundant defense-in-depth, which only
 * holds while both sides agree — a synchronized-by-comment copy would let a
 * future edit to one silently diverge the other.
 *
 * Reads the trusted set through a thunk on every call (D15), and stops at the
 * first satisfied condition so `readTrusted()` is NOT invoked for a loopback
 * request.
 */
function hasNetworkPassCondition(
  request: FastifyRequest,
  opts: { readTrusted: () => string[]; localToken?: string; localTrust?: LocalTrustContext },
): boolean {
  const { passed, trustedList } = evaluateNetworkPass(request, opts);
  // Telemetry stays on the guard paths: refusals included, so the loopback-entry
  // warning keeps firing.
  if (trustedList) noteTrustedList(trustedList);
  // Admitted by the network match alone — counted once per request (the
  // per-route guard and the universal hook both evaluate it).
  if (passed === "trusted") noteNetworkOnlyAdmission(request as unknown as NetworkOnlySource);
  return passed !== null;
}

/** Which arm of the network pass predicate admitted a request (`null` = refused). */
export type NetworkPassArm = "local" | "strict-exception" | "token" | "auth" | "trusted";

/**
 * PURE network-pass core: same ordered arms as the guards, but no telemetry and
 * no request mutation. `trustedList` is set iff the core read the admission list.
 * Shared by the guards (via `hasNetworkPassCondition`) and `GET /api/health`'s
 * `networkAccess` verdict so the two cannot drift.
 * See change: surface-network-denial-on-health (D2).
 */
export function evaluateNetworkPass(
  request: FastifyRequest,
  opts: { readTrusted: () => string[]; localToken?: string; localTrust?: LocalTrustContext },
): { passed: NetworkPassArm | null; trustedList?: string[] } {
  const headers = request.headers as Record<string, unknown>;
  // Genuine same-origin (loopback AND no proxy-forwarding header). Under `requireLocalProof` it additionally needs proof.
  if (isLocallyTrusted({ ip: request.ip, headers }, opts.localTrust)) return { passed: "local" };
  // Strict exceptions for a bare local caller: READ observe-tier REST routes, and
  // the `/v1/*` model proxy (admission unchanged by design — a documented trade-off).
  if (
    opts.localTrust?.strict() &&
    isGenuinelyLocal(request.ip, headers) &&
    (isObserveApiRequest(request) || isModelProxyRequest(request))
  ) {
    return { passed: "strict-exception" };
  }
  // Affirmative local-IPC token.
  if (opts.localToken && hasLocalCredential(headers)) return { passed: "token" };
  // Credentials BEFORE the network match, so a request that holds one is never
  // classified as network-only. See change: retire-trusted-networks-bypass (D3).
  if ((request as any).isAuthenticated) return { passed: "auth" };
  const trustedList = opts.readTrusted();
  if (isTrustedSource(request.ip, headers, trustedList, opts.localTrust)) return { passed: "trusted", trustedList };
  return { passed: null, trustedList };
}

/**
 * Is this a `/v1/*` model-proxy request? Judged on the matched route pattern
 * (post-routing), never the raw URL, so dot-segment tricks cannot borrow it.
 * See change: harden-trust-and-credential-boundaries (D2 trade-off).
 */
function isModelProxyRequest(request: FastifyRequest): boolean {
  return (request.routeOptions?.url ?? "").startsWith("/v1/");
}

/**
 * Is this an `/api/*` request whose matched route is `observe`-tier? `onRequest`
 * runs after routing, so `routeOptions.url` is the route PATTERN; an unmatched
 * route is `operate` (fail closed).
 */
export function isObserveApiRequest(request: FastifyRequest): boolean {
  const route = request.routeOptions?.url ?? "";
  return route.startsWith("/api/") && routeTier(request.method, route) === "observe";
}

/**
 * Create a network guard that allows loopback, trusted networks, or authenticated requests.
 * Fastify lifecycle guarantees onRequest (auth) runs before preHandler (this guard).
 */
export function createNetworkGuard(
  /**
   * A fixed list, or a thunk read on EVERY request. The server passes a thunk
   * over the mtime-gated config snapshot so a trusted network added at runtime
   * applies without a restart — for an `http://` gateway that list is the only
   * way in (D15). See change: config-override-oauth-redirect-base.
   */
  trustedNetworks: string[] | (() => string[]),
  opts?: { localToken?: string; localTrust?: LocalTrustContext },
) {
  const readTrusted = typeof trustedNetworks === "function" ? trustedNetworks : () => trustedNetworks;
  return async function networkGuard(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    // A request the capability hook accepted passes, so a plugin route attaching `ctx.networkGuard` agrees
    // with the universal hook. Read from the stamp; the verifier is never called here.
    // See change: add-plugin-capability-routes (D1).
    if (capabilityStampOf(request)) return;
    if (hasNetworkPassCondition(request, { readTrusted, localToken: opts?.localToken, localTrust: opts?.localTrust })) return;
    sendNetworkDenied(request, reply, opts?.localTrust);
  };
}

/**
 * Jurisdiction namespaces of the universal guard: the sensitive HTTP surfaces.
 * Anchored on a TRAILING SLASH so `/apiv2` is a near-miss rather than `/api`.
 * Every dangerous route in the server lives under one of these; the
 * namespace-coverage test enforces that. See change: add-universal-network-guard.
 */
const GUARD_JURISDICTION_PREFIXES = ["/api/", "/v1/", "/editor/", "/live/", "/preview/"] as const;

/**
 * Fixed in-namespace public endpoints, compared against the EXACT pathname.
 * - `/api/health` (the liveness probe clients and the tunnel watchdog read).
 * - `/api/identity/login-config` (identity plane, D16): an unauthenticated
 *   browser — the exact login target — must read the pre-auth login descriptor
 *   before it holds a token, so it cannot pass the authed path; it discloses
 *   nothing when the resolver is inert (`{active:false}`).
 * Not copied from `auth-plugin.ts`'s `request.url === "/api/health"`, which
 * misses `?query`; the guard compares the parsed pathname.
 */
const PUBLIC_IN_NAMESPACE_PATHS: ReadonlySet<string> = new Set([
  "/api/health",
  "/api/identity/login-config",
]);

const publicPluginCallbackPaths = new Set<string>();

function isValidCallbackSubpath(subpath: string): boolean {
  if (!subpath.startsWith("/") || subpath.length < 2) return false;
  if (subpath.includes("..") || subpath.includes("*") || subpath.includes("?") || subpath.includes("#")) return false;
  return true;
}

/**
 * Register manifest-declared exact GET-only public callback paths for a plugin
 * under `/api/plugins/<pluginId><subpath>`. Malformed entries are ignored.
 */
export function registerPublicPluginCallbackPaths(pluginId: string, subpaths: readonly string[] | undefined): void {
  if (!pluginId || !Array.isArray(subpaths)) return;
  for (const sub of subpaths) {
    if (typeof sub === "string" && isValidCallbackSubpath(sub)) {
      publicPluginCallbackPaths.add(`/api/plugins/${pluginId}${sub}`);
    }
  }
}

/** Seed from workspace `packages/*\/package.json` manifests (silent no-op outside a monorepo). */
function seedWorkspacePublicPluginCallbacks(): void {
  try {
    const packagesDir = path.resolve(import.meta.dirname, "..", "..", "..");
    if (!fs.existsSync(packagesDir)) return;
    for (const entry of fs.readdirSync(packagesDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const pkgPath = path.join(packagesDir, entry.name, "package.json");
      if (!fs.existsSync(pkgPath)) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
          "pi-dashboard-plugin"?: { id?: unknown; publicCallbackPaths?: unknown };
        };
        const manifest = raw["pi-dashboard-plugin"];
        if (typeof manifest?.id === "string" && Array.isArray(manifest.publicCallbackPaths)) {
          registerPublicPluginCallbackPaths(manifest.id, manifest.publicCallbackPaths as string[]);
        }
      } catch {
        // Ignore unreadable or non-plugin manifests.
      }
    }
  } catch {
    // Non-workspace install: server boot registers discovered plugins via registerPublicPluginCallbackPaths.
  }
}

seedWorkspacePublicPluginCallbacks();

/**
 * Plugin OAuth return endpoints reachable WITHOUT a dashboard session, network pass condition or signed-in
 * principal (GET only). The browser that completes an OAuth consent may be the system browser or another
 * device with no dashboard cookie. The route accepts a code only for a pending sign-in whose unguessable
 * `state` this dashboard issued (one-shot, 300 s) — the state is the credential, exactly like the login
 * `/auth/callback/*`. Exact paths only; no prefix match. Populated from plugin manifests'
 * `publicCallbackPaths` (core names no plugin path). See change: add-google-connect (D12b).
 */
export const PUBLIC_PLUGIN_CALLBACK_PATHS: ReadonlySet<string> = publicPluginCallbackPaths;

/**
 * Resolve `.` / `..` segments (RFC 3986 "remove_dot_segments") in an already
 * decoded absolute path. `..` above the root is clamped, as RFC 3986 requires.
 */
function removeDotSegments(path: string): string {
  const trailingSlash = path.length > 1 && path.endsWith("/");
  const out: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      out.pop();
      continue;
    }
    out.push(segment);
  }
  const resolved = `/${out.join("/")}`;
  // A trailing slash is preserved, EXCEPT at the root where it is already there
  // (`/a/../` must be `/`, not `//` — RFC 3986).
  return trailingSlash && resolved !== "/" ? `${resolved}/` : resolved;
}

/**
 * Both views of a request target. BOTH are needed, and that is the subtle part.
 *
 * - `resolved` is the RFC 3986 dot-segment-resolved pathname — the request's
 *   TRUE target, and what the in-namespace exceptions are judged against.
 * - `raw` is the decoded pathname exactly as received, dot-segments UNRESOLVED.
 *
 * `raw` cannot be dropped, because routing and this guard disagree about what
 * `..` means. find-my-way does NOT resolve dot-segments; it matches them into a
 * `:param` or `*` slot as a literal VALUE. Measured against the real router:
 *
 *   /api/provider-auth/..        → MATCHES `/api/provider-auth/:provider` (provider = "..")
 *   /api/provider-auth/%2e%2e    → MATCHES the same route (param values are decoded)
 *   /live/x/../..                 → MATCHES `/live/:id/*`
 *
 * so resolving alone would make the guard MORE PERMISSIVE than the router for
 * exactly the routes that take a parameter — and a resolved `/api` is not in
 * jurisdiction under trailing-slash anchoring, so the guard would no-op while the
 * handler ran. (This was a real, reproduced escape in an earlier revision; see
 * the escape-direction cases in `localhost-guard.test.ts`.)
 *
 * The rule is therefore a UNION — in jurisdiction if EITHER view is — which is
 * strictly safer in both directions:
 *   `/api/provider-auth/..`  → raw in jurisdiction         → denied
 *   `/foo/../api/sessions`   → resolved in jurisdiction    → denied
 *   `/foo/../settings`       → neither in jurisdiction     → no-op (SPA served)
 */
export interface GuardTarget {
  raw: string;
  resolved: string;
}

/**
 * Parse a request target into both views, or `null` when it is unparseable.
 *
 * Only origin-form targets (`/path?query#fragment`) are accepted — the form an
 * HTTP/1.1 request line carries. An authority-form or absolute-form target
 * (`//host/x`, `http://host/x`) is anomalous for this server and is reported as
 * unparseable rather than guessed at.
 *
 * `decodeURI` is what makes the parse genuinely fallible: a malformed
 * percent-escape yields `null` instead of a pathname no route could match. The
 * caller FAILS CLOSED on `null` (denies), so a target the guard cannot reason
 * about is never admitted. `%2F` stays encoded (reserved), so an encoded slash
 * does not invent a path boundary, while `.`/`..` (unreserved) do decode and are
 * then resolvable.
 * See change: add-universal-network-guard (design: "Path matching").
 */
export function parseGuardTarget(url: string | undefined): GuardTarget | null {
  if (typeof url !== "string" || !url.startsWith("/") || url.startsWith("//")) return null;
  let end = url.length;
  for (const sep of ["?", "#"] as const) {
    const i = url.indexOf(sep);
    if (i >= 0 && i < end) end = i;
  }
  const undecoded = url.slice(0, end);
  if (undecoded.length === 0) return null;
  try {
    const raw = decodeURI(undecoded);
    return { raw, resolved: removeDotSegments(raw) };
  } catch {
    return null;
  }
}

/**
 * The request's resolved pathname, or `null` when the target cannot be parsed.
 * The caller FAILS CLOSED on `null`.
 */
export function guardPathname(url: string | undefined): string | null {
  return parseGuardTarget(url)?.resolved ?? null;
}

/**
 * True when EITHER view of the target lies inside the guard's jurisdiction.
 * See {@link GuardTarget} for why the union is required.
 */
function isGuardedTarget(target: GuardTarget): boolean {
  return isGuardJurisdiction(target.raw) || isGuardJurisdiction(target.resolved);
}

/**
 * True when the pathname lies inside the guard's jurisdiction. Outside
 * jurisdiction the universal hook is a no-op, so static assets, the SPA shell
 * (`/` and the `setNotFoundHandler` deep-link fallback), `/manifest.json`,
 * `/auth/*`, favicon and PWA icons are served exactly as before.
 */
export function isGuardJurisdiction(pathname: string): boolean {
  return GUARD_JURISDICTION_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * Best-effort path for a log line when the target is UNPARSEABLE.
 *
 * On that branch `guardPathname` cannot strip the query for us, so it is stripped
 * here — otherwise a malformed target such as `/api/%zz?token=<credential>` would
 * put a credential in `server.log`. Length and control-character hygiene are the
 * sink's job (`sanitizeLogField`).
 */
function bestEffortPathForLog(url: string | undefined): string {
  if (typeof url !== "string") return "<unparseable>";
  let end = url.length;
  for (const sep of ["?", "#"] as const) {
    const i = url.indexOf(sep);
    if (i >= 0 && i < end) end = i;
  }
  const head = url.slice(0, end);
  return head.length > 0 ? head : "<unparseable>";
}

/**
 * One denial is one log line, so a field must never be able to forge a second
 * line or bloat the log. The path is a `decodeURI`-DECODED value, so a target
 * containing `%0a` / `%0d` becomes a real newline before it reaches the sink —
 * without this an attacker could inject counterfeit `[network-guard] denied …`
 * lines. C0 controls, DEL, and the Unicode line separators U+2028 / U+2029 (which
 * a future JSON-per-line log shipper would treat as breaks) are dropped, and each
 * field is bounded.
 *
 * Applied at the EMIT site (see `emitDenial`), not inside `defaultLogDenial`, so
 * an injected `logDenial` receives already-safe fields.
 */
function sanitizeLogField(value: string, max = 200): string {
  let out = "";
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    const isLineSeparator = code === 0x2028 || code === 0x2029;
    if (code >= 0x20 && code !== 0x7f && !isLineSeparator) out += ch;
    if (out.length >= max) break;
  }
  return out;
}

/** Stable machine-readable denial reasons (log field, never a response field). */
export const GUARD_DENY_REASON = {
  unparseableUrl: "unparseable-url",
  noPassCondition: "not-local-not-trusted-not-authenticated",
  /**
   * A refused `/live/<id>/~c/…` or `/preview/…` path: the capability did not validate (expired, revoked, bogus), so
   * the normal rules refused it. Diagnostic only — admission is unchanged.
   * See change: enable-remote-preview-origins-by-default (D7, R5).
   */
  capabilityUnvalidated: "capability-unvalidated",
} as const;

/** `/live/<id>/~c/<token>…` (legacy capability path) or `/preview/…` (tier-5 path): a capability-bearing preview path. */
const CAPABILITY_PATH = /^\/(?:live\/[^/]+\/~c\/|preview\/)/;

export interface GuardDenialLogEntry {
  path: string;
  ip: string;
  reason: string;
}

export interface NetworkGuardHookOptions {
  /**
   * A fixed list, or a thunk read on EVERY request (D15) so a CIDR added at
   * runtime admits without a restart — the same live source the per-route
   * `createNetworkGuard` uses.
   */
  trustedNetworks: string[] | (() => string[]);
  /** Local-IPC allowlist token granting genuine-local trust (D10). */
  localToken?: string;
  /** Strict local-proof context (`requireLocalProof`); absent ⇒ default behaviour. */
  localTrust?: LocalTrustContext;
  /** Live read of configured `auth.bypassUrls` prefixes (in-namespace exception). */
  getBypassUrls?: () => string[];
  /**
   * Live read of the device-facing pairing prefixes that must stay reachable
   * unauthenticated. Injected rather than imported so this module stays free of
   * a `routes/pairing-routes.ts` import (which imports this module back).
   */
  getPairingPrefixes?: () => readonly string[];
  /** Structured denial sink; defaults to a `console.warn` line. */
  logDenial?: (entry: GuardDenialLogEntry) => void;
}

/**
 * Default denial sink. Receives ALREADY-SANITIZED fields (see
 * `sanitizeLogField`) — it formats, it does not clean.
 */
function defaultLogDenial(entry: GuardDenialLogEntry): void {
  console.warn(
    `[network-guard] denied reason=${entry.reason} path=${entry.path} ip=${entry.ip}`,
  );
}

/**
 * Is this request one of the in-namespace public exceptions? Each fixed exception must hold on BOTH views
 * of the target (see the smuggling note in `createNetworkGuardHook`); the capability stamp is a fourth term.
 */
function isInNamespacePublicException(
  request: FastifyRequest,
  target: GuardTarget,
  opts: Pick<NetworkGuardHookOptions, "getBypassUrls" | "getPairingPrefixes">,
): boolean {
  // HEAD is admitted alongside GET: Fastify auto-exposes HEAD for a GET route.
  const methodAllowsHealth = request.method === "GET" || request.method === "HEAD";
  const pairingPrefixes = opts.getPairingPrefixes?.() ?? [];
  const bypassUrls = opts.getBypassUrls?.() ?? [];
  const isPublicInNamespace = (path: string): boolean =>
    (PUBLIC_IN_NAMESPACE_PATHS.has(path) && methodAllowsHealth) ||
    (PUBLIC_PLUGIN_CALLBACK_PATHS.has(path) && methodAllowsHealth) ||
    pairingPrefixes.some((prefix) => path.startsWith(prefix)) ||
    isBypassed(path, bypassUrls);
  if (isPublicInNamespace(target.raw) && isPublicInNamespace(target.resolved)) return true;
  // A GET/HEAD the capability hook accepted (a trusted plugin's verifier said yes under its own prefix;
  // the stamp already required BOTH views under that prefix). The verifier is never called here.
  // See change: add-plugin-capability-routes (D1).
  return capabilityStampOf(request) !== null;
}

/**
 * The universal network guard, in `onRequest` form.
 *
 * Registered ONCE at the root, LAST, and unconditionally (see `server.ts`) so
 * `/api`, `/v1`, `/editor` and `/live` are covered by construction rather than
 * by a developer remembering to attach a per-route `preHandler`. It runs
 * whether or not auth is configured — with OAuth off the rejecting auth hook is
 * not registered at all, which is precisely the gap this closes.
 *
 * Decision order, all on the parsed PATHNAME:
 *   1. unparseable target → deny (fail closed)
 *   2. outside jurisdiction → return (served as today)
 *   3. in-namespace public exception (`/api/health`, pairing, `bypassUrls`) → return
 *   4. pass condition (genuine-local, local-token, trusted CIDR, isAuthenticated) → return
 *   5. otherwise → log + deny with the shared `network_not_allowed` shape
 *
 * The PASS CONDITIONS are the per-route guard's, unchanged. The EXCEPTIONS are
 * not: a route that matches a configured `bypassUrls` prefix AND carries a
 * per-route `networkGuard` is admitted here and then refused by that
 * `preHandler`. That is exactly today's behavior (`bypassUrls` has only ever
 * skipped the auth plugin), so no regression — recorded so the trade-off is
 * stated rather than implied.
 * See change: add-universal-network-guard.
 */
export function createNetworkGuardHook(opts: NetworkGuardHookOptions) {
  const readTrusted =
    typeof opts.trustedNetworks === "function"
      ? opts.trustedNetworks
      : () => opts.trustedNetworks as string[];
  const logDenial = opts.logDenial ?? defaultLogDenial;
  // Sanitize once, at the EMIT site, so an injected `logDenial` receives
  // already-safe fields rather than having to remember. One denial = one log
  // line: reason + path + socket-peer IP, and NOTHING else — no request body, no
  // Authorization/cookie value, no header dump. A probing LAN or tunnel client
  // becomes observable without the log becoming a credential sink, and no field
  // can forge a second line.
  const emitDenial = (path: string, ip: string, reason: string): void =>
    logDenial({
      reason: sanitizeLogField(reason, 60),
      // A live-preview capability token in a refused path must not reach the log.
      path: sanitizeLogField(redactCapability(path)),
      ip: sanitizeLogField(ip, 60),
    });

  return async function networkGuardHook(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    const target = parseGuardTarget(request.url);
    if (target === null) {
      // Fail closed: an unparseable target cannot be PROVEN out of jurisdiction.
      emitDenial(bestEffortPathForLog(request.url), request.ip, GUARD_DENY_REASON.unparseableUrl);
      sendNetworkDenied(request, reply);
      return;
    }

    // Out of jurisdiction — static assets, the SPA shell, `/auth/*`, `/mcp`.
    // The UNION of both views decides this: `raw` catches a target that the
    // router matches into a `:param`/`*` slot as the literal value `..`, while
    // `resolved` catches a target that resolves INTO a guarded namespace. Either
    // one in jurisdiction means deny-by-default. See {@link GuardTarget}.
    if (!isGuardedTarget(target)) return;

    // ── In-namespace public exceptions (reachable unauthenticated) ──
    // Each exception must hold on BOTH views of the target, for the same reason
    // the jurisdiction test is a union: the ROUTER matches the raw path. A
    // resolved-only exception lets an attacker route the raw path into a
    // `:param`/`*` slot while the resolved path names a public route — measured
    // on the real router and reproduced end-to-end:
    //
    //   /live/<registered-id>/../../api/pair/challenge
    //     → resolved `/api/pair/challenge` is a pairing exception → ADMITTED
    //     → router matches `/live/:id/*` → the live proxy runs with
    //       attacker-chosen subPath `../../api/pair/challenge`
    //
    // Requiring both costs nothing legitimate: a clean client sends raw ==
    // resolved, and a dotted request from a GENUINE-LOCAL or trusted caller still
    // passes through the pass conditions below.
    if (isInNamespacePublicException(request, target, opts)) return;

    // ── Pass conditions (shared with the per-route guard) ──
    if (hasNetworkPassCondition(request, { readTrusted, localToken: opts.localToken, localTrust: opts.localTrust })) return;

    // The logged path is the RAW (decoded) one: it is what the caller actually
    // sent, so a probe is recorded faithfully. Detail is bounded + sanitized.
    // Under a registered capability prefix only the PREFIX is logged: a credential a plugin wrongly put in
    // the path must never reach the log. See change: add-plugin-capability-routes (D3).
    emitDenial(
      capabilityScopeOf(request)?.prefix ?? target.raw,
      request.ip,
      CAPABILITY_PATH.test(target.raw) ? GUARD_DENY_REASON.capabilityUnvalidated : GUARD_DENY_REASON.noPassCondition,
    );
    sendNetworkDenied(request, reply, opts.localTrust);
  };
}

/**
 * Convert a netmask to CIDR prefix length.
 * E.g. "255.255.255.0" → 24
 */
export function netmaskToCidrBits(netmask: string): number {
  const num = ipToNum(netmask);
  if (num === null) return 0;
  let bits = 0;
  let n = num;
  while (n & 0x80000000) {
    bits++;
    n = (n << 1) >>> 0;
  }
  return bits;
}

/**
 * Compute the network address from an IP and netmask.
 * E.g. ("192.168.1.42", "255.255.255.0") → "192.168.1.0"
 */
export function networkAddress(ip: string, netmask: string): string {
  const ipNum = ipToNum(ip);
  const maskNum = ipToNum(netmask);
  if (ipNum === null || maskNum === null) return ip;
  const net = (ipNum & maskNum) >>> 0;
  return [
    (net >>> 24) & 0xff,
    (net >>> 16) & 0xff,
    (net >>> 8) & 0xff,
    net & 0xff,
  ].join(".");
}

// ── LAN knock peer-address predicates ────────────────────────────────
// See change: add-lan-knock-pairing (design D3, D4).

/** A parsed peer address: 4 or 16 bytes, plus its canonical text form. */
export interface ParsedIp {
  family: 4 | 6;
  bytes: Uint8Array;
  /** Canonical text: dotted quad, or zone-less lower-case compressed IPv6. */
  text: string;
}

function compressIpv6(groups: number[]): string {
  let bestStart = -1;
  let bestLen = 0;
  for (let i = 0; i < 8; ) {
    if (groups[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLen) {
      bestStart = i;
      bestLen = j - i;
    }
    i = j;
  }
  const hex = groups.map((g) => g.toString(16));
  if (bestLen < 2) return hex.join(":");
  return `${hex.slice(0, bestStart).join(":")}::${hex.slice(bestStart + bestLen).join(":")}`;
}

/** Expand an IPv6 literal (no zone) to its 8 groups, or null. */
function ipv6Groups(raw: string): number[] | null {
  // Embedded IPv4 tail (`::ffff:1.2.3.4`) → two hex groups.
  let body = raw;
  const lastColon = body.lastIndexOf(":");
  const tail = body.slice(lastColon + 1);
  if (tail.includes(".")) {
    const o = tail.split(".").map(Number);
    body = `${body.slice(0, lastColon + 1)}${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`;
  }
  const halves = body.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = halves.length === 2 ? 8 - head.length - rest.length : 0;
  if (fill < 0 || (halves.length === 1 && head.length !== 8)) return null;
  const groups = [...head, ...Array<string>(fill).fill("0"), ...rest].map((g) => Number.parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff) ? groups : null;
}

/**
 * Parse an IPv4 / IPv6 literal (zone id stripped, IPv4-mapped IPv6 unwrapped to
 * IPv4). Anything that is not an IP literal → `null`. Never throws.
 */
export function parseIpAddress(input: unknown): ParsedIp | null {
  if (typeof input !== "string" || input.length === 0 || input.length > 80) return null;
  const pct = input.indexOf("%");
  const raw = (pct === -1 ? input : input.slice(0, pct)).toLowerCase();
  if (isIPv4(raw)) {
    const octets = raw.split(".").map(Number);
    return { family: 4, bytes: Uint8Array.from(octets), text: octets.join(".") };
  }
  const groups = isIPv6(raw) ? ipv6Groups(raw) : null;
  if (!groups) return null;
  // IPv4-mapped (::ffff:a.b.c.d) → the IPv4 form.
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    const bytes = Uint8Array.from([groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff]);
    return { family: 4, bytes, text: Array.from(bytes).join(".") };
  }
  const bytes = new Uint8Array(16);
  groups.forEach((g, i) => {
    bytes[i * 2] = g >> 8;
    bytes[i * 2 + 1] = g & 0xff;
  });
  return { family: 6, bytes, text: compressIpv6(groups) };
}

/** Private ranges a knock may come from (design D4); loopback is NOT one. */
function isPrivateIp(p: ParsedIp): boolean {
  const b = p.bytes;
  if (p.family === 4) {
    return (
      b[0] === 10 ||
      (b[0] === 172 && b[1] >= 16 && b[1] <= 31) ||
      (b[0] === 192 && b[1] === 168) ||
      (b[0] === 100 && b[1] >= 64 && b[1] <= 127) ||
      (b[0] === 169 && b[1] === 254)
    );
  }
  return (b[0] & 0xfe) === 0xfc || (b[0] === 0xfe && (b[1] & 0xc0) === 0x80);
}

function isLoopbackIp(p: ParsedIp): boolean {
  if (p.family === 4) return p.bytes[0] === 127;
  return p.bytes.slice(0, 15).every((x) => x === 0) && p.bytes[15] === 1;
}

/** A non-internal interface address the server serves on. */
export interface LanInterface {
  address: string;
  netmask: string;
}

/** Leading-ones length of a netmask, or null when it is unparsable or /0 (matches nothing safely). */
function prefixBits(netmask: string): number | null {
  const m = parseIpAddress(netmask);
  if (!m) return null;
  let bits = 0;
  for (const byte of m.bytes) {
    if (byte === 0xff) {
      bits += 8;
      continue;
    }
    let b = byte;
    while (b & 0x80) {
      bits++;
      b = (b << 1) & 0xff;
    }
    break;
  }
  return bits === 0 ? null : bits;
}

function sameNetwork(a: Uint8Array, b: Uint8Array, bits: number): boolean {
  const full = Math.floor(bits / 8);
  for (let i = 0; i < full; i++) if (a[i] !== b[i]) return false;
  const rem = bits % 8;
  if (rem === 0) return true;
  const mask = (0xff << (8 - rem)) & 0xff;
  return (a[full] & mask) === (b[full] & mask);
}

/**
 * Is `ip` a private, non-loopback address inside the subnet of one of
 * `interfaces`? A missing / unparsable address fails closed.
 */
export function isOnLinkPrivate(ip: string | undefined, interfaces: readonly LanInterface[]): boolean {
  const peer = parseIpAddress(ip);
  if (!peer || isLoopbackIp(peer) || !isPrivateIp(peer)) return false;
  for (const iface of interfaces) {
    const own = parseIpAddress(iface.address);
    if (!own || own.family !== peer.family) continue;
    const bits = prefixBits(iface.netmask);
    // An unparsable / zero mask must never admit the whole address family; a /32 (or
    // /128) point-to-point interface has no neighbours.
    if (bits === null || bits >= peer.bytes.length * 8) continue;
    if (sameNetwork(peer.bytes, own.bytes, bits)) return true;
  }
  return false;
}

/**
 * Does this entry match every address? `x/0` for any base or spelling (`0.0.0.0/00`,
 * `::0/0`, `1.2.3.4/0`), or a wildcard of only `*` — never a knock-eligibility grant.
 */
function isMatchAllEntry(entry: string): boolean {
  const slash = entry.indexOf("/");
  if (slash >= 0) return Number.parseInt(entry.slice(slash + 1), 10) === 0;
  return /^[*.]+$/.test(entry) && entry.includes("*");
}

/**
 * Knock eligibility from the configured list: may `peer` KNOCK because an entry
 * of the raw trusted list covers it? Applies only to a request with NO
 * proxy-forwarding header at all (as strict as the private-range branch), ignores
 * match-all entries, and does not require the peer to be on-link. A relayed
 * loopback peer is refused (it carries a forwarding header). It authenticates
 * nothing — it only widens where a knock may come from.
 * See change: retire-trusted-networks-bypass (D7).
 */
export function isKnockListedPeer(
  peer: string | undefined,
  headers: HeaderBag,
  list: readonly string[],
): boolean {
  if (!peer || hasProxyForwardingHeaders(headers)) return false;
  const entries = list.map((e) => e.trim()).filter((e) => e !== "" && !isMatchAllEntry(e));
  return entries.length > 0 && isBypassedHost(peer, entries);
}

/**
 * The per-source identity of a knock: the full address (IPv6 without zone,
 * IPv4-mapped unwrapped). Deliberately NOT a /64 — see design D4.
 */
export function knockSourceKey(ip: string): string {
  return parseIpAddress(ip)?.text ?? ip;
}

const LAN_INTERFACE_TTL_MS = 30_000;

/** Does the server's bind host cover an interface address? Wildcard / non-IP host → all. */
function bindCovers(bindHost: string | undefined, address: string): boolean {
  const bind = parseIpAddress(bindHost);
  if (!bindHost || bindHost === "0.0.0.0" || bindHost === "::" || bindHost === "::0" || bind === null) return true;
  const own = parseIpAddress(address);
  return own !== null && own.family === bind.family && own.text === bind.text;
}

/**
 * Cached provider of the non-internal interface addresses the server's bind
 * host covers. A wildcard (or non-IP host name) covers all of them; a specific
 * address covers only itself (so a loopback bind covers none). Cached 30 s so a
 * refusal flood costs no per-request syscall.
 */
export function createLanInterfaceProvider(opts: {
  bindHost?: string;
  read?: () => ReturnType<typeof os.networkInterfaces>;
  now?: () => number;
}): () => LanInterface[] {
  const read = opts.read ?? os.networkInterfaces;
  const now = opts.now ?? Date.now;
  let cached: LanInterface[] = [];
  let at = Number.NEGATIVE_INFINITY;
  return () => {
    if (now() - at < LAN_INTERFACE_TTL_MS) return cached;
    cached = Object.values(read())
      .flatMap((addrs) => addrs ?? [])
      .filter((info) => !info.internal && bindCovers(opts.bindHost, info.address))
      .map((info) => ({ address: info.address, netmask: info.netmask }));
    at = now();
    return cached;
  };
}

/**
 * Interface provider for {@link clientLocality}: EVERY non-internal address (no bind-host filter — the
 * TLS listener may bind another host than `config.host`). A separate instance from the knock provider so
 * the two caches stay decoupled. See change: add-client-environment-detection (design D4).
 */
export function createLocalityInterfaceProvider(opts: {
  read?: () => ReturnType<typeof os.networkInterfaces>;
  now?: () => number;
} = {}): () => LanInterface[] {
  return createLanInterfaceProvider({ read: opts.read, now: opts.now });
}

/** `Host` names a loopback host: `localhost` or a loopback-RANGE literal (brackets / port stripped). */
function isLoopbackRangeHost(host: string | undefined): boolean {
  if (!host) return false;
  let name = host.trim().toLowerCase();
  if (name.startsWith("[")) {
    const end = name.indexOf("]");
    if (end < 0) return false;
    name = name.slice(1, end);
  } else {
    const colon = name.lastIndexOf(":");
    if (colon >= 0 && name.indexOf(":") === colon && /^\d+$/.test(name.slice(colon + 1))) name = name.slice(0, colon);
  }
  return name === "localhost" || isLoopbackRange(name);
}

/**
 * Is the requesting connection on the server's own machine? A UX hint for `/api/health` `clientLocality`
 * — NEVER an admission input (`isLocallyTrusted` stays the one admission predicate). Only downgrades on
 * relay signals: the extended forwarding list, or a loopback peer whose `Host` is not loopback.
 * Never throws on a missing / unparsable peer. See change: add-client-environment-detection (design D4).
 */
export function clientLocality(
  input: { ip: string | undefined; headers: HeaderBag },
  ownAddresses: () => readonly LanInterface[],
): { sameHost: boolean; basis: ClientLocalityBasis } {
  if (hasProxyForwardingHeaders(input.headers, { extended: true })) return { sameHost: false, basis: "forwarded" };
  const ip = input.ip ?? "";
  if (isLoopbackRange(ip.split("%")[0])) {
    const host = input.headers?.host;
    return isLoopbackRangeHost(typeof host === "string" ? host : undefined)
      ? { sameHost: true, basis: "loopback-peer" }
      : { sameHost: false, basis: "other-peer" };
  }
  const peer = parseIpAddress(ip)?.text;
  if (peer !== undefined && ownAddresses().some((iface) => parseIpAddress(iface.address)?.text === peer)) {
    return { sameHost: true, basis: "own-interface" };
  }
  return { sameHost: false, basis: "other-peer" };
}

/** Legacy localhost-only guard. Prefer createNetworkGuard() for new code. */
export async function localhostGuard(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  if (!isLoopback(request.ip)) {
    reply.code(403).send({ success: false, error: "localhost only" });
  }
}
