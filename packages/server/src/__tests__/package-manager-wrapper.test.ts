import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SubprocessAdapter } from "@blackbelt-technology/pi-dashboard-shared/platform/subprocess-adapter.js";
import { registerDefaultTools } from "@blackbelt-technology/pi-dashboard-shared/tool-registry/definitions.js";
import { OverridesStore, ToolRegistry } from "@blackbelt-technology/pi-dashboard-shared/tool-registry/index.js";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSafePackageManagerClass, displayLabel, PackageManagerWrapper } from "../package/package-manager-wrapper.js";
import { registerResourceActivationRoutes } from "../routes/resource-activation-routes.js";
import { _resetForwardedReloads, type DispatchReloadContext, dispatchReload } from "../rpc-keeper/dispatch-reload.js";
import { createPackageDrainReload } from "../runtime-overlay/package-drain-reload.js";
import { type FakePiPackage, makeFakeLoader } from "../test-support/fake-pi-extensions.js";

// Track mock functions
const installAndPersist = vi.fn().mockResolvedValue(undefined);
const removeAndPersist = vi.fn().mockResolvedValue(undefined);
const update = vi.fn().mockResolvedValue(undefined);
const listConfiguredPackages = vi.fn().mockReturnValue([
  { source: "npm:pi-doom", scope: "user", filtered: false },
  { source: "npm:pi-local", scope: "project", filtered: false },
]);
const checkForAvailableUpdates = vi.fn().mockResolvedValue([
  { source: "npm:pi-doom", displayName: "pi-doom", type: "npm" },
]);
const setProgressCallback = vi.fn();
// pi's SettingsManager as the move path reads it (`(pm as any).settingsManager`).
const fakeSettings = {
  global: [] as unknown[],
  project: [] as unknown[],
  getGlobalSettings() {
    return { packages: this.global };
  },
  getProjectSettings() {
    return { packages: this.project };
  },
  setPackages(p: unknown[]) {
    this.global = p;
  },
  setProjectPackages(p: unknown[]) {
    this.project = p;
  },
};

// Mock the pi-delegating activation write (resource-activation route, #E30b).
const applyResourceToggleMock = vi.fn();
vi.mock("../pi/resource-activation-toggle.js", async () => {
  const actual = await vi.importActual<any>("../pi/resource-activation-toggle.js");
  return { ...actual, applyResourceToggle: (...args: any[]) => applyResourceToggleMock(...args) };
});

// The PiModule returned by registry.resolveModule (bypasses vi.mock).
const fakePiModule = {
  DefaultPackageManager: function() {
    return {
      installAndPersist,
      removeAndPersist,
      update,
      listConfiguredPackages,
      checkForAvailableUpdates,
      setProgressCallback,
      settingsManager: fakeSettings,
    };
  },
  SettingsManager: { create: () => ({}) },
};

/**
 * Build a ToolRegistry whose pi-coding-agent resolution is a no-op lookup
 * (any path) and whose importModule() returns the in-memory fake module.
 * This sidesteps the whole resolution chain so tests run without a
 * pi-coding-agent install.
 */
function makeTestRegistry(): ToolRegistry {
  // Per-test ephemeral overrides file so each test gets a fresh registry.
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "pmw-test-"));
  const overrides = new OverridesStore({
    filePath: path.join(tmpDir, "tool-overrides.json"),
  });
  // overrideStrategy checks file existence — create a real stub under tmpDir
  // rather than a phantom /stub path so CI (no pi-coding-agent installed)
  // doesn't fall through every strategy and throw ModuleResolutionError.
  const stubDir = path.join(tmpDir, "pi-coding-agent", "dist");
  mkdirSync(stubDir, { recursive: true });
  const stubPath = path.join(stubDir, "index.js");
  writeFileSync(stubPath, "// test stub\n");
  overrides.set("pi-coding-agent", stubPath);

  // Inject importModule that always returns the fake pi module, bypassing
  // any real dynamic import. The override above ensures the strategy chain's
  // first step (overrideStrategy) returns the synthetic path, which
  // importModule then maps to our fakePiModule.
  const registry = new ToolRegistry({
    overrides,
    importModule: async () => fakePiModule,
  });
  registerDefaultTools(registry);
  return registry;
}

