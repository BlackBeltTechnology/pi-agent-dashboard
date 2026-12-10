/**
 * `GET` / `PUT /api/provider-overrides/:provider` — one provider's block in pi's
 * `<agentDir>/models.json`. Reads mask secrets; writes run the pre-pi checks,
 * pi's two layers and the locked tmp+rename store (see `models-json-store.ts`).
 * Logs carry provider / outcome / code, never values.
 *
 * See change: add-provider-advanced-settings (D2, D3, tasks 2.4).
 */

import type {
  ProviderOverrideRead,
  ProviderOverrideReadOnlyReason,
  ProviderOverrideRefusal,
  ProviderOverrideWriteOk,
} from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import type { FastifyInstance, FastifyReply } from "fastify";
import { auditLine, auditPrefix, auditRequestFields } from "../auth/audit-log.js";
import { listModelsJsonProviderIds, readModelsJsonBlock, writeModelsJsonBlock } from "../auth/models-json-store.js";
import { resolveAuthJsonKey } from "../auth/provider-auth-storage.js";
import { type BlockRefusal, checkRawBodySize, maskBlock } from "../auth/provider-block-checks.js";
import { invalidateCopiesOf, scheduleCompletionTest } from "../model-proxy/completion-test.js";
import { packageProviderIds } from "../model-proxy/package-provider-ids.js";
import { collectDashboardOrigins, isSelfPointing } from "../model-proxy/recursion-guard.js";
import { getBuiltinProviderIds, refreshModelRegistry } from "../model-proxy/registry-singleton.js";
import { getLatestCatalogue } from "../package/provider-catalogue-cache.js";
import { readProvidersFromDisk } from "../package/provider-probe.js";
import type { PiGateway } from "../pi/pi-gateway.js";
import { getTunnelUrl } from "../tunnel/tunnel.js";
import type { NetworkGuard } from "./route-deps.js";

const AREA = "provider-overrides";

function send(reply: FastifyReply, r: BlockRefusal): ProviderOverrideRefusal {
  reply.code(r.status);
  return { success: false, code: r.code, error: r.error };
}

/**
 * Parse a raw JSON body from the pass-through buffer parser: size check on the raw
 * bytes first (413 `too_large`), then JSON.parse (own `__proto__` keys survive, so
 * `prepareBlock` can refuse them). Reusable by `PATCH /api/providers/:name`.
 */
export function parseRawBlockBody(
  raw: unknown,
  prefix: "provider_overrides" | "providers",
): { ok: true; value: unknown } | { ok: false; refusal: BlockRefusal } {
  const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(typeof raw === "string" ? raw : "");
  const tooLarge = checkRawBodySize(buf.length, prefix);
  if (tooLarge) return { ok: false, refusal: tooLarge };
  try {
    return { ok: true, value: JSON.parse(buf.toString("utf-8")) };
  } catch {
    return { ok: false, refusal: { status: 400, code: `${prefix}.invalid_body`, error: "Body is not valid JSON" } };
  }
}

