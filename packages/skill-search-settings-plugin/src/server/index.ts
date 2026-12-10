/**
 * skill-search-settings-plugin · SERVER entry.
 *
 *   GET /api/plugins/skill-search-settings/config → effective global values, DEFAULT flags, corrupt flag,
 *       context-manager install state, server env override, picker list
 *   PUT /api/plugins/skill-search-settings/config → validate `{enabled?, pinned?, hint?}`, then replace only
 *       the `skills` object of ~/.pi/dashboard/context_manager.json atomically (409 on a non-object file)
 *
 * Each route runs behind the dashboard's `networkGuard` inside a rate-limited scope; tiers and the MCP
 * denylist are declared in the manifest. Logs never include setting values.
 *
 * See change: add-context-manager-skill-search (design D9).
 */
import type { ServerPluginContext } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import rateLimit from "@fastify/rate-limit";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { DEFAULT_PINNED, validateBody } from "../shared/skills-settings.js";
import { ConflictError, configPath, effectiveOf, readFileState, writeSkills } from "./config-io.js";
import { type PickerSkill, pickerSkills } from "./picker.js";

export const ROUTE = "/api/plugins/skill-search-settings/config";
export const EXTENSION_NAME = "@blackbelt-technology/pi-dashboard-context-manager";
const ENV = "PI_CONTEXT_MANAGER_SKILLS";

export interface RouteLogger {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string): void;
}

export interface RouteDeps {
  logger: RouteLogger;
  networkGuard: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  /** Optional host capabilities; absent or rejecting degrade to `null` / an empty picker, never a 500. */
  isPiExtensionInstalled?: (name: string) => Promise<boolean>;
  getPiResources?: ServerPluginContext["getPiResources"];
  /** Test seam; default `process.env`. */
  env?: NodeJS.ProcessEnv;
  filePath?: () => string;
}

async function installed(deps: RouteDeps): Promise<boolean | null> {
  try {
    return deps.isPiExtensionInstalled ? await deps.isPiExtensionInstalled(EXTENSION_NAME) : null;
  } catch {
    return null;
  }
}

async function picker(deps: RouteDeps): Promise<{ skills: PickerSkill[]; scanFailed: boolean }> {
  if (!deps.getPiResources) return { skills: [], scanFailed: true };
  try {
    return { skills: pickerSkills(await deps.getPiResources()), scanFailed: false };
  } catch {
    return { skills: [], scanFailed: true };
  }
}

export async function registerRoutes(fastify: FastifyInstance, deps: RouteDeps): Promise<void> {
  const pathOf = deps.filePath ?? configPath;
  const env = deps.env ?? process.env;
  await fastify.register(async (scope) => {
    await scope.register(rateLimit, { global: true, max: 100_000, timeWindow: "1 minute", allowList: ["127.0.0.1", "::1"] });

    scope.get(ROUTE, { preHandler: deps.networkGuard }, async () => {
      const file = readFileState(pathOf());
      const [contextManagerInstalled, pick] = await Promise.all([installed(deps), picker(deps)]);
      const envValue = env[ENV];
      return {
        file: pathOf(),
        exists: file.state !== "missing",
        corrupt: file.state === "corrupt",
        ...effectiveOf(file.state === "corrupt" ? { state: "missing" } : file),
        defaults: { pinned: [...DEFAULT_PINNED] },
        envOverride: envValue === undefined ? { set: false } : { set: true, value: envValue },
        contextManagerInstalled,
        picker: pick,
      };
    });

    scope.put<{ Body: unknown }>(ROUTE, { preHandler: deps.networkGuard }, async (req, reply) => {
      const result = validateBody(req.body);
      if (!result.ok) {
        deps.logger.warn(`skill-search-settings write rejected keys=${result.errors.map((e) => e.key || "body").join(",")}`);
        reply.code(400);
        return { error: "invalid_settings", errors: result.errors };
      }
      try {
        writeSkills(pathOf(), result.value);
      } catch (e) {
        if (e instanceof ConflictError) {
          deps.logger.warn("skill-search-settings write refused: file is not a JSON object");
          reply.code(409);
          return { error: "conflict", file: e.file };
        }
        deps.logger.error(`skill-search-settings write failed code=${(e as NodeJS.ErrnoException).code ?? "unknown"}`);
        reply.code(500);
        return { error: "write_failed" };
      }
      deps.logger.info(`skill-search-settings wrote keys=${Object.keys(result.value).join(",")}`);
      return { ok: true, ...effectiveOf(readFileState(pathOf())) };
    });
  });
}

async function registerPlugin(ctx: ServerPluginContext): Promise<void> {
  ctx.logger.info("skill-search-settings-plugin server entry activated");
  await registerRoutes(ctx.fastify, {
    logger: ctx.logger,
    networkGuard: ctx.networkGuard,
    isPiExtensionInstalled: ctx.isPiExtensionInstalled,
    getPiResources: ctx.getPiResources,
  });
}

export default registerPlugin;
