/**
 * REST routes for live-server-preview lifecycle. The `start` endpoint is the
 * SSRF gate (loopback-only via `validateLiveTarget` inside the manager);
 * non-loopback targets are rejected 400 and never reach the proxy.
 *
 * See change: improve-content-editor (live-server-preview §6).
 */

import fs from "node:fs";
import path from "node:path";
import type { Principal } from "@blackbelt-technology/pi-dashboard-shared/identity.js";
import {
  isStaticWebAsset,
  type LiveCapabilityMintResponse,
  resolveStaticRoot,
} from "@blackbelt-technology/pi-dashboard-shared/live-server.js";
import { canonicalHttpsOrigin } from "@blackbelt-technology/pi-dashboard-shared/preview-egress.js";
import type { Tier } from "@blackbelt-technology/pi-dashboard-shared/tiers.js";
import type { ApiResponse } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { COOKIE_NAME, type TokenPayload } from "../auth/auth.js";
import { hasLocalCredential } from "../auth/local-credential.js";
import type { LocalTrustContext } from "../auth/local-proof.js";
import {
  canDiscloseAccessPosture,
  hasProxyForwardingHeaders,
  isLocallyTrusted,
  isTrustedSource,
} from "../auth/localhost-guard.js";
import { sendTierRefusal, tierRefusalFor } from "../auth/route-tier-gate.js";
import { getResolvedPreviewOrigins } from "../config-snapshot.js";
import {
  type CapabilityPrincipal,
  isViewerId,
  type LiveCapabilityStore,
  type LivePolicy,
  normalizePeerIp,
  principalKeyOf,
  sessionKeyOf,
} from "../live-server/live-capability.js";
import {
  type EgressGrantRequestOutcome,
  type PreviewEgress,
  requestOriginsOf,
} from "../live-server/live-egress.js";
import type { PreviewExposure } from "../live-server/live-exposure.js";
import { type LiveLogSink, liveLog } from "../live-server/live-log.js";
import type { LiveServerManager } from "../live-server/live-server-manager.js";
import { safeSegments } from "../live-server/live-static.js";
import { previewLogHash, splitHostHeader } from "../live-server/preview-origin.js";
import type { PreviewPathStore } from "../live-server/preview-path-store.js";
import type { PreviewPool } from "../live-server/preview-pool.js";
import { reservePreviewPath } from "../live-server/preview-reserve.js";
import { selectMintTier } from "../live-server/preview-tier.js";
import type { NetworkGuard } from "./route-deps.js";

/**
 * The raw file-read gate for `start-static`: resolves `(cwd, path)` exactly as a
 * `/api/file/raw` read does (known session cwd + containment, grants admitted)
 * and, on refusal, yields that route's status and body verbatim.
 */
type StaticStartGate = (
  cwd: string | undefined,
  relPath: string | undefined,
  opts: { disclosure: boolean },
) => Promise<
  | { ok: true; resolved: string }
  // `headers`: extra response headers (the 503 of an undecidable cwd admission carries `Retry-After`).
  | { ok: false; status: number; body: unknown; headers?: Record<string, string> }
>;

/**
 * Who is minting? Read from what the admission hooks already settled on the
 * request: a device credential, a login session, an identity principal, or
 * nothing revocable (a genuine-local caller).
 */
function capabilityPrincipalOf(request: FastifyRequest): CapabilityPrincipal {
  const r = request as {
    authVia?: string;
    principalTier?: Tier;
    principalDeviceId?: string;
    sessionPayload?: TokenPayload;
    principal?: Principal | null;
    principalExpiresAt?: number | null;
    cookies?: Record<string, string | undefined>;
  };
  const identity = r.principal ?? undefined;
  const identityFields = identity
    ? { identity, ...(typeof r.principalExpiresAt === "number" ? { identityExpiresAt: r.principalExpiresAt } : {}) }
    : {};
  // Device and network principals are bound to the minting socket address (the pool refuses any other peer).
  const peerIp = normalizePeerIp(request.ip);
  const peerFields = peerIp ? { peerIp } : {};
  if (r.authVia === "device") {
    return { kind: "device", tier: r.principalTier, deviceId: r.principalDeviceId, ...peerFields, ...identityFields };
  }
  if (r.authVia === "session") {
    const cookie = r.cookies?.[COOKIE_NAME];
    return {
      kind: "session",
      tier: r.principalTier,
      session: r.sessionPayload,
      ...(cookie ? { sessionKey: sessionKeyOf(cookie) } : {}),
      ...identityFields,
    };
  }
  // No credential: a genuine same-host caller, or one admitted by network trust
  // alone (`legacy`). The latter's tokens must not outlive a switch to `pair`.
  return canDiscloseAccessPosture(request) ? { kind: "local", ...identityFields } : { kind: "network", ...peerFields, ...identityFields };
}