describe("PackageManagerWrapper", () => {
  let wrapper: PackageManagerWrapper;

  beforeEach(() => {
    installAndPersist.mockReset().mockResolvedValue(undefined);
    removeAndPersist.mockReset().mockResolvedValue(undefined);
    update.mockReset().mockResolvedValue(undefined);
    listConfiguredPackages.mockReset().mockReturnValue([
      { source: "npm:pi-doom", scope: "user", filtered: false },
      { source: "npm:pi-local", scope: "project", filtered: false },
    ]);
    checkForAvailableUpdates.mockReset().mockResolvedValue([
      { source: "npm:pi-doom", displayName: "pi-doom", type: "npm" },
    ]);
    setProgressCallback.mockReset();
    wrapper = new PackageManagerWrapper(makeTestRegistry());
  });

  it("returns operationId on run", async () => {
    const { operationId: id } = await wrapper.run({ action: "install", source: "npm:test", scope: "global" });
    expect(id).toMatch(/^[0-9a-f-]+$/);
  });

  it("forwards progress events via listener", async () => {
    const progressEvents: any[] = [];

    let capturedCallback: any;
    setProgressCallback.mockImplementation((cb: any) => { capturedCallback = cb; });
    installAndPersist.mockImplementation(async () => {
      capturedCallback?.({ type: "start", action: "install", source: "npm:test" });
      capturedCallback?.({ type: "complete", action: "install", source: "npm:test" });
    });

    wrapper.setProgressListener((opId, event) => {
      progressEvents.push({ opId, event });
    });

    const { operationId: opId } = await wrapper.run({ action: "install", source: "npm:test", scope: "global" });
    await vi.waitFor(() => expect(wrapper.isBusy()).toBe(false));

    expect(progressEvents.length).toBe(2);
    expect(progressEvents[0].opId).toBe(opId);
    expect(progressEvents[0].event.type).toBe("start");
    expect(progressEvents[1].event.type).toBe("complete");
  });

  it("does NOT call reloadSessions on its own after a success (held reload, answerReload only)", async () => {
    const reloadFn = vi.fn().mockResolvedValue({ reloaded: 3, deferred: 0, failed: 0 });
    wrapper.setReloadSessions(reloadFn);

    const completions: any[] = [];
    wrapper.setCompleteListener((result) => completions.push(result));

    await wrapper.run({ action: "install", source: "npm:test", scope: "global" });
    await vi.waitFor(() => expect(wrapper.isBusy()).toBe(false));
    await new Promise((r) => setTimeout(r, 1100));

    expect(completions[0].success).toBe(true);
    expect(reloadFn).not.toHaveBeenCalled();
    expect(wrapper.queueState().reloadOffer).not.toBeNull();
  });

  it("#E31 install + pi update then Reload: idle headless respawned once now, busy headless once when idle, terminal-hosted /reload once, nobody both", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    _resetForwardedReloads();
    try {
      const status: Record<string, string> = { H1: "idle", H2: "idle", HB: "streaming", T: "idle" };
      const pids: Record<string, number | undefined> = { H1: 1, H2: 2, HB: 3 }; // T is terminal-hosted
      const respawned: Array<{ sid: string; kind: string }> = [];
      const forwarded: Array<{ sid: string; text: string }> = [];
      const feedback: Array<{ sid: string; status: string }> = [];
      const ctx: DispatchReloadContext = {
        headlessPidRegistry: {
          getPid: (sid) => pids[sid],
          listSessions: () =>
            Object.entries(pids).map(([sessionId, pid]) => ({ sessionId, cwd: "/p", pid: pid as number, hasKeeper: false })),
        },
        getSession: (sid) => ({ status: status[sid] }),
        isSessionConnected: () => true,
        sendToSession: (sid, text) => {
          forwarded.push({ sid, text });
          return true;
        },
        respawn: async (sid, kind) => {
          respawned.push({ sid, kind });
          return "completed";
        },
        emitCommandFeedback: (sid, _c, st) => feedback.push({ sid, status: st }),
        serverStartedAt: 0,
      };
      // Same wiring as server.ts.
      const targets = () => ["H1", "H2", "HB", "T"];
      wrapper.setRespawnSessions(async () => {
        const ids: string[] = [];
        for (const e of ctx.headlessPidRegistry.listSessions()) {
          await dispatchReload(e.sessionId, ctx, { kind: "swap", trigger: "pi-core" });
          ids.push(e.sessionId);
        }
        return ids;
      });
      wrapper.setReloadSessions(
        createPackageDrainReload({ targets, dispatch: (sid, opts) => dispatchReload(sid, ctx, opts), onSettled: () => {} }),
      );

      // pi-core update + a package install in one run.
      await wrapper.runExclusive(async () => "ok", { counted: "pi-core", label: "pi-core" });
      await wrapper.run({ action: "install", source: "npm:test", scope: "global" });
      await vi.advanceTimersByTimeAsync(1_500);
      const offer = wrapper.queueState().reloadOffer;
      expect(offer).toMatchObject({ packages: true, piCore: true });

      const answered = wrapper.answerReload(offer!.endId, true);
      expect(answered.ok).toBe(true);
      await (answered as { dispatched: Promise<void> }).dispatched;

      // Now: idle headless respawned once; terminal-hosted got /reload once; busy headless deferred.
      expect(respawned.map((r) => r.sid).sort()).toEqual(["H1", "H2"]);
      expect(forwarded).toEqual([{ sid: "T", text: "/reload" }]);
      expect(feedback).toEqual([{ sid: "HB", status: "deferred" }]);

      // The busy headless session is respawned exactly once when it goes idle.
      status.HB = "idle";
      await vi.advanceTimersByTimeAsync(2_100);
      expect(respawned.map((r) => r.sid).sort()).toEqual(["H1", "H2", "HB"]);
      expect(feedback).toEqual([{ sid: "HB", status: "deferred" }]);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(respawned.map((r) => r.sid).sort()).toEqual(["H1", "H2", "HB"]);

      // No session both respawned and sent /reload.
      const sent = new Set(forwarded.map((f) => f.sid));
      expect(respawned.filter((r) => sent.has(r.sid))).toEqual([]);
      expect(forwarded).toHaveLength(1);
    } finally {
      _resetForwardedReloads();
      vi.useRealTimers();
    }
  });

  it("does NOT call reloadSessions on failure", async () => {
    installAndPersist.mockRejectedValue(new Error("npm exploded"));

    const reloadFn = vi.fn().mockResolvedValue(0);
    wrapper.setReloadSessions(reloadFn);

    const completions: any[] = [];
    wrapper.setCompleteListener((result) => completions.push(result));

    await wrapper.run({ action: "install", source: "npm:test", scope: "global" });
    await vi.waitFor(() => expect(wrapper.isBusy()).toBe(false));

    expect(reloadFn).not.toHaveBeenCalled();
    expect(completions[0].success).toBe(false);
    expect(completions[0].error).toBe("npm exploded");
  });

  it("listInstalled filters by scope", async () => {
    const global = await wrapper.listInstalled("global");
    expect(global).toEqual([{ source: "npm:pi-doom", scope: "user", filtered: false }]);

    const local = await wrapper.listInstalled("local");
    expect(local).toEqual([{ source: "npm:pi-local", scope: "project", filtered: false }]);
  });

  it("checkUpdates delegates to PackageManager", async () => {
    const updates = await wrapper.checkUpdates();
    expect(updates).toEqual([{ source: "npm:pi-doom", displayName: "pi-doom", type: "npm" }]);
  });

  it("calls remove for remove action", async () => {
    const completions: any[] = [];
    wrapper.setCompleteListener((result) => completions.push(result));

    await wrapper.run({ action: "remove", source: "npm:test", scope: "local", cwd: "/tmp" });
    await vi.waitFor(() => expect(wrapper.isBusy()).toBe(false));

    expect(removeAndPersist).toHaveBeenCalledWith("npm:test", { local: true });
    expect(completions[0].success).toBe(true);
  });

  it("calls update for update action", async () => {
    const completions: any[] = [];
    wrapper.setCompleteListener((result) => completions.push(result));

    await wrapper.run({ action: "update", source: "npm:test", scope: "global" });
    await vi.waitFor(() => expect(wrapper.isBusy()).toBe(false));

    expect(update).toHaveBeenCalledWith("npm:test");
    expect(completions[0].success).toBe(true);
  });
});

