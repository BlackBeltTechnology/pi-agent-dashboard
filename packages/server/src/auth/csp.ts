/**
 * Baseline Content-Security-Policy (defense in depth). There is no CSP in the
 * server otherwise; this constrains script execution + framing so that even if
 * HTML were ever loaded in the dashboard origin it cannot exfiltrate or reframe
 * the app, complementing the sandboxed live-server iframe (D6/D7).
 *
 * Rollout is staged: `report` (default) emits `Content-Security-Policy-Report-
 * Only` so violations are logged without breaking anything; `enforce` emits the
 * real `Content-Security-Policy`; `off` disables it. Set via
 * `PI_DASHBOARD_CSP=report|enforce|off`.
 *
 * The header is applied to the dashboard's OWN responses only. Proxied/embedded
 * prefixes (`/live/*` sandboxed dev servers) are skipped so their own policies
 * are not overwritten.
 *
 * A `ctx.serveApp` mount response sets its own ENFORCED `Content-Security-Policy`
 * before `onSend`; the hook only adds a header that is absent, so that policy is
 * never overwritten in any mode (report mode additionally gets the baseline
 * `-Report-Only`; off mode registers no hook and the mount sets its own).
 * See change: add-plugin-capability-routes (D7).
 *
 * Trusted Types (`require-trusted-types-for 'script'`) has its own mode, resolved by the shared
 * `resolveTrustedTypesMode` (env `PI_DASHBOARD_TRUSTED_TYPES`, then config `security.trustedTypes`, then the
 * default: `off` iff `PI_DASHBOARD_CSP=off`, else `report`), so an existing `enforce`
 * deployment never gets TT enforcement by accident. Matching modes append the
 * directive to the baseline header; differing modes set the OTHER header kind
 * with the directive alone (never comma-joined). See change: harden-client-sinks (D7), enforce-trusted-types-default (D3).
 *
 * Strict policy (S3b): identical to the baseline except `script-src 'self' 'wasm-unsafe-eval' 'nonce-<n>'` (no
 * `'unsafe-inline'`/`'unsafe-eval'`) and `'wasm-unsafe-eval'`, which allows compiling WebAssembly but
 * no JavaScript `eval` (on-device speech recognition; change: add-dictation-plugin, D10). `report` mode emits baseline + strict as two Report-Only headers;
 * `enforce` emits strict enforcing only. Each carries `report-uri` for its own label (the TT-only
 * header: `trusted-types`); never `report-to` / `Reporting-Endpoints` (Chromium and Firefox never deliver
 * those on plain http, and `report-to` suppresses `report-uri`). The nonce is minted per HTML response by
 * `cspNonceFor(reply)` (memoized; non-HTML responses carry none). A response proxied to Vite
 * (`markViteProxied`) is a dev response: baseline only (legacy `script-src`), no strict, no nonce, no report
 * destination. Default mode stays `report`. See change: harden-cors-and-csp-reporting (D9, D10), fix-csp-report-delivery (D1).
 *
 * See change: improve-content-editor (baseline CSP §7).
 */
import { randomBytes } from "node:crypto";
import { isIP } from "node:net";
import type { ResolvedPreviewOrigins } from "@blackbelt-technology/pi-dashboard-shared/preview-origins.js";
import type { FastifyInstance, FastifyReply } from "fastify";
import { getResolvedPreviewOrigins } from "../config-snapshot.js";
import { splitHostHeader } from "../live-server/preview-origin.js";
import { type CspReportPolicy, cspReportPath } from "./csp-report-paths.js";

// One resolver for the server and the dev plugin; re-exported so the server's callers keep one import site.
export { resolveTrustedTypesMode } from "@blackbelt-technology/pi-dashboard-shared/trusted-types-mode.js";

export type CspMode = "off" | "report" | "enforce";

/** Prefixes served by a reverse proxy / sandbox — never stamp our CSP on them. */
const SKIP_PREFIXES = ["/live/", "/preview/"];

/**
 * Baseline directives. `script-src`/`style-src` keep `'unsafe-inline'` (Vite +
 * component inline styles) and `'unsafe-eval'` (Monaco/pdfjs/mermaid dynamic
 * codegen) for now — the high-value wins are `object-src 'none'`,
 * `frame-ancestors 'self'`, `base-uri 'self'`, and `default-src 'self'`.
 * `worker-src 'self' blob:` keeps Monaco/pdfjs workers alive. `connect-src`
 * allows same-origin + WebSocket (dashboard `/ws`, Vite HMR, zrok wss).
 */
function directives(scriptSrc: string, previewFrames: readonly string[] = []): string {
  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    "connect-src 'self' ws: wss:",
    // `https:` for operator-gated web-page previews (opaque sandbox) and the fixed YouTube embed.
    // Untrusted HTML cannot create frames (markdown schema + DOMPurify drop `<iframe>`); http:/data:/blob:/* stay blocked.
    // See change: rich-chat-links (D13).
    ["frame-src 'self' https:", ...previewFrames].join(" "),
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
  ].join("; ");
}

/** The `baseline` policy (legacy `script-src`). */
export function buildCsp(previewFrames: readonly string[] = []): string {
  return directives("script-src 'self' 'unsafe-inline' 'unsafe-eval'", previewFrames);
}

/** The `strict` policy: `script-src 'self' 'wasm-unsafe-eval'` plus the response nonce when there is one (HTML only). */
export function buildStrictCsp(nonce?: string, previewFrames: readonly string[] = []): string {
  return directives(`script-src 'self' 'wasm-unsafe-eval'${nonce ? ` 'nonce-${nonce}'` : ""}`, previewFrames);
}