export function registerProviderOverrideRoutes(
  fastify: FastifyInstance,
  deps: { networkGuard: NetworkGuard; piGateway?: PiGateway; port?: number },
): void {
  const { networkGuard, piGateway } = deps;

  const dashboardOrigins = () => {
    const tunnelUrl = getTunnelUrl();
    const tunnelHostname = tunnelUrl ? new URL(tunnelUrl).hostname : undefined;
    return collectDashboardOrigins(deps.port ?? 8000, { tunnelHostname });
  };

  // A package provider (loader-owned or session-reported) is extension-set: only a
  // package defines it. See change: package-registered-provider-loading (D6).
  const extensionSet = (provider: string): boolean =>
    packageProviderIds.all().has(provider) ||
    getLatestCatalogue().some((p) => p.id === provider && p.modelsSetByExtension === true);

  /** 409 / 404 scoping shared by GET and PUT; returns a refusal or `null`. */
  async function scope(provider: string): Promise<BlockRefusal | null> {
    if (Object.hasOwn(readProvidersFromDisk(), provider)) {
      return { status: 409, code: "provider_overrides.owned_by_providers_json", error: "This provider is edited through /api/providers/:name" };
    }
    // Builds the registry first, so the package classification below can run.
    const builtins = await getBuiltinProviderIds();
    // Package providers pass before the 404 so their extension flag is read.
    if (extensionSet(provider)) return null;
    if (!builtins.has(provider) && !listModelsJsonProviderIds().includes(provider)) {
      return { status: 404, code: "provider_overrides.not_found", error: "Unknown provider" };
    }
    return null;
  }

  fastify.register(async (api) => {
    // Pass the raw bytes through: the 256 KiB cap is counted before parsing and Fastify's
    // JSON parser would refuse a `__proto__` key before the route could answer `prototype_key`.
    api.addContentTypeParser("application/json", { parseAs: "buffer", bodyLimit: 8 * 1024 * 1024 }, (_req, body, done) => done(null, body));

    api.get<{ Params: { provider: string } }>(
      "/api/provider-overrides/:provider",
      { preHandler: networkGuard },
      async (request, reply) => {
        // A split API-key row (`openai-api`) edits pi's provider (`openai`).
        const provider = resolveAuthJsonKey(request.params.provider);
        const refused = await scope(provider);
        if (refused) return send(reply, refused);
        const r = await readModelsJsonBlock(provider);
        if (!r.ok) return send(reply, r.refusal);
        const { read } = r;
        let reason: ProviderOverrideReadOnlyReason | undefined = read.fileRefusal ? `provider_overrides.${read.fileRefusal}` : undefined;
        if (!reason && extensionSet(provider)) reason = "provider_overrides.set_by_extension";
        const out: ProviderOverrideRead = {
          provider,
          block: read.block ? maskBlock(read.block) : {},
          revision: read.revision,
          writable: reason === undefined,
          ...(reason ? { reason } : {}),
        };
        return out;
      },
    );

    api.put<{ Params: { provider: string }; Body: unknown }>(
      "/api/provider-overrides/:provider",
      { preHandler: networkGuard, bodyLimit: 8 * 1024 * 1024 },
      async (request, reply) => {
        // A split API-key row (`openai-api`) edits pi's provider (`openai`).
        const provider = resolveAuthJsonKey(request.params.provider);
        const log = (outcome: string, code?: string) =>
          auditLine(AREA, "put", { provider: auditPrefix(provider, 64), outcome, ...(code ? { code } : {}), ...auditRequestFields(request) });
        const refuse = (r: BlockRefusal) => {
          log("refused", r.code);
          return send(reply, r);
        };

        const body = parseRawBlockBody(request.body, "provider_overrides");
        if (!body.ok) return refuse(body.refusal);
        const parsed = body.value as { block?: unknown; revision?: unknown } | null;
        if (!parsed || typeof parsed !== "object" || typeof parsed.revision !== "string" || !("block" in parsed)) {
          return refuse({ status: 400, code: "provider_overrides.invalid_body", error: "Body must be { block, revision }" });
        }

        const refused = await scope(provider);
        if (refused) return refuse(refused);
        if (extensionSet(provider)) {
          return refuse({ status: 409, code: "provider_overrides.set_by_extension", error: "An extension sets this provider's models" });
        }

        const result = await writeModelsJsonBlock({
          provider,
          block: parsed.block,
          revision: parsed.revision,
          isBuiltIn: (await getBuiltinProviderIds()).has(provider),
          isSelfPointing: (url) => isSelfPointing(url, dashboardOrigins()),
        });
        if (!result.ok) return refuse(result.refusal);

        // Sessions re-read models.json on credentials_updated (no refreshProviders: nothing was re-registered).
        try {
          await refreshModelRegistry();
        } catch {
          // The write succeeded; a registry refresh failure is surfaced by the registry's own errors.
        }
        piGateway?.broadcast({ type: "credentials_updated" });
        // Completion test (D6): the override may change the Base URL or headers every row of this provider
        // uses, so each row (OAuth, key, `-api` twin) is re-tested; its copies' results no longer hold.
        // A row that does not exist answers 404 inside the test and does nothing.
        invalidateCopiesOf(provider);
        scheduleCompletionTest([
          { source: "auth", id: provider },
          { source: "auth", id: `${provider}-api` },
        ]);
        log("ok");
        const ok: ProviderOverrideWriteOk = { success: true, block: maskBlock(result.block), revision: result.revision };
        return ok;
      },
    );
  });
}
