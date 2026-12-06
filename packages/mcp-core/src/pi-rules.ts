/**
 * mcp-client-plugin · CORE mirror of pi's built-in MCP entry rules.
 *
 * Mirrors pi 1.8.0 `validateMcpServerConfig`: pi-mcp's shared checks
 * (`pi-mcp/dist/config.js`) followed by pi-coding-agent's own exposure and
 * `auth` checks (`pi-coding-agent/dist/core/mcp-servers.js`). pi does not
 * export the latter (its exports map has only `.` and `./rpc-entry`), this
 * package has no pi dependency, and it ships in the browser client, so the
 * checks are mirrored here with pi's messages and check order. The writer
 * runs them before every write so it never persists an entry pi rejects.
 *
 * See change: migrate-mcp-to-pi-builtin (D3 "Validation"); mcp-client-project-overrides (D1);
 * update-pi-core-1-8-adopt-apis (D2: `protocol`, `clientRegistration`, pi 1.8.0 order).
 */

import { isPlainObject } from "./path-utils.js";

export const MCP_EXPOSURES = ["codemode", "deferred", "direct", "hidden"] as const;
export type McpExposure = (typeof MCP_EXPOSURES)[number];
/** Older exposure names pi still accepts and resolves. */
export const MCP_EXPOSURE_ALIASES: Readonly<Record<string, McpExposure>> = { "codemode-deferred": "codemode" };

const LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "[::1]"];
/** pi-mcp `STATELESS_PROTOCOL_VERSION`: the only explicit `protocol` value besides `"auto"`. */
const STATELESS_PROTOCOL_VERSION = "2026-07-28";
const SERVER_NAME = /^[A-Za-z0-9_-]+$/;
/** Never usable as an object key (prototype pollution) — pi's regex alone admits `__proto__`. */
const FORBIDDEN_NAMES = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Adapter-only (`pi-mcp-adapter`) entry keys. pi ignores unknown keys, so these
 * stay in a file but have no effect under the built-in MCP. `disabled: true`
 * is the dangerous one: pi treats such a server as ENABLED.
 */
export const ADAPTER_ONLY_KEYS = [
  "disabled",
  "socket",
  "requestHeadersCommand",
  "bearerToken",
  "bearerTokenEnv",
  "bearerTokenStore",
  "lifecycle",
  "idleTimeout",
  "requestTimeoutMs",
  "exposeResources",
  "directTools",
  "toolPrefix",
  "includeTools",
  "excludeTools",
  "searchKeywords",
  "approveTools",
  "debug",
  "trace",
  "httpTransport",
  "pluginDataDir",
  "literalEnv",
  "protocolVersion",
  "inheritEnv",
  "caFile",
  "tasks",
] as const;

/** Letters, digits, `_`, `-` (pi's rule), ≤128 chars, never a prototype key. */
export function isValidServerName(name: string): boolean {
  return typeof name === "string" && name.length <= 128 && SERVER_NAME.test(name) && !FORBIDDEN_NAMES.has(name);
}

/** pi maps `-` to `_` for tool namespaces, so `a-b` and `a_b` collide. */
export function mcpNamespace(name: string): string {
  return `mcp__${name.replace(/-/g, "_")}`;
}

function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.includes(hostname);
}

function isStringRecord(v: unknown): boolean {
  return isPlainObject(v) && Object.values(v).every((x) => typeof x === "string");
}

function isExposure(v: unknown): boolean {
  return typeof v === "string" && (MCP_EXPOSURES as readonly string[]).includes(v);
}

function resolveAlias(v: unknown): unknown {
  return typeof v === "string" ? (MCP_EXPOSURE_ALIASES[v] ?? v) : v;
}

/** Display form of an exposure value: aliases resolved, default `codemode`. */
export function displayExposure(v: unknown): string {
  const r = resolveAlias(v);
  return typeof r === "string" ? r : "codemode";
}

function isLoopbackRedirectUri(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === "http:" && isLoopbackHost(url.hostname) && url.search === "" && url.hash === "";
}

