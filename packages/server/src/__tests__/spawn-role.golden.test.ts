/**
 * Task 1.5: spawn goldens through the REST spawn route and the plugin
 * `spawnSession` hook — argv model + thinking, warnings / 400 errors, role
 * defaults and thinking-only pairing with the Settings default model.
 *
 * Rows: every parity-corpus case (recorded fixture alias provider) with and
 * without a request level, plus the alias-default matrix (Settings
 * `defaultModel` × `defaultThinkingLevel`) for a model-less spawn.
 * Seam: REST spawn / plugin hook. Since P4 the `@` refs expand through the
 * host `model.aliases` facade with the recorded fixture provider registered
 * (no providers.json read). See change: extract-roles-from-core.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Fastify from "fastify";
import { afterAll, beforeAll, beforeEach, describe, it, vi } from "vitest";
import { createAliasProviderRegistry } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import {
  createFixtureServerAliasProvider,
  loadAliasFixture,
  useTmpHome,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { createPendingAttachRegistry } from "../pending/pending-attach-registry.js";
import { createPendingInitialPromptRegistry } from "../pending/pending-initial-prompt-registry.js";
import { createPendingPluginRefRegistry } from "../pending/pending-plugin-ref-registry.js";
import { setModelAliases } from "../model-aliases.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { registerSessionApi } from "../session/session-api.js";
import { createPluginSpawnHook } from "../spawn-process/plugin-spawn-worktree.js";
import { buildHeadlessArgs } from "../spawn-process/process-manager.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);
const spawn = vi.hoisted(() => vi.fn());
vi.mock("../spawn-process/process-manager.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  spawnPiSession: spawn,
}));
vi.mock("../spawn-process/spawn-register-watchdog.js", () => ({ armSpawnWatchdog: vi.fn() }));

const fixture = loadAliasFixture();
let tmp: ReturnType<typeof useTmpHome>;
/** Corpus config the registered fixture provider answers for. */
let aliasConfig = "absent";
beforeAll(() => {
  tmp = useTmpHome();
  const registry = createAliasProviderRegistry({ log: () => {}, warn: () => {} });
  registry.register("roles", createFixtureServerAliasProvider(() => aliasConfig));
  setModelAliases(registry.facade);
});
afterAll(() => {
  setModelAliases(undefined);
  tmp.restore();
});
beforeEach(() => {
  spawn.mockReset();
  spawn.mockResolvedValue({ success: true, message: "ok" });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

function writeDashboardConfig(cfg: Record<string, string> | null): void {
  const dir = join(tmp.home, ".pi", "dashboard");
  mkdirSync(dir, { recursive: true });
  if (cfg === null) rmSync(join(dir, "config.json"), { force: true });
  else writeFileSync(join(dir, "config.json"), JSON.stringify(cfg));
}

/** The argv-relevant slice of spawn options + the real argv tail it yields. */
function spawned(opts: Record<string, unknown> | undefined) {
  if (!opts) return null;
  const pick: Record<string, unknown> = {};
  if (opts.model !== undefined) pick.model = opts.model;
  if (opts.thinking !== undefined) pick.thinking = opts.thinking;
  return { options: pick, argv: buildHeadlessArgs(pick as never) };
}

async function viaRest(body: Record<string, unknown>) {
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
    defaultModel: () => (fixtureDefault ?? undefined),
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

/** Settings default model seen by the plugin hook's `deps.defaultModel()`. */
let fixtureDefault: string | null = null;

describe("spawn goldens — corpus refs", () => {
  for (const [caseId, { config, ref }] of Object.entries(fixture.cases)) {
    it(caseId, async () => {
      aliasConfig = config;
      writeDashboardConfig(null);
      fixtureDefault = null;
      const out: Record<string, unknown> = {};
      for (const [suffix, body] of [["", { model: ref }], [":high", { model: ref, thinkingLevel: "high" }]] as const) {
        spawn.mockClear();
        out[`rest${suffix}`] = await viaRest(body);
        out[`plugin${suffix}`] = await viaPluginHook(body);
      }
      assertGolden(`spawn/${caseId}`, out);
    });
  }
});

describe("spawn goldens — alias-default matrix", () => {
  for (const config of fixture.defaults.configs) {
    for (const defaultModel of fixture.defaults.models) {
      for (const level of fixture.defaults.thinkingLevels) {
        const id = `spawn/default|${config}|${defaultModel}|${level}`;
        it(id, async () => {
          aliasConfig = config;
          const cfg: Record<string, string> = { defaultModel };
          if (level) cfg.defaultThinkingLevel = level;
          writeDashboardConfig(cfg);
          fixtureDefault = defaultModel;
          const out: Record<string, unknown> = {};
          for (const [name, body] of [["none", {}], ["thinking-only", { thinkingLevel: "low" }]] as const) {
            spawn.mockClear();
            out[`rest:${name}`] = await viaRest(body);
            out[`plugin:${name}`] = await viaPluginHook(body);
          }
          assertGolden(id, out);
        });
      }
    }
  }
});
