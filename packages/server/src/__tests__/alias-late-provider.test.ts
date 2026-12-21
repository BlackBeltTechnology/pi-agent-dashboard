/**
 * test-plan #A14 (task 4.6): a consumer plugin that loaded and stored its
 * `ctx` BEFORE the `@` provider registered still sees the provider (lookup per
 * call), and core REST spawn follows a mapping change with no restart.
 * Lives with the server tests (the REST spawn road is core server code); the
 * plugin contexts are the real `createServerPluginContext` over one host
 * service registry, as in `dashboard-plugin-runtime`'s
 * `server-context-service-seam.test.ts`. See change: extract-roles-from-core.
 */
import Fastify from "fastify";
import {
  createAliasProviderRegistry,
  createPluginServiceRegistry,
  createServerPluginContext,
  type ModelAliasesFacade,
  type ServerContextDeps,
} from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { MODEL_ALIASES_SERVICE } from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMapServerAliasProvider } from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { setModelAliases } from "../model-aliases.js";
import { createPendingAttachRegistry } from "../pending/pending-attach-registry.js";
import { createPendingInitialPromptRegistry } from "../pending/pending-initial-prompt-registry.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { registerSessionApi } from "../session/session-api.js";

const spawn = vi.hoisted(() => vi.fn());
vi.mock("../spawn-process/process-manager.js", async (orig) => ({ ...(await orig<object>()), spawnPiSession: spawn }));
vi.mock("../spawn-process/spawn-register-watchdog.js", () => ({ armSpawnWatchdog: vi.fn() }));
vi.mock("@blackbelt-technology/pi-dashboard-shared/config.js", async (orig) => ({
  ...(await orig<object>()),
  loadConfig: () => ({ defaultModel: "" }),
}));

afterEach(() => {
  setModelAliases(undefined);
  vi.restoreAllMocks();
});

function depsFor(
  registry: ReturnType<typeof createPluginServiceRegistry>,
  aliases: ReturnType<typeof createAliasProviderRegistry>,
  pluginId: string,
): ServerContextDeps {
  return {
    fastify: {} as ServerContextDeps["fastify"],
    sessionManager: { listActive: () => [], listAll: () => [], getSession: () => undefined },
    eventStore: { getEvents: () => [], getLatestEvent: () => undefined },
    broadcastToSubscribers: () => {},
    registerPiHandler: () => {},
    registerBrowserHandler: () => {},
    onEvent: () => () => {},
    onSessionEnded: () => () => {},
    onSessionResolved: () => () => {},
    sendToSession: () => true,
    emitEventToSession: () => true,
    sendExtensionMessage: () => false,
    consumeAll: <T = unknown>(prefix: string) => registry.entries<T>(prefix),
    spawnSession: async () => ({ success: true }),
    abortSession: () => true,
    abortSpawnedRun: async () => false,
    registerCwdPolicy: () => {},
    unregisterCwdPolicy: () => {},
    provide: (name, value) => registry.provide(pluginId, name, value),
    consume: <T = unknown>(name: string) => registry.get<T>(name),
    getPluginConfig: () => ({}),
    updatePluginConfig: async () => {},
    mintSpawnToken: () => "tok-test",
    renameSession: () => false,
    assignSessionRef: () => false,
    networkGuard: async () => {},
    onShutdown: () => () => {},
    registerAliasProvider: (id, provider) => aliases.register(id, provider),
  };
}

async function restSpawn(model: string) {
  spawn.mockReset();
  spawn.mockResolvedValue({ success: true, message: "ok" });
  const norm = { normalize: (c: string) => c };
  const app = Fastify();
  registerSessionApi(app, {
    sessionManager: createMemorySessionManager(),
    piGateway: {} as never,
    browserGateway: { headlessPidRegistry: { register: vi.fn() } } as never,
    pendingInitialPromptRegistry: createPendingInitialPromptRegistry(norm),
    pendingAttachRegistry: createPendingAttachRegistry(norm),
  });
  const res = await app.inject({ method: "POST", url: "/api/session/spawn", payload: { cwd: "/p", model } });
  await app.close();
  return { status: res.statusCode, options: spawn.mock.calls[0]?.[1] as Record<string, unknown> | undefined };
}

describe("A14: consumer stored ctx before the provider registered", () => {
  it("expands after registration; REST spawn follows a mapping change without restart", async () => {
    const registry = createPluginServiceRegistry({ warn: () => {} });
    const aliases = createAliasProviderRegistry({ log: () => {}, warn: () => {} });
    registry.set(MODEL_ALIASES_SERVICE, aliases.facade);
    setModelAliases(aliases.facade);

    // Consumer plugin loads first and keeps only its ctx.
    const consumer = createServerPluginContext(depsFor(registry, aliases, "consumer"), "consumer");
    // Provider plugin loads later.
    let map: Record<string, string> = { fast: "anthropic/claude-haiku-4-5:low" };
    const provider = createServerPluginContext(depsFor(registry, aliases, "roles"), "roles");
    expect(provider.registerAliasProvider?.(createMapServerAliasProvider(() => map))).toBe(true);

    const first = consumer.consume<ModelAliasesFacade>(MODEL_ALIASES_SERVICE)?.expand("@fast");
    expect(first).toEqual({ literal: "anthropic/claude-haiku-4-5:low" });
    expect(first?.error).not.toBe('No alias provider answered "@fast".');

    map = { fast: "openai/gpt-5:high" };
    const spawned = await restSpawn("@fast");
    expect(spawned.status).toBe(200);
    expect(spawned.options).toMatchObject({ model: "openai/gpt-5", thinking: "high" });
  });
});