describe("SafePackageManager.spawnCaptureCommand env overlay (#720)", () => {
  it("E25: caller PATH replaces the inherited one, host keys kept", () => {
    const spawn = vi.fn();
    const adapter = { spawn } as unknown as SubprocessAdapter;
    const SafePM = createSafePackageManagerClass(class {}, adapter, makeTestRegistry());
    new SafePM().spawnCaptureCommand("some-unregistered-cmd", ["x"], { env: { PATH: "/caller", FOO: "1" } });
    expect(spawn).toHaveBeenCalledOnce();
    const env = spawn.mock.calls[0]![2].env as NodeJS.ProcessEnv;
    expect(env.PATH).toBe("/caller");
    expect(env.FOO).toBe("1");
    expect(env.HOME).toBe(process.env.HOME);
  });
});

// ── Package operations and activation toggles request a provider load ──
// See change: package-registered-provider-loading (test-plan #E29, #E30).

const acmeModels = [{ id: "acme-1" }, { id: "acme-2" }, { id: "acme-3" }];
const acmePkg: FakePiPackage = {
  source: "npm:@acme/pi-provider",
  path: "/pkgs/acme/index.ts",
  factory: (api) => api.registerProvider("acme-llm", { models: acmeModels }),
};

describe("package provider load requests", () => {
  let wrapper: PackageManagerWrapper;

  beforeEach(() => {
    installAndPersist.mockReset().mockResolvedValue(undefined);
    removeAndPersist.mockReset().mockResolvedValue(undefined);
    fakeSettings.global = [];
    fakeSettings.project = [];
    applyResourceToggleMock.mockReset();
    wrapper = new PackageManagerWrapper(makeTestRegistry());
  });

  it("#E29 install completes first; the load then broadcasts acme-llm with the operation id", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const slow: FakePiPackage = { source: "npm:@x/slow", path: "/pkgs/slow/index.ts", factory: () => gate };
    const world = { packages: [slow] as FakePiPackage[] };
    const events: Array<{ kind: string; [k: string]: unknown }> = [];
    const { loader } = makeFakeLoader(world, { broadcast: (msg) => events.push({ kind: "changed", ...msg }) });
    let run: Promise<void> | undefined;
    wrapper.setCompleteListener((r) => events.push({ kind: "complete", operationId: r.operationId, success: r.success }));
    wrapper.setLoadRequester((operationId) => {
      run = loader.requestRun({ trigger: "package_operation", operationIds: [operationId] });
    });
    installAndPersist.mockImplementation(async () => {
      world.packages.push(acmePkg);
    });

    const { operationId: opId } = await wrapper.run({ action: "install", source: "npm:@acme/pi-provider", scope: "global" });
    await vi.waitFor(() => expect(events.some((e) => e.kind === "complete")).toBe(true));
    expect(run).toBeDefined();
    expect(events.map((e) => e.kind)).toEqual(["complete"]); // the run is still blocked on the slow factory
    expect(loader.getStatus().state).toBe("loading");

    release();
    await run;
    expect(events[1]).toMatchObject({
      kind: "changed",
      type: "package_providers_changed",
      added: ["acme-llm"],
      removed: [],
      operationIds: [opId],
    });
    const acme = loader.getGroups().find((g) => g.groupId === "npm:@acme/pi-provider");
    expect(acme?.registrations[0].config.models).toHaveLength(3);
  });

  it("#E30a a partially successful move requests a load", async () => {
    removeAndPersist.mockRejectedValue(new Error("EBUSY"));
    fakeSettings.project = ["npm:@acme/pi-provider"];
    const requested: string[] = [];
    const completions: any[] = [];
    wrapper.setCompleteListener((r) => completions.push(r));
    wrapper.setLoadRequester((id) => requested.push(id));

    const { operationId: moveId } = await wrapper.move({
      entry: "npm:@acme/pi-provider",
      fromScope: "local",
      fromCwd: "/proj/x",
      toScope: "global",
    });
    await vi.waitFor(() => expect(wrapper.isBusy()).toBe(false));
    expect(completions[0]).toMatchObject({ success: true, partialSuccess: { installed: true, removed: false } });
    expect(requested).toEqual([moveId]);
  });

  it("a failed operation requests no load", async () => {
    installAndPersist.mockRejectedValue(new Error("npm exploded"));
    const requested: string[] = [];
    wrapper.setLoadRequester((id) => requested.push(id));
    await wrapper.run({ action: "install", source: "npm:x", scope: "global" });
    await vi.waitFor(() => expect(wrapper.isBusy()).toBe(false));
    expect(requested).toEqual([]);
  });

  it("#E30b disabling a package extension via a user-scope toggle removes its provider", async () => {
    const pkg = { ...acmePkg };
    const { loader } = makeFakeLoader({ packages: [pkg] });
    await loader.requestRun({ trigger: "startup" });
    expect(loader.getGroups().flatMap((g) => g.registrations.map((r) => r.name))).toEqual(["acme-llm"]);

    applyResourceToggleMock.mockImplementation(async () => {
      pkg.enabled = false;
      return { ok: true };
    });
    let run: Promise<void> | undefined;
    const app = Fastify();
    registerResourceActivationRoutes(app, {
      networkGuard: async () => {},
      piGateway: { getConnectedSessionIds: () => [], findSessionsByCwd: () => [] } as any,
      sessionManager: { get: () => undefined } as any,
      dispatchReload: async () => "forwarded",
      registrySessions: () => [],
      requestPackageLoad: () => {
        run = loader.requestRun({ trigger: "activation" });
      },
    });
    const res = await app.inject({
      method: "POST",
      url: "/api/resources/toggle",
      payload: { scope: "global", type: "extension", filePath: pkg.path, enabled: false, packageSource: pkg.source },
    });
    await app.close();
    expect(res.statusCode).toBe(200);
    expect(run).toBeDefined();
    await run;
    expect(loader.getGroups().flatMap((g) => g.registrations.map((r) => r.name))).toEqual([]);
  });

  it("a project-scope toggle requests no load", async () => {
    applyResourceToggleMock.mockResolvedValue({ ok: true });
    const requestPackageLoad = vi.fn();
    const app = Fastify();
    registerResourceActivationRoutes(app, {
      networkGuard: async () => {},
      piGateway: { getConnectedSessionIds: () => [], findSessionsByCwd: () => [] } as any,
      sessionManager: { get: () => undefined } as any,
      dispatchReload: async () => "forwarded",
      registrySessions: () => [],
      routeAdmission: { knownCwds: () => ["/proj/x"] },
      requestPackageLoad,
    });
    const res = await app.inject({
      method: "POST",
      url: "/api/resources/toggle",
      payload: { scope: "local", cwd: "/proj/x", type: "extension", filePath: "/proj/x/.pi/e.ts", enabled: false },
    });
    await app.close();
    expect(res.statusCode).toBe(200);
    expect(requestPackageLoad).not.toHaveBeenCalled();
  });
});

