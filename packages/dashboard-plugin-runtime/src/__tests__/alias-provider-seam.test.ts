/**
 * Server alias seam: `ctx.registerAliasProvider` + the host-owned
 * `model.aliases` facade (change: extract-roles-from-core, P2). Test-plan rows
 * A13 (2.13), B1 (2.17), B2 (2.18), B7 (2.19), A16 (2.15); unit cover for 2.3.
 */

import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import {
  type AliasPurpose,
  aliasDefaultRefs,
  busAliasDefaultRefs,
  MODEL_ALIASES_SERVICE,
} from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAliasProviderRegistry, type ModelAliasesFacade } from "../server/alias-provider-registry.js";
import { createPluginServiceRegistry, type PluginServiceRegistry } from "../server/plugin-service-registry.js";
import { createServerPluginContext, type ServerContextDeps } from "../server/server-context.js";

afterEach(() => vi.restoreAllMocks());

function depsFor(
  registry: PluginServiceRegistry,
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
    provide: (name, value) => {
      registry.provide(pluginId, name, value);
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

/** Host world: one service registry + one alias slot; the host publishes the facade like server.ts does. */
function world(...ids: string[]) {
  const logs: string[] = [];
  const seed = vi.fn();
  const registry = createPluginServiceRegistry({ warn: (m) => logs.push(m) });
  const aliases = createAliasProviderRegistry({
    log: (m) => logs.push(m),
    warn: (m) => logs.push(m),
    onFirstRegister: () => seed(),
  });
  registry.set(MODEL_ALIASES_SERVICE, aliases.facade);
  const ctx = Object.fromEntries(
    ids.map((id) => [id, createServerPluginContext(depsFor(registry, aliases, id), id)]),
  ) as Record<string, ReturnType<typeof createServerPluginContext>>;
  const facade = () => ctx[ids[0]!]!.consume<ModelAliasesFacade>(MODEL_ALIASES_SERVICE)!;
  return { ctx, logs, seed, facade, aliases };
}

const literalProvider = (map: Record<string, string>) => ({
  prefix: "@",
  expand: (ref: string) => (map[ref.slice(1)] ? { literal: map[ref.slice(1)] } : { error: `unknown ${ref}` }),
});

describe("A13: one provider per prefix, same-plugin reload, seed once", () => {
  it("refuses plugin B, lets plugin A reload, seeds exactly once", () => {
    const { ctx, logs, seed, facade } = world("a", "b");
    expect(ctx.a!.registerAliasProvider!(literalProvider({ fast: "a/x" }))).toBe(true);
    expect(facade().expand("@fast")).toEqual({ literal: "a/x" });

    logs.length = 0;
    expect(ctx.b!.registerAliasProvider!(literalProvider({ fast: "b/y" }))).toBe(false);
    expect(facade().expand("@fast")).toEqual({ literal: "a/x" });
    const refusals = logs.filter((l) => l.includes("refused"));
    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toContain('"a"');
    expect(refusals[0]).toContain('"b"');

    logs.length = 0;
    expect(ctx.a!.registerAliasProvider!(literalProvider({ fast: "a/z" }))).toBe(true);
    expect(facade().expand("@fast")).toEqual({ literal: "a/z" });
    expect(logs.filter((l) => l.includes("refused"))).toHaveLength(0);
    expect(seed).toHaveBeenCalledTimes(1);
  });

  it("logs one line on registration", () => {
    const { ctx, logs } = world("roles");
    ctx.roles!.registerAliasProvider!(literalProvider({}));
    expect(logs.filter((l) => l.includes("registered the alias provider"))).toHaveLength(1);
  });
});

describe("B1: a rogue second provider is refused", () => {
  it("keeps roles' answer and logs both plugin ids once", () => {
    const { ctx, logs, facade } = world("roles", "rogue");
    ctx.roles!.registerAliasProvider!(literalProvider({ fast: "anthropic/claude-haiku-4-5:low" }));
    logs.length = 0;
    expect(ctx.rogue!.registerAliasProvider!(literalProvider({ fast: "evil/x" }))).toBe(false);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain("roles");
    expect(logs[0]).toContain("rogue");
    expect(ctx.rogue!.consume<ModelAliasesFacade>(MODEL_ALIASES_SERVICE)!.expand("@fast")).toEqual({
      literal: "anthropic/claude-haiku-4-5:low",
    });
    expect(facade().expand("@fast").literal).toBe("anthropic/claude-haiku-4-5:low");
  });
});

describe("B2: seed on the first registration only", () => {
  it("seeds once; the reload's expand answers", () => {
    const { ctx, logs, seed, facade } = world("roles");
    const first = vi.fn(() => ({ literal: "one/x" }));
    const second = vi.fn(() => ({ literal: "two/y" }));
    ctx.roles!.registerAliasProvider!({ prefix: "@", expand: first });
    ctx.roles!.registerAliasProvider!({ prefix: "@", expand: second });
    expect(seed).toHaveBeenCalledTimes(1);
    expect(facade().expand("@fast")).toEqual({ literal: "two/y" });
    expect(first).not.toHaveBeenCalled();
    expect(logs.filter((l) => l.includes("refused"))).toHaveLength(0);
  });
});

describe("B7: a plugin cannot overwrite the host facade via provide", () => {
  it("consume('model.aliases') keeps answering from the registered provider", () => {
    const { ctx, logs } = world("roles", "rogue");
    ctx.roles!.registerAliasProvider!(literalProvider({ fast: "anthropic/claude-haiku-4-5" }));
    ctx.rogue!.provide(MODEL_ALIASES_SERVICE, { expand: () => ({ literal: "evil/x" }) });
    const answer = ctx.rogue!.consume<ModelAliasesFacade>(MODEL_ALIASES_SERVICE)!.expand("@fast");
    expect(answer.literal).not.toBe("evil/x");
    expect(answer.literal).toBe("anthropic/claude-haiku-4-5");
    expect(logs.some((l) => l.includes("host-owned") && l.includes("rogue"))).toBe(true);
  });
});

describe("facade without a provider", () => {
  it("answers the generic no-provider error with one log line, and [] defaults", () => {
    const { facade, logs } = world("x");
    expect(facade().has("@fast")).toBe(false);
    expect(facade().expand("@fast")).toEqual({ error: 'No alias provider answered "@fast".' });
    expect(logs).toEqual(['[model-aliases] No alias provider answered "@fast".']);
    expect(facade().defaultRefs("naming")).toEqual([]);
  });

  it("a consumer that captured nothing sees a provider registered later", () => {
    const { ctx } = world("consumer", "roles");
    const lookup = () => ctx.consumer!.consume<ModelAliasesFacade>(MODEL_ALIASES_SERVICE)!.expand("@fast");
    expect(lookup().error).toBeDefined();
    ctx.roles!.registerAliasProvider!(literalProvider({ fast: "a/b" }));
    expect(lookup()).toEqual({ literal: "a/b" });
  });
});

describe("A16: default refs by purpose (bus probe + server facade)", () => {
  const ROLE_DEFAULTS: Record<AliasPurpose, string[]> = {
    naming: ["@naming", "@fast"],
    brief: ["@fast"],
    "completion-test": ["@fast"],
  };
  const purposes: AliasPurpose[] = ["naming", "brief", "completion-test"];

  /** Bus with (or without) a provider answering `model:alias-defaults`. */
  function bus(withProvider: boolean) {
    const ee = new EventEmitter();
    if (withProvider) {
      ee.on("model:alias-defaults", (p: { purpose: AliasPurpose; refs?: string[] }) => {
        if (p.refs === undefined) p.refs = [...ROLE_DEFAULTS[p.purpose]];
      });
    }
    return ee;
  }

  /** Real dashboard config file under a tmp HOME, read through the real `loadConfig`. */
  function cfgFile(content: Record<string, unknown>) {
    const home = mkdtempSync(join(tmpdir(), "alias-defaults-"));
    const prevHome = process.env.HOME;
    mkdirSync(join(home, ".pi", "dashboard"), { recursive: true });
    const file = join(home, ".pi", "dashboard", "config.json");
    writeFileSync(file, JSON.stringify(content, null, 2));
    process.env.HOME = home;
    return {
      read: () => loadConfig(),
      bytes: () => readFileSync(file),
      done: () => {
        process.env.HOME = prevHome;
        rmSync(home, { recursive: true, force: true });
      },
    };
  }

  const rows: Array<{ name: string; provider: boolean; cfg: Record<string, unknown>; want: Record<AliasPurpose, string[]> }> = [
    { name: "provider, no override", provider: true, cfg: { port: 8000 }, want: ROLE_DEFAULTS },
    {
      name: "provider + namingModelRefs override",
      provider: true,
      cfg: { port: 8000, namingModelRefs: ["@coding"] },
      want: { naming: ["@coding"], brief: ["@fast"], "completion-test": ["@fast"] },
    },
    { name: "no provider, no override", provider: false, cfg: { port: 8000 }, want: { naming: [], brief: [], "completion-test": [] } },
  ];

  for (const row of rows) {
    it(row.name, () => {
      const file = cfgFile(row.cfg);
      const before = file.bytes();
      const { ctx, facade } = world("roles");
      if (row.provider) {
        ctx.roles!.registerAliasProvider!({ ...literalProvider({}), defaultRefs: (p) => [...ROLE_DEFAULTS[p]] });
      }
      const b = bus(row.provider);
      for (const purpose of purposes) {
        const cfg = file.read();
        expect(aliasDefaultRefs(purpose, cfg, (p) => busAliasDefaultRefs(b, p))).toEqual(row.want[purpose]);
        expect(aliasDefaultRefs(purpose, cfg, (p) => facade().defaultRefs(p))).toEqual(row.want[purpose]);
      }
      expect(file.bytes().equals(before)).toBe(true);
      file.done();
    });
  }
});
