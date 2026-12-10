/**
 * Provider REST API routes: read/write custom LLM providers (~/.pi/agent/providers.json).
 */

import { createHash } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { ENV_MASK_MARKER, type ProviderBlock } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import type { FastifyInstance, FastifyReply } from "fastify";
import { auditLine, auditPrefix, auditRequestFields } from "../auth/audit-log.js";
import { blockRevision, listModelsJsonProviderIds, readStoredBlock } from "../auth/models-json-store.js";
import { tryReadAuthJson } from "../auth/provider-auth-storage.js";
import { type BlockRefusal, classifyValue, maskBlock, prepareBlock } from "../auth/provider-block-checks.js";
import {
  completionMaps,
  dropCompletionResults,
  pruneCustomCompletion,
  scheduleCompletionTest,
} from "../model-proxy/completion-test.js";
import { ValidatorMissingError, validateProviderBlocks } from "../model-proxy/pi-models-validator.js";
import { collectDashboardOrigins, isSelfPointing } from "../model-proxy/recursion-guard.js";
import { getBuiltinProviderIds, refreshModelRegistry } from "../model-proxy/registry-singleton.js";
import {
  CHANGED_BASE_URL_ERROR,
  CHANGED_HEADERS_ERROR,
  ENV_HEADER_BINDING_ERROR,
  ENV_KEY_BINDING_ERROR,
  normalizeBaseUrl,
  type ProbeApi,
  type ProbeResult,
  probeProvider,
  resolveProbeApiKey,
  resolveProbeBlockAuth,
  validateProbeBaseUrl,
} from "../package/provider-probe.js";
import type { BrowserGateway } from "../pairing/browser-gateway.js";
import type { PiGateway } from "../pi/pi-gateway.js";
import { getTunnelUrl } from "../tunnel/tunnel.js";
import { deleteProviderHealth, getAllProviderHealth, type ProviderHealth, retainProviderHealth, setProviderHealth } from "./provider-health-cache.js";
import { parseRawBlockBody } from "./provider-override-routes.js";
import type { NetworkGuard } from "./route-deps.js";

const REDACTED = "***";
const CONFIG_PATH = join(homedir(), ".pi", "agent", "providers.json");

function toHealth(result: ProbeResult): ProviderHealth {
  return result.ok
    ? { ok: true, status: result.status, modelCount: result.modelCount, testedAt: Date.now() }
    : { ok: false, status: result.status, error: result.error, testedAt: Date.now() };
}

// Run probeProvider for a just-saved provider and cache the result. Resolves the
// apiKey the same way the Test route does ($ENV / literal). Never throws.
async function probeAndCacheProvider(name: string, entry: ProviderEntry): Promise<void> {
  // An unprobeable config (blank baseUrl / no api type) must not leave a stale
  // health entry from a prior save. Drop it so the row reads "not tested".
  // A copy has no discovery and no endpoint of its own to probe.
  if (!entry.baseUrl || !entry.api || entry.copyOf) {
    deleteProviderHealth(name);
    return;
  }
  const resolved = resolveProbeApiKey({ apiKey: entry.apiKey, name, readProviders: readProvidersRaw });
  if (!resolved.ok) {
    setProviderHealth(name, { ok: false, error: resolved.error, testedAt: Date.now() });
    return;
  }
  const result = await probeProvider({
    baseUrl: entry.baseUrl,
    apiKey: resolved.key,
    api: entry.api as ProbeApi,
    ...resolveProbeBlockAuth(entry.block),
  });
  // An upstream error body can echo the credential; health is served to the
  // browser, so scrub it. See change: add-provider-models-refresh (D8).
  if (!result.ok && resolved.key) result.error = result.error.split(resolved.key).join(REDACTED);
  setProviderHealth(name, toHealth(result));
}

interface ProviderEntry {
  baseUrl: string;
  apiKey: string;
  api?: string;
  /**
   * Resolution state of a `$NAME` `apiKey` reference. Present ONLY when
   * `apiKey` is a `$NAME` reference; omitted for literal or empty keys.
   *
   * Resolution is a SERVER-side fact — the reference is resolved against this
   * process's environment, which a browser cannot read. Without this
   * annotation a resolved `$NAME` endpoint is indistinguishable from an
   * unresolved one on the client, and the connected list would hide a usable
   * endpoint (and, being `configured`, withhold it from the Add picker too).
   * See change: redesign-providers-settings-page (D1, E8).
   */
  apiKeyResolved?: boolean;
  /** Advanced settings in pi's provider-config shape. See change: add-provider-advanced-settings. */
  block?: ProviderBlock;
  /** Built-in provider id this entry copies (immutable once created). */
  copyOf?: string;
  /** A copy's display name (suffix of "<base name> · <name>"). */
  name?: string;
  /** Server-owned copy-row warning on `GET /api/providers`. Never stored. */
  warning?: "needs_key" | "command_key";
}

