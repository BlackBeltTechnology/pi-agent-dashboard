/**
 * Spawn roads over the generic alias seam (`model.aliases`, change:
 * extract-roles-from-core P4). Rows:
 *  - B11 (4.13): every parity-corpus case × {WS `spawn_session`, `POST
 *    /api/session/spawn`, plugin `spawnSession`} with the recorded fixture
 *    provider: REST + plugin deep-equal the 1.5 golden (`spawn/<case>`), WS
 *    matches its sibling roads (2xx REST → same argv, no warning; 400 REST →
 *    `choiceWarning` = the REST error, `@` refs spawn what the plugin road spawns).
 *  - B13 (4.15): a literal model never consults the provider nor reads providers.json.
 *  - B14 (4.16): thinking-only spawn with an unresolvable `@validate` default.
 *  - C30 (4.26): level precedence explicit > ref suffix > alias level.
 *  - C32 (4.28): no provider → generic warning for `@fast`; literals unaffected.
 * Seam: REST spawn / WS spawn / plugin hook + Server model.aliases.
 */
import Fastify from "fastify";
import { createAliasProviderRegistry } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createFixtureServerAliasProvider,
  createMapServerAliasProvider,
  loadAliasFixture,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import type { BrowserHandlerContext } from "../browser-handlers/handler-context.js";
import { handleSpawnSession } from "../browser-handlers/session-action-handler.js";
import { setModelAliases } from "../model-aliases.js";
import { createPendingAttachRegistry } from "../pending/pending-attach-registry.js";
import { createPendingInitialPromptRegistry } from "../pending/pending-initial-prompt-registry.js";
import { createPendingPluginRefRegistry } from "../pending/pending-plugin-ref-registry.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { registerSessionApi } from "../session/session-api.js";
import { createPluginSpawnHook } from "../spawn-process/plugin-spawn-worktree.js";
import { buildHeadlessArgs } from "../spawn-process/process-manager.js";

const cfg = vi.hoisted(() => ({
  value: { spawnStrategy: "headless", spawnRegisterTimeoutMs: 30000, defaultModel: "", defaultThinkingLevel: "" } as Record<string, unknown>,
}));
const fsReads = vi.hoisted(() => ({ paths: [] as string[] }));
vi.mock("node:fs", async (orig) => {
  const real = await orig<typeof import("node:fs")>();
  const readFileSync = ((p: unknown, ...rest: unknown[]) => {
    fsReads.paths.push(String(p));
    return (real.readFileSync as (...a: unknown[]) => unknown)(p, ...rest);
  }) as typeof real.readFileSync;
  return { ...real, readFileSync, default: { ...real, readFileSync } };
});
vi.mock("@blackbelt-technology/pi-dashboard-shared/config.js", async (orig) => ({
  ...(await orig<object>()),
  loadConfig: () => cfg.value,
}));
const spawn = vi.hoisted(() => vi.fn());
vi.mock("../spawn-process/process-manager.js", async (orig) => ({
  ...(await orig<object>()),
  spawnPiSession: spawn,
  getKeeperManager: () => ({ isKeeperAlive: () => false }),
}));
vi.mock("../spawn-process/spawn-preflight.js", () => ({ preflightSpawn: vi.fn().mockReturnValue({ ok: true, reasons: [] }) }));
vi.mock("../spawn-process/spawn-register-watchdog.js", () => ({
  getSpawnRegisterWatchdog: vi.fn().mockReturnValue({ arm: vi.fn() }),
  armSpawnWatchdog: vi.fn(),
}));
vi.mock("../spawn-process/spawn-failure-log.js", () => ({ appendSpawnFailure: vi.fn() }));

const fixture = loadAliasFixture();
let aliasConfig = "absent";

/** Fresh host registry with `provider` (or none) installed as the core facade. */
function install(provider?: Parameters<ReturnType<typeof createAliasProviderRegistry>["register"]>[1]) {
  const registry = createAliasProviderRegistry({ log: () => {}, warn: () => {} });
  if (provider) registry.register("roles", provider);
  setModelAliases(registry.facade);
}

