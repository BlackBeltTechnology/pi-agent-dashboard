/**
 * The REAL roles-plugin server entry on a Fastify instance through
 * `createServerPluginContext`, with the host `providersFile` service, the host
 * `@` alias registry (`model.aliases`), a broadcast spy and caller-supplied
 * host services (e.g. `host.remirrorPiDefaults`). The caller owns HOME (use
 * `useTmpHome()` + the `node:os` mock). `ready()` starts the watchers;
 * `close()` stops them. See change: extract-roles-from-core (P6).
 */
import {
  createAliasProviderRegistry,
  createPluginServiceRegistry,
  createProvidersFileService,
  createServerPluginContext,
  type ModelAliasesFacade,
  type ServerContextDeps,
} from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { MODEL_ALIASES_SERVICE } from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";
import Fastify, { type FastifyInstance } from "fastify";
import registerRolesServer from "../../index.js";

export interface RolesServerHarness {
  app: FastifyInstance;
  /** Every frame broadcast to browsers, in order. */
  frames: Array<Record<string, unknown>>;
  aliases: ModelAliasesFacade;
  logs: string[];
  /** pi-message types the plugin registered via `registerPiHandler` (its WS message channel). */
  piHandlerTypes: string[];
  close(): Promise<void>;
}

export async function startRolesServer(services: Record<string, unknown> = {}): Promise<RolesServerHarness> {
  const registry = createPluginServiceRegistry({ warn: () => {} });
  const aliasRegistry = createAliasProviderRegistry({ log: () => {}, warn: () => {} });
  registry.set(MODEL_ALIASES_SERVICE, aliasRegistry.facade);
  for (const [k, v] of Object.entries(services)) registry.set(k, v);
  const app = Fastify();
  const frames: Array<Record<string, unknown>> = [];
  const logs: string[] = [];
  const piHandlerTypes: string[] = [];
  const shutdown: Array<() => void> = [];
  const deps: ServerContextDeps = {
    fastify: app,
    sessionManager: { listActive: () => [], listAll: () => [], getSession: () => undefined },
    eventStore: { getEvents: () => [], getLatestEvent: () => undefined },
    broadcastToSubscribers: (m: unknown) => void frames.push(m as Record<string, unknown>),
    registerPiHandler: (type: string) => void piHandlerTypes.push(type),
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
    provide: (name, value) => {
      registry.provide("roles", name, value);
    },
    consume: <T = unknown>(name: string) => registry.get<T>(name),
    getPluginConfig: () => ({}),
    updatePluginConfig: async () => {},
    mintSpawnToken: () => "tok-test",
    renameSession: () => false,
    assignSessionRef: () => false,
    networkGuard: async () => {},
    onShutdown: (fn: () => void) => {
      shutdown.push(fn);
      return () => {};
    },
    registerAliasProvider: (id, provider) => aliasRegistry.register(id, provider),
    providersFile: createProvidersFileService({ warn: (m) => logs.push(m) }),
  };
  const ctx = createServerPluginContext(deps, "roles");
  await registerRolesServer(ctx);
  await app.ready();
  return {
    app,
    frames,
    aliases: aliasRegistry.facade,
    logs,
    piHandlerTypes,
    async close() {
      for (const fn of shutdown) fn();
      await app.close();
    },
  };
}