/** Copy id slug: lower-case, every run outside `[a-z0-9]` becomes one `-`, trimmed. Runs collapse first, so at most one `-` trims per end (linear; no `-+$` backtracking). */
function slugifyCopyName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** Hash of the stored entry (any shape), for `revision`. */
const entryRevision = (entry: unknown): string => blockRevision(entry as ProviderBlock | undefined);

/**
 * Server-owned warning of a copy that shares its base's key: none when the copy has its own key
 * or the base key is usable; `command_key` when the shared key is a command the server cannot run.
 */
function copyWarning(entry: ProviderEntry): ProviderEntry["warning"] {
  if (!entry.copyOf || entry.apiKey) return undefined;
  const cred = (tryReadAuthJson() ?? {})[entry.copyOf] as { type?: string; key?: unknown } | undefined;
  const stored = cred?.type === "api_key" && typeof cred.key === "string" ? cred.key : "";
  const blockKey = readStoredBlock(entry.copyOf)?.apiKey;
  const key = stored || (typeof blockKey === "string" ? blockKey : "");
  if (!key) return "needs_key";
  return classifyValue(key) === "command" ? "command_key" : undefined;
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function sendRefusal(reply: FastifyReply, r: BlockRefusal) {
  return reply.code(r.status).send({ success: false, code: r.code, error: r.error });
}

function readProvidersRaw(): Record<string, ProviderEntry> {
  return readProvidersFileDataChecked().fileData.providers ?? {};
}

/** Sha256 digests of corrupt-bytes backups made in THIS process (dedup, so a
 *  crash-loop of refused writes never stacks one backup per attempt). */
const quarantinedProviderBackups = new Set<string>();

/** `YYYYMMDDTHHMMSSsssZ` — sortable, millisecond precision, NTFS-safe (no `:`). */
function quarantineStamp(date = new Date()): string {
  return date.toISOString().replace(/[-:]/g, "").replace(".", "");
}

/**
 * Copy a corrupt providers.json's bytes to `providers.json.corrupt-<stamp>`
 * before any write is refused, so a refusal never leaves the operator's role
 * configuration unrecoverable. Mirrors `auth.json`'s quarantine (see change:
 * fix-corrupt-auth-json-500).
 *
 * The bytes written are the exact bytes that were READ — never a fresh re-read
 * of the file, which can change in between — and a COPY, never a rename: pi and
 * the dashboard both replace the file atomically, so a read->rename is a TOCTOU
 * that can move away a file that became valid in the meantime.
 *
 * `wx` so two writers (or two dashboards on one `$HOME`) never overwrite an
 * existing backup; on EEXIST a `-N` suffix is appended. Mode 0600: a truncated
 * provider config can still hold API keys.
 *
 * Returns true on a DEDUP HIT too — it means "a backup of these exact bytes was
 * made earlier in this process", not "this call performed the copy".
 */
function quarantineCorruptProvidersFile(bytes: Buffer): boolean {
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (quarantinedProviderBackups.has(digest)) return true;

  const base = `${CONFIG_PATH}.corrupt-${quarantineStamp()}`;
  let target = base;
  for (let n = 1; ; n++) {
    try {
      writeFileSync(target, bytes, { flag: "wx", mode: 0o600 });
    } catch (err: any) {
      if (err?.code === "EEXIST") {
        target = `${base}-${n}`;
        continue;
      }
      // A failed exclusive create can leave a partial file behind; remove it so
      // a retry reuses the same name instead of stacking -N suffixes.
      try {
        unlinkSync(target);
      } catch {
        /* best-effort cleanup */
      }
      console.warn(
        `[providers] could not quarantine corrupt providers.json: write ${target} failed:`,
        err?.message ?? err,
      );
      return false;
    }
    quarantinedProviderBackups.add(digest);
    console.warn(
      `[providers] providers.json is corrupt (unparseable content); quarantined a byte-exact copy to ${target}`,
    );
    return true;
  }
}

interface CheckedProvidersRead {
  fileData: Record<string, any>;
  corrupt: boolean;
  quarantined: boolean;
}

/**
 * Checked read of the FULL providers.json — every top-level key, not just
 * `providers`. Single-provider and whole-map writes must preserve `roles` /
 * `rolePresets` / `activePreset`, so they mutate this object rather than
 * rebuilding one.
 *
 * Content failures (truncated / non-object) never throw: the bytes are
 * quarantined and the caller gets `{}` plus `corrupt: true`. Read failures
 * (EACCES, EISDIR, ...) still throw — an unreadable file is a deployment bug,
 * not corruption. ENOENT keeps its meaning: `{}`, not corrupt.
 *
 * Two duties consume this and they differ: the GET path TOLERATES corruption
 * (an unparseable file must not 5xx the read), while every WRITE path REFUSES
 * it — rebuilding the document from `{}` would silently destroy the operator's
 * role configuration, the endpoint's highest-consequence invariant (D3).
 */
function readProvidersFileDataChecked(): CheckedProvidersRead {
  if (!existsSync(CONFIG_PATH)) return { fileData: {}, corrupt: false, quarantined: false };
  let bytes: Buffer;
  try {
    bytes = readFileSync(CONFIG_PATH);
  } catch (err: any) {
    if (err?.code === "ENOENT") return { fileData: {}, corrupt: false, quarantined: false };
    throw err;
  }
  try {
    const text = bytes.toString("utf-8");
    const stripped = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
    const parsed: unknown = JSON.parse(stripped);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new SyntaxError("providers.json content is not a JSON object");
    }
    // The `providers` VALUE needs the same check as the document: every route
    // does `fileData.providers ?? {}` and then writes through it. An ARRAY
    // accepts `existing[name] = entry` but `JSON.stringify` serialises it
    // positionally and DROPS the named key, so the write is acknowledged and
    // silently lost; a STRING throws on that same assignment (strict mode) and
    // 500s. `null`/absent keeps its established "no providers yet" meaning.
    const providers = (parsed as Record<string, any>).providers;
    if (
      providers !== undefined &&
      providers !== null &&
      (typeof providers !== "object" || Array.isArray(providers))
    ) {
      throw new SyntaxError("providers.json `providers` is not a JSON object");
    }
    return { fileData: parsed as Record<string, any>, corrupt: false, quarantined: false };
  } catch (err: any) {
    if (!(err instanceof SyntaxError)) throw err;
    const quarantined = quarantineCorruptProvidersFile(bytes);
    return { fileData: {}, corrupt: true, quarantined };
  }
}