/** pi's `isClientMetadataDocumentCallback`: `/callback` on localhost or 127.0.0.1; unset is fine. */
function isClientMetadataDocumentCallback(callbackUrl: string | undefined): boolean {
  if (callbackUrl === undefined) return true;
  const url = new URL(callbackUrl);
  return url.hostname !== "[::1]" && url.pathname === "/callback";
}

function validateOAuth(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (!isPlainObject(value)) return "oauth must be an object";
  if (value.clientId !== undefined && typeof value.clientId !== "string") return "oauth.clientId must be a string";
  if (value.clientSecret !== undefined && typeof value.clientSecret !== "string") {
    return "oauth.clientSecret must be a string";
  }
  const port = value.callbackPort;
  if (port !== undefined && (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535)) {
    return "oauth.callbackPort must be a port number";
  }
  if (value.callbackUrl !== undefined) {
    if (typeof value.callbackUrl !== "string" || !isLoopbackRedirectUri(value.callbackUrl)) {
      return "oauth.callbackUrl must be an http URI on localhost, 127.0.0.1, or [::1] without query or fragment";
    }
    const urlPort = new URL(value.callbackUrl).port;
    if (urlPort && port !== undefined && Number(urlPort) !== port) {
      return "oauth.callbackUrl and oauth.callbackPort name different ports";
    }
  }
  if (value.scope !== undefined && typeof value.scope !== "string") return "oauth.scope must be a string";
  if (value.clientName !== undefined && (typeof value.clientName !== "string" || !value.clientName.trim())) {
    return "oauth.clientName must be a non-empty string";
  }
  const registration = value.clientRegistration;
  if (registration !== undefined && registration !== "auto" && registration !== "dcr") {
    if (registration !== "cimd") return 'oauth.clientRegistration must be "auto", "dcr", or "cimd"';
    if (value.clientId !== undefined || value.clientName !== undefined) {
      return 'oauth.clientRegistration "cimd" cannot be combined with oauth.clientId or oauth.clientName';
    }
    // pi-coding-agent passes `isClientMetadataDocumentCallback`, so pi-mcp's
    // "not supported" branch never fires under pi (`mcp-servers.js:48-53`).
    if (!isClientMetadataDocumentCallback(typeof value.callbackUrl === "string" ? value.callbackUrl : undefined)) {
      return 'oauth.clientRegistration "cimd" requires oauth.callbackUrl on localhost or 127.0.0.1 with path /callback';
    }
  }
  const meta = value.authServerMetadataUrl;
  if (meta !== undefined) {
    const url = typeof meta === "string" && URL.canParse(meta) ? new URL(meta) : undefined;
    if (!url || !(url.protocol === "https:" || (url.protocol === "http:" && isLoopbackHost(url.hostname)))) {
      return "oauth.authServerMetadataUrl must be an https URL, or http on localhost, 127.0.0.1, or [::1]";
    }
  }
  return undefined;
}

/** pi-mcp `validateBaseFields`: `enabled`, `protocol`, `description`, `timeout`, in that order. */
function validateBaseFields(v: Record<string, unknown>): string | undefined {
  if (v.enabled !== undefined && typeof v.enabled !== "boolean") return "enabled must be a boolean";
  if (v.protocol !== undefined && v.protocol !== "auto" && v.protocol !== STATELESS_PROTOCOL_VERSION) {
    return `protocol must be "auto" or "${STATELESS_PROTOCOL_VERSION}"`;
  }
  if (v.description !== undefined && typeof v.description !== "string") return "description must be a string";
  if (v.timeout !== undefined && (typeof v.timeout !== "number" || !(v.timeout > 0))) {
    return "timeout must be a positive number of seconds";
  }
  return undefined;
}

/** pi-coding-agent `checkExposures` (after alias resolution). */
function checkExposures(v: Record<string, unknown>): string | undefined {
  const exposures = MCP_EXPOSURES.map((e) => `"${e}"`).join(", ");
  if (v.exposure !== undefined && !isExposure(resolveAlias(v.exposure))) return `exposure must be one of ${exposures}`;
  if (v.toolExposure !== undefined) {
    if (!isPlainObject(v.toolExposure)) return "toolExposure must map tool names to exposures";
    for (const [tool, e] of Object.entries(v.toolExposure)) {
      if (!isExposure(resolveAlias(e))) return `toolExposure "${tool}" must be one of ${exposures}`;
    }
  }
  return undefined;
}

