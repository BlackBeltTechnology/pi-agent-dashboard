/**
 * REST routes for pi provider authentication — OAuth sign-in plus API keys.
 *
 * OAuth is delegated: every flow (PKCE, the loopback callback listener,
 * device-code polling, the code-for-token exchange) belongs to the pi runtime's
 * own `login()`. This module is the host side — it starts a flow, reports what
 * the flow is waiting on, forwards the operator's answer, and cancels. It never
 * constructs an authorization URL.
 *
 * See change: delegate-provider-oauth-to-pi-ai (D2, D6, D7).
 */


import {
  catalogIdFor,
  ENV_MAX_NAME_LENGTH,
  ENV_MAX_VALUE_LENGTH,
  ENV_MAX_VARS,
  providerMethods,
  validateEnvName,
} from "@blackbelt-technology/pi-dashboard-shared/provider-env-catalog.js";
import type {
  CatalogueReadyResponse,
  LegacyProviderIdsResponse,
  ProviderTestBody,
} from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import type { FastifyInstance } from "fastify";
import { auditLine, auditPrefix, auditRequestFields } from "../auth/audit-log.js";
import { beginFlow, isPluginFlow } from "../auth/begin-flow.js";
import { readStoredBlock } from "../auth/models-json-store.js";
import {
  abortAllFlows,
  cancelFlow,
  getFlow,
  type OAuthFlow,
  pruneFlows,
  startFlowPruneTimer,
  toFlowStatus,
} from "../auth/provider-auth-adapter.js";
import {
  getOAuthRegistry,
  type OAuthRegistryEntry,
} from "../auth/provider-auth-handlers.js";
import { getPackageProviderIds, oauthRegistryReady, withoutPackageProviders } from "../auth/provider-auth-registry.js";
import {
  type ApiKeyPatch,
  CredentialTypeConflictError,
  EnvWriteError,
  getAuthStatus,
  getOAuthProvidersMeta,
  mergeApiKeyCredential,
  oauthIdSet,
  readAuthJson,
  removeCredential,
  resolveAuthJsonKey,
  resolveCatalogue,
  writeCredential,
} from "../auth/provider-auth-storage.js";
import { detectHost, type HostDetectDeps } from "../auth/provider-host-detect.js";
import { inspectKeyFile } from "../auth/provider-key-file.js";
import {
  configureRadiusMcp,
  type RadiusMcpService,
  readRadiusMcpStatus,
} from "../auth/radius-mcp.js";
import {
  applyRadiusOverride,
  isRadiusOverridden,
  isRadiusRuntimeAvailable,
} from "../auth/radius-override.js";
import { scanLegacyProviderIds } from "../auth/scan-legacy-provider-ids.js";
import { clearKeyCheck, type KeyCheckDeps, startVertexKeyCheck } from "../auth/vertex-key-check.js";
import type { BrowseRoots } from "../lib/browse-roots.js";
import {
  CompletionTestHttpError,
  decorateWithCompletion,
  dropCompletionResults,
  invalidateCopiesOf,
  listTestModels,
  runCompletionTest,
  scheduleCompletionTest,
} from "../model-proxy/completion-test.js";
import { refreshPackageProviders } from "../model-proxy/package-model-refresh.js";
import { refreshModelRegistry } from "../model-proxy/registry-singleton.js";
import { isCatalogueReady } from "../package/provider-catalogue-cache.js";
import type { BrowserGateway } from "../pairing/browser-gateway.js";
import type { PiGateway } from "../pi/pi-gateway.js";
import type { NetworkGuard } from "./route-deps.js";