// ── Server package queue (see change: rework-addons-browse-tab, test-plan E1-E8, X8, X9) ──

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe("PackageManagerWrapper queue", () => {
  let wrapper: PackageManagerWrapper;

  beforeEach(() => {
    installAndPersist.mockReset().mockResolvedValue(undefined);
    removeAndPersist.mockReset().mockResolvedValue(undefined);
    update.mockReset().mockResolvedValue(undefined);
    fakeSettings.global = [];
    fakeSettings.project = [];
    vi.spyOn(console, "log").mockImplementation(() => {});
    wrapper = new PackageManagerWrapper(makeTestRegistry());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("#E1 queues a second run instead of refusing; it starts after the first finishes", async () => {
    const gate = deferred();
    installAndPersist.mockImplementationOnce(() => gate.promise);

    const a = await wrapper.run({ action: "install", source: "npm:a", scope: "global" });
    expect(a.position).toBe(0);
    await vi.waitFor(() => expect(installAndPersist).toHaveBeenCalledTimes(1));

    const b = await wrapper.run({ action: "install", source: "npm:b", scope: "global" });
    expect(b).toMatchObject({ position: 1 });
    expect(b.operationId).toEqual(expect.any(String));

    await new Promise((r) => setTimeout(r, 20));
    expect(installAndPersist).toHaveBeenCalledTimes(1); // npm:b has not started
    gate.resolve();
    await vi.waitFor(() => expect(installAndPersist).toHaveBeenCalledTimes(2));
    expect(installAndPersist.mock.calls.map((c) => c[0])).toEqual(["npm:a", "npm:b"]);
    await vi.waitFor(() => expect(wrapper.isBusy()).toBe(false));
  });

  it("#E2 exclusive and package jobs run strictly FIFO, never overlapping", async () => {
    const log: string[] = [];
    let active = 0;
    let maxActive = 0;
    const track = async (name: string) => {
      active++;
      maxActive = Math.max(maxActive, active);
      log.push(name);
      await new Promise((r) => setTimeout(r, 5));
      active--;
    };
    removeAndPersist.mockImplementation(async (src: string) => track(`remove ${src}`));

    const p1 = wrapper.runExclusive(() => track("piCore"), { label: "pi-core" });
    const p2 = wrapper.runExclusive(() => track("toggle"), { label: "toggle" });
    await wrapper.run({ action: "remove", source: "npm:c", scope: "global" });
    await Promise.all([p1, p2]);
    await vi.waitFor(() => expect(wrapper.isBusy()).toBe(false));
    expect(log).toEqual(["piCore", "toggle", "remove npm:c"]);
    expect(maxActive).toBe(1);
  });

  it("runExclusive resolves with fn's value when it finishes", async () => {
    await expect(wrapper.runExclusive(async () => 42, { label: "x" })).resolves.toBe(42);
  });

  it("#E3 dedupe identity: same action/source/scope/cwd dedupes; other scope/cwd/action are new; move dedupes on destination", async () => {
    const gate = deferred();
    installAndPersist.mockImplementation(() => gate.promise);
    await wrapper.run({ action: "install", source: "npm:blocker", scope: "global" }); // occupies the runner
    await vi.waitFor(() => expect(installAndPersist).toHaveBeenCalled());

    const x = await wrapper.run({ action: "install", source: "npm:x", scope: "global" });
    const dupe = await wrapper.run({ action: "install", source: "npm:x", scope: "global" });
    expect(dupe).toMatchObject({ operationId: x.operationId, deduped: true });

    const local = await wrapper.run({ action: "install", source: "npm:x", scope: "local", cwd: "/a" });
    const rm = await wrapper.run({ action: "remove", source: "npm:x", scope: "global" });
    const mv = { entry: "npm:x", fromScope: "global" as const, toScope: "local" as const, toCwd: "/b" };
    const m1 = await wrapper.move(mv);
    const m2 = await wrapper.move(mv);

    expect(local.deduped).toBeUndefined();
    expect(rm.deduped).toBeUndefined();
    expect(m1.deduped).toBeUndefined();
    expect(m2).toMatchObject({ operationId: m1.operationId, deduped: true });
    expect(new Set([x.operationId, local.operationId, rm.operationId, m1.operationId]).size).toBe(4);
    expect(wrapper.queueState().queued).toHaveLength(4);
    gate.resolve();
  });

  it("#E4 pi-core jobs with the same key join one queued job; both callers get the same result", async () => {
    const gate = deferred();
    await Promise.all([]);
    const blocker = wrapper.runExclusive(() => gate.promise, { label: "blocker" });
    const updater = vi.fn(async () => ({ ok: true }));
    const key = "pi-core:@earendil-works/pi-coding-agent";
    const p1 = wrapper.runExclusive(updater, { label: "pi-core", source: "pi-core:pi-coding-agent", key });
    const p2 = wrapper.runExclusive(updater, { label: "pi-core", source: "pi-core:pi-coding-agent", key });
    expect(wrapper.queueState().queued).toHaveLength(1);
    expect(wrapper.queueState().queued[0]).toMatchObject({ kind: "exclusive", label: "pi-core", source: "pi-core:pi-coding-agent" });

    gate.resolve();
    await blocker;
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe(r2);
    expect(updater).toHaveBeenCalledTimes(1);
  });

  it("exclusive jobs without a key are never deduped", async () => {
    const gate = deferred();
    const blocker = wrapper.runExclusive(() => gate.promise);
    const fn = vi.fn(async () => 1);
    const p1 = wrapper.runExclusive(fn, { label: "cleanup" });
    const p2 = wrapper.runExclusive(fn, { label: "cleanup" });
    expect(wrapper.queueState().queued).toHaveLength(2);
    gate.resolve();
    await Promise.all([blocker, p1, p2]);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("#E5 cancel rules: running refused, queued package removed, exclusive not cancellable, unknown not found", async () => {
    const gate = deferred();
    installAndPersist.mockImplementationOnce(() => gate.promise);
    const completions: any[] = [];
    wrapper.setCompleteListener((r) => completions.push(r));
    const a = await wrapper.run({ action: "install", source: "npm:a", scope: "global" });
    await vi.waitFor(() => expect(installAndPersist).toHaveBeenCalled());
    const b = await wrapper.run({ action: "install", source: "npm:b", scope: "global" });
    const cleanup = wrapper.runExclusive(async () => "c", { label: "cleanup" });
    const cId = wrapper.queueState().queued.find((j) => j.kind === "exclusive")!.id;

    expect(wrapper.cancel(a.operationId)).toEqual({ ok: false, code: "running" });
    expect(wrapper.cancel(b.operationId)).toEqual({ ok: true });
    expect(wrapper.cancel(cId)).toEqual({ ok: false, code: "not_cancellable" });
    expect(wrapper.cancel("nope")).toEqual({ ok: false, code: "not_found" });

    const cancelled = completions.filter((c) => c.cancelled);
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0]).toMatchObject({ operationId: b.operationId, success: false, cancelled: true });

    gate.resolve();
    await cleanup;
    expect(installAndPersist).toHaveBeenCalledTimes(1); // npm:b never ran
  });

  it("2.1 queueState reports running + queued with label/source for exclusive jobs", async () => {
    const gate = deferred();
    installAndPersist.mockImplementationOnce(() => gate.promise);
    await wrapper.run({ action: "install", source: "npm:a", scope: "global" });
    await vi.waitFor(() => expect(installAndPersist).toHaveBeenCalled());
    const p = wrapper.runExclusive(async () => {}, { label: "Updating pi", source: "pi-core:pi-coding-agent" });
    const state = wrapper.queueState();
    expect(state.running).toMatchObject({ kind: "package", action: "install", source: "npm:a" });
    expect(state.queued).toEqual([
      expect.objectContaining({ kind: "exclusive", label: "Updating pi", source: "pi-core:pi-coding-agent", position: 1 }),
    ]);
    gate.resolve();
    await p;
  });

  it("#X8 a caller that gives up while queued removes its exclusive job; fn never runs", async () => {
    const gate = deferred();
    const blocker = wrapper.runExclusive(() => gate.promise);
    const fn = vi.fn(async () => "cleanup");
    const ac = new AbortController();
    const p = wrapper.runExclusive(fn, { label: "cleanup", signal: ac.signal });
    p.catch(() => {});
    expect(wrapper.queueState().queued).toHaveLength(1);
    ac.abort();
    await expect(p).rejects.toThrow();
    expect(wrapper.queueState().queued).toHaveLength(0);
    gate.resolve();
    await blocker;
    expect(fn).not.toHaveBeenCalled();
  });

  it("#X9 one joined caller giving up keeps the job; the other still gets the result", async () => {
    const gate = deferred();
    const blocker = wrapper.runExclusive(() => gate.promise);
    const updater = vi.fn(async () => "updated");
    const key = "pi-core:x";
    const ac = new AbortController();
    const first = wrapper.runExclusive(updater, { key, signal: ac.signal });
    first.catch(() => {});
    const second = wrapper.runExclusive(updater, { key });
    ac.abort();
    await expect(first).rejects.toThrow();
    expect(wrapper.queueState().queued).toHaveLength(1);
    gate.resolve();
    await blocker;
    await expect(second).resolves.toBe("updated");
    expect(updater).toHaveBeenCalledTimes(1);
  });

  it("an abort while the job RUNS lets it finish", async () => {
    const gate = deferred();
    const ac = new AbortController();
    const fn = vi.fn(async () => {
      await gate.promise;
      return "done";
    });
    const p = wrapper.runExclusive(fn, { signal: ac.signal });
    await vi.waitFor(() => expect(fn).toHaveBeenCalled());
    ac.abort();
    gate.resolve();
    await expect(p).resolves.toBe("done");
  });

  it("emits queue-change events on enqueue, start, finish and cancel", async () => {
    const gate = deferred();
    installAndPersist.mockImplementationOnce(() => gate.promise);
    const states: any[] = [];
    wrapper.setQueueListener((s) => states.push(s));
    await wrapper.run({ action: "install", source: "npm:a", scope: "global" });
    await vi.waitFor(() => expect(installAndPersist).toHaveBeenCalled());
    const b = await wrapper.run({ action: "install", source: "npm:b", scope: "global" });
    wrapper.cancel(b.operationId);
    gate.resolve();
    await vi.waitFor(() => expect(wrapper.isBusy()).toBe(false));
    expect(states.length).toBeGreaterThanOrEqual(5);
    expect(states.at(-1)).toMatchObject({ running: null, queued: [], reloadOffer: null });
    expect(states.at(-1).run).toMatchObject({ phase: "running", total: 1, succeeded: 1 }); // end debounce pending
  });

  it("2.4 logs one [package-queue] line per enqueue, start, finish, cancel and dedupe", async () => {
    const log = vi.mocked(console.log);
    log.mockClear();
    const gate = deferred();
    installAndPersist.mockImplementationOnce(() => gate.promise);
    await wrapper.run({ action: "install", source: "npm:a", scope: "global" });
    await vi.waitFor(() => expect(installAndPersist).toHaveBeenCalled());
    const b = await wrapper.run({ action: "install", source: "npm:b", scope: "global" });
    await wrapper.run({ action: "install", source: "npm:b", scope: "global" }); // dedupe
    wrapper.cancel(b.operationId);
    gate.resolve();
    await vi.waitFor(() => expect(wrapper.isBusy()).toBe(false));
    const lines = log.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith("[package-queue]"));
    const count = (ev: string) => lines.filter((l) => l.startsWith(`[package-queue] ${ev} id=`)).length;
    expect(count("enqueue")).toBe(2);
    expect(count("start")).toBe(1);
    expect(count("finish")).toBe(1);
    expect(count("cancel")).toBe(1);
    expect(count("dedupe")).toBe(1);
    expect(lines.find((l) => l.includes("enqueue"))).toMatch(/id=\S+ kind=package source=npm:a position=0/);
  });
});

describe("PackageManagerWrapper runs and the held reload", () => {
  let wrapper: PackageManagerWrapper;
  const emptySummary = { reloaded: 0, deferred: 0, failed: 0 };
  const install = (n: string) => wrapper.run({ action: "install", source: `npm:${n}`, scope: "global" });
  /** Let queued jobs settle (microtasks) under fake timers, then pass the 1 s end debounce. */
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const piCoreJob = (ok: boolean) =>
    wrapper.runExclusive(async () => ({ results: [{ name: "pi", success: ok }] }), {
      label: "pi-core update",
      counted: "pi-core",
      outcome: (r: any) => (r.results.some((x: any) => x.success) ? "succeeded" : "failed"),
    });

  beforeEach(() => {
    installAndPersist.mockReset().mockResolvedValue(undefined);
    removeAndPersist.mockReset().mockResolvedValue(undefined);
    update.mockReset().mockResolvedValue(undefined);
    fakeSettings.global = [];
    fakeSettings.project = [];
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.useFakeTimers();
    wrapper = new PackageManagerWrapper(makeTestRegistry());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("#E1 counts succeeded / failed; a queued job cancelled is not failed", async () => {
    installAndPersist.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("boom"));
    const gate = deferred();
    const blocker = wrapper.runExclusive(() => gate.promise);
    await install("a");
    await install("pi-web-access");
    const c = await install("c");
    wrapper.cancel(c.operationId);
    gate.resolve();
    await blocker;
    await pass(1100);
    const run = wrapper.queueState().run!;
    expect(run).toMatchObject({ total: 2, succeeded: 1, failedCount: 1, phase: "ended" });
    expect(run.failed).toHaveLength(1);
    expect(run.failed[0]).toMatchObject({ label: "pi-web-access", action: "install" });
  });

  it("failed-job labels: short names, linear on hostile input (CodeQL js/polynomial-redos)", () => {
    expect(displayLabel("npm:@a/b@1.2.3")).toBe("@a/b");
    expect(displayLabel("npm:pi-web-access")).toBe("pi-web-access");
    expect(displayLabel("git:github.com/org/repo.git")).toBe("repo");
    expect(displayLabel("https://github.com/org/repo/")).toBe("repo");
    expect(displayLabel("/abs/path/pkg//")).toBe("pkg");
    const hostile = `x${"/".repeat(50_000)}y`;
    const t0 = performance.now();
    displayLabel(hostile);
    displayLabel(`${"/".repeat(50_000)}\n`);
    expect(performance.now() - t0).toBeLessThan(50);
  });

  it("#E2 non-counted exclusive jobs never open a run", async () => {
    await wrapper.runExclusive(async () => "cleanup", { label: "settings cleanup" });
    await wrapper.runExclusive(async () => "toggle", { label: "toggle" });
    await pass(1000);
    const st = wrapper.queueState();
    expect(st.run).toBeNull();
    expect(st.reloadOffer).toBeNull();
  });

  it("#E3 a queued pi-core update whose caller aborts counts as cancelled, not failed", async () => {
    const gate = deferred();
    const blocker = wrapper.runExclusive(() => gate.promise);
    await install("a");
    const ac = new AbortController();
    const p = wrapper.runExclusive(async () => ({ results: [] }), { counted: "pi-core", signal: ac.signal, key: "pi-core:x" });
    p.catch(() => {});
    expect(wrapper.queueState().run!.total).toBe(2);
    ac.abort();
    await pass(0);
    const run = wrapper.queueState().run!;
    expect(run.total).toBe(1);
    expect(run.failedCount).toBe(0);
    gate.resolve();
    await blocker;
    await pass(1100);
    expect(wrapper.queueState().run).toMatchObject({ succeeded: 1, failedCount: 0 });
  });

  it("#E5 keeps the newest 50 failures and the full count", async () => {
    installAndPersist.mockRejectedValue(new Error("boom"));
    for (let i = 0; i < 51; i++) await install(`p${i}`);
    await pass(1100);
    const run = wrapper.queueState().run!;
    expect(run.failedCount).toBe(51);
    expect(run.failed).toHaveLength(50);
    expect(run.failed[0].label).toBe("p1");
    expect(run.failed[49].label).toBe("p50");
  });

  it("#E6 the run ends 1 s after the last counted job, not before", async () => {
    await install("a");
    await pass(999);
    let st = wrapper.queueState();
    expect(st.run!.phase).toBe("running");
    expect(st.reloadOffer).toBeNull();
    await pass(1);
    st = wrapper.queueState();
    expect(st.run!.phase).toBe("ended");
    expect(st.run!.endId).toEqual(expect.any(String));
    expect(st.reloadOffer).toEqual({ endId: st.run!.endId, packages: true, piCore: false });
  });

  it("#E7 a job enqueued inside the debounce joins the run: one offer after the last", async () => {
    await install("a");
    await pass(300);
    await install("b");
    await pass(800);
    expect(wrapper.queueState().reloadOffer).toBeNull();
    await pass(300);
    const st = wrapper.queueState();
    expect(st.run).toMatchObject({ total: 2, succeeded: 2, phase: "ended" });
    expect(st.reloadOffer).not.toBeNull();
  });

  it("all-cancelled run closes silently", async () => {
    const gate = deferred();
    const blocker = wrapper.runExclusive(() => gate.promise);
    const j = await install("a");
    wrapper.cancel(j.operationId);
    gate.resolve();
    await blocker;
    await pass(1100);
    expect(wrapper.queueState().run).toBeNull();
  });

  it("a move with partialSuccess counts as failed", async () => {
    fakeSettings.global = ["npm:m"];
    removeAndPersist.mockRejectedValue(new Error("rm failed"));
    await wrapper.move({ entry: "npm:m", fromScope: "global", toScope: "local", toCwd: "/proj" });
    await pass(1100);
    expect(wrapper.queueState().run).toMatchObject({ succeeded: 0, failedCount: 1 });
  });

  describe("held reload", () => {
    const setup = () => {
      const reload = vi.fn(async (_skip: ReadonlySet<string>) => ({ reloaded: 2, deferred: 1, failed: 0 }));
      const respawn = vi.fn(async () => ["s1", "s2"]);
      const drained = vi.fn();
      wrapper.setReloadSessions(reload);
      wrapper.setRespawnSessions(respawn);
      wrapper.setDrainedListener(drained);
      return { reload, respawn, drained };
    };
    const endId = () => wrapper.queueState().run!.endId!;

    it("#X1 a success opens an offer and reloads / respawns nothing", async () => {
      const { reload, respawn } = setup();
      await install("a");
      await pass(1100);
      expect(reload).not.toHaveBeenCalled();
      expect(respawn).not.toHaveBeenCalled();
      expect(wrapper.queueState().reloadOffer).not.toBeNull();
    });

    it("#X2a packages only: fan-out once, no respawn", async () => {
      const { reload, respawn, drained } = setup();
      await install("a");
      await pass(1100);
      const res = wrapper.answerReload(endId(), true);
      expect(res.ok).toBe(true);
      if (res.ok) await res.dispatched;
      expect(reload).toHaveBeenCalledTimes(1);
      expect(respawn).not.toHaveBeenCalled();
      expect(drained).toHaveBeenCalledWith({ reloaded: 2, deferred: 1, failed: 0, respawned: 0 });
    });

    it("#X2b pi-core only: respawn once, no fan-out", async () => {
      const { reload, respawn, drained } = setup();
      await piCoreJob(true);
      await pass(1100);
      expect(wrapper.queueState().reloadOffer).toMatchObject({ packages: false, piCore: true });
      const res = wrapper.answerReload(endId(), true);
      if (res.ok) await res.dispatched;
      expect(respawn).toHaveBeenCalledTimes(1);
      expect(reload).not.toHaveBeenCalled();
      expect(drained).toHaveBeenCalledWith({ reloaded: 0, deferred: 0, failed: 0, respawned: 2 });
    });

    it("#X2c both: respawn first, then fan-out skipping respawned ids", async () => {
      const { reload, respawn, drained } = setup();
      await piCoreJob(true);
      await install("a");
      await pass(1100);
      const res = wrapper.answerReload(endId(), true);
      if (res.ok) await res.dispatched;
      expect(respawn.mock.invocationCallOrder[0]).toBeLessThan(reload.mock.invocationCallOrder[0]);
      expect([...(reload.mock.calls[0][0] as Set<string>)].sort()).toEqual(["s1", "s2"]);
      expect(drained).toHaveBeenCalledWith(expect.objectContaining({ respawned: 2 }));
    });

    it("#X3 answering false closes the run and reloads nothing", async () => {
      const { reload, respawn } = setup();
      const states: any[] = [];
      wrapper.setQueueListener((s) => states.push(s));
      await install("a");
      await pass(1100);
      const res = wrapper.answerReload(endId(), false);
      expect(res.ok).toBe(true);
      expect(reload).not.toHaveBeenCalled();
      expect(respawn).not.toHaveBeenCalled();
      expect(wrapper.queueState().run).toBeNull();
      expect(states[states.length - 1].run).toBeNull();
    });

    it("#X4 a second answer for the same end id is a conflict; fan-out ran once", async () => {
      const { reload } = setup();
      await install("a");
      await pass(1100);
      const e = endId();
      const first = wrapper.answerReload(e, true);
      const second = wrapper.answerReload(e, true);
      expect(first.ok).toBe(true);
      expect(second.ok).toBe(false);
      if (first.ok) await first.dispatched;
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it("#X5 a new job withdraws the offer; the run continues with a new end id", async () => {
      setup();
      const log = vi.mocked(console.log);
      await install("a");
      await install("b");
      await pass(1100);
      const e1 = endId();
      await install("c");
      expect(wrapper.queueState().reloadOffer).toBeNull();
      expect(log.mock.calls.map((c) => String(c[0])).some((l) => /^\[package-queue\] reload offer withdrawn run=\S+$/.test(l))).toBe(true);
      await pass(1100);
      const st = wrapper.queueState();
      expect(st.run!.succeeded).toBe(3);
      expect(st.reloadOffer!.endId).not.toBe(e1);
      expect(wrapper.answerReload(e1, true)).toMatchObject({ ok: false });
    });

    it("#X6 a swap noted after the offer opened is skipped by the fan-out", async () => {
      const { reload } = setup();
      await install("a");
      await pass(1100);
      wrapper.noteRespawned(["S"]);
      const res = wrapper.answerReload(endId(), true);
      if (res.ok) await res.dispatched;
      expect([...(reload.mock.calls[0][0] as Set<string>)]).toEqual(["S"]);
    });

    it("#X7 the skip set is copied at answer time", async () => {
      const gate = deferred();
      const reload = vi.fn(async (_skip: ReadonlySet<string>) => {
        await gate.promise;
        return emptySummary;
      });
      wrapper.setReloadSessions(reload);
      await install("a");
      await pass(1100);
      wrapper.noteRespawned(["S"]);
      const res = wrapper.answerReload(endId(), true);
      await pass(0);
      expect(reload).toHaveBeenCalledTimes(1);
      await install("b"); // succeeds mid-dispatch, clears the live set
      await pass(0);
      expect([...(reload.mock.calls[0][0] as Set<string>)]).toEqual(["S"]);
      gate.resolve();
      if (res.ok) await res.dispatched;
    });

    it("#X8 a recreated wrapper (server restart) has no run and no offer", async () => {
      await install("a");
      await pass(1100);
      expect(wrapper.queueState().reloadOffer).not.toBeNull();
      wrapper = new PackageManagerWrapper(makeTestRegistry());
      expect(wrapper.queueState()).toMatchObject({ run: null, reloadOffer: null });
    });

    it("#X11 the drained message carries reloaded and deferred counts from the fan-out", async () => {
      const { drained } = setup();
      await install("a");
      await pass(1100);
      const res = wrapper.answerReload(endId(), true);
      if (res.ok) await res.dispatched;
      expect(drained).toHaveBeenCalledTimes(1);
      expect(drained.mock.calls[0][0]).toMatchObject({ reloaded: 2, deferred: 1 });
    });

    it("failure-only run stays ended; reload:true is a conflict, false closes it", async () => {
      setup();
      installAndPersist.mockRejectedValue(new Error("boom"));
      await install("a");
      await pass(1100);
      const st = wrapper.queueState();
      expect(st.run).toMatchObject({ phase: "ended", failedCount: 1 });
      expect(st.reloadOffer).toBeNull();
      expect(wrapper.answerReload(endId(), true)).toEqual({ ok: false, code: "no_offer" });
      expect(wrapper.queueState().run).not.toBeNull();
      expect(wrapper.answerReload(endId(), false).ok).toBe(true);
      expect(wrapper.queueState().run).toBeNull();
    });

    it("logs offer opened and run closed lines", async () => {
      setup();
      const log = vi.mocked(console.log);
      await install("a");
      await pass(1100);
      const e = endId();
      wrapper.answerReload(e, false);
      const lines = log.mock.calls.map((c) => String(c[0]));
      expect(lines.some((l) => /^\[package-queue\] reload offer opened run=\S+ end=\S+ packages=true piCore=false$/.test(l))).toBe(true);
      expect(lines.some((l) => /^\[package-queue\] run closed run=\S+ end=\S+ reload=false$/.test(l))).toBe(true);
    });
  });
});