/** Why a tier-3 candidate did not get a pool listener (closed vocabulary of the mint log's `pool=` field). */
type PoolSkip = "ineligible-principal" | "relayed-mint" | "host-not-bound" | "disabled" | "exhausted" | "principal-cap";

const isLoopbackAddress = (ip: string | undefined): boolean => {
  const v = normalizePeerIp(ip);
  return !!v && (v.startsWith("127.") || v === "::1");
};

/** Scripts on a mint: open → as asked; restricted → only `local-only` exposure or the viewer's explicit `runScripts`. */
function scriptsGranted(egress: LivePolicy["egress"], exposure: "local-only" | "exposed", body: Record<string, unknown>): boolean {
  if (body.scripts !== true) return false;
  return egress === "open" || exposure === "local-only" || body.runScripts === true;
}

/** A genuinely local, credential-less caller's token works only from genuinely local requests. */
function isLocalBoundMint(request: FastifyRequest, principal: CapabilityPrincipal): boolean {
  return (
    principal.kind === "local" &&
    isLocallyTrusted({ ip: request.ip, headers: request.headers as Record<string, unknown> }) &&
    (request as { authVia?: string }).authVia === undefined
  );
}

/** The root-relative, per-segment-encoded entry for `file`, or `null` when the static branch would refuse to serve it. */
function staticEntry(root: string, file: string): string | null {
  const rel = path.relative(root, file).split(path.sep);
  if (rel.length === 0 || !isStaticWebAsset(rel[rel.length - 1])) return null;
  const segments = safeSegments(`/${rel.map(encodeURIComponent).join("/")}`);
  return segments ? segments.map(encodeURIComponent).join("/") : null;
}

export interface LiveServerRouteDeps {
  networkGuard: NetworkGuard;
  capabilities?: LiveCapabilityStore;
  /** Resolved preview-origin config (tier selection); defaults to the live config snapshot. */
  previewOrigins?: () => import("@blackbelt-technology/pi-dashboard-shared/preview-origins.js").ResolvedPreviewOrigins;
  /** Tier-5 pid store (D8); absent ⇒ a tier-5 outcome is the legacy path. */
  previewPaths?: PreviewPathStore;
  /** Tier-3 pool (D5); absent ⇒ tier 3 is never selected. */
  pool?: PreviewPool;
  /** Is the minting principal still live (paired device unexpired, network trust still `legacy`)? Gates tier 3 for device / network principals. Absent ⇒ live. */
  principalLive?: (principal: CapabilityPrincipal) => boolean;
  /** The live trusted-network predicate for a socket peer. Absent ⇒ a network-trust principal never gets tier 3. */
  networkTrust?: (peer: string, headers: Record<string, unknown>) => boolean;
  /** Is any connected browser a tier-5 viewer (D9)? Absent ⇒ the reserve route is not registered. */
  hasTier5Viewer?: () => boolean;
  /** Exposure service; absent ⇒ treated as `exposed` (fail closed). */
  exposure?: PreviewExposure;
  /** Is access prompting enabled (`accessGrants.promptEnabled`)? Absent ⇒ false. */
  promptingEnabled?: () => boolean;
  /** Raw file-read gate for `start-static`. Absent ⇒ the route is not registered. */
  staticGate?: StaticStartGate;
  /** Trusted networks + strict local proof, for the in-handler tier check (port mints need `control`). */
  getTrustedNetworks?: () => string[];
  localTrust?: LocalTrustContext;
  /** Does `dir` hold a static-root marker (`index.html` / `package.json`)? Default: the filesystem. */
  hasMarker?: (dir: string) => boolean;
  /** Per-token egress state (origins view, allow-once, reports). Absent ⇒ the egress routes are not registered. */
  egress?: PreviewEgress;
  /**
   * Record the deferred `(preview-egress, origin)` registry entry for the operator's click and raise
   * the dialog (see `createEgressGrantRequester`). Absent ⇒ project grants are unavailable.
   */
  requestEgressGrant?: (input: { origin: string; projectKey: string; channel: string }) => Promise<EgressGrantRequestOutcome>;
  /** The requester key for the registry's per-channel bounds (default: the request's source address). */
  channelOf?: (request: FastifyRequest) => string;
  /** Log sink (default `console.log`); lines are redacted. */
  log?: LiveLogSink;
}

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