beforeEach(() => {
  spawn.mockReset();
  spawn.mockResolvedValue({ success: true, message: "ok", spawnToken: "tok" });
  cfg.value = { spawnStrategy: "headless", spawnRegisterTimeoutMs: 30000, defaultModel: "", defaultThinkingLevel: "" };
  fsReads.paths = [];
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  setModelAliases(undefined);
  vi.restoreAllMocks();
});

function spawned(opts: Record<string, unknown> | undefined) {
  if (!opts) return null;
  const pick: Record<string, unknown> = {};
  if (opts.model !== undefined) pick.model = opts.model;
  if (opts.thinking !== undefined) pick.thinking = opts.thinking;
  return { options: pick, argv: buildHeadlessArgs(pick as never) };
}

async function viaRest(body: Record<string, unknown>) {
  spawn.mockClear();
  const norm = { normalize: (c: string) => c };
  const app = Fastify();
  registerSessionApi(app, {
    sessionManager: createMemorySessionManager(),
    piGateway: {} as never,
    browserGateway: { headlessPidRegistry: { register: vi.fn() } } as never,
    pendingInitialPromptRegistry: createPendingInitialPromptRegistry(norm),
    pendingAttachRegistry: createPendingAttachRegistry(norm),
  });
  const res = await app.inject({ method: "POST", url: "/api/session/spawn", payload: { cwd: "/p", ...body } });
  await app.close();
  return { status: res.statusCode, body: res.json(), spawn: spawned(spawn.mock.calls[0]?.[1]) };
}

async function viaPluginHook(body: Record<string, unknown>) {
  const norm = { normalize: (c: string) => c };
  const warnings: string[] = [];
  const spawnPi = vi.fn(async () => ({ success: true, message: "ok", pid: 7, process: {}, spawnToken: "tok-1" }));
  const hook = createPluginSpawnHook({
    plugin: { id: "wf", priority: 50 },
    defaultModel: () => undefined,
    mintSpawnToken: () => "tok-1",
    validateAcp: () => null,
    pendingPluginRefRegistry: createPendingPluginRefRegistry(),
    pendingInitialPromptRegistry: createPendingInitialPromptRegistry(norm),
    pendingAttachRegistry: createPendingAttachRegistry(norm),
    spawnPi,
    spawnAcp: vi.fn(),
    armWatchdog: vi.fn(),
    registerHeadlessPid: vi.fn(),
    ensureWorktree: vi.fn(),
    resolveCwdPolicy: () => undefined,
    autoInitEnabled: () => false,
    startWorktreeInit: vi.fn(),
    log: () => undefined,
    warn: (l) => warnings.push(l),
  });
  const result = await hook({ cwd: "/p", ...body } as never);
  return { result, warnings, spawn: spawned((spawnPi.mock.calls[0] as unknown[] | undefined)?.[1] as Record<string, unknown>) };
}

async function viaWs(body: Record<string, unknown>) {
  spawn.mockClear();
  const sent: Array<Record<string, unknown>> = [];
  const ctx = {
    ws: { id: "ws" },
    sessionManager: { get: () => undefined, update: () => undefined },
    piGateway: { isSessionConnected: () => false, sendToSession: vi.fn().mockReturnValue(true) },
    headlessPidRegistry: { getPid: () => undefined, register: vi.fn() },
    pendingResumeRegistry: { record: vi.fn(), consume: vi.fn() },
    pendingResumeIntents: { record: vi.fn() },
    pendingDashboardSpawns: new Map<string, number>(),
    broadcast: vi.fn(),
    sendTo: (_ws: unknown, m: Record<string, unknown>) => sent.push(m),
    eventStore: { insertEvent: () => 1 },
  } as unknown as BrowserHandlerContext;
  await handleSpawnSession({ type: "spawn_session", cwd: "/p", ...body } as never, ctx);
  const result = sent.find((m) => m.type === "spawn_result") ?? {};
  return { spawn: spawned(spawn.mock.calls[0]?.[1]), choiceWarning: result.choiceWarning as string | undefined };
}