/**
 * Refusal payload for a corrupt providers.json on a WRITE path. Names the file
 * and whether the bytes were safely quarantined, never any credential material.
 *
 * 409 rather than `auth.json`'s 500: this is a state conflict the operator can
 * fix (and provider-routes already uses 409 for its other refusal), not a
 * server fault — and it must be distinguishable from a real crash.
 */
function corruptProvidersRefusal(quarantined: boolean): { success: false; error: string } {
  return {
    success: false,
    error: quarantined
      ? `Refusing to write providers: ${CONFIG_PATH} is corrupt. A byte-exact copy was quarantined beside it. Fix or remove the file manually, then try again.`
      : `Refusing to write providers: ${CONFIG_PATH} is corrupt and could not be backed up. Fix or remove the file manually, then try again.`,
  };
}

/**
 * Atomic tmp+rename write of the full file. The single-provider routes MUST
 * perform their read and this write with NO `await` in between (D3): the
 * read-modify-write is then one synchronous stretch, so two requests handled
 * by the same process cannot lose-update each other.
 */
function writeProvidersFileData(fileData: Record<string, any>): void {
  const dir = dirname(CONFIG_PATH);
  mkdirSync(dir, { recursive: true });
  const tmp = `${CONFIG_PATH}.tmp-${process.pid}-${Date.now()}`;
  // 0600: this file stores API keys, and `renameSync` REPLACES the destination
  // with the tmp inode — the live file inherits the tmp's mode, not its own
  // previous one. Without this a permissive umask publishes the credentials
  // group/world-readable. Mirrors auth.json (provider-auth-storage.ts).
  writeFileSync(tmp, JSON.stringify(fileData, null, 2) + "\n", { encoding: "utf-8", mode: 0o600 });
  // `mode` applies only at CREATION, so a tmp left by a crashed earlier write
  // would carry its old (possibly 0644) mode through the rename.
  chmodSync(tmp, 0o600);
  // tmp+rename is atomic against a concurrent READER, but not durable against
  // power loss on its own: the rename can reach disk before the bytes do, so a
  // write this function already acknowledged could come back empty. Flush the
  // contents first, then the directory entry after the rename.
  syncPath(tmp);
  renameSync(tmp, CONFIG_PATH);
  syncPath(dir);
}

/**
 * Best-effort fsync of a file or directory. Directory fsync is what makes the
 * RENAME durable; it is not portable (Windows rejects opening a directory), so
 * a failure here degrades to the previous non-durable behaviour rather than
 * failing a write the caller already validated.
 */
function syncPath(path: string): void {
  let fd: number | undefined;
  try {
    fd = openSync(path, "r");
    fsyncSync(fd);
  } catch {
    /* durability is best-effort; never fail the write for it */
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        /* ignore */
      }
    }
  }
}

function redactProviders(
  providers: Record<string, ProviderEntry>,
): Record<string, ProviderEntry> {
  const redacted: Record<string, ProviderEntry> = {};
  for (const [name, entry] of Object.entries(providers)) {
    const isEnvRef = !!(entry.apiKey && entry.apiKey.startsWith("$"));
    redacted[name] = {
      ...entry,
      apiKey: isEnvRef ? entry.apiKey : entry.apiKey ? REDACTED : "",
      ...(isRec(entry.block) ? { block: maskBlock(entry.block) } : {}),
    };
    const warning = copyWarning(entry);
    if (warning) redacted[name].warning = warning;
    if (isEnvRef) {
      // Annotate resolution against THIS process's env, so the browser client
      // can tell a usable `$NAME` endpoint from a dead one without needing an
      // environment oracle it cannot have. Matches the `$NAME is set` semantics
      // the client uses when the annotation is absent (an older server).
      const varName = entry.apiKey.slice(1);
      const value = varName ? process.env[varName] : undefined;
      redacted[name].apiKeyResolved = value !== undefined && value !== "";
    }
  }
  return redacted;
}