export interface ProviderAuthRouteDeps {
  piGateway: PiGateway;
  browserGateway: BrowserGateway;
  /**
   * `preHandler` of the completion-test routes (`POST /api/provider-auth/test`,
   * `GET /api/provider-auth/test-models`): they spend provider quota with the server's credentials.
   * Production always passes it; absent → unguarded (route tests).
   * See change: add-provider-completion-test (D9).
   */
  networkGuard?: NetworkGuard;
  /**
   * Registry override. Production reads the bootstrap-built registry; tests
   * inject a scripted set so no real provider flow is ever started.
   */
  oauthRegistry?: OAuthRegistryEntry[];
  /** Readiness-gate override paired with {@link oauthRegistry}. */
  oauthReady?: Promise<void>;
  /**
   * Radius MCP follow-up wiring: the (lazy) `mcp-client` config service and the
   * reload fan-out. Absent → the Radius MCP routes answer 503 runtime-unavailable.
   * See change: add-radius-provider-login (D5).
   */
  radiusMcp?: {
    service: () => RadiusMcpService;
    reload: () => Promise<{ reloaded: number; deferred: number }>;
  };
  /**
   * Browse confinement for `GET /api/provider-auth/key-file`: the shared-root
   * set for a request that is not locally trusted, else `null`. Absent →
   * unconfined (tests). See change: add-provider-env-config (D7).
   */
  browseConfine?: (request: { ip: string; headers: Record<string, unknown> }) => Promise<BrowseRoots | null>;
  /** Host-detection overrides (tests). */
  hostDetect?: HostDetectDeps;
  /** Vertex key-check overrides (tests: stubbed fetch / timeout). */
  keyCheck?: Omit<KeyCheckDeps, "log">;
  /**
   * Pull a package provider's models after its credential changed. Default: the package refresh
   * coordinator. See change: refresh-session-models-on-provider-change (D3).
   */
  refreshPackageProvider?: (id: string) => Promise<unknown>;
}

export type ParsedBody =
  | { ok: true; provider: string; patch: ApiKeyPatch }
  | { ok: false; error: { code: string; vars?: Record<string, string> } };

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** Shape + stateless checks of the PUT body (D3/D4). Reused by the package credential route. */
export function parseApiKeyBody(body: unknown): ParsedBody {
  const bad = (code: string, vars?: Record<string, string>): ParsedBody => ({ ok: false, error: { code, ...(vars ? { vars } : {}) } });
  if (!isPlainObject(body) || typeof body.provider !== "string" || !body.provider) return bad("provider_auth.provider_required");
  // A prototype name as an auth.json key would set the object's prototype instead of an entry.
  if (body.provider === "__proto__" || body.provider === "constructor" || body.provider === "prototype") {
    return bad("provider_auth.provider_required");
  }
  const patch: ApiKeyPatch = {};
  if (body.key !== undefined) {
    if (body.key !== null && typeof body.key !== "string") return bad("provider_auth.key_empty");
    if (body.key === "") return bad("provider_auth.key_empty");
    patch.key = body.key;
  }
  if (body.env !== undefined) {
    if (!isPlainObject(body.env)) return bad("provider_auth.env_value_invalid");
    const { set, remove } = body.env;
    if (set !== undefined && !isPlainObject(set)) return bad("provider_auth.env_value_invalid");
    if (remove !== undefined && (!Array.isArray(remove) || remove.some((n) => typeof n !== "string"))) {
      return bad("provider_auth.env_name_invalid");
    }
    // Bounded work under the lock: no more names per request than may be stored.
    if (Object.keys((set as object) ?? {}).length > ENV_MAX_VARS || ((remove as unknown[]) ?? []).length > ENV_MAX_VARS) {
      return bad("provider_auth.env_too_many");
    }
    // Copied onto a null-prototype object: a `__proto__` key stays data.
    const setCopy: Record<string, string> = Object.create(null);
    for (const [n, v] of Object.entries((set as Record<string, unknown>) ?? {})) setCopy[n] = v as string;
    patch.env = { set: setCopy, remove: [...((remove as string[]) ?? [])] };
  }
  if (patch.key === undefined && patch.env === undefined) return bad("provider_auth.nothing_to_save");
  if (patch.env) {
    const removed = new Set(patch.env.remove);
    const both = Object.keys(patch.env.set ?? {}).find((n) => removed.has(n));
    if (both) return bad("provider_auth.env_patch_conflict", { name: both });
  }
  return { ok: true, provider: body.provider, patch };
}

