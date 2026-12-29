// @vitest-environment node
/**
 * Task 3.2 layer-(c) integration: the REAL roles-plugin server entry registers
 * its `@` alias provider through `ctx.registerAliasProvider`, and the host's
 * `model.aliases` facade (the only path — provider-only, no shared resolver)
 * answers every parity-corpus alias exactly as today's resolver did
 * (`fixtureExpansion`, from the layer-(a) goldens). Also: first registration
 * seeds the re-mirror once, no cache across calls, `defaultRefs` by purpose.
 * See change: extract-roles-from-core.
 */

import {
  createAliasProviderRegistry,
  createPluginServiceRegistry,
  createServerPluginContext,
  type ModelAliasesFacade,
  type ServerContextDeps,
} from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { MODEL_ALIASES_SERVICE } from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";
import { splitCanonicalLevel } from "@blackbelt-technology/pi-dashboard-shared/model-ref.js";
import Fastify, { type FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  fixtureExpansion,
  loadAliasFixture,
  useTmpHome,
  writeProvidersJson,
} from "../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import registerRolesServer from "../index.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

const fixture = loadAliasFixture();
let tmp: ReturnType<typeof useTmpHome>;
let app: FastifyInstance;
let facade: ModelAliasesFacade;
let owner: (prefix: string) => string | undefined;
/** A plain counter: registration runs in `beforeAll`, and mock calls are cleared before each test. */
let seeded = 0;

function deps(fastify: FastifyInstance, registry: ReturnType<typeof createPluginServiceRegistry>, aliases: ReturnType<typeof createAliasProviderRegistry>): ServerContextDeps {
  return {
    fastify,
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
    onShutdown: () => () => {},
    registerAliasProvider: (id, provider) => aliases.register(id, provider),
  };
}

beforeAll(async () => {
  tmp = useTmpHome();
  const registry = createPluginServiceRegistry({ warn: () => {} });
  const aliases = createAliasProviderRegistry({ log: () => {}, warn: () => {}, onFirstRegister: () => { seeded += 1; } });
  registry.set(MODEL_ALIASES_SERVICE, aliases.facade);
  app = Fastify();
  const ctx = createServerPluginContext(deps(app, registry, aliases), "roles");
  await registerRolesServer(ctx);
  facade = ctx.consume<ModelAliasesFacade>(MODEL_ALIASES_SERVICE)!;
  owner = (p) => aliases.owner(p);
});
afterAll(async () => {
  await app.close();
  tmp.restore();
});

describe("registration", () => {
  it("owns the @ prefix and seeded the re-mirror once", () => {
    expect(owner("@")).toBe("roles");
    expect(seeded).toBe(1);
    expect(facade.has("@fast")).toBe(true);
    expect(facade.has("anthropic/claude-haiku-4-5")).toBe(false);
  });
});

describe("model.aliases.expand === today's resolver over the corpus (bare aliases)", () => {
  for (const [caseId, { config, ref }] of Object.entries(fixture.cases)) {
    if (!ref.startsWith("@")) continue;
    const { base } = splitCanonicalLevel(ref);
    it(`${caseId} → ${base}`, () => {
      writeProvidersJson(tmp.home, fixture.configs[config] ?? null);
      expect(facade.expand(base)).toEqual(fixtureExpansion(config, base));
    });
  }
});

describe("no cache across calls", () => {
  it("sees a rewritten providers.json at once", () => {
    writeProvidersJson(tmp.home, JSON.stringify({ roles: { fast: "anthropic/claude-haiku-4-5" } }));
    expect(facade.expand("@fast")).toEqual({ literal: "anthropic/claude-haiku-4-5" });
    writeProvidersJson(tmp.home, JSON.stringify({ roles: { fast: "openai/gpt-5-mini" } }));
    expect(facade.expand("@fast")).toEqual({ literal: "openai/gpt-5-mini" });
  });
});

describe("defaultRefs by purpose", () => {
  it("naming / brief / completion-test (every assigned role, @fast first)", () => {
    writeProvidersJson(tmp.home, JSON.stringify({ roles: { planning: "anthropic/claude-opus-4-5", vision: "", fast: "anthropic/claude-haiku-4-5" } }));
    expect(facade.defaultRefs("naming")).toEqual(["@naming", "@fast"]);
    expect(facade.defaultRefs("brief")).toEqual(["@fast"]);
    expect(facade.defaultRefs("completion-test")).toEqual(["@fast", "@planning"]);
    writeProvidersJson(tmp.home, JSON.stringify({ roles: { fast: "anthropic/claude-haiku-4-5" } }));
    expect(facade.defaultRefs("completion-test")).toEqual(["@fast"]);
  });
});
