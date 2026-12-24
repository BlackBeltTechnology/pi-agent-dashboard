/**
 * Fastify plugin that registers OAuth auth routes and the onRequest hook.
 * Only registered when auth is configured.
 */

import crypto from "node:crypto";
import { getAppMountRegistry } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import type { AuthConfig, DashboardConfig } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import type { Principal } from "@blackbelt-technology/pi-dashboard-shared/identity.js";
import { isSafeLocalPath } from "@blackbelt-technology/pi-dashboard-shared/safe-local-path.js";
import type { Tier } from "@blackbelt-technology/pi-dashboard-shared/tiers.js";
import cookie from "@fastify/cookie";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { PUBLIC_PAIRING_PREFIXES } from "../routes/pairing-routes.js";
import {
  buildAuthorizeUrl,
  buildProviderRegistry,
  buildRedirectUri,
  classifyProviderConfig,
  COOKIE_NAME,
  ensureAuthSecret,
  exchangeCode,
  fetchUserInfo,
  idTokenGroups,
  isOpenEnrolment,
  isUserAllowed,
  openEnrolmentOf,
  parseAuthCookie,
  type ResolvedProvider,
  resolveGroupTier,
  resolveRedirectBase,
  signToken,
  type TokenPayload,
  verifyToken,
  warnOnInvalidRedirectBase,
} from "./auth.js";
import { auditLine } from "./audit-log.js";
import { isBypassed } from "./bypass-urls.js";
import { capabilityStampOf } from "./capability-stamp.js";
import { CSP_REPORT_POLICIES, cspReportPath } from "./csp-report-paths.js";
import { hasLocalCredential } from "./local-credential.js";
import type { LocalTrustContext } from "./local-proof.js";
import {
  isLocallyTrusted,
  isObserveApiRequest,
  isTrustedSource,
  needsLocalProof,
  PUBLIC_PLUGIN_CALLBACK_PATHS,
  parseGuardTarget,
} from "./localhost-guard.js";
import { noteNetworkOnlyAdmission } from "./network-trust-telemetry.js";
import { renderLoginPasskeySection } from "./passkey/passkey-pages.js";
import { registerPasskeyRoutes } from "./passkey/passkey-routes.js";
import { PASSKEY_PROVIDER, type PasskeyService } from "./passkey/passkey-service.js";
import { isSecureOrigin } from "./secure-origin.js";
import type { CoreWsRouteScope, TicketConsumption } from "./ws-ticket.js";

// Re-exported so the existing `auth-plugin.js` import surface is unchanged; the
// implementation moved to the leaf `bypass-urls.ts` so the universal network
// guard can share it without importing this plugin (cycle).
export { isBypassed };



/** Escape HTML special characters to prevent XSS in server-rendered pages. */
export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface AuthPluginOptions {
  authConfig: AuthConfig;
  port: number;
  /**
   * Merged trusted networks (top-level + auth.bypassHosts) — the BOOT list. Used
   * only as the embedder/test fallback when {@link readAdmissionTrustedNetworks}
   * is absent; the server always passes the live thunk.
   */
  resolvedTrustedNetworks?: string[];
  /**
   * The live, mode-dependent admission list (`[]` under `pair`), read PER
   * REQUEST by the bypass-host skip. No copy is held, so a mode switch or list
   * edit applies without a reload. See change: retire-trusted-networks-bypass (D1).
   */
  readAdmissionTrustedNetworks?: () => string[];
  /**
   * Told when a login session ends (`POST /auth/logout`), with the session
   * cookie value, so the live-preview capabilities it minted can be revoked.
   * See change: retire-trusted-networks-bypass (D5).
   */
  onSessionEnd?: (sessionCookie: string) => void;
  /** Local-IPC allowlist token granting genuine-local trust (D10). */
  localToken?: string;
  /** Strict local-proof context (`requireLocalProof`); absent ⇒ default behaviour. */
  localTrust?: LocalTrustContext;
  /**
   * Native passkey service (user directory + ceremonies). Configured from
   * `auth.passkeys` at register and every reload; inert unless enabled.
   * See change: add-passkey-user-auth.
   */
  passkeys?: PasskeyService;
  /**
   * Called synchronously at the END of every `_reloadAuth` (after the new state is
   * applied), so the server can close open sockets of a session the reload revoked.
   * A throw is logged at error level; the reload stays applied.
   * See change: close-security-map-high-findings (D3).
   */
  onAuthReloaded?: () => void;
}

/**
 * State parameter encoding: encodes the return URL + CSRF nonce.
 */
function encodeState(returnUrl: string, nonce: string): string {
  return Buffer.from(JSON.stringify({ returnUrl: sanitizeReturnUrl(returnUrl), nonce })).toString("base64url");
}

function decodeState(state: string): { returnUrl: string; nonce: string } {
  try {
    const parsed = JSON.parse(Buffer.from(state, "base64url").toString());
    return {
      returnUrl: sanitizeReturnUrl(parsed.returnUrl),
      nonce: typeof parsed.nonce === "string" ? parsed.nonce : "",
    };
  } catch {
    return { returnUrl: "/", nonce: "" };
  }
}

/**
 * Constrain a post-login redirect to a same-origin relative path. No extra
 * decode (Fastify already decoded the query): `%252F%252F` stays a literal
 * path. Anything else → `/`. See change: harden-trust-and-credential-boundaries (D1).
 */
export function sanitizeReturnUrl(raw: unknown): string {
  return isSafeLocalPath(raw) ? raw : "/";
}

const STATE_COOKIE = "pi_dash_oauth_state";

/** The only sink paths that skip the OAuth gate (exact match; see the `onRequest` hook). */
const CSP_SINK_PATHS: ReadonlySet<string> = new Set(CSP_REPORT_POLICIES.map(cspReportPath));