describe("B11: corpus refs on every spawn road (fixture provider)", () => {
  for (const [caseId, { config, ref }] of Object.entries(fixture.cases)) {
    it(caseId, async () => {
      aliasConfig = config;
      install(createFixtureServerAliasProvider(() => aliasConfig));
      const out: Record<string, Awaited<ReturnType<typeof viaRest>> | Awaited<ReturnType<typeof viaPluginHook>>> = {};
      for (const [suffix, body] of [["", { model: ref }], [":high", { model: ref, thinkingLevel: "high" }]] as const) {
        const rest = await viaRest(body);
        const plugin = await viaPluginHook(body);
        const ws = await viaWs(body);
        out[`rest${suffix}`] = rest;
        out[`plugin${suffix}`] = plugin;
        if (rest.status === 200) {
          expect(ws).toEqual({ spawn: rest.spawn, choiceWarning: undefined });
        } else {
          expect(ws.choiceWarning).toBe((rest.body as { error: string }).error);
          if (ref.startsWith("@")) expect(ws.spawn).toEqual(plugin.spawn);
          else expect(ws.spawn?.options).not.toHaveProperty("model");
        }
      }
      assertGolden(`spawn/${caseId}`, out);
    });
  }
});

describe("B13: a literal model never consults the alias provider", () => {
  it("expand 0 calls; no providers.json read", async () => {
    const provider = createMapServerAliasProvider(() => ({ fast: "openai/gpt-6-mini" }));
    const expand = vi.spyOn(provider, "expand");
    install(provider);
    const res = await viaRest({ model: "openai/gpt-6" });
    expect(res.status).toBe(200);
    expect(res.spawn?.options).toEqual({ model: "openai/gpt-6" });
    expect(expand).toHaveBeenCalledTimes(0);
    expect(fsReads.paths.filter((p) => p.endsWith("providers.json"))).toEqual([]);
  });
});

describe("B14: thinking-only spawn with an unresolvable @validate default", () => {
  for (const variant of ["provider without validate", "no provider"] as const) {
    it(variant, async () => {
      install(variant === "no provider" ? undefined : createMapServerAliasProvider(() => ({ fast: "a/f" })));
      cfg.value = { ...cfg.value, defaultModel: "@validate" };
      const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
      const res = await viaRest({ thinkingLevel: "low" });
      expect(res.status).toBeGreaterThanOrEqual(200);
      expect(res.status).toBeLessThan(300);
      expect(res.spawn?.argv).not.toContain("--model");
      expect(res.spawn?.argv).toEqual(expect.arrayContaining(["--thinking", "low"]));
      expect(res.body).not.toHaveProperty("choiceWarning");
      expect(res.body).not.toHaveProperty("warning");
      expect(log.mock.calls.filter((c) => String(c[0]).includes("@validate"))).toHaveLength(1);
    });
  }
});

describe("C30: level precedence explicit > ref suffix > alias level", () => {
  const rows = [
    [{ model: "@fast" }, "high"],
    [{ model: "@fast:low" }, "low"],
    [{ model: "@fast:low", thinkingLevel: "medium" }, "medium"],
  ] as const;
  for (const [body, thinking] of rows) {
    it(`${JSON.stringify(body)} → ${thinking}`, async () => {
      install(createMapServerAliasProvider(() => ({ fast: "anthropic/claude-haiku-5-5:high" })));
      for (const road of [viaWs, viaRest]) {
        const out = await road(body);
        expect(out.spawn?.options).toEqual({ model: "anthropic/claude-haiku-5-5", thinking });
      }
    });
  }
});

describe("C32: no provider registered", () => {
  it("@fast → no model arg + generic warning; a literal is unaffected", async () => {
    install(undefined);
    const alias = await viaWs({ model: "@fast" });
    expect(alias.spawn?.argv).not.toContain("--model");
    expect(alias.choiceWarning).toBe('No alias provider answered "@fast".');
    const literal = await viaWs({ model: "anthropic/claude-sonnet-5" });
    expect(literal.spawn?.options).toEqual({ model: "anthropic/claude-sonnet-5" });
    expect(literal.choiceWarning).toBeUndefined();
  });
});