export function registerLiveServerRoutes(
  fastify: FastifyInstance,
  liveServerManager: LiveServerManager,
  deps: LiveServerRouteDeps,
) {
  const { networkGuard, capabilities } = deps;
  const log = (event: string, fields?: Record<string, unknown>) => liveLog(deps.log, event, fields);
  /** D13 mint line: tier, target, h (hash8 of label|pid, never the secret), via (the request's Host), peerLocal, reason. */
  const mintLog = (
    request: FastifyRequest,
    tier: number | string,
    target: string,
    secret: string | undefined,
    reason: string,
    principal: CapabilityPrincipal,
    pool?: PoolSkip,
  ): void =>
    log("mint", {
      tier,
      target,
      ...(secret ? { h: previewLogHash(secret) } : {}),
      via: String(request.headers.host ?? "").slice(0, 64),
      peerLocal: isLocallyTrusted({ ip: request.ip, headers: request.headers as Record<string, unknown> }),
      reason,
      principal: principal.kind,
      ...(pool ? { pool } : {}),
    });

  /**
   * Can this principal get a tier-3 listener on `hostIp`? Sessions need a `sessionKey`; a paired device a `deviceId`; a network-trust
   * principal must pass the SAME trust predicate the pool re-checks per request (so a minted `k` can always redeem); device and
   * network principals must be live now and must not be RELAYED (forwarding headers, or a loopback source with a non-loopback Host IP:
   * the pool binds the minting socket address, which a relay would record as its own). Local principals stay out (tier 1 owns them).
   */
  const poolEligibility = (
    request: FastifyRequest,
    principal: CapabilityPrincipal,
    hostIp: string,
    forwardingHeaders: boolean,
  ): { ok: true } | { ok: false; reason: PoolSkip } => {
    const pool = deps.pool;
    if (!pool) return { ok: false, reason: "disabled" };
    const headers = request.headers as Record<string, unknown>;
    let eligible = false;
    if (principal.kind === "session") eligible = !!principal.sessionKey;
    else if (principal.kind === "device") eligible = !!principal.deviceId && (deps.principalLive?.(principal) ?? true);
    else if (principal.kind === "network") {
      eligible = !!principal.peerIp && (deps.networkTrust?.(principal.peerIp, headers) ?? false) && (deps.principalLive?.(principal) ?? true);
    }
    if (!eligible) return { ok: false, reason: "ineligible-principal" };
    if (principal.kind !== "session" && (forwardingHeaders || (isLoopbackAddress(request.ip) && !isLoopbackAddress(hostIp)))) {
      return { ok: false, reason: "relayed-mint" };
    }
    if (!pool.canServeHost(hostIp)) return { ok: false, reason: "host-not-bound" };
    return { ok: true };
  };


  /** Tier 3 (D5): reuse the principal's live pool listener or bind a new one; returns the mint response, or `null` to fall through. */
  const mintTier3 = async (
    request: FastifyRequest,
    m: {
      id: string;
      kind: "port" | "static";
      principal: CapabilityPrincipal;
      egress: LivePolicy["egress"];
      scripts: boolean;
      viewerId: string | undefined;
      exposure: "local-only" | "exposed";
      ancestors: string[];
      hostIp: string;
    },
    skip: { reason?: PoolSkip },
  ): Promise<LiveCapabilityMintResponse | null> => {
    const pool = deps.pool;
    if (!pool || !capabilities) return null;
    const opts = {
      kind: m.kind,
      policy: { egress: m.egress, scripts: m.scripts },
      viewerId: m.viewerId,
      exposure: m.exposure,
      localBound: isLocalBoundMint(request, m.principal),
    };
    const base = { tier: 3 as const, ancestors: m.ancestors };
    let fixed: { origin: string; originHost: string; poolPort: number };
    const reusable = capabilities.findReusable(m.id, m.principal, { ...opts, preview: { ...base, fixed: { origin: "", originHost: "", poolPort: 0 } } });
    if (reusable?.entry.poolPort !== undefined && reusable.entry.origin && reusable.entry.originHost) {
      fixed = { origin: reusable.entry.origin, originHost: reusable.entry.originHost, poolPort: reusable.entry.poolPort };
    } else {
      const alloc = await pool.allocate(principalKeyOf(m.principal), m.hostIp);
      if (!alloc.ok) {
        mintLog(request, "legacy", m.id, undefined, alloc.reason === "exhausted" ? "pool-exhausted" : alloc.reason, m.principal);
        skip.reason = alloc.reason;
        return null;
      }
      fixed = { origin: alloc.origin, originHost: alloc.originHost, poolPort: alloc.port };
    }
    const minted = capabilities.mint(m.id, m.principal, { ...opts, preview: { ...base, fixed } });
    const k = minted.poolPort !== undefined ? pool.issueK(minted.poolPort) : null;
    if (!k || !minted.origin) {
      skip.reason = "exhausted";
      return null; // the listener went away between allocation and mint: fall through
    }
    liveServerManager.use(m.id);
    mintLog(request, 3, m.id, undefined, "first-match", m.principal);
    return { success: true, ok: true, tier: 3, origin: minted.origin, path: `/?k=${k}`, expiresAt: minted.expiresAt, tokenId: minted.tokenId, policy: minted.policy };
  };

  // Port-target mints need `control`. The route itself sits at the raw-read
  // (`observe`) tier so an observe-tier viewer can mint a STATIC target; the
  // port-target rule is enforced here, including for a proof-less bare-local
  // caller under strict local proof (the observe tier admits it for reads).
  const portMintRefused = (request: FastifyRequest, reply: FastifyReply): boolean => {
    const getTrusted = deps.getTrustedNetworks ?? (() => []);
    const refusal = tierRefusalFor(request, "control", getTrusted, deps.localTrust);
    if (refusal) {
      sendTierRefusal(reply, "control");
      return true;
    }
    const r = request as { authVia?: string; isAuthenticated?: boolean };
    const tiered = r.authVia === "device" || r.authVia === "session";
    if (!tiered && !r.isAuthenticated && deps.localTrust?.strict()) {
      const headers = request.headers as Record<string, unknown>;
      const proven =
        isLocallyTrusted({ ip: request.ip, headers }, deps.localTrust) ||
        hasLocalCredential(headers) ||
        isTrustedSource(request.ip, headers, getTrusted(), deps.localTrust);
      if (!proven) {
        sendTierRefusal(reply, "control");
        return true;
      }
    }
    return false;
  };

  /** Which kind of registered target is `id`, or `null` when it is unknown. */
  const mintKindOf = (id: string): "port" | "static" | null => {
    if (liveServerManager.get(id)) return "port";
    return liveServerManager.getStatic(id) ? "static" : null;
  };

  // Register (or reuse) a loopback dev-server target. Returns the proxied path.
  // `addedBy:"preset"` (agent-declared, after the confirm chip) stays in memory.
  fastify.post<{ Body: { host?: unknown; port?: unknown; label?: unknown; addedBy?: unknown; sessionId?: unknown } }>(
    "/api/live-server/start",
    { preHandler: networkGuard },
    async (request, reply) => {
      const result = liveServerManager.start(asRecord(request.body));
      if (!result.ok) {
        reply.code(400);
        return { success: false, error: result.error } satisfies ApiResponse;
      }
      if (result.target.addedBy === "preset") {
        log("preset target registered", { id: result.target.id, host: result.target.host, port: result.target.port });
      }
      return { success: true, data: { ...result.target, path: result.path } } satisfies ApiResponse;
    },
  );

  // Register (or reuse) a static target for a file the raw file-read gate admits.
  // Same refusal status and body as `GET /api/file/raw`. In memory only; never listed.
  if (deps.staticGate) {
    const staticGate = deps.staticGate;
    const hasMarker =
      deps.hasMarker ??
      ((dir: string) => fs.existsSync(path.join(dir, "index.html")) || fs.existsSync(path.join(dir, "package.json")));
    /** Stat the admitted file, pick its root, refuse what the static branch would not serve, register. */
    const registerStatic = async (
      cwd: string,
      file: string,
    ): Promise<
      { ok: true; id: string; entry: string; root: string } | { ok: false; status: number; error: string }
    > => {
      const st = await fs.promises.stat(file).catch(() => null);
      if (!st) return { ok: false, status: 404, error: "file not found" };
      if (!st.isFile()) return { ok: false, status: 400, error: "not a file" };
      const root = resolveStaticRoot(cwd, file, hasMarker);
      const entry = staticEntry(root, file);
      if (entry === null) return { ok: false, status: 400, error: "this file cannot be served as a static preview" };
      const reg = liveServerManager.startStatic({ cwd, root });
      if (!reg.ok) return { ok: false, status: 400, error: reg.error };
      return { ok: true, id: reg.target.id, entry, root };
    };
    fastify.post<{ Body: { cwd?: unknown; path?: unknown } }>(
      "/api/live-server/start-static",
      { preHandler: networkGuard },
      async (request, reply) => {
        const body = asRecord(request.body);
        const cwd = typeof body.cwd === "string" ? body.cwd : undefined;
        const rel = typeof body.path === "string" ? body.path : undefined;
        const gate = await staticGate(cwd, rel, { disclosure: canDiscloseAccessPosture(request) });
        if (!gate.ok) {
          reply.code(gate.status);
          for (const [name, value] of Object.entries(gate.headers ?? {})) reply.header(name, value);
          return gate.body;
        }
        const reg = await registerStatic(cwd as string, gate.resolved);
        if (!reg.ok) {
          reply.code(reg.status);
          return { success: false, error: reg.error } satisfies ApiResponse;
        }
        const { id, entry, root } = reg;
        log("static target registered", { id, cwd, root });
        return { success: true, ok: true, id, entry, root };
      },
    );
  }

  // List the allowlist: persisted (user / legacy) and in-memory preset port targets.
  // Static targets are never listed.
  fastify.get(
    "/api/live-server/list",
    { preHandler: networkGuard },
    async () => {
      return { success: true, data: { servers: liveServerManager.list() } } satisfies ApiResponse;
    },
  );

  // Exposure posture (observe tier). The viewer reads it to decide whether scripts on a
  // restricted preview need the operator's explicit "Run scripts".
  fastify.get("/api/live-server/policy", { preHandler: networkGuard }, async () => {
    const state = deps.exposure?.current() ?? { exposure: "exposed" as const, epoch: 0 };
    let promptingEnabled = false;
    try {
      promptingEnabled = deps.promptingEnabled?.() === true;
    } catch {
      /* unreadable config → off */
    }
    return { success: true, ok: true, exposure: state.exposure, epoch: state.epoch, promptingEnabled };
  });

  // Remove a target from the allowlist. Its capability tokens die with it.
  fastify.delete<{ Params: { id: string } }>(
    "/api/live-server/:id",
    { preHandler: networkGuard },
    async (request) => {
      liveServerManager.remove(request.params.id);
      capabilities?.revokeByTarget(request.params.id);
      return { success: true } satisfies ApiResponse;
    },
  );

  registerReserveRoutes(fastify, liveServerManager, deps, portMintRefused);
  if (capabilities) {
    // Mint a per-preview capability path. Route tier is raw-read (`observe`); a PORT
    // target additionally needs `control` (checked in the handler). The policy is
    // fail-closed: absent/invalid egress → restricted, absent scripts → off, and on a
    // restricted open scripts need `local-only` exposure or the viewer's `runScripts`.
    // The preview frame is sandboxed (opaque origin) and carries no cookie, so the
    // viewer frames this path instead. Unknown target → 404, no token created.
    // See change: retire-trusted-networks-bypass (D5), improve-canvas-html-and-url-ux (D4, D5).
    fastify.post<{ Params: { id: string }; Body: Record<string, unknown> }>(
      "/api/live-server/:id/capability",
      { preHandler: networkGuard },
      async (request, reply) => {
        const id = request.params.id;
        const kind = mintKindOf(id);
        if (kind === null) {
          reply.code(404);
          return { success: false, error: "live-server target not found" } satisfies ApiResponse;
        }
        if (kind === "port" && portMintRefused(request, reply)) return reply;
        const body = asRecord(request.body);
        const exposure = deps.exposure?.current().exposure ?? "exposed";
        const egress: LivePolicy["egress"] = body.egress === "open" ? "open" : "restricted";
        const scripts = scriptsGranted(egress, exposure, body);
        const viewerId = isViewerId(body.viewerId) ? body.viewerId : undefined;
        const principal = capabilityPrincipalOf(request);
        // Tier selection from the RAW Host + socket peer (D1). Group 8 mints tier 5 (`/preview/<pid>/`); until
        // then a tier-5 outcome is the legacy capability path.
        const tierInput = {
          hostHeader: request.headers.host,
          socketPort: request.raw.socket?.localPort,
          genuinelyLocal: isLocallyTrusted({ ip: request.ip, headers: request.headers as Record<string, unknown> }),
          forwardingHeaders: hasProxyForwardingHeaders(request.headers as Record<string, unknown>),
          socketTls: (request.raw.socket as { encrypted?: boolean } | undefined)?.encrypted === true,
          originHeader: typeof request.headers.origin === "string" ? request.headers.origin : undefined,
          resolved: (deps.previewOrigins ?? getResolvedPreviewOrigins)(),
          accept: body.accept,
          kind,
        };
        // Tier 3 is for session, paired-device and (legacy trust mode) network-trust principals on a Host IP the bind address can answer (D5, D9).
        const hostIp = splitHostHeader(request.headers.host)?.hostname ?? "";
        const eligibility = poolEligibility(request, principal, hostIp, tierInput.forwardingHeaders);
        const poolEligible = eligibility.ok;
        let decision = selectMintTier({ ...tierInput, poolEligible });
        // `pool=<reason>` is logged when tier 3 WAS a candidate (an eligible principal would have got it) but was skipped.
        let poolSkip: PoolSkip | undefined;
        if (!eligibility.ok && selectMintTier({ ...tierInput, poolEligible: true }).tier === 3) poolSkip = eligibility.reason;
        if (decision.tier === 3 && deps.pool) {
          const skip: { reason?: PoolSkip } = {};
          const t3 = await mintTier3(request, { id, kind, principal, egress, scripts, viewerId, exposure, ancestors: decision.ancestors, hostIp: decision.hostIp }, skip);
          if (t3) return t3;
          poolSkip = skip.reason;
          decision = selectMintTier({ ...tierInput, poolEligible: false }); // pool exhausted / capped / bind failed: tier 4 or 5
        }
        const binding = decision.tier === 1 || decision.tier === 2 || decision.tier === 4 ? decision : undefined;
        if (decision.tier === "tier5" && deps.previewPaths) {
          const m = deps.previewPaths.mint(id, principal, {
            port: kind === "port" ? liveServerManager.get(id)?.port : undefined,
            policy: { egress, scripts },
            localBound: isLocalBoundMint(request, principal),
            exposure,
          });
          if (m.ok) {
            liveServerManager.use(id);
            mintLog(request, 5, id, m.pid, "first-match", principal, poolSkip);
            return {
              success: true,
              ok: true,
              tier: 5,
              path: `/preview/${m.pid}/`,
              expiresAt: m.expiresAt,
              tokenId: m.tokenId,
              policy: m.policy,
              ...(m.restartRequired ? { restartRequired: true } : {}),
            } satisfies LiveCapabilityMintResponse;
          }
          mintLog(request, "legacy", id, undefined, m.reason === "adoption-refused" ? "adoption-refused" : "pid-cap", principal); // at a cap: fall back to the legacy path below
        }
        const minted = capabilities.mint(id, principal, {
          kind,
          policy: { egress, scripts },
          viewerId,
          exposure,
          localBound: isLocalBoundMint(request, principal),
          ...(binding ? { preview: { tier: binding.tier, ancestors: binding.ancestors, buildOrigin: binding.buildOrigin } } : {}),
        });
        liveServerManager.use(id);
        const { token, tokenId, expiresAt, policy } = minted;
        if (binding && minted.origin) {
          mintLog(request, minted.tier, id, minted.token, "first-match", principal, poolSkip);
          // A site started under a tier-5 base: the frame must load THAT base on the capability origin (D7/D9). The minter
          // learns the pid, so it becomes a revocation-only holder (D-U7).
          const livePid = kind === "port" ? (deps.previewPaths?.currentPid(id) ?? null) : null;
          if (livePid) deps.previewPaths?.addRevocationHolder(livePid, principal);
          return {
            success: true,
            ok: true,
            tier: minted.tier,
            origin: minted.origin,
            path: "/",
            expiresAt,
            tokenId,
            policy,
            ...(livePid ? { base: `/preview/${livePid}/` } : {}),
          } satisfies LiveCapabilityMintResponse;
        }
        mintLog(request, "legacy", id, undefined, decision.reason ?? "no-match", principal, poolSkip);
        return {
          success: true,
          ok: true,
          tier: "legacy" as const,
          path: `/live/${id}/~c/${token}/`,
          expiresAt,
          tokenId,
          policy,
        } satisfies LiveCapabilityMintResponse;
      },
    );

    // Keepalive: extend a token's idle expiry without re-pointing the frame. Only the
    // minting principal may touch its own token. Raw-read tier (a static viewer's
    // keepalive must work for an observe-tier operator); it widens nothing.
    fastify.post<{ Params: { id: string }; Body: { tokenId?: unknown } }>(
      "/api/live-server/:id/touch",
      { preHandler: networkGuard },
      async (request, reply) => {
        const tokenId = asRecord(request.body).tokenId;
        const grant = typeof tokenId === "string" ? capabilities.findByTokenId(tokenId) : null;
        const who = principalKeyOf(capabilityPrincipalOf(request));
        if (!grant || grant.targetId !== request.params.id || !capabilities.touch(grant.tokenId, who)) {
          reply.code(404);
          return { success: false, ok: false, error: "capability not found" };
        }
        return { success: true, ok: true };
      },
    );

    if (deps.egress) registerEgressRoutes(fastify, { ...deps, egress: deps.egress, capabilities });
  }
}

