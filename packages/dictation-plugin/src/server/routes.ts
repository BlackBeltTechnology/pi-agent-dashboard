/**
 * REST routes under `/api/plugins/dictation/` (design D12). Tiers are in the
 * manifest's `routeTiers`; `operate` routes also need `hasOperateAuthority`, because
 * the tier gate lets trusted-network callers without credentials through.
 *
 * | GET    /status?language=       | control |         | state of every engine for a language |
 * | POST   /prepare                | control | 20/min  | { engine, languages } → the engine's ticket |
 * | GET    /assets/:sha/:file      | control |         | an installed file of a registered engine |
 * | POST   /install                | operate + authority | { engine, language } → 202, then poll status |
 * | PUT    /credential             | operate + authority | { engine, key, value }, write-only |
 * | DELETE /credential?engine=&key=| operate + authority |
 *
 * No route knows an engine by name. Nothing here logs a key, text or hint word.
 * See change: add-dictation-plugin.
 */
import { isIP } from "node:net";
import type { PluginNetworkGuard } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { assetsFor, type EngineDescriptor, type EngineServer, type EngineStatus, PrepareError } from "../shared/contract.js";
import { engineLanguages, supportedLanguage } from "../shared/languages.js";
import type { AssetStore } from "./assets.js";

const PREFIX = "/api/plugins/dictation";
const PREPARES_PER_MINUTE = 20;

export interface SecretStore {
  /** Reject with `PrepareError("store-locked")` when the store cannot be used. */
  set(engine: string, key: string, value: string): Promise<void>;
  remove(engine: string, key: string): Promise<void>;
}

interface Engine {
  descriptor: EngineDescriptor;
  server: EngineServer;
}

export interface DictationRouteDeps {
  engines: ReadonlyMap<string, Engine>;
  assets: AssetStore;
  secrets: SecretStore;
  /** This engine's `select` / `text` values from the plugin config. */
  settingsOf: (engine: string) => Record<string, string>;
  /** `ctx.identity?.hasOperateAuthority`; absent = refuse. */
  hasOperateAuthority?: (request: unknown) => boolean;
  /** Stable id of the signed-in user, if the host knows one. */
  userOf: (request: unknown) => string | undefined;
  networkGuard: PluginNetworkGuard;
  logger: { info(message: string): void; warn(message: string): void };
  now: () => number;
}

/** IPv4 as is; IPv6 as its /64, which is what one customer gets, so changing the last half buys nothing. */
function addressOf(ip: string): string {
  if (isIP(ip) !== 6 || ip.includes(".")) return ip;
  const [head = "", tail = ""] = ip.split("::");
  const groups = head.split(":").filter(Boolean);
  const rest = ip.includes("::") ? tail.split(":").filter(Boolean) : [];
  const full = [...groups, ...Array<string>(Math.max(0, 8 - groups.length - rest.length)).fill("0"), ...rest];
  return `${full.slice(0, 4).join(":")}::/64`;
}

const ENGINE_ID = { type: "string", pattern: "^[a-z][a-z0-9-]{0,63}$" } as const;
const LANGUAGE = { type: "string", pattern: "^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,4}$", maxLength: 35 } as const;
const FIELD_KEY = { type: "string", pattern: "^[A-Za-z][A-Za-z0-9]{0,63}$" } as const;

const object = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties }) as const;