/**
 * The live-preview frame sources the dashboard page may embed, built per request from the page's `Host` (D6).
 * `<HostPort>` = the Host's port, else the accepting socket's port, elided when it is the http default, so the
 * frame source equals the minted origin (D1). Never `:*` except the tier-3 IP entry (non-loopback IPv4 Host only); never an IPv6 entry; never a
 * bare scheme source. Pure.
 */
export function previewFrameSources(
  hostHeader: string | undefined,
  socketPort: number | undefined,
  resolvedIn?: ResolvedPreviewOrigins,
): string[] {
  const resolved = readResolved(resolvedIn);
  if (!resolved?.enabled) return [];
  const host = splitHostHeader(hostHeader);
  if (!host || !/^[a-z0-9.-]+$/.test(host.hostname)) return []; // malformed or IPv6 literal: CSP has no form for it
  const portPart = portSuffix(host.port ?? socketPort);
  const out = [`http://*.localhost${portPart}`];
  if (isIP(host.hostname) === 4) {
    if (resolved.ipDnsSuffix) out.push(`http://*.${host.hostname.replaceAll(".", "-")}.${resolved.ipDnsSuffix}${portPart}`);
    // 127.x and 0.0.0.0 can never mint tier 3 (needs a non-loopback, bound Host IP; some browsers route 0.0.0.0 to localhost), so
    // they get no `:*` frame allowance. See change: enable-remote-preview-origins-by-default (D2).
    if (resolved.pool && !host.hostname.startsWith("127.") && host.hostname !== "0.0.0.0") out.push(`http://${host.hostname}:*`);
  }
  const wc = resolved.wildcard;
  if (wc?.scheme === "http") out.push(`http://*.${wc.suffix}${portSuffix(wc.port)}`);
  return out;
}

/** `:<port>`, elided when absent or the http default. */
const portSuffix = (port: number | undefined): string => (port === undefined || port === 80 ? "" : `:${port}`);

/** The resolved config, or `undefined` when the read fails: a failing read must not fail the page (degrades to `'self' https:`). */
function readResolved(given: ResolvedPreviewOrigins | undefined): ResolvedPreviewOrigins | undefined {
  if (given) return given;
  try {
    return getResolvedPreviewOrigins();
  } catch (err) {
    console.error("[csp] preview frame-src unavailable:", err);
    return undefined;
  }
}

export function resolveCspMode(raw: string | undefined): CspMode {
  if (raw === "enforce" || raw === "off") return raw;
  return "report"; // default — safe, non-breaking
}

const TRUSTED_TYPES_DIRECTIVE = "require-trusted-types-for 'script'";

const nonces = new WeakMap<FastifyReply, string>();
const viteProxied = new WeakSet<FastifyReply>();

/** Per-response script nonce (16 random bytes, base64), memoized per reply: the header and the import map share it. */
export function cspNonceFor(reply: FastifyReply): string {
  let n = nonces.get(reply);
  if (!n) {
    n = randomBytes(16).toString("base64");
    nonces.set(reply, n);
  }
  return n;
}

/** Mark a reply as proxied to the Vite dev server: it gets the dev header shape (baseline only, no destinations). */
export function markViteProxied(reply: FastifyReply): void {
  viteProxied.add(reply);
}

const RO = "content-security-policy-report-only";
const EN = "content-security-policy";
const headerFor = (mode: CspMode) => (mode === "enforce" ? EN : RO);

type Plan = Map<string, Array<{ value: string; label?: CspReportPolicy }>>;

/** Header kind → policy values for one response. `label` = report destination (absent in dev / for nothing). */
function plan(mode: CspMode, ttMode: CspMode, dev: boolean, nonce: string | undefined, frames: readonly string[]): Plan {
  const out: Plan = new Map();
  const add = (kind: string, value: string, label?: CspReportPolicy) => {
    const list = out.get(kind) ?? [];
    list.push({ value, label: dev ? undefined : label });
    out.set(kind, list);
  };
  const tt = (on: boolean) => (on ? `; ${TRUSTED_TYPES_DIRECTIVE}` : "");
  if (mode === "report") {
    add(RO, buildCsp(frames) + tt(ttMode === mode), "baseline");
    if (!dev) add(RO, buildStrictCsp(nonce, frames), "strict");
  } else if (mode === "enforce") {
    // dev: the baseline policy enforcing (legacy dev `script-src`); production: the strict policy.
    if (dev) add(EN, buildCsp(frames) + tt(ttMode === mode), "baseline");
    else add(EN, buildStrictCsp(nonce, frames) + tt(ttMode === mode), "strict");
  }
  if (ttMode !== "off" && ttMode !== mode) add(headerFor(ttMode), TRUSTED_TYPES_DIRECTIVE, "trusted-types");
  return out;
}

/**
 * Register the CSP hook. No-op when both the baseline and Trusted Types are
 * `off`. `ttMode` defaults to `off` (callers opt in; `server.ts` passes the
 * resolved `PI_DASHBOARD_TRUSTED_TYPES` mode).
 */
export function registerCsp(fastify: FastifyInstance, mode: CspMode, ttMode: CspMode = "off"): void {
  if (mode === "off" && ttMode === "off") return;
  fastify.addHook("onSend", async (request, reply, payload) => {
    const url = request.url;
    if (SKIP_PREFIXES.some((p) => url.startsWith(p))) return payload;
    const dev = viteProxied.has(reply);
    // Each header kind is added only when absent (a route-level policy stands).
    const frames = previewFrameSources(request.headers.host, request.raw.socket?.localPort);
    for (const [kind, entries] of plan(mode, ttMode, dev, nonces.get(reply), frames)) {
      if (reply.getHeader(kind)) continue;
      const values = entries.map(({ value, label }) => (label ? `${value}; report-uri ${cspReportPath(label)}` : value));
      reply.header(kind, values.length === 1 ? values[0] : values);
    }
    return payload;
  });
}