/** Name/value rules (D4) against the provider's catalogue. `null` = valid. Reused by the package credential route. */
export function validateEnvPatch(
  providerId: string,
  env: ApiKeyPatch["env"],
): { code: string; vars?: Record<string, string> } | null {
  if (!env) return null;
  for (const name of env.remove ?? []) {
    const err = validateEnvName(providerId, name);
    if (err === "provider_auth.env_name_invalid") return { code: err, vars: { name: name.slice(0, ENV_MAX_NAME_LENGTH) } };
  }
  for (const [name, value] of Object.entries(env.set ?? {})) {
    const shown = name.slice(0, ENV_MAX_NAME_LENGTH);
    if (name.length > ENV_MAX_NAME_LENGTH) return { code: "provider_auth.env_value_too_long", vars: { name: shown } };
    const err = validateEnvName(providerId, name);
    if (err) return { code: err, vars: { name: shown } };
    if (typeof value !== "string") return { code: "provider_auth.env_value_invalid", vars: { name } };
    if (value.length > ENV_MAX_VALUE_LENGTH) return { code: "provider_auth.env_value_too_long", vars: { name } };
  }
  return null;
}

// ── Route registration ───────────────────────────────────────────────────────

export function registerProviderAuthRoutes(
  fastify: FastifyInstance,
  deps: ProviderAuthRouteDeps,
) {
  const { piGateway } = deps;
  // An injected registry gets the same Radius override filter `getOAuthRegistry()`
  // applies. See change: add-radius-provider-login (D2).
  const registry = (): OAuthRegistryEntry[] =>
    deps.oauthRegistry ? withoutPackageProviders(applyRadiusOverride(deps.oauthRegistry)) : getOAuthRegistry();
  // Resolved ONCE, at registration: production kicks the build off at boot (so
  // the first request rarely waits for the ~330 ms runtime import); tests inject
  // a settled promise and never touch the SDK.
  const registryReady: Promise<void> = deps.oauthReady ?? oauthRegistryReady();
  function notifyBridges() {
    // Tell every bridge to reload auth.json + refresh its model registry.
    // Each bridge will then push a fresh per-session models_list (and
    // providers_list); browsers pick those up via the existing per-session
    // broadcast and update modelsMap / catalogue cache without needing a
    // global wipe. See change: simplify-model-selection-channels.
    piGateway.broadcast({ type: "credentials_updated" });
    // Eager-refresh model proxy registry so /v1/models reflects the change.
    refreshModelRegistry().catch(() => {});
  }
  const refreshPackageProvider =
    deps.refreshPackageProvider ?? ((id: string) => refreshPackageProviders([id], "credential"));
  /** Setup sync (D3): a package provider's models are pulled, then bridges are told again. Built-ins: no-op. */
  function syncPackageProvider(id: string): void {
    if (!getPackageProviderIds().has(id)) return;
    void refreshPackageProvider(id)
      .catch(() => {})
      .then(() => notifyBridges());
  }

  /**
   * Resolve a flow for the status / input / cancel routes. Plugin-started
   * flows (`plugin:<id>:<key>`) do not wait for the pi-ai provider registry,
   * so plugin sign-in works even when that registry is slow or failed.
   * See change: expose-plugin-credential-and-oauth-seams (D3).
   */
  async function lookupFlow(flowId: string): Promise<OAuthFlow | undefined> {
    pruneFlows();
    const early = getFlow(flowId);
    if (early && isPluginFlow(early)) return early;
    await registryReady;
    pruneFlows();
    return getFlow(flowId);
  }

  const stopPruneTimer = startFlowPruneTimer();
  fastify.addHook("onClose", async () => {
    stopPruneTimer();
    abortAllFlows();
  });

  // List OAuth providers (id, name, flowType) from the runtime registry.
  fastify.get("/api/provider-auth/providers", async () => {
    await registryReady;
    return getOAuthProvidersMeta(registry());
  });

  // List provider ids the dashboard can drive a login flow for. Catalogue ids
  // absent here = OAuth providers the UI knows about but cannot complete a
  // login for. See change: adopt-pi-071-072-073-features.
  fastify.get("/api/provider-auth/handlers", async () => {
    await registryReady;
    return { ids: registry().map((e) => e.id) };
  });

  // Radius MCP follow-up (pi 1.0.0 `/login` parity): GET reports whether the
  // Pi-global mcp.json already points the Radius MCP server at the Radius
  // login; POST configures it and reloads sessions. Never logs the body or any
  // credential. See change: add-radius-provider-login (D5).
  const radiusMcpDeps = () => {
    const wiring = deps.radiusMcp;
    return {
      runtimeAvailable: () => wiring !== undefined && isRadiusRuntimeAvailable(),
      hasRadiusCredential: () => readAuthJson().radius?.type === "oauth",
      isOverridden: isRadiusOverridden,
      service: () => (wiring as NonNullable<typeof wiring>).service(),
      reload: () => (wiring as NonNullable<typeof wiring>).reload(),
    };
  };
  fastify.get("/api/provider-auth/radius/mcp", async (_request, reply) => {
    await registryReady;
    const out = readRadiusMcpStatus(radiusMcpDeps());
    return reply.code(out.status).send(out.body);
  });
  fastify.post("/api/provider-auth/radius/mcp", async (request, reply) => {
    await registryReady;
    const out = await configureRadiusMcp(radiusMcpDeps());
    // Audit a configured outcome only (D2); `written` is a boolean, never request data.
    if (out.status === 200) {
      auditLine("provider-auth", "radius_mcp", { written: out.body.written === true, ...auditRequestFields(request) });
    }
    return reply.code(out.status).send(out.body);
  });

  // Full status (OAuth + API key)
  fastify.get("/api/provider-auth/status", async () => {
    await registryReady;
    // Cold-cache nudge: if no bridge has pushed a catalogue yet, ask
    // every connected pi to send one. Best-effort, doesn't block this
    // response. See change: replace-hardcoded-provider-lists.
    if (!isCatalogueReady()) {
      for (const sid of piGateway.getConnectedSessionIds()) {
        piGateway.sendToSession(sid, { type: "request_providers", sessionId: sid });
      }
    }
    // Cached completion results only — never tests on read. See change: add-provider-completion-test (D8).
    return decorateWithCompletion(await getAuthStatus());
  });

  // ── Completion test (D9): one tiny reply from a Connected row, through the dashboard's own model
  // runtime. The body is read for `source`, `id` and `model` ONLY — no URL, key or header ever comes
  // from the request. See change: add-provider-completion-test.
  const testGuard = deps.networkGuard ? { preHandler: deps.networkGuard } : {};
  const isSource = (v: unknown): v is ProviderTestBody["source"] => v === "auth" || v === "custom";

  fastify.post<{ Body: unknown }>("/api/provider-auth/test", testGuard, async (request, reply) => {
    await registryReady;
    const body = request.body;
    const raw = isPlainObject(body) ? body : {};
    if (!isSource(raw.source) || typeof raw.id !== "string" || !raw.id || (raw.model !== undefined && typeof raw.model !== "string")) {
      return reply.code(400).send({ error: "source (auth|custom) and id are required" });
    }
    try {
      return await runCompletionTest({ source: raw.source, id: raw.id, ...(raw.model ? { model: raw.model } : {}) });
    } catch (err) {
      if (err instanceof CompletionTestHttpError) return reply.code(err.status).send({ error: err.message });
      request.log.error(err, "Provider completion test failed");
      return reply.code(500).send({ error: "Provider test failed" });
    }
  });

  fastify.get<{ Querystring: { source?: string; id?: string } }>("/api/provider-auth/test-models", testGuard, async (request, reply) => {
    await registryReady;
    const { source, id } = request.query ?? {};
    if (!isSource(source) || typeof id !== "string" || !id) {
      return reply.code(400).send({ error: "source (auth|custom) and id are required" });
    }
    try {
      return await listTestModels(source, id);
    } catch (err) {
      if (err instanceof CompletionTestHttpError) return reply.code(err.status).send({ error: err.message });
      request.log.error(err, "Provider test model list failed");
      return reply.code(500).send({ error: "Provider test model list failed" });
    }
  });

  // Catalogue availability (D5): lets the client distinguish "no api-key
  // credentials" from "the api-key provider list is unavailable". A separate
  // route on purpose — the /status body is a bare array clients pin, and a
  // header is invisible to non-browser consumers. See change:
  // redesign-providers-settings-page.
  fastify.get("/api/provider-auth/catalogue-ready", async (): Promise<CatalogueReadyResponse> => {
    await registryReady;
    const ready = isCatalogueReady();
    if (ready) return { ready, fallback: false };
    // `fallback`: an api-key row can actually be shown (computed after the
    // custom filter). See change: fix-provider-catalogue-first-run (D4).
    const fallbackRows = await resolveCatalogue();
    return { ready, fallback: fallbackRows.some((e) => !e.custom) };
  });

  // Provider ids pi renamed that still appear in pi's agent-dir files. A
  // separate route (the /status body is a bare array clients pin). Read-only,
  // lock-free scan; ids + location tokens only. See change:
  // update-pi-core-1-1-adopt-apis (D4).
  fastify.get("/api/provider-auth/legacy-provider-ids", async (): Promise<LegacyProviderIdsResponse> => {
    return { legacyProviderIds: scanLegacyProviderIds() };
  });

  // Start a sign-in flow of any shape. Answers once the flow produced its
  // first user-facing step (authorization URL, device code, or an answerable
  // prompt), or failed, or went quiet for 15 s.
  fastify.post<{ Body: { provider?: unknown; enterpriseDomain?: unknown } }>(
    "/api/provider-auth/start",
    async (request, reply) => {
      await registryReady;
      pruneFlows();

      const body = request.body ?? {};
      const provider = typeof body.provider === "string" ? body.provider : "";
      const entry = registry().find((e) => e.id === provider);
      if (!entry) {
        return reply.code(400).send({ error: `Unknown OAuth provider: ${provider}` });
      }

      // Supersede + serialization + start race: see `beginFlow`.
      const result = await beginFlow({
        provider,
        loginFlow: entry.auth,
        // A blank string is meaningful ("github.com"); null / 42 / absent are
        // not pre-answers at all.
        preAnswers:
          typeof body.enterpriseDomain === "string" ? [body.enterpriseDomain] : [],
        writeCredential,
        notifyBridges,
        // The OAuth row (row id = provider id) is marked `testing` and tested once, after the sign-in.
        // See change: add-provider-completion-test (D6).
        onCredentialStored: (id) => scheduleCompletionTest([{ source: "auth", id }]),
      });
      if (!result.ok) {
        if (result.code === "start_timeout") {
          return reply.code(504).send({ error: result.message });
        }
        // Failed before producing anything to render: there is no id worth
        // polling, so the message travels in this response.
        return reply.code(500).send({ error: result.message });
      }
      auditLine("provider-auth", "oauth_start", { provider: auditPrefix(provider, 64), ...auditRequestFields(request) });
      return toFlowStatus(result.flow);
    },
  );

  // Poll a flow's status.
  fastify.get<{ Params: { flowId: string } }>(
    "/api/provider-auth/flow/:flowId",
    async (request, reply) => {
      const flow = await lookupFlow(request.params.flowId);
      if (!flow) return reply.code(404).send({ error: "Invalid or expired flow" });
      return toFlowStatus(flow);
    },
  );

  // Answer the flow's currently pending prompt. The value may be a secret
  // (authorization code / a redirect URL carrying one), so it is handed to the
  // flow unchanged and NEVER logged, persisted, or echoed back.
  fastify.post<{ Params: { flowId: string }; Body: { value?: unknown } }>(
    "/api/provider-auth/flow/:flowId/input",
    async (request, reply) => {
      const flow = await lookupFlow(request.params.flowId);
      if (!flow) return reply.code(404).send({ error: "Invalid or expired flow" });
      const resolve = flow.resolveInput;
      if (!resolve) {
        return reply.code(409).send({ error: "No input pending for this flow" });
      }
      resolve(typeof request.body?.value === "string" ? request.body.value : "");
      // The value may be an auth code: only the flow id prefix is audited (D2).
      auditLine("provider-auth", "flow_input", { flow: auditPrefix(request.params.flowId), ...auditRequestFields(request) });
      return reply.code(202).send({ ok: true });
    },
  );

  // Cancel a flow. The record stays readable until pruned so the caller can
  // observe `status: "error", error: "Cancelled"`.
  fastify.delete<{ Params: { flowId: string } }>(
    "/api/provider-auth/flow/:flowId",
    async (request, reply) => {
      const flow = await lookupFlow(request.params.flowId);
      if (!flow) return reply.code(404).send({ error: "Invalid or expired flow" });
      cancelFlow(flow);
      return reply.code(204).send();
    },
  );

  // Host detection for the settings pane: names, regions, project ids and
  // account emails only. See change: add-provider-env-config (D6).
  fastify.get<{ Querystring: { provider?: string } }>("/api/provider-auth/detect", async (request) => {
    const provider = typeof request.query?.provider === "string" ? request.query.provider : "";
    const found = detectHost(catalogIdFor(provider), deps.hostDetect);
    auditLine("provider-auth", "host_detect", {
      provider: auditPrefix(provider, 64),
      suggested: found.suggested ?? "",
      ...auditRequestFields(request),
    });
    return found;
  });

  // Service-account key file → project + account only, behind the browse
  // confinement for the request. See change: add-provider-env-config (D7).
  fastify.get<{ Querystring: { path?: string } }>("/api/provider-auth/key-file", async (request, reply) => {
    const raw = typeof request.query?.path === "string" ? request.query.path : "";
    if (!raw.trim()) return reply.code(400).send({ ok: false, error: "provider_auth.key_file_not_found" });
    const roots = deps.browseConfine ? await deps.browseConfine(request) : null;
    const info = await inspectKeyFile(raw, roots);
    auditLine("provider-auth", "key_file", {
      outcome: info.ok ? "ok" : info.error,
      ...auditRequestFields(request),
    });
    return info;
  });

  // Save an API key and/or an `env` patch (D3). Stateless validation (D4)
  // here; the checks that need the stored entry run under the lock.
  fastify.put<{ Body: unknown }>(
    "/api/provider-auth/api-key",
    async (request, reply) => {
      await registryReady;
      const parsed = parseApiKeyBody(request.body);
      if (!parsed.ok) {
        return reply.code(400).send({ error: parsed.error.code, code: parsed.error.code, ...(parsed.error.vars ? { vars: parsed.error.vars } : {}) });
      }
      const { provider, patch } = parsed;
      try {
        // Resolve the authJsonKey for API key providers (e.g., "anthropic-api" → "anthropic")
        const authJsonKey = resolveAuthJsonKey(provider);
        const invalid = validateEnvPatch(authJsonKey, patch.env);
        if (invalid) return reply.code(400).send({ error: invalid.code, code: invalid.code, ...(invalid.vars ? { vars: invalid.vars } : {}) });
        const { keyChanged } = await mergeApiKeyCredential(authJsonKey, patch);
        // Names only, never values. See change: add-provider-env-config (D4).
        // A key-only write keeps today's exact line; env names are appended when present.
        const envSet = Object.keys(patch.env?.set ?? {}).join(",").slice(0, 512);
        const envRemove = (patch.env?.remove ?? []).join(",").slice(0, 512);
        auditLine("provider-auth", "key_set", {
          provider: auditPrefix(authJsonKey, 64),
          ...(patch.key === null ? { key: "removed" } : patch.key === undefined ? { key: "kept" } : {}),
          ...(envSet ? { envSet } : {}),
          ...(envRemove ? { envRemove } : {}),
          ...auditRequestFields(request),
        });
        // D8 — a Vertex key is checked in the background; the save never waits.
        const check = providerMethods(authJsonKey).find((m) => m.check)?.check;
        if (check && typeof patch.key === "string") {
          const blockBaseUrl = readStoredBlock(authJsonKey)?.baseUrl;
          startVertexKeyCheck(authJsonKey, patch.key, check.model, {
            baseUrl: typeof blockBaseUrl === "string" ? blockBaseUrl : undefined,
            ...deps.keyCheck,
            log: (line) => auditLine("provider-auth", "key_check", { provider: auditPrefix(line.provider, 64), state: line.state, status: String(line.status ?? "") }),
          }).catch(() => {}); // settles its own result; never rejects, never awaited by the save
        } else if (keyChanged) {
          clearKeyCheck(authJsonKey);
        }
        notifyBridges();
        syncPackageProvider(authJsonKey);
        // Completion test (D6): a removal drops the row's result; a save marks the row `testing` NOW (so the
        // row returned below carries it) and tests it once. The copies of the base provider no longer hold.
        // Package providers have no Connected row: nothing to test. See change: add-provider-completion-test.
        if (!getPackageProviderIds().has(authJsonKey)) {
          if (patch.key === null) dropCompletionResults([{ source: "auth", id: provider }]);
          else scheduleCompletionTest([{ source: "auth", id: provider }]);
          invalidateCopiesOf(authJsonKey);
        }
        // The write succeeded: a failing status build must not turn it into a 500.
        try {
          const rows = decorateWithCompletion(await getAuthStatus());
          const row = rows.find((r) => r.id === provider) ?? rows.find((r) => r.flowType === "api_key" && resolveAuthJsonKey(r.id) === authJsonKey);
          return row ? { ok: true, row } : { ok: true };
        } catch (err) {
          request.log.warn(err, "Saved; status row unavailable");
          return { ok: true };
        }
      } catch (err: any) {
        if (err instanceof EnvWriteError) {
          return reply.code(400).send({ error: err.code, code: err.code, ...(err.vars ? { vars: err.vars } : {}) });
        }
        // D2 — a cross-type clobber is a CONFLICT, not a server fault: 409 with
        // the stable machine code + the stored type, so the client renders a
        // translated message. See change: redesign-providers-settings-page.
        if (err instanceof CredentialTypeConflictError) {
          return reply.code(409).send({
            error: err.message,
            code: err.code,
            vars: { storedType: err.storedType },
          });
        }
        request.log.error(err, "Failed to save API key");
        return reply.code(500).send({ error: err.message || "Failed to save API key" });
      }
    },
  );

  // Remove credential. A refusal (cross-type removal per D2/X2, or corrupt
  // auth.json whose bytes could not be backed up) maps to the SAME { error,
  // code, vars } shape PUT returns, so the Settings UI can show why. See
  // changes: fix-corrupt-auth-json-500, redesign-providers-settings-page,
  // delegate-provider-oauth-to-pi-ai (the row-kind union now includes ids with
  // a stored OAuth credential that the registry does not list).
  fastify.delete<{ Params: { provider: string } }>(
    "/api/provider-auth/:provider",
    async (request, reply) => {
      await registryReady;
      try {
        const rawId = request.params.provider;
        // The kind of the row the removal was addressed to: "oauth" for an
        // OAuth id (the Subscription row, registry-listed or stored), "api_key"
        // otherwise — including an `<id>-api` twin, which resolves to the bare
        // id. A stored OAuth credential must not be revocable through the
        // api-key row (X2).
        const isOAuthRow = oauthIdSet().has(rawId);
        const authJsonKey = resolveAuthJsonKey(rawId);
        // Audit a real removal only (DELETE stays idempotent for an absent provider); `onRemoved` runs inside
        // the storage lock, so two concurrent DELETEs log exactly one `removed`.
        let removed = false;
        await removeCredential(authJsonKey, isOAuthRow ? "oauth" : "api_key", { onRemoved: () => { removed = true; } });
        if (removed) clearKeyCheck(authJsonKey);
        if (removed) auditLine("provider-auth", "removed", { provider: auditPrefix(authJsonKey, 64), ...auditRequestFields(request) });
      } catch (err: any) {
        if (err instanceof CredentialTypeConflictError) {
          return reply.code(409).send({
            error: err.message,
            code: err.code,
            vars: { storedType: err.storedType },
          });
        }
        request.log.error(err, "Failed to remove credential");
        return reply.code(500).send({ error: err.message || "Failed to remove credential" });
      }
      notifyBridges();
      syncPackageProvider(resolveAuthJsonKey(request.params.provider));
      // The credential is gone: its result (and its copies') no longer describes anything.
      dropCompletionResults([{ source: "auth", id: request.params.provider }]);
      invalidateCopiesOf(resolveAuthJsonKey(request.params.provider));
      return { ok: true };
    },
  );
}