/** The MCP endpoints (mcp-server plugin): each verifies its own bearer token on every request. */
const MCP_PATHS: ReadonlySet<string> = new Set(["/mcp", "/mcp/observe", "/mcp/control"]);

/** Domain-separated key for the OAuth state cookie (never the JWT key). */
function stateKey(secret: string): Buffer {
  return crypto.createHmac("sha256", secret).update("pi-dashboard/oauth-state/v1").digest();
}

function stateMac(secret: string, nonce: string): string {
  return crypto.createHmac("sha256", stateKey(secret)).update(nonce).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

/** Verify the state cookie (`nonce.mac`) and return its nonce, or null. */
function readStateCookie(cookieValue: unknown, secret: string): string | null {
  if (typeof cookieValue !== "string") return null;
  const dot = cookieValue.indexOf(".");
  if (dot <= 0) return null;
  const nonce = cookieValue.slice(0, dot);
  return safeEqual(cookieValue.slice(dot + 1), stateMac(secret, nonce)) ? nonce : null;
}

/** One row of the login picker. `refused` = public IdP in open enrolment (no sign-in link). */
interface LoginPickerEntry {
  key: string;
  name: string;
  refused: boolean;
}

/**
 * Simple login page HTML with provider links. A refused provider is listed as a text
 * note (not colour-only) naming the remedy, without a sign-in link.
 */
function renderLoginPage(providers: LoginPickerEntry[], error?: string, returnUrl = "/", passkeySection = "", needsProof = false): string {
  const ret = encodeURIComponent(sanitizeReturnUrl(returnUrl));
  const providerLinks = providers
    .map((p) =>
      p.refused
        ? `<div role="note" style="margin:10px 0;padding:12px 14px;background:#0f172a;border:1px solid #475569;border-radius:8px;text-align:left;font-size:14px;line-height:1.45;"><strong>${escapeHtml(p.name)}</strong>: not configured for sign-in. Set <code>auth.allowedUsers</code> or <code>auth.groupTiers</code> in the dashboard config (Settings ▸ Security) to enable it.</div>`
        : `<a href="/auth/start/${p.key}?return=${ret}" style="display:block;margin:10px 0;padding:12px 24px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px;text-align:center;font-size:16px;">Sign in with ${p.name}</a>`,
    )
    .join("\n");

  const errorHtml = error
    ? `<div style="color:#ef4444;margin-bottom:16px;">${escapeHtml(String(error))}</div>`
    : "";
  // A bare-loopback tab the strict default refuses for want of proof: the remedy first, because
  // signing in is not what this browser is missing. See change: close-container-loopback-impersonation (D3).
  const proofHtml = needsProof
    ? `<div style="text-align:left;margin:0 0 20px;padding:12px 14px;background:#0f172a;border:1px solid #475569;border-radius:8px;font-size:14px;line-height:1.45;">This browser has not proven it is on the same machine as the dashboard. Run <code style="background:#334155;padding:2px 6px;border-radius:4px;">pi-dashboard open</code> in a terminal on that machine (or use the desktop app) to authorize it.</div>`
    : "";

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>PI Dashboard — Sign In</title>
<style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#0f172a;color:#e2e8f0;}
.card{background:#1e293b;padding:40px;border-radius:12px;max-width:400px;width:100%;text-align:center;}
h1{margin:0 0 24px;font-size:24px;}</style>
</head><body><div class="card"><h1>🔐 PI Dashboard</h1>${proofHtml}${errorHtml}${providerLinks}${providerLinks && passkeySection ? "<hr>" : ""}${passkeySection}</div></body></html>`;
}

/**
 * Access denied page HTML.
 */
function renderDeniedPage(email: string): string {
  const safeEmail = escapeHtml(email);
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>PI Dashboard — Access Denied</title>
<style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#0f172a;color:#e2e8f0;}
.card{background:#1e293b;padding:40px;border-radius:12px;max-width:400px;width:100%;text-align:center;}
h1{margin:0 0 16px;font-size:24px;color:#ef4444;}</style>
</head><body><div class="card"><h1>Access Denied</h1><p>The email <strong>${safeEmail}</strong> is not authorized to access this dashboard.</p>
<a href="/auth/login" style="color:#60a5fa;">Try a different account</a></div></body></html>`;
}

/**
 * 403 remedy page for a public IdP in open enrolment. Echoes no identity and no query
 * value; only the (escaped) configured provider name. See change:
 * close-security-map-high-findings (D3).
 */
function renderOpenEnrolmentPage(providerName: string): string {
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>PI Dashboard — Sign-in Not Configured</title>
<style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#0f172a;color:#e2e8f0;}
.card{background:#1e293b;padding:40px;border-radius:12px;max-width:480px;width:100%;text-align:center;}
h1{margin:0 0 16px;font-size:24px;color:#ef4444;}</style>
</head><body><div class="card"><h1>Sign-in Not Configured</h1><p><strong>${escapeHtml(providerName)}</strong> is a public identity provider and no one is allowed to sign in with it yet: <code>auth.allowedUsers</code> and <code>auth.groupTiers</code> are both empty, so any account on it would be admitted.</p>
<p>The operator must set <code>auth.allowedUsers</code> (or <code>auth.groupTiers</code>) in the dashboard config, for example in Settings ▸ Security.</p>
<a href="/auth/login" style="color:#60a5fa;">Back to sign in</a></div></body></html>`;
}

/**
 * Mirror the RESOLVED redirect base + winning tier to the server log at every
 * register/reload (D10). A remote operator whose OAuth is broken cannot obtain
 * a JWT to reach the diagnostics endpoint, so `~/.pi/dashboard/server.log` has
 * to answer "which value actually won" with no HTTP at all.
 * See change: config-override-oauth-redirect-base.
 */
function logResolvedRedirectBase(port: number, override?: string): void {
  const { base, source } = resolveRedirectBase(port, override);
  console.log(`🔐 OAuth redirect base: ${base} (source: ${source})`);
}

/** What `registerAuthPlugin` hands back to the caller. */
export interface AuthPluginHandle {
  /**
   * Live: does the CURRENT OAuth provider registry hold a provider with a
   * non-empty `clientId` (one without cannot complete a login)? Reads the
   * registry at call time, so a `_reloadAuth` is reflected.
   * See change: surface-operate-required-remedy.
   */
  hasUsableOAuthProvider: () => boolean;
  /**
   * Live: must a cookie session issued by `provider` (the JWT `provider` claim) be
   * rejected? True when the claim is missing/empty/non-string, the key is no longer a
   * configured provider, or it is a public IdP in open enrolment. Decided from CONFIG,
   * never discovery. Passkey sessions never reach it (`effectiveSessionTier`).
   * See change: close-security-map-high-findings (D3).
   */
  isSessionProviderRejected: (provider: unknown) => boolean;
}

/** Identity-plane facts `buildLoginAvailable` reads. */
export interface LoginIdentitySource {
  enforced: () => boolean;
  /** Registered browser-login descriptors (counted only while enforced). */
  loginConfigs: () => readonly unknown[];
}

/**
 * Compose the live "is a usable login method configured" check (drives the
 * `sign-in` remedy) from its three sources. `oauth` is `null` when the auth
 * plugin is not registered. Every source is read at call time — never capture
 * the result. See change: surface-operate-required-remedy.
 */
export function buildLoginAvailable(
  oauth: (() => boolean) | null,
  passkeys: { isEnabled(): boolean } | null | undefined,
  identity: LoginIdentitySource,
): () => boolean {
  return () =>
    oauth?.() === true ||
    passkeys?.isEnabled() === true ||
    (identity.enforced() && identity.loginConfigs().length > 0);
}

export async function registerAuthPlugin(
  fastify: FastifyInstance,
  options: AuthPluginOptions,
): Promise<AuthPluginHandle> {
  const { authConfig, port, resolvedTrustedNetworks, localToken, localTrust, passkeys } = options;
  const readBypassHosts =
    options.readAdmissionTrustedNetworks ?? (() => resolvedTrustedNetworks ?? authConfig.bypassHosts ?? []);
  passkeys?.configure(authConfig);

  // Mutable auth state — can be rebuilt at runtime via reloadAuth()
  const authState = {
    secret: ensureAuthSecret(authConfig),
    providerRegistry: await buildProviderRegistry(authConfig.providers),
    // CONFIGURED providers (not the registry): classification and warnings must not
    // depend on OIDC discovery succeeding. See change: close-security-map-high-findings (H8).
    providers: authConfig.providers,
    allowedUsers: authConfig.allowedUsers,
    bypassUrls: authConfig.bypassUrls ?? [],
    redirectBaseUrl: authConfig.redirectBaseUrl,
    groupTiers: authConfig.groupTiers,
  };

  warnOnInvalidRedirectBase(authState.redirectBaseUrl);
  logResolvedRedirectBase(port, authState.redirectBaseUrl);

  // A public IdP in open enrolment is REFUSED at login; any other provider with no
  // allowlist/group map admits every account of its issuer. Both are visible in the log.
  // See change: close-security-map-high-findings (D3).
  const isRefusedProvider = (key: string): boolean =>
    Object.hasOwn(authState.providers, key) &&
    classifyProviderConfig(key, authState.providers[key]) === "public" &&
    isOpenEnrolment(authState.allowedUsers, authState.groupTiers);
  const logOpenEnrolment = (): void => {
    for (const { provider, mode } of openEnrolmentOf(authState.providers, authState.allowedUsers, authState.groupTiers)) {
      const key = JSON.stringify(provider);
      console.warn(
        mode === "refused"
          ? `⚠️  OAuth provider ${key} is a public identity provider in open enrolment: login is REFUSED until auth.allowedUsers or auth.groupTiers is set. Review Settings ▸ Users and Settings ▸ Paired devices for entries created while sign-in was open.`
          : `⚠️  OAuth provider ${key} is in open enrolment: auth.allowedUsers and auth.groupTiers are both empty, so every account of its issuer is admitted at operate tier. Set auth.allowedUsers or auth.groupTiers to restrict it.`,
      );
    }
  };
  logOpenEnrolment();

  // Created before the early return below so a provider-less install still gets a
  // function (it reads false, and stays false: that path installs no reload hook).
  const handle: AuthPluginHandle = {
    hasUsableOAuthProvider: () =>
      [...authState.providerRegistry.values()].some(
        (p) => typeof p.clientId === "string" && p.clientId.trim().length > 0,
      ),
    isSessionProviderRejected: (provider) =>
      typeof provider !== "string" ||
      provider.length === 0 ||
      !Object.hasOwn(authState.providers, provider) ||
      isRefusedProvider(provider),
  };

  if (authState.providerRegistry.size === 0 && !passkeys?.isEnabled()) {
    console.warn("Auth configured but no providers resolved — auth disabled");
    return handle;
  }

  // Expose reload function on the fastify instance for runtime config updates
  // The bypass-host list is NOT reloaded here: the hook reads the live admission
  // list per request (`readAdmissionTrustedNetworks`), so a reload has no copy to
  // refresh. The second argument is accepted for caller compatibility only.
  // See change: retire-trusted-networks-bypass (D1).
  (fastify as any)._reloadAuth = async (newConfig: AuthConfig, _fullConfig?: DashboardConfig) => {
    authState.secret = ensureAuthSecret(newConfig);
    authState.providerRegistry = await buildProviderRegistry(newConfig.providers);
    authState.providers = newConfig.providers;
    authState.allowedUsers = newConfig.allowedUsers;
    authState.bypassUrls = newConfig.bypassUrls ?? [];
    authState.redirectBaseUrl = newConfig.redirectBaseUrl;
    authState.groupTiers = newConfig.groupTiers;
    passkeys?.configure(newConfig);
    warnOnInvalidRedirectBase(authState.redirectBaseUrl);
    logResolvedRedirectBase(port, authState.redirectBaseUrl);
    const names = Array.from(authState.providerRegistry.values()).map((p) => p.name);
    console.log(`🔐 Auth reloaded with providers: ${names.join(", ")}`);
    logOpenEnrolment();
    // Synchronous, last: the new state is already applied, so a throwing sweep neither
    // rolls it back nor rejects the reload (G9). See change: close-security-map-high-findings (D3).
    try {
      options.onAuthReloaded?.();
    } catch (err) {
      console.error("[auth] onAuthReloaded failed; revoked sockets may still be open:", err);
    }
  };

  // Live open-enrolment posture for `GET /api/auth/diagnostics` (config-derived, from the
  // LIVE authState — not config.json). See change: close-security-map-high-findings (D3).
  (fastify as any)._authOpenEnrolment = () =>
    openEnrolmentOf(authState.providers, authState.allowedUsers, authState.groupTiers);

  // Tag requests with authentication status (read by createNetworkGuard).
  // May already be decorated by the bearer branch registered earlier.
  if (!fastify.hasRequestDecorator?.("isAuthenticated")) {
    fastify.decorateRequest("isAuthenticated", false);
  }

  // Cookie support is registered once at server level (server.ts, D0). Fall back
  // only when this plugin is mounted on a bare instance (tests / embedders).
  if (!fastify.hasRequestDecorator?.("cookies")) await fastify.register(cookie);

  // Set the signed OAuth state cookie and return the nonce to embed in `state`.
  const issueState = (request: FastifyRequest, reply: FastifyReply): string => {
    const nonce = crypto.randomBytes(16).toString("hex");
    const { base } = resolveRedirectBase(port, authState.redirectBaseUrl);
    reply.setCookie(STATE_COOKIE, `${nonce}.${stateMac(authState.secret, nonce)}`, {
      path: "/auth/",
      httpOnly: true,
      secure: isSecureOrigin(request, base.startsWith("https:")),
      sameSite: "lax", // the IdP callback is a cross-site top-level GET
      maxAge: 600,
    });
    return nonce;
  };

  // `request.protocol` is ALWAYS "http" behind a reverse proxy, because
  // Fastify is deliberately not configured with `trustProxy` — enabling it
  // would let `X-Forwarded-For` drive `request.ip`, which both authorization
  // bypasses read (see forwarded-ip-trust.test.ts). So derive the flag from
  // the resolved public origin, which is operator-stated config that no
  // request header can influence.
  // See change: config-override-oauth-redirect-base (design D14).
  // `Secure` = `isSecureOrigin(request, …)`: TLS socket || https base || loopback
  // socket peer + Host equal to a live https tunnel origin (never a header).
  // See change: harden-auth-credentials (D3).
  const setSessionCookie = (request: FastifyRequest, reply: FastifyReply, token: string): void => {
    const { base: publicBase } = resolveRedirectBase(port, authState.redirectBaseUrl);
    reply.setCookie(COOKIE_NAME, token, {
      path: "/",
      httpOnly: true,
      secure: isSecureOrigin(request, publicBase.startsWith("https:")),
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60, // 7 days in seconds
    });
  };

  /**
   * Session liveness + effective tier for a verified JWT. A passkey session's
   * tier is the directory's CURRENT tier (null ⇒ revoked/disabled ⇒ not
   * authenticated); any other session keeps its claim (`operate` when absent).
   * See change: add-passkey-user-auth (D4).
   */
  const effectiveTier = (payload: TokenPayload): Tier | null => effectiveSessionTier(payload, passkeys, handle.isSessionProviderRejected);

  /** Refusal bookkeeping: audit (never throws) + the remedy page. No identity is read. */
  const refuseOpenEnrolment = (request: FastifyRequest, reply: FastifyReply, providerKey: string) => {
    try {
      auditLine("oauth", "login_refused", { provider: providerKey, reason: "open_enrolment", ip: request.ip });
    } catch {
      // fail-open: a broken sink must not turn the refusal into a 500
    }
    const name = authState.providerRegistry.get(providerKey)?.name ?? authState.providers[providerKey]?.name ?? providerKey;
    return reply.code(403).type("text/html").send(renderOpenEnrolmentPage(name));
  };

  if (passkeys) {
    registerPasskeyRoutes(fastify, {
      service: passkeys,
      issueSession: (reply, user) =>
        setSessionCookie(
          reply.request,
          reply,
          signToken({ sub: user.id, name: user.name, username: user.name, provider: PASSKEY_PROVIDER, tier: user.tier }, authState.secret),
        ),
    });
  }

  // ─── Auth Routes ────────────────────────────────────────────────────────

  // GET /auth/login — provider picker or auto-redirect
  fastify.get("/auth/login", async (request, reply) => {
    // Login-capable providers plus any refused one (listed as a note; a discovery-failed
    // public provider is never in the registry but is still refused).
    const providers: LoginPickerEntry[] = Array.from(authState.providerRegistry.values()).map((p) => ({
      key: p.key,
      name: p.name,
      refused: isRefusedProvider(p.key),
    }));
    for (const key of Object.keys(authState.providers)) {
      if (!authState.providerRegistry.has(key) && isRefusedProvider(key)) {
        providers.push({ key, name: authState.providers[key]?.name ?? key, refused: true });
      }
    }
    const error = (request.query as any)?.error;
    const passkeysOn = passkeys?.isEnabled() === true;
    // A bare-loopback request the strict default refuses for want of proof must see the remedy, not be
    // bounced to a provider whose sign-in would not help it. See change: close-container-loopback-impersonation (D3).
    const needsProof = needsLocalProof(request as unknown as { ip: string; headers: unknown; isAuthenticated?: boolean }, localTrust);

    // With passkeys enabled the picker always renders: both options are offered.
    if (providers.length === 1 && !error && !passkeysOn && !needsProof) {
      // Auto-redirect to single provider
      const p = providers[0];
      // A single refused provider is never an IdP bounce: return the remedy page.
      const resolved = authState.providerRegistry.get(p.key);
      if (p.refused || !resolved) return refuseOpenEnrolment(request, reply, p.key);
      const redirectUri = buildRedirectUri(p.key, port, authState.redirectBaseUrl);
      const returnUrl = sanitizeReturnUrl((request.query as any)?.return);
      const state = encodeState(returnUrl, issueState(request, reply));
      const url = buildAuthorizeUrl(resolved, redirectUri, state);
      return reply.redirect(url);
    }

    const returnUrl = sanitizeReturnUrl((request.query as any)?.return);
    const section = passkeysOn && passkeys ? renderLoginPasskeySection(passkeys.rpContext(), returnUrl) : "";
    return reply.type("text/html").send(renderLoginPage(providers, error, returnUrl, section, needsProof));
  });

  // GET /auth/start/:provider — redirect to provider's authorize URL
  fastify.get("/auth/start/:provider", async (request, reply) => {
    const providerKey = (request.params as any).provider;
    // Refusal first: no IdP round trip, and a discovery-failed public provider is refused too.
    if (isRefusedProvider(providerKey)) return refuseOpenEnrolment(request, reply, providerKey);
    const provider = authState.providerRegistry.get(providerKey);
    if (!provider) {
      return reply.code(404).send({ error: "Unknown provider" });
    }
    const redirectUri = buildRedirectUri(providerKey, port, authState.redirectBaseUrl);
    const returnUrl = sanitizeReturnUrl((request.query as any)?.return);
    const state = encodeState(returnUrl, issueState(request, reply));
    const url = buildAuthorizeUrl(provider, redirectUri, state);
    return reply.redirect(url);
  });

  // GET /auth/callback/:provider — OAuth callback
  fastify.get("/auth/callback/:provider", async (request, reply) => {
    const providerKey = (request.params as any).provider;
    const provider = authState.providerRegistry.get(providerKey);
    const refused = isRefusedProvider(providerKey);
    if (!provider && !refused) {
      return reply.code(404).send({ error: "Unknown provider" });
    }

    const query = request.query as any;
    const code = query.code;
    const stateParam = query.state || "";

    reply.clearCookie(STATE_COOKIE, { path: "/auth/" });

    if (!code) {
      return reply.redirect("/auth/login?error=Missing+authorization+code");
    }

    // CSRF / code-injection defence: the state nonce must match the signed
    // cookie set at authorize time, BEFORE any code exchange. The state cookie
    // is single-use: cleared on every outcome.
    const cookieNonce = readStateCookie((request.cookies as any)?.[STATE_COOKIE], authState.secret);
    const decoded = decodeState(stateParam);
    if (!cookieNonce || !decoded.nonce || !safeEqual(cookieNonce, decoded.nonce)) {
      return reply.redirect("/auth/login?error=Invalid+login+state");
    }

    // Open enrolment on a public IdP: refuse AFTER the state check, BEFORE any
    // code exchange (the token endpoint is never contacted).
    if (refused || !provider) return refuseOpenEnrolment(request, reply, providerKey);

    const redirectUri = buildRedirectUri(providerKey, port, authState.redirectBaseUrl);
    const tokens = await exchangeCode(provider, code, redirectUri);
    if (!tokens) {
      return reply.redirect("/auth/login?error=Token+exchange+failed");
    }

    const userInfo = await fetchUserInfo(provider, tokens.accessToken);
    if (!userInfo) {
      return reply.redirect("/auth/login?error=Failed+to+fetch+user+info");
    }

    if (!isUserAllowed(userInfo.email, userInfo.username, authState.allowedUsers)) {
      return reply.code(403).type("text/html").send(renderDeniedPage(userInfo.email));
    }

    // `auth.groupTiers` configured ⇒ highest matching group's tier; no match ⇒
    // refused (fail closed). Unconfigured ⇒ `operate`. See change:
    // add-passkey-user-auth (D4).
    // Groups from the ID token (e.g. Keycloak's default mapper) ∪ userinfo.
    const idGroups = idTokenGroups(tokens.idToken, provider.clientId);
    const groups = idGroups || userInfo.groups ? [...(idGroups ?? []), ...(userInfo.groups ?? [])] : undefined;
    const tier = resolveGroupTier(groups, authState.groupTiers);
    if (!tier) {
      return reply.code(403).type("text/html").send(renderDeniedPage(userInfo.email));
    }

    const token = signToken(
      { sub: userInfo.email, name: userInfo.name, username: userInfo.username, provider: providerKey, tier },
      authState.secret,
    );

    const { returnUrl } = decoded;
    setSessionCookie(request, reply, token);

    return reply.redirect(returnUrl);
  });

  // POST /auth/logout
  fastify.post("/auth/logout", async (request, reply) => {
    const sessionCookie = (request.cookies as Record<string, string | undefined> | undefined)?.[COOKIE_NAME];
    if (sessionCookie) options.onSessionEnd?.(sessionCookie);
    reply.clearCookie(COOKIE_NAME, { path: "/" });
    return reply.redirect("/auth/login");
  });

  // GET /auth/status — no auth required
  fastify.get("/auth/status", async (request, reply) => {
    const cookieToken = (request.cookies as any)?.[COOKIE_NAME];
    if (cookieToken) {
      const payload = verifyToken(cookieToken, authState.secret);
      const tier = payload ? effectiveTier(payload) : null;
      if (payload && tier) {
        return {
          authenticated: true,
          user: { name: payload.name, email: payload.sub, provider: payload.provider, tier },
        };
      }
    }
    return { authenticated: false };
  });

  /**
   * Verify the dashboard session cookie and, when valid, tag the request as a
   * signed-in session. Never refuses. `none` = no cookie, `rejected` = invalid.
   */
  const tagSessionCookie = (request: FastifyRequest): "session" | "rejected" | "none" => {
    const cookieToken = (request.cookies as any)?.[COOKIE_NAME];
    if (!cookieToken) return "none";
    const payload = verifyToken(cookieToken, authState.secret);
    const tier = payload ? effectiveTier(payload) : null;
    if (!payload || !tier) return "rejected";
    (request as any).isAuthenticated = true;
    // Additive marker: a dashboard login session (vs a device bearer).
    // `operatorGuard` on the token-mint route admits exactly this kind.
    (request as any).authVia = "session";
    // The verified payload, so a live-preview capability minted from this
    // request can re-check the session's liveness at every use.
    (request as any).sessionPayload = payload;
    // Session tier for the route-tier gate. A JWT without the claim
    // predates it and keeps full access. See change: add-passkey-user-auth (D4).
    (request as any).principalTier = tier;
    return "session";
  };

  // ─── onRequest Hook ─────────────────────────────────────────────────────

  fastify.addHook("onRequest", async (request: FastifyRequest, reply: FastifyReply) => {
    // Already authenticated by a prior branch (e.g. the bearer device-auth
    // hook registered before this plugin). One OR branch — D7.
    if ((request as any).isAuthenticated) return;

    // Genuine same-host bypass: loopback AND no proxy-forwarding header, or a
    // valid local-IPC token. A tunnel arriving as 127.0.0.1 (with a forwarding
    // header) is NOT exempted (D10, narrowed).
    if (isLocallyTrusted({ ip: request.ip, headers: request.headers as Record<string, unknown> }, localTrust)) return;
    // Strict observe exception: bare local may still READ observe-tier REST routes.
    if (
      localTrust?.strict() &&
      isLocallyTrusted({ ip: request.ip, headers: request.headers as Record<string, unknown> })
    ) {
      // Recognise a signed-in session FIRST (tag only: never refuses, never clears a cookie on
      // these routes), so a signed-in loopback tab is `isAuthenticated` on observe routes and is
      // not shown the proof banner. See change: close-container-loopback-impersonation (D3).
      tagSessionCookie(request);
      if (isObserveApiRequest(request)) return;
    }
    if (localToken && hasLocalCredential(request.headers)) return;

    // Skip auth routes
    if (request.url.startsWith("/auth/")) return;

    // Skip plugin OAuth return endpoints (GET only, exact path, BOTH views of the target): the consenting
    // browser may have no dashboard session; the route only accepts a pending sign-in's own `state`.
    // See change: add-google-connect (D12b).
    if (request.method === "GET") {
      const t = parseGuardTarget(request.url);
      if (t && PUBLIC_PLUGIN_CALLBACK_PATHS.has(t.raw) && PUBLIC_PLUGIN_CALLBACK_PATHS.has(t.resolved)) return;
    }

    // Skip the baseline CSP report sink: signed-out pages (login, passkey) must be able to report.
    // Exactly `POST` on the three policy paths (query ignored) — no prefix match, nothing else widens.
    // See change: harden-cors-and-csp-reporting (D8).
    if (request.method === "POST" && CSP_SINK_PATHS.has(request.url.split("?", 1)[0] ?? "")) return;

    // Skip the MCP endpoints for a genuinely-local caller: a pi session presents a per-session token that
    // only the plugin can verify, not local proof (hence no `localTrust` here). Exactly `POST` on the exact paths; a relayed or off-box caller stays
    // behind sign-in (a paired device already passed the bearer hook). The request stays UNauthenticated.
    // See change: fix-mcp-oauth-gate.
    if (
      request.method === "POST" &&
      MCP_PATHS.has(request.url.split("?", 1)[0] ?? "") &&
      isLocallyTrusted({ ip: request.ip, headers: request.headers as Record<string, unknown> })
    ) {
      return;
    }

    // Skip PUBLIC device-facing pairing routes (a pairing device has no
    // credential yet; these are gated by the one-time code + approval).
    if (PUBLIC_PAIRING_PREFIXES.some((p) => request.url.startsWith(p))) return;

    // Skip health endpoint (public) — but still tag a valid session cookie, so the
    // health disclosure predicate (`canDiscloseAccessPosture`) sees a signed-in
    // off-box browser. Tagging only: health never refuses. See change: add-acme-dns01-certs.
    if (request.url.split("?", 1)[0] === "/api/health") {
      tagSessionCookie(request);
      return;
    }

    // Skip the identity-plane pre-auth login descriptor (D16): an
    // unauthenticated browser must read it BEFORE it holds a token. It
    // discloses nothing when the resolver is inert.
    if (request.url.startsWith("/api/identity/login-config")) return;

    // Skip /v1/* — proxy auth gate handles those
    if (request.url.startsWith("/v1/")) return;

    // Skip `ctx.serveApp` mounts (`/apps/<appId>/…`): a trusted plugin's static, extension-
    // allowlisted app shell carrying no data, so a phone loads it without signing in. Matched
    // against the mount registry (exact ids), never a loose `/apps/` prefix.
    // See change: add-plugin-capability-routes (D5).
    if (getAppMountRegistry().isMountPath(request.url)) return;

    // Skip a request the capability hook accepted (a trusted plugin's verifier said yes for this GET/HEAD
    // under its own prefix). Read from the stamp; the verifier is never called here.
    // See change: add-plugin-capability-routes (D1).
    if (capabilityStampOf(request)) return;

    // Skip configured bypass URL prefixes
    if (isBypassed(request.url, authState.bypassUrls)) return;

    // Validate JWT cookie — BEFORE the bypass-host skip, so a signed-in browser
    // on a listed network is tagged `authVia = "session"` (and never counted as
    // network-only) instead of being skipped unauthenticated. Admission is
    // unchanged. See change: retire-trusted-networks-bypass (D3).
    const cookie = tagSessionCookie(request);
    if (cookie === "session") return;
    const cookieRejected = cookie === "rejected";

    // Skip configured bypass hosts (trusted source IPs) — the live admission
    // list, empty under `pair`. A relayed-loopback peer (tunnel agent) is never
    // a trusted source. The skip leaves the request UNauthenticated, so the
    // network guard counts it (not this hook) and today's behaviour holds: an
    // invalid cookie on a bypass host is NOT cleared. See change:
    // fix-trusted-network-tunnel-bypass (D1), retire-trusted-networks-bypass (D1, D3).
    if (isTrustedSource(request.ip, request.headers as Record<string, unknown>, readBypassHosts(), localTrust)) return;

    // Invalid/expired — clear cookie
    if (cookieRejected) reply.clearCookie(COOKIE_NAME, { path: "/" });

    // Not authenticated — redirect or 401
    const accept = request.headers.accept || "";
    if (accept.includes("text/html")) {
      const returnUrl = encodeURIComponent(request.url);
      return reply.redirect(`/auth/login?return=${returnUrl}`);
    }
    return reply.code(401).send({ error: "Authentication required" });
  });

  const providerNames = Array.from(authState.providerRegistry.values()).map((p) => p.name);
  console.log(`🔐 Auth enabled with providers: ${providerNames.join(", ")}`);
  return handle;
}

/**
 * Session liveness + effective tier for a VERIFIED session JWT — the one rule
 * the REST hook, `/auth/status` and the browser-WS gate share. A passkey
 * session's tier is the directory's CURRENT tier (null ⇒ revoked / passkeys
 * disabled ⇒ not authenticated); any other session keeps its claim, `operate`
 * when absent (pre-claim JWT). See change: add-passkey-user-auth (D4).
 *
 * `isSessionProviderRejected` (the live accessor on the auth handle) rejects an OAuth
 * session of a removed provider or of a public IdP in open enrolment.
 */
export function effectiveSessionTier(
  payload: TokenPayload,
  passkeys?: PasskeyService,
  isSessionProviderRejected?: (provider: unknown) => boolean,
): Tier | null {
  if (payload.provider === PASSKEY_PROVIDER) return passkeys?.sessionTier(payload) ?? null;
  // An OAuth session whose provider was removed, or is now a refused public IdP, is not
  // authenticated (also a missing/non-string `provider` claim: fail closed, G14).
  // See change: close-security-map-high-findings (D3).
  if (isSessionProviderRejected?.(payload.provider)) return null;
  return payload.tier ?? "operate";
}

/**
 * Validate auth for a WebSocket upgrade request.
 * Returns true if the request is allowed, false if it should be rejected.
 */
export function validateWsUpgrade(
  cookieHeader: string | undefined,
  remoteAddress: string,
  secret: string,
  trustedNetworks: string[] = [],
  opts?: {
    /** Ephemeral single-use ticket (D11); the durable bearer never rides WS. */
    ticket?: string | null;
    scope?: CoreWsRouteScope | null;
    consumeTicket?: (ticket: string, scope: CoreWsRouteScope) => boolean;
    /** Upgrade request headers (for proxy-hop detection + local token). */
    headers?: Record<string, unknown>;
    /** Local-IPC allowlist token. */
    localToken?: string;
    /** Strict local-proof context (`requireLocalProof`). */
    localTrust?: LocalTrustContext;
  },
): boolean {
  // Genuine same-host origin, or a valid local-IPC token. A tunnel presenting
  // as loopback (with a forwarding header) is NOT trusted here (D10, narrowed).
  if (isLocallyTrusted({ ip: remoteAddress, headers: opts?.headers }, opts?.localTrust)) return true;
  if (opts?.localToken && hasLocalCredential(opts.headers)) return true;
  // Cross-origin device auth: a valid single-use ticket minted from an
  // authenticated REST call. The upgrade is refused unless it validates, so no
  // authenticated socket exists before auth (no TOCTOU). F6: only the ephemeral
  // ticket — never the durable bearer — may ride the WS.
  if (opts?.consumeTicket && opts.scope) {
    if (opts.ticket && opts.consumeTicket(opts.ticket, opts.scope)) return true;
  }
  const token = parseAuthCookie(cookieHeader);
  if (token && verifyToken(token, secret) !== null) return true;
  // The network match comes LAST so a credential-bearing upgrade is never
  // classified as network-only. `trustedNetworks` is the live admission list
  // (empty under `pair`). See change: retire-trusted-networks-bypass (D3).
  if (isTrustedSource(remoteAddress, opts?.headers, trustedNetworks, opts?.localTrust)) {
    noteNetworkOnlyAdmission({ ip: remoteAddress });
    return true;
  }
  return false;
}

/** Result of an identity-aware WS upgrade authorization (§9.2/§9.3). */
export interface WsUpgradeAuthResult {
  ok: boolean;
  /** Human principal bound to the consumed ticket, when one rode it. */
  principal?: Principal;
  /** The principal's own expiry (ms epoch) — bounds the socket lifetime (§9.4). */
  principalExpiresAt?: number;
  /**
   * Set ONLY when the login-session cookie is what admitted the upgrade, so
   * the socket can be tier-gated (genuine-local / trusted / ticket sockets
   * are exempt, as on REST). See change: add-passkey-user-auth.
   */
  session?: TokenPayload;
  /**
   * The paired device that minted the consumed ticket, when it carried one (a device-bearer REST
   * caller). The socket is tagged with it so a revoke can close it. See change: device-key-mutual-check (D7).
   */
  deviceId?: string;
}

/**
 * Identity-aware WS upgrade authorization (openspec §9.2–§9.3 / design D12).
 *
 * A superset of {@link validateWsUpgrade} that (a) surfaces the principal bound
 * to a consumed ticket and (b) supports an identity-ticket-ONLY mode. Kept as a
 * sibling so the many boolean `validateWsUpgrade` call sites/tests are
 * untouched.
 *
 * Identity mode (`requireIdentityTicket`, set when the resolver is active AND
 * the scope is `browser`): ONLY a principal-bearing single-use ticket
 * authorizes. Cookie, local-IPC token, genuine-local, trusted-network, and
 * no-ticket upgrades are ALL refused — a browser socket never exists without a
 * human identity. Otherwise the legacy allowances apply unchanged, additionally
 * surfacing a ticket principal when one is present.
 *
 * `secret` null/undefined ⇒ no-auth mode (the cookie branch is skipped),
 * mirroring the server's no-`authConfig.secret` upgrade branch.
 */
export function authorizeWsUpgrade(opts: {
  cookieHeader?: string;
  remoteAddress: string;
  secret?: string | null;
  trustedNetworks?: string[];
  ticket?: string | null;
  scope?: CoreWsRouteScope | null;
  consumeTicket?: (ticket: string, scope: CoreWsRouteScope) => TicketConsumption;
  headers?: Record<string, unknown>;
  localToken?: string;
  localTrust?: LocalTrustContext;
  requireIdentityTicket?: boolean;
  /**
   * A VALIDATED live-preview capability for this upgrade's `/live/<id>/~c/<token>/`
   * path (the caller validated it against the store). Honoured for the `live`
   * scope only — never `/ws`, `/ws/terminal/*`, `/ws/bridge`. Under the identity
   * floor only a capability minted by an identity principal passes.
   * See change: retire-trusted-networks-bypass (D5).
   */
  liveCapability?: { identity?: Principal; identityExpiresAt?: number } | null;
  /**
   * Extra liveness check for a cookie session (passkey sessions re-read the
   * directory: a revoked user's cookie opens no socket). Absent ⇒ any valid
   * JWT. See change: add-passkey-user-auth (D4).
   */
  isSessionLive?: (payload: TokenPayload) => boolean;
  /**
   * Is the device a consumed ticket names still active? A ticket minted before the device was revoked
   * is refused at upgrade (the ticket is spent either way). Absent ⇒ no check.
   * See change: device-key-mutual-check (D7).
   */
  isDeviceActive?: (deviceId: string) => boolean;
}): WsUpgradeAuthResult {
  const {
    cookieHeader,
    remoteAddress,
    secret,
    trustedNetworks = [],
    ticket,
    scope,
    consumeTicket,
    headers,
    localToken,
    localTrust,
    requireIdentityTicket,
    isSessionLive,
    liveCapability,
    isDeviceActive,
  } = opts;
  /** A consumed ticket is usable unless it names a device that has since left the active registry. */
  const ticketUsable = (c: { deviceId?: string }): boolean =>
    c.deviceId === undefined || isDeviceActive === undefined || isDeviceActive(c.deviceId);
  const capability = scope === "live" ? (liveCapability ?? null) : null;

  // Identity-ticket-only mode (§9.2): a principal-bearing ticket is the sole
  // authorizer. Consume it (single-use) and require a bound principal. Every
  // other branch is skipped so a used/absent/principal-less ticket is refused.
  if (requireIdentityTicket) {
    if (consumeTicket && scope && ticket) {
      const consumed = consumeTicket(ticket, scope);
      if (consumed.ok && consumed.principal && ticketUsable(consumed)) {
        return {
          ok: true,
          principal: consumed.principal,
          principalExpiresAt: consumed.principalExpiresAt,
          ...(consumed.deviceId ? { deviceId: consumed.deviceId } : {}),
        };
      }
    }
    // A live-preview capability satisfies the floor only if an identity
    // principal minted it.
    if (capability?.identity) {
      return { ok: true, principal: capability.identity, principalExpiresAt: capability.identityExpiresAt };
    }
    return { ok: false };
  }

  // Legacy allowances (order preserved from validateWsUpgrade), now surfacing
  // any ticket principal so an identity-bearing ticket in inert/mixed mode
  // still binds the socket.
  if (isLocallyTrusted({ ip: remoteAddress, headers }, localTrust)) return { ok: true };
  if (localToken && hasLocalCredential(headers)) return { ok: true };
  if (consumeTicket && scope && ticket) {
    const consumed = consumeTicket(ticket, scope);
    if (consumed.ok && ticketUsable(consumed)) {
      return {
        ok: true,
        principal: consumed.principal,
        principalExpiresAt: consumed.principalExpiresAt,
        ...(consumed.deviceId ? { deviceId: consumed.deviceId } : {}),
      };
    }
  }
  if (capability) {
    return capability.identity
      ? { ok: true, principal: capability.identity, principalExpiresAt: capability.identityExpiresAt }
      : { ok: true };
  }
  if (secret) {
    const token = parseAuthCookie(cookieHeader);
    const payload = token ? verifyToken(token, secret) : null;
    if (payload && (isSessionLive?.(payload) ?? true)) return { ok: true, session: payload };
  }
  // The network match comes AFTER the credential checks, so a ticketed / signed-in
  // upgrade is never classified (or counted) as network-only. `trustedNetworks` is
  // the live admission list (empty under `pair`). isTrustedSource (not
  // isBypassedHost): a relayed loopback (tunnel presenting as 127.0.0.1 with
  // forwarding headers) is never trusted by a trusted-network entry.
  // See change: fix-trusted-network-tunnel-bypass, retire-trusted-networks-bypass (D3).
  if (trustedNetworks.length > 0 && isTrustedSource(remoteAddress, headers, trustedNetworks, localTrust)) {
    noteNetworkOnlyAdmission({ ip: remoteAddress });
    return { ok: true };
  }
  return { ok: false };
}