export function registerProviderRoutes(fastify: FastifyInstance, deps: { networkGuard: NetworkGuard; piGateway?: PiGateway; browserGateway?: BrowserGateway; port?: number }): void {
  const { networkGuard, piGateway } = deps;
  fastify.get(
    "/api/providers",
    { preHandler: networkGuard },
    async () => {
      const providers = readProvidersRaw();
      // Cached health only — never re-probes on read. See change:
      // surface-provider-health-in-settings.
      // `completion` / `testing`: sibling maps for custom names (the completion-test results kept in
      // memory); `health` stays the probe's, untouched. See change: add-provider-completion-test (D8).
      const { completion, testing } = completionMaps("custom");
      return { success: true, providers: redactProviders(providers), health: getAllProviderHealth(), completion, testing };
    },
  );

  fastify.put(
    "/api/providers",
    { preHandler: networkGuard },
    async (request, reply) => {
      const body = request.body as Record<string, any> | null;
      if (!body || typeof body !== "object" || !body.providers || typeof body.providers !== "object") {
        return reply.code(400).send({ success: false, error: "Invalid body" });
      }

      const incoming = body.providers as Record<string, ProviderEntry>;

      // Blank-name guard: the client preflights this, but a direct PUT can
      // still smuggle "" / whitespace-only provider names. Reject them at the
      // API boundary so they never reach providers.json. See change:
      // fix-custom-provider-save-and-auth.
      for (const name of Object.keys(incoming)) {
        if (name.trim() === "") {
          return reply.code(400).send({
            success: false,
            error: "Provider name is required",
          });
        }
      }

      // Recursion guard: reject providers pointing back at the dashboard
      const dashboardPort = deps.port ?? 8000;
      const tunnelUrl = getTunnelUrl();
      const tunnelHostname = tunnelUrl ? new URL(tunnelUrl).hostname : undefined;
      const origins = collectDashboardOrigins(dashboardPort, { tunnelHostname });
      for (const [name, entry] of Object.entries(incoming)) {
        if (entry.baseUrl && isSelfPointing(entry.baseUrl, origins)) {
          return reply.code(400).send({
            success: false,
            code: "RECURSIVE_PROXY",
            message: `Provider "${name}" baseUrl points back at this dashboard`,
            offendingBaseUrl: entry.baseUrl,
          });
        }
      }

      const existing = readProvidersRaw();

      // Masked-sentinel guard: `***` means "keep the existing key" and is only
      // valid when the named provider already exists. Persisting `***` as a
      // literal apiKey would corrupt the credential, so reject it when there is
      // no existing entry to preserve. See change: fix-custom-provider-save-and-auth.
      for (const [name, entry] of Object.entries(incoming)) {
        if (entry.apiKey === REDACTED && !existing[name]) {
          return reply.code(400).send({
            success: false,
            error: `Provider "${name}" has no saved API key to preserve; enter the API key before saving.`,
          });
        }
      }

      // Merge: preserve redacted apiKey values from existing file
      const merged: Record<string, ProviderEntry> = {};
      for (const [name, entry] of Object.entries(incoming)) {
        // Carry every stored field the body cannot set (`block`, `copyOf`, `name`, unknown
        // keys) through; a body `block`/`copyOf` (the GET map holds a MASKED block) is never
        // trusted. See change: add-provider-advanced-settings (D8).
        merged[name] = {
          ...(Object.hasOwn(existing, name) ? existing[name] : {}),
          baseUrl: entry.baseUrl,
          apiKey:
            entry.apiKey === REDACTED && existing[name]
              ? existing[name].apiKey
              : entry.apiKey,
          api: entry.api,
        };
      }

      // Read the full file to preserve any non-providers fields. A CORRUPT file
      // REFUSES the write rather than "starting fresh": rebuilding the document
      // from `{}` would silently destroy `roles` / `rolePresets` /
      // `activePreset` — the endpoint's highest-consequence invariant (D3).
      const putRead = readProvidersFileDataChecked();
      if (putRead.corrupt) {
        return reply.code(409).send(corruptProvidersRefusal(putRead.quarantined));
      }
      const fileData = putRead.fileData;
      fileData.providers = merged;

      // Atomic tmp+rename so concurrent readers never observe a partial file
      // (Bug 7). See change: add-agent-role-model-tools. Shares the
      // single-provider helper so the 0600 credential-file mode cannot drift
      // between the whole-map and single-provider write paths.
      writeProvidersFileData(fileData);

      // Broadcast credentials_updated so each bridge re-reads providers.json
      // and pushes a fresh per-session models_list. Browsers receive those
      // pushes via the existing per-session broadcast — no global wipe.
      // See change: simplify-model-selection-channels.
      if (piGateway) {
        piGateway.broadcast({ type: "credentials_updated" });
      }

      // Eager-refresh model proxy registry so /v1/models reflects the change.
      refreshModelRegistry().catch(() => {});

      // Probe each saved provider and cache its health so Settings → Providers
      // renders the pill without a manual Test. Awaited (default) so the pill is
      // correct on the next read. See change: surface-provider-health-in-settings.
      retainProviderHealth(Object.keys(merged));
      // Completion test (D6): added or changed entries only, marked `testing` before this response;
      // names no longer present lose their result. Detached from the probe below.
      pruneCustomCompletion(Object.keys(merged));
      scheduleCompletionTest(
        Object.entries(merged)
          .filter(([name, entry]) => !Object.hasOwn(existing, name) || JSON.stringify(existing[name]) !== JSON.stringify(entry))
          .map(([name]) => ({ source: "custom" as const, id: name })),
      );
      await Promise.all(Object.entries(merged).map(([name, entry]) => probeAndCacheProvider(name, entry)));

      return { success: true };
    },
  );

  // Read one entry: masked `apiKey` (`***`) and `block` (ENV_MASK_MARKER), plus `revision`
  // (hash of the stored entry). See change: add-provider-advanced-settings (D8).
  fastify.get<{ Params: { name: string } }>(
    "/api/providers/:name",
    { preHandler: networkGuard },
    async (request, reply) => {
      const name = request.params.name;
      const providers = readProvidersRaw();
      if (typeof name !== "string" || !Object.hasOwn(providers, name)) {
        auditLine("providers", "get", { provider: auditPrefix(String(name), 64), outcome: "not_found", ...auditRequestFields(request) });
        return reply.code(404).send({ success: false, error: `Provider "${name}" not found` });
      }
      const entry = providers[name];
      const red = redactProviders({ [name]: entry })[name];
      auditLine("providers", "get", { provider: auditPrefix(name, 64), outcome: "ok", ...auditRequestFields(request) });
      return {
        name,
        baseUrl: entry.baseUrl ?? "",
        apiKey: red.apiKey,
        api: entry.api ?? "",
        ...(entry.copyOf ? { copyOf: entry.copyOf } : {}),
        ...(entry.name ? { displayName: entry.name } : {}),
        ...(red.block ? { block: red.block } : {}),
        revision: entryRevision(entry),
      };
    },
  );

  // Single-provider upsert (D3): create-if-absent, explicit field semantics —
  // an omitted baseUrl/api/apiKey/block/copyOf preserves the stored value, the `***`
  // sentinel preserves the stored key, only an explicit non-sentinel value
  // replaces one. Mutates the PARSED file object so every top-level key other
  // than `providers` (roles, rolePresets, activePreset) survives. The name is
  // the URL segment (percent-encoded; keys may contain `/`), decoded once by
  // the router and used verbatim as the JSON key. Renaming is NOT supported
  // here — the health cache is keyed by name; a rename is DELETE + PATCH.
  //
  // Registered in a scoped plugin with a raw-buffer JSON parser: the 256 KiB cap is counted
  // before parsing and Fastify's own parser would refuse a `__proto__` key before the route
  // could answer `providers.prototype_key`. See change: add-provider-advanced-settings (D3, D8).
  fastify.register(async (api) => {
    api.addContentTypeParser("application/json", { parseAs: "buffer", bodyLimit: 8 * 1024 * 1024 }, (_req, body, done) => done(null, body));
    api.patch<{ Params: { name: string } }>(
      "/api/providers/:name",
      { preHandler: networkGuard, bodyLimit: 8 * 1024 * 1024 },
      async (request, reply) => {
        const name = request.params.name;
        const log = (outcome: string, code?: string) =>
          auditLine("providers", "patch", { provider: auditPrefix(String(name), 64), outcome, ...(code ? { code } : {}), ...auditRequestFields(request) });
        const refuse = (r: BlockRefusal) => {
          log("refused", r.code);
          return sendRefusal(reply, r);
        };
        const bad = (status: number, code: string, error: string) => refuse({ status, code, error });
        // Unlike PUT, the name arrives as a URL segment — PUT's body-key guard
        // does not cover it, so the blank-name rejection lives here.
        if (typeof name !== "string" || name.trim() === "") {
          return reply.code(400).send({ success: false, error: "Provider name is required" });
        }
        const parsedBody = parseRawBlockBody(request.body, "providers");
        if (!parsedBody.ok) return refuse(parsedBody.refusal);
        if (!isRec(parsedBody.value)) {
          return reply.code(400).send({ success: false, error: "Invalid body" });
        }
        const body = parsedBody.value as Record<string, any>;
        for (const field of ["baseUrl", "apiKey", "api", "revision", "copyOf", "name"] as const) {
          if (body[field] !== undefined && typeof body[field] !== "string") {
            return reply.code(400).send({ success: false, error: `Invalid ${field}` });
          }
        }
        const hasBlock = Object.hasOwn(body, "block");
        const builtinIds = typeof body.copyOf === "string" ? await getBuiltinProviderIds() : undefined;

        const dashboardPort = deps.port ?? 8000;
        const tunnelUrl = getTunnelUrl();
        const tunnelHostname = tunnelUrl ? new URL(tunnelUrl).hostname : undefined;
        const origins = collectDashboardOrigins(dashboardPort, { tunnelHostname });
        const selfPointing = (url: string) => isSelfPointing(url, origins);

        // Pure, synchronous: decides the new entry from one read of the file.
        const compute = (
          existing: Record<string, ProviderEntry>,
        ): { ok: true; entry: ProviderEntry; prevRevision: string } | { ok: false; refusal: BlockRefusal } => {
          const fail = (status: number, code: string, error: string) => ({ ok: false as const, refusal: { status, code, error } });
          const prev = Object.hasOwn(existing, name) ? existing[name] : undefined;
          const prevRevision = entryRevision(prev);
          if (typeof body.revision === "string" && body.revision !== prevRevision) {
            return fail(409, "providers.stale_revision", "The provider changed since it was read");
          }

          // copyOf: create only, immutable afterwards.
          let copyOf = prev?.copyOf;
          let displayName = prev?.name;
          if (body.copyOf !== undefined) {
            if (prev) {
              if (body.copyOf !== prev.copyOf) return fail(400, "providers.copy_of_immutable", "copyOf cannot be changed");
            } else {
              if (!builtinIds?.has(body.copyOf)) return fail(400, "providers.copy_of_unknown", "copyOf must name a built-in provider");
              const prefix = `${body.copyOf}-`;
              const display: string = typeof body.name === "string" ? body.name : name.startsWith(prefix) ? name.slice(prefix.length) : "";
              const slug = slugifyCopyName(display);
              if (!slug || name !== `${prefix}${slug}`) return fail(400, "providers.name_invalid", "The name has no usable characters or does not match the provider id");
              if (builtinIds.has(name) || listModelsJsonProviderIds().includes(name)) {
                return fail(409, "providers.id_taken", "A provider with this id already exists");
              }
              copyOf = body.copyOf;
              displayName = display;
            }
          }

          // Masked-sentinel guard (inherited from PUT): persisting `***` as a literal apiKey would corrupt the credential.
          if (body.apiKey === REDACTED && !prev) {
            return fail(400, "providers.no_saved_key", `Provider "${name}" has no saved API key to preserve; enter the API key before saving.`);
          }

          let block: ProviderBlock | undefined = prev?.block;
          if (hasBlock) {
            if (!copyOf && isRec(body.block) && ["baseUrl", "apiKey", "api"].some((k) => Object.hasOwn(body.block, k))) {
              return fail(400, "providers.block_field_owned_by_entry", "block cannot hold baseUrl, apiKey or api on this entry");
            }
            const prepared = prepareBlock({ incoming: body.block, stored: prev?.block, prefix: "providers", isSelfPointing: selfPointing });
            if (!prepared.ok) return { ok: false, refusal: prepared.refusal };
            block = Object.keys(prepared.block).length > 0 ? prepared.block : undefined;
          }

          const entry: ProviderEntry = {
            ...prev,
            baseUrl: typeof body.baseUrl === "string" ? body.baseUrl : prev?.baseUrl ?? "",
            apiKey:
              body.apiKey === REDACTED
                ? prev!.apiKey
                : typeof body.apiKey === "string" ? body.apiKey : prev?.apiKey ?? "",
            api: typeof body.api === "string" ? body.api : prev?.api,
          };
          if (copyOf) {
            entry.copyOf = copyOf;
            if (displayName) entry.name = displayName;
          }
          if (hasBlock) {
            if (block) entry.block = block;
            else delete entry.block;
          }

          // Recursion guard (inherited from PUT, X12): reject a baseUrl pointing back at the dashboard's own proxy endpoint.
          if (entry.baseUrl && selfPointing(entry.baseUrl)) {
            return {
              ok: false,
              refusal: { status: 400, code: "RECURSIVE_PROXY", error: `Provider "${name}" baseUrl points back at this dashboard` },
            };
          }
          return { ok: true, entry, prevRevision };
        };

        const commit = (fileData: Record<string, any>, entry: ProviderEntry) => {
          const existing: Record<string, ProviderEntry> = fileData.providers ?? {};
          existing[name] = entry;
          fileData.providers = existing;
          writeProvidersFileData(fileData);
          log("ok");

          // Same terms as the whole-map write: bridges reload providers.json and
          // push fresh per-session models_list (D3/task 4.7).
          if (piGateway) {
            piGateway.broadcast({ type: "credentials_updated" });
          }
          refreshModelRegistry().catch(() => {});

          // Health retention PRUNES to the set it is given — pass the FULL
          // remaining key list, or every other provider's pill would be wiped
          // (D3/task 4.4). The probe is fully DETACHED from the response (P1/P2):
          // an upstream that never answers must not delay the write.
          retainProviderHealth(Object.keys(existing));
          // Completion test (D6): this entry, independent of the detached probe.
          scheduleCompletionTest([{ source: "custom", id: name }]);
          void probeAndCacheProvider(name, entry).catch(() => {});
          return { success: true };
        };

        // Read → validate → write with NO await in between (D3, X10) unless pi's async
        // validator must run; then the entry is re-checked against a fresh read before the write.
        const read1 = readProvidersFileDataChecked();
        if (read1.corrupt) return reply.code(409).send(corruptProvidersRefusal(read1.quarantined));
        const plan = compute(read1.fileData.providers ?? {});
        if (!plan.ok) return refuse(plan.refusal);

        if (!(hasBlock && plan.entry.block)) return commit(read1.fileData, plan.entry);

        // pi's two layers on the block as pi would see it: a custom endpoint's own
        // baseUrl/api are entry fields, so they join the block for pi's composer rules; a copy's
        // block is checked as a built-in's (its base supplies the default baseUrl).
        const isCopy = !!plan.entry.copyOf;
        const asPi: ProviderBlock = isCopy
          ? plan.entry.block!
          : {
              ...(plan.entry.baseUrl ? { baseUrl: plan.entry.baseUrl } : {}),
              ...(plan.entry.api ? { api: plan.entry.api } : {}),
              ...plan.entry.block!,
            };
        try {
          const { errors } = await validateProviderBlocks({ [name]: asPi }, () => isCopy);
          if (errors.length > 0) return bad(400, "providers.rejected_by_pi", errors[0].message);
        } catch (err) {
          if (err instanceof ValidatorMissingError) return bad(503, "providers.validator_missing", "pi's validator is unavailable");
          throw err;
        }

        const read2 = readProvidersFileDataChecked();
        if (read2.corrupt) return reply.code(409).send(corruptProvidersRefusal(read2.quarantined));
        const stored = read2.fileData.providers ?? {};
        if (entryRevision(Object.hasOwn(stored, name) ? stored[name] : undefined) !== plan.prevRevision) {
          return bad(409, "providers.stale_revision", "The provider changed while the block was being checked");
        }
        return commit(read2.fileData, plan.entry);
      },
    );
  });

  // Single-provider delete (D3): removes only the named entry, drops only its
  // own cached health. Deleting an absent name succeeds — the post-condition
  // (name absent) already holds — and rewrites nothing.
  fastify.delete<{ Params: { name: string } }>(
    "/api/providers/:name",
    { preHandler: networkGuard },
    async (request, reply) => {
      const name = request.params.name;
      if (typeof name !== "string" || name.trim() === "") {
        return reply.code(400).send({ success: false, error: "Provider name is required" });
      }

      const deleteRead = readProvidersFileDataChecked();
      if (deleteRead.corrupt) {
        return reply.code(409).send(corruptProvidersRefusal(deleteRead.quarantined));
      }
      const fileData = deleteRead.fileData;
      const existing: Record<string, ProviderEntry> = fileData.providers ?? {};
      if (!(name in existing)) {
        return { success: true };
      }
      delete existing[name];
      fileData.providers = existing;
      writeProvidersFileData(fileData);

      if (piGateway) {
        piGateway.broadcast({ type: "credentials_updated" });
      }
      refreshModelRegistry().catch(() => {});

      // Drop ONLY the deleted provider's pill; the cache is keyed by name, so
      // every other provider's cached health must survive (D3/task 4.4).
      deleteProviderHealth(name);
      dropCompletionResults([{ source: "custom", id: name }]);

      return { success: true };
    },
  );

  // Explicit models refresh for one saved provider: no file write. Sessions
  // force-re-register it (re-fetch /models); the server catalogue re-discovers
  // (detached); the probe is AWAITED so the caller gets the fresh model count.
  // See change: add-provider-models-refresh (D1, D3, D4, D7).
  fastify.post<{ Params: { name: string } }>(
    "/api/providers/:name/refresh",
    { preHandler: networkGuard },
    async (request, reply) => {
      const name = request.params.name;
      const read = readProvidersFileDataChecked();
      if (read.corrupt) {
        return reply.code(409).send(corruptProvidersRefusal(read.quarantined));
      }
      const providers: Record<string, ProviderEntry> = read.fileData.providers ?? {};
      if (typeof name !== "string" || !Object.hasOwn(providers, name)) {
        return reply.code(404).send({ success: false, error: `Provider "${name}" not found` });
      }
      if (providers[name].copyOf) {
        return reply.code(400).send({ success: false, code: "providers.copy_has_no_discovery", error: "A copy has no model discovery" });
      }
      if (piGateway) {
        piGateway.broadcast({ type: "credentials_updated", refreshProviders: [name] });
      }
      refreshModelRegistry().catch(() => {});
      await probeAndCacheProvider(name, providers[name]).catch(() => {});
      return { success: true, health: getAllProviderHealth()[name] ?? null };
    },
  );

  // Test a provider configuration without saving it. Accepts literal api keys,
  // $ENV_VAR references, or the REDACTED sentinel (***) for already-saved entries.
  fastify.post(
    "/api/providers/test",
    { preHandler: networkGuard },
    async (request, reply) => {
      const body = request.body as Record<string, any> | null;
      if (!body || typeof body !== "object") {
        return reply.code(400).send({ ok: false, error: "Invalid body" });
      }
      const name = typeof body.name === "string" ? body.name : undefined;
      const baseUrl = typeof body.baseUrl === "string" ? body.baseUrl.trim() : "";
      const apiKey = typeof body.apiKey === "string" ? body.apiKey : "";
      const api = typeof body.api === "string" ? (body.api as ProbeApi) : undefined;
      if (!baseUrl) {
        return reply.code(400).send({ ok: false, error: "baseUrl is required" });
      }
      if (!apiKey) {
        return reply.code(400).send({ ok: false, error: "apiKey is required" });
      }
      if (!api) {
        return reply.code(400).send({ ok: false, error: "api type is required" });
      }

      // Refusal order: invalid URL, secret binding (before the env lookup),
      // env-unset, then the target vet inside probeProvider. A refusal is still
      // a Test result, so it is cached like a key-resolution failure.
      // See change: close-local-listener-and-egress-gaps (D7).
      const urlCheck = validateProbeBaseUrl(baseUrl);
      if (!urlCheck.ok) {
        console.warn("[providers] test refused: Base URL is not an http(s) URL");
        if (name) setProviderHealth(name, { ok: false, error: urlCheck.error, testedAt: Date.now() });
        return { ok: false, error: urlCheck.error };
      }
      // Block auth fields: masked header values restore BY NAME from the saved entry's block;
      // with a masked (`***`) key, any changed header / authHeader needs the key re-entered, and a
      // `$NAME` header resolves only as saved (the server env must not flow to a browser-chosen host).
      let blockAuth: ReturnType<typeof resolveProbeBlockAuth> = {};
      let headerRefusal: string | undefined;
      if (isRec(body.block)) {
        const savedEntry = name && Object.hasOwn(readProvidersRaw(), name) ? readProvidersRaw()[name] : undefined;
        const saved = savedEntry?.block;
        // A saved secret (masked header restored, or an unchanged `$NAME` header resolved from the
        // server env) may only go to the Base URL it was saved with — even with a fresh key.
        let usesSavedSecret = false;
        const savedHeaders = isRec(saved?.headers) ? (saved!.headers as Record<string, unknown>) : {};
        const savedValue = (header: string): unknown => {
          const hit = Object.keys(savedHeaders).find((k) => k.toLowerCase() === header.toLowerCase());
          return hit === undefined ? undefined : savedHeaders[hit];
        };
        const restored: Record<string, string> = {};
        let changed = false;
        for (const [header, value] of Object.entries(isRec(body.block.headers) ? body.block.headers : {})) {
          if (typeof value !== "string") continue;
          const was = savedValue(header);
          if (value === ENV_MASK_MARKER) {
            if (typeof was !== "string") {
              headerRefusal = "A masked header has no saved value";
              break;
            }
            restored[header] = was;
            usesSavedSecret = true;
            continue;
          }
          if (value === was && classifyValue(value) === "reference") usesSavedSecret = true;
          if (value !== was) {
            changed = true;
            if (classifyValue(value) === "reference") {
              headerRefusal = ENV_HEADER_BINDING_ERROR;
              break;
            }
          }
          restored[header] = value;
        }
        const authHeader = body.block.authHeader === true;
        if (authHeader !== (saved?.authHeader === true)) changed = true;
        if (!headerRefusal && apiKey === REDACTED && changed) headerRefusal = CHANGED_HEADERS_ERROR;
        if (!headerRefusal && usesSavedSecret) {
          const savedUrl = typeof savedEntry?.baseUrl === "string" ? normalizeBaseUrl(savedEntry.baseUrl) : null;
          if (savedUrl === null || savedUrl !== normalizeBaseUrl(baseUrl)) headerRefusal = CHANGED_BASE_URL_ERROR;
        }
        if (!headerRefusal) blockAuth = resolveProbeBlockAuth({ headers: restored, authHeader });
      }
      if (headerRefusal) {
        console.warn(`[providers] test refused (headers) host=${urlCheck.url.hostname}`);
        if (name) setProviderHealth(name, { ok: false, error: headerRefusal, testedAt: Date.now() });
        return { ok: false, error: headerRefusal };
      }
      const resolved = resolveProbeApiKey({
        apiKey,
        name,
        readProviders: readProvidersRaw,
        requestBaseUrl: baseUrl,
      });
      if (!resolved.ok) {
        if (resolved.error === CHANGED_BASE_URL_ERROR || resolved.error === ENV_KEY_BINDING_ERROR) {
          console.warn(`[providers] test refused (secret not bound to saved Base URL) host=${urlCheck.url.hostname}`);
        }
        // A key-resolution failure is still a Test result: cache it so a prior
        // green pill does not survive a now-failing config. See change:
        // surface-provider-health-in-settings.
        if (name) setProviderHealth(name, { ok: false, error: resolved.error, testedAt: Date.now() });
        return { ok: false, error: resolved.error };
      }

      const result = await probeProvider({
        baseUrl,
        apiKey: resolved.key,
        api,
        ...blockAuth,
      });
      // Cache the Test result so the panel's pill reflects it. See change:
      // surface-provider-health-in-settings.
      if (name) setProviderHealth(name, toHealth(result));
      return result;
    },
  );
}