/** pi-coding-agent `checkAuth` for an HTTP entry. */
function checkAuth(auth: unknown, url: string): string | undefined {
  if (auth === undefined) return undefined;
  if (!isPlainObject(auth) || typeof auth.provider !== "string" || !auth.provider) {
    return "auth.provider must be a provider name";
  }
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" && !isLoopbackHost(parsed.hostname)) {
    return "auth requires an https URL, or http on localhost, 127.0.0.1, or [::1]";
  }
  return undefined;
}

/** pi-mcp's transport-specific checks: the transport pi picks (or `none`) and its first error. */
function validateTransport(v: Record<string, unknown>): { kind: "http" | "stdio"; error?: string } | { kind: "none" } {
  const type = v.type;
  if (typeof v.url === "string" && (type === undefined || type === "http" || type === "streamable-http")) {
    if (!URL.canParse(v.url) || !/^https?:$/.test(new URL(v.url).protocol)) {
      return { kind: "http", error: "url must be an http or https URL" };
    }
    if (v.headers !== undefined && !isStringRecord(v.headers)) {
      return { kind: "http", error: "headers must map names to strings" };
    }
    return { kind: "http", error: validateOAuth(v.oauth) };
  }
  if (typeof v.command === "string" && (type === undefined || type === "stdio")) {
    if (v.args !== undefined && !(Array.isArray(v.args) && v.args.every((a) => typeof a === "string"))) {
      return { kind: "stdio", error: "args must be an array of strings" };
    }
    if (v.env !== undefined && !isStringRecord(v.env)) return { kind: "stdio", error: "env must map names to strings" };
    if (v.cwd !== undefined && typeof v.cwd !== "string") return { kind: "stdio", error: "cwd must be a string" };
    return { kind: "stdio" };
  }
  return { kind: "none" };
}

/**
 * Mirror of pi 1.8.0 `validateMcpServerConfig(name, raw)`: `null` when pi
 * accepts the entry, else pi's error message. Order: name → object → base
 * fields (`enabled`, `protocol`, `description`, `timeout`) → `sse` → HTTP
 * (`url`, `headers`, `oauth`) / stdio (`args`, `env`, `cwd`) → exposures →
 * HTTP `auth`.
 */
export function validatePiEntry(name: string, raw: unknown): string | null {
  if (!SERVER_NAME.test(name)) return `invalid server name "${name}" (use letters, digits, "_" and "-")`;
  if (!isPlainObject(raw)) return `server "${name}" must be an object`;
  const v = raw as Record<string, unknown>;
  const baseError = validateBaseFields(v);
  if (baseError) return `server "${name}": ${baseError}`;
  if (v.type === "sse") return `server "${name}": legacy SSE transport is not supported; use the streamable HTTP URL`;
  const transport = validateTransport(v);
  if (transport.kind === "none") return `server "${name}" needs either "command" (stdio) or "url" (streamable HTTP)`;
  const error =
    transport.error ??
    checkExposures(v) ??
    (transport.kind === "http" ? checkAuth(v.auth, v.url as string) : undefined);
  return error ? `server "${name}": ${error}` : null;
}

/** The transport pi picks: HTTP when `url` is set unless `type` is `stdio`. */
export function transportOf(entry: Record<string, unknown>): "stdio" | "http" {
  if (typeof entry.url === "string" && entry.type !== "stdio") return "http";
  return "stdio";
}

/** Adapter-only keys present on an entry (plus non-object `auth` / `oauth: false`). */
export function adapterLeftovers(entry: Record<string, unknown>): string[] {
  const keys: string[] = ADAPTER_ONLY_KEYS.filter((k) => Object.hasOwn(entry, k));
  if (entry.auth !== undefined && !isPlainObject(entry.auth)) keys.push("auth");
  if (entry.oauth === false) keys.push("oauth");
  return keys;
}