/**
 * Reserve / release a stable tier-5 base (D9). `control` tier (the route tier plus the in-handler strict-local-proof check),
 * the port-target SSRF gate, and the decision lives here: no tier-5 viewer ⇒ `path: null`, nothing reserved.
 * See change: serve-live-previews-on-capability-origin (D9).
 */
function registerReserveRoutes(
  fastify: FastifyInstance,
  manager: LiveServerManager,
  deps: LiveServerRouteDeps,
  refused: (request: FastifyRequest, reply: FastifyReply) => boolean,
): void {
  const { previewPaths, hasTier5Viewer, networkGuard } = deps;
  if (!previewPaths || !hasTier5Viewer) return;
  fastify.post<{ Body: Record<string, unknown> }>("/api/live-server/preview-path", { preHandler: networkGuard }, async (request, reply) => {
    if (refused(request, reply)) return reply;
    const body = asRecord(request.body);
    let port: unknown = body.port;
    if (port === undefined && typeof body.targetId === "string") port = manager.get(body.targetId)?.port;
    const principal = capabilityPrincipalOf(request);
    const out = reservePreviewPath(
      { store: previewPaths, hasTier5Viewer, portRefusal: (p) => manager.portRefusal(p) },
      port,
      { key: principalKeyOf(principal), principal },
    );
    if (out.kind === "invalid-port") {
      reply.code(400);
      return { success: false, error: out.error } satisfies ApiResponse;
    }
    if (out.kind === "limit") {
      reply.code(429);
      return { success: false, error: "reservation_limit" } satisfies ApiResponse;
    }
    if (out.kind === "no-viewer") return { success: true, path: null, tier5Viewers: false };
    return { success: true, path: out.path, expiresAt: out.expiresAt, tier5Viewers: true };
  });
  fastify.delete<{ Params: { pid: string } }>("/api/live-server/preview-path/:pid", { preHandler: networkGuard }, async (request, reply) => {
    if (refused(request, reply)) return reply;
    const released = previewPaths.releaseReservation(request.params.pid, principalKeyOf(capabilityPrincipalOf(request)));
    if (!released) {
      reply.code(404); // unknown, foreign or already ADOPTED: only an unbound reservation can be released
      return { success: false, error: "reservation not found" } satisfies ApiResponse;
    }
    return { success: true };
  });
}