export async function mountDictationRoutes(fastify: FastifyInstance, deps: DictationRouteDeps): Promise<void> {
  const { engines, assets } = deps;

  /** Per signed-in user, else per address. In the route config: the host has a limiter of its own, which reads it too. */
  const limit = (max: number) => ({
    rateLimit: { max, timeWindow: 60_000, keyGenerator: (request: FastifyRequest) => deps.userOf(request) ?? addressOf(request.ip) },
  });

  const installable = (id: string, language: string) => {
    const engine = engines.get(id);
    const known = engine && supportedLanguage(engine.descriptor, language);
    return known && assetsFor(engine.descriptor, known);
  };

  /** One log line per preparation and download: no key, text or hint. */
  const log = (action: string, engine: string, language: string, startedAt: number, error?: string) => {
    const line = `${action} engine=${engine} language=${language} outcome=${error ? "failed" : "ok"}${error ? ` error=${error}` : ""} ms=${deps.now() - startedAt}`;
    if (error) deps.logger.warn(line);
    else deps.logger.info(line);
  };

  /** Ask the engine for a ticket, with a log line either way. */
  const prepare = async ({ descriptor, server }: Engine, languages: readonly string[]): Promise<{ ticket: unknown } | { error: string }> => {
    const startedAt = deps.now();
    try {
      const ticket = await server.prepare?.({ languages, settings: deps.settingsOf(descriptor.id) });
      log("prepare", descriptor.id, languages.join("+"), startedAt);
      return { ticket };
    } catch (err) {
      const error = err instanceof PrepareError ? err.reason : "internal";
      log("prepare", descriptor.id, languages.join("+"), startedAt, error);
      return { error };
    }
  };

  const statusOf = async (id: string, language: string): Promise<EngineStatus> => {
    const engine = engines.get(id);
    if (!engine) return { state: "error" };
    try {
      return await engine.server.status({ languages: engineLanguages(engine.descriptor, language, []), settings: deps.settingsOf(id) });
    } catch {
      deps.logger.warn(`status engine=${id} outcome=failed`);
      return { state: "error" };
    }
  };

  await fastify.register(async (scope) => {
    await scope.register(rateLimit, { global: false });
    scope.addHook("onSend", async (_request, reply, payload) => {
      if (!reply.hasHeader("cache-control")) reply.header("cache-control", "no-store");
      return payload;
    });

    const guard = { preHandler: deps.networkGuard };
    const operate = {
      preHandler: [
        deps.networkGuard,
        async (request: FastifyRequest, reply: FastifyReply) => {
          if (deps.hasOperateAuthority?.(request) !== true) return reply.code(403).send({ error: "operate_required" });
        },
      ],
    };

    scope.get(`${PREFIX}/status`, { ...guard, config: limit(240), schema: { querystring: object({ language: LANGUAGE }) } }, async (request) => {
      const { language } = request.query as { language: string };
      const states = await Promise.all([...engines.keys()].map(async (id) => [id, await statusOf(id, language)] as const));
      return { engines: Object.fromEntries(states) };
    });

    scope.post(
      `${PREFIX}/prepare`,
      {
        ...guard,
        config: limit(PREPARES_PER_MINUTE),
        schema: { body: object({ engine: ENGINE_ID, languages: { type: "array", minItems: 1, maxItems: 20, items: LANGUAGE } }) },
      },
      async (request, reply) => {
        const { engine: id, languages } = request.body as { engine: string; languages: string[] };
        const engine = engines.get(id);
        if (!engine?.server.prepare) return reply.code(404).send({ error: "unknown_engine" });
        const result = await prepare(engine, languages);
        if ("ticket" in result) return { ticket: result.ticket };
        const { error } = result;
        return reply.code(error === "needs-key" || error === "store-locked" ? 409 : 502).send({ error });
      },
    );

    scope.get(`${PREFIX}/assets/:sha/:file`, { ...guard, config: limit(120) }, async (request, reply) => {
      const { sha, file } = request.params as { sha: string; file: string };
      const found = assets.open(sha, file);
      if (!found) return reply.code(404).send({ error: "not_found" });
      return reply
        .header("cache-control", "private, max-age=31536000, immutable")
        .header("content-type", "application/octet-stream")
        .header("x-content-type-options", "nosniff")
        .header("content-length", found.bytes)
        .send(found.stream);
    });

    scope.post(`${PREFIX}/install`, { ...operate, config: limit(20), schema: { body: object({ engine: ENGINE_ID, language: LANGUAGE }) } }, async (request, reply) => {
      const { engine: id, language } = request.body as { engine: string; language: string };
      const files = installable(id, language);
      if (!files) return reply.code(404).send({ error: "unknown_engine" });
      const startedAt = deps.now();
      // Runs on after the answer: the files are tens of megabytes. Clients poll `status`.
      void assets.install(files).then(
        () => log("install", id, language, startedAt),
        () => log("install", id, language, startedAt, "install-failed"),
      );
      return reply.code(202).send({ status: assets.status(files) });
    });

    /** The engine, when `key` is one of its secret fields. */
    const secretOwner = (id: string, key: string) => {
      const engine = engines.get(id);
      return engine?.descriptor.settings.some((f) => f.kind === "secret" && f.key === key) ? engine : undefined;
    };
    const storeFailure = (reply: FastifyReply, err: unknown) =>
      reply.code(409).send({ error: err instanceof PrepareError ? err.reason : "internal" });

    scope.put(
      `${PREFIX}/credential`,
      {
        ...operate,
        config: limit(20),
        schema: { body: object({ engine: ENGINE_ID, key: FIELD_KEY, value: { type: "string", minLength: 1, maxLength: 500, pattern: "^[\\x21-\\x7e]+$" } }) },
      },
      async (request, reply) => {
        const { engine: id, key, value } = request.body as { engine: string; key: string; value: string };
        const engine = secretOwner(id, key);
        if (!engine) return reply.code(404).send({ error: "unknown_field" });
        try {
          await deps.secrets.set(id, key, value);
        } catch (err) {
          return storeFailure(reply, err);
        }
        // Try the key once, so a wrong one shows in settings and not at the first dictation.
        const language = engine.descriptor.languages[0] ?? "en";
        await prepare(engine, [language]);
        return { status: await statusOf(id, language) };
      },
    );

    scope.delete(
      `${PREFIX}/credential`,
      { ...operate, config: limit(20), schema: { querystring: object({ engine: ENGINE_ID, key: FIELD_KEY }) } },
      async (request, reply) => {
        const { engine: id, key } = request.query as { engine: string; key: string };
        const engine = secretOwner(id, key);
        if (!engine) return reply.code(404).send({ error: "unknown_field" });
        try {
          await deps.secrets.remove(id, key);
        } catch (err) {
          return storeFailure(reply, err);
        }
        return { status: await statusOf(id, engine.descriptor.languages[0] ?? "en") };
      },
    );
  });
}