/** Keys pi ignores on this entry: adapter leftovers + the losing key of a dual transport. */
export function ignoredKeys(entry: Record<string, unknown>): string[] {
  const keys = adapterLeftovers(entry);
  if (typeof entry.command === "string" && typeof entry.url === "string") {
    keys.push(transportOf(entry) === "http" ? "command" : "url");
  }
  return keys;
}

export type AuthMode = { kind: "provider"; provider: string } | { kind: "header" } | { kind: "oauth" };

/** How pi authenticates an HTTP entry; `undefined` for stdio. */
export function authModeOf(entry: Record<string, unknown>): AuthMode | undefined {
  if (transportOf(entry) !== "http") return undefined;
  if (isPlainObject(entry.auth) && typeof entry.auth.provider === "string" && entry.auth.provider) {
    return { kind: "provider", provider: entry.auth.provider };
  }
  if (isPlainObject(entry.headers) && Object.keys(entry.headers).some((k) => k.toLowerCase() === "authorization")) {
    return { kind: "header" };
  }
  return { kind: "oauth" };
}

/** The only keys a project override may set (pi 1.1.0 `OVERRIDE_KEYS`). */
export const OVERRIDE_KEYS = ["enabled", "exposure", "toolExposure"] as const;

/**
 * pi's `isOverride`: an entry that defines no server of its own. Strictly
 * `=== undefined` — `null` and `""` count as SET, so `{url: null}` is a
 * (broken) whole entry, never an override.
 */
export function isProjectOverride(value: unknown): value is Record<string, unknown> {
  return isPlainObject(value) && value.command === undefined && value.url === undefined && value.type === undefined;
}

/** A *full* entry: a string `command` or a string `url`. */
export function isFullEntry(value: unknown): value is Record<string, unknown> {
  return isPlainObject(value) && (typeof value.command === "string" || typeof value.url === "string");
}

/** The global entries pi keeps: valid, and first-wins on a `-`/`_` namespace clash. */
export interface KeptGlobal {
  kept: Map<string, Record<string, unknown>>;
  /** Valid entries dropped as a namespace collision → the name that won. */
  collisions: Map<string, string>;
}

/**
 * pi's global pass (`config.js:83-93`): an invalid or colliding global entry is
 * never stored, so it can never be an override base. The effective view and
 * every writer share this one function.
 */
export function keptGlobalOf(servers: Record<string, unknown>): KeptGlobal {
  const kept = new Map<string, Record<string, unknown>>();
  const collisions = new Map<string, string>();
  const loadedNs = new Map<string, string>();
  for (const [name, raw] of Object.entries(servers)) {
    if (validatePiEntry(name, raw) !== null) continue;
    const clash = loadedNs.get(mcpNamespace(name));
    if (clash !== undefined && clash !== name) {
      collisions.set(name, clash);
      continue;
    }
    loadedNs.set(mcpNamespace(name), name);
    kept.set(name, raw as Record<string, unknown>);
  }
  return { kept, collisions };
}

export type ProjectEntryClass =
  | { kind: "replace" }
  | { kind: "orphan"; message: string }
  | { kind: "bad-keys"; message: string }
  | { kind: "invalid"; message: string }
  | { kind: "override"; merged: Record<string, unknown>; keys: string[] };

/**
 * pi 1.1.0's project pass for one entry (`config.js:65-82`). Messages are pi's
 * text without the `<path>: ` prefix.
 */
export function classifyProjectEntry(
  name: string,
  value: unknown,
  keptGlobal?: ReadonlyMap<string, Record<string, unknown>>,
): ProjectEntryClass {
  if (!isProjectOverride(value)) return { kind: "replace" };
  const base = keptGlobal?.get(name);
  if (!base) {
    return { kind: "orphan", message: `server "${name}" needs "command" or "url", or a global server to override` };
  }
  const extra = Object.keys(value).filter((k) => !(OVERRIDE_KEYS as readonly string[]).includes(k));
  if (extra.length > 0) {
    return { kind: "bad-keys", message: `server "${name}": an override can only set ${OVERRIDE_KEYS.join(", ")}` };
  }
  const merged = { ...base, ...value };
  const invalid = validatePiEntry(name, merged);
  if (invalid) return { kind: "invalid", message: invalid };
  return { kind: "override", merged, keys: Object.keys(value) };
}