/** Everything the egress routes read: the route deps with the egress service and capability store present. */
type EgressRouteCtx = LiveServerRouteDeps & { egress: PreviewEgress; capabilities: LiveCapabilityStore };

/**
 * Egress (restricted previews). Reading a preview's blocked origins and widening it are control tier AND
 * only the token's MINTING principal: another device, even one holding control, is refused.
 */
function registerEgressRoutes(fastify: FastifyInstance, deps: EgressRouteCtx): void {
  const { networkGuard, capabilities, egress } = deps;
  const log = (event: string, fields?: Record<string, unknown>) => liveLog(deps.log, event, fields);
      /** The caller's own live token for `:id`, or a refusal already sent. */
      const ownTokenOf = (
        request: FastifyRequest,
        reply: FastifyReply,
        tokenId: unknown,
      ): ReturnType<LiveCapabilityStore["findByTokenId"]> => {
        const grant = typeof tokenId === "string" ? capabilities.findByTokenId(tokenId) : null;
        if (!grant || grant.targetId !== (request.params as { id: string }).id) {
          reply.code(404).send({ success: false, ok: false, error: "capability not found" });
          return null;
        }
        if (grant.minterKey !== principalKeyOf(capabilityPrincipalOf(request))) {
          log("egress refused", { reason: "not-minting-principal", tokenId: grant.tokenId });
          reply.code(403).send({ success: false, ok: false, error: "only the preview's owner may do that" });
          return null;
        }
        return grant;
      };
      const promptingOn = (): boolean => {
        try {
          return deps.promptingEnabled?.() === true;
        } catch {
          return false;
        }
      };

      fastify.get<{ Params: { id: string }; Querystring: { token?: unknown } }>(
        "/api/live-server/:id/egress",
        { preHandler: networkGuard },
        async (request, reply) => {
          const grant = ownTokenOf(request, reply, request.query.token);
          if (!grant) return reply;
          const view = await egress.view(grant, { own: requestOriginsOf(request) });
          return { success: true, ok: true, ...view, promptingEnabled: promptingOn() };
        },
      );

      /** A 400 refusal, logged without any capability. */
      const refuse = (reply: FastifyReply, tokenId: string, kind: "once" | "project", error: string) => {
        log("allow refused", { kind, reason: error, tokenId });
        reply.code(400);
        return { success: false, ok: false, error };
      };
      /** The canonical, grantable origin a body names, or the refusal text. */
      const grantableOrigin = (request: FastifyRequest, raw: unknown): { origin: string } | { error: string } => {
        const origin = typeof raw === "string" ? canonicalHttpsOrigin(raw) : null;
        if (!origin) return { error: "invalid origin" };
        return egress.isGrantable(origin, requestOriginsOf(request)) ? { origin } : { error: "origin cannot be allowed" };
      };

      // Allow an origin for ONE viewer (its re-mints included), nothing persisted.
      fastify.post<{ Params: { id: string }; Body: { tokenId?: unknown; viewerId?: unknown; origin?: unknown } }>(
        "/api/live-server/:id/allow-once",
        { preHandler: networkGuard },
        async (request, reply) => {
          const body = asRecord(request.body);
          const grant = ownTokenOf(request, reply, body.tokenId);
          if (!grant) return reply;
          const viewerId = body.viewerId;
          if (!isViewerId(viewerId)) return refuse(reply, grant.tokenId, "once", "invalid viewer");
          if (grant.viewerId !== viewerId) return refuse(reply, grant.tokenId, "once", "viewer does not own this preview");
          const named = grantableOrigin(request, body.origin);
          if ("error" in named) return refuse(reply, grant.tokenId, "once", named.error);
          capabilities.addAllowOnce(viewerId, named.origin);
          log("allow-once", { tokenId: grant.tokenId, origin: named.origin });
          return { success: true, ok: true };
        },
      );

      /** The route's reply for the registry's decision on a project-grant request. */
      const grantRequestReply = (reply: FastifyReply, tokenId: string, outcome: EgressGrantRequestOutcome) => {
        switch (outcome) {
          case "raised":
            return { success: true, ok: true };
          case "prompting-disabled":
            return { success: false, ok: false, reason: "prompting-disabled" };
          case "rate-limited":
            reply.code(429);
            return { success: false, ok: false, reason: "rate-limited" };
          case "not-promptable":
            return refuse(reply, tokenId, "project", "origin cannot be allowed");
          default:
            reply.code(503);
            return { success: false, ok: false, error: "could not ask right now" };
        }
      };

      /** A markup-detected, grantable origin of a static target that has a project, or the refusal text. */
      const projectGrantTarget = async (
        request: FastifyRequest,
        grant: NonNullable<ReturnType<LiveCapabilityStore["findByTokenId"]>>,
        rawOrigin: unknown,
      ): Promise<{ origin: string; projectKey: string } | { error: string }> => {
        const named = grantableOrigin(request, rawOrigin);
        if ("error" in named) return named;
        const projectKey = egress.projectKeyFor(grant);
        if (!projectKey) return { error: "this preview has no project" };
        const inMarkup = (await egress.markupOrigins(grant)).includes(named.origin);
        return inMarkup ? { origin: named.origin, projectKey } : { error: "origin was not found in the page markup" };
      };

      // "Allow for this project": on the operator's click, a deferred registry entry + the standard
      // dialog. Markup-detected origins of a STATIC target only (a page can forge runtime ones).
      fastify.post<{ Params: { id: string }; Body: { tokenId?: unknown; origin?: unknown } }>(
        "/api/live-server/:id/egress-grant-request",
        { preHandler: networkGuard },
        async (request, reply) => {
          const body = asRecord(request.body);
          const grant = ownTokenOf(request, reply, body.tokenId);
          if (!grant) return reply;
          const target = await projectGrantTarget(request, grant, body.origin);
          if ("error" in target) return refuse(reply, grant.tokenId, "project", target.error);
          if (!deps.requestEgressGrant || !promptingOn()) return { success: false, ok: false, reason: "prompting-disabled" };
          const channel = deps.channelOf?.(request) ?? request.ip;
          const outcome = await deps.requestEgressGrant({ ...target, channel });
          log("egress grant request", { tokenId: grant.tokenId, origin: target.origin, outcome });
          return grantRequestReply(reply, grant.tokenId, outcome);
        },
      );
}
