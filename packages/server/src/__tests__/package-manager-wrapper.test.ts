import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SubprocessAdapter } from "@blackbelt-technology/pi-dashboard-shared/platform/subprocess-adapter.js";
import { registerDefaultTools } from "@blackbelt-technology/pi-dashboard-shared/tool-registry/definitions.js";
import { OverridesStore, ToolRegistry } from "@blackbelt-technology/pi-dashboard-shared/tool-registry/index.js";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSafePackageManagerClass, PackageManagerWrapper } from "../package/package-manager-wrapper.js";
import { registerResourceActivationRoutes } from "../routes/resource-activation-routes.js";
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

  it("calls reloadSessions once on success (drain)", async () => {
    const reloadFn = vi.fn().mockResolvedValue({ reloaded: 3, deferred: 0, failed: 0 });
    wrapper.setReloadSessions(reloadFn);

    const completions: any[] = [];
    wrapper.setCompleteListener((result) => completions.push(result));

    await wrapper.run({ action: "install", source: "npm:test", scope: "global" });
    await vi.waitFor(() => expect(reloadFn).toHaveBeenCalledOnce());

    expect(completions[0].success).toBe(true);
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
    expect(states.at(-1)).toEqual({ running: null, queued: [] });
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

describe("PackageManagerWrapper drain reload", () => {
  let wrapper: PackageManagerWrapper;
  const emptySummary = { reloaded: 0, deferred: 0, failed: 0 };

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

  const settle = async () => {
    await vi.waitFor(() => expect(wrapper.isBusy()).toBe(false));
    await new Promise((r) => setTimeout(r, 10));
  };

  it("#E6a three successful package jobs give one reload, after the third", async () => {
    const reload = vi.fn(async () => emptySummary);
    wrapper.setReloadSessions(reload);
    const gate = deferred();
    installAndPersist.mockImplementationOnce(() => gate.promise);
    await wrapper.run({ action: "install", source: "npm:1", scope: "global" });
    await vi.waitFor(() => expect(installAndPersist).toHaveBeenCalled());
    await wrapper.run({ action: "install", source: "npm:2", scope: "global" });
    await wrapper.run({ action: "install", source: "npm:3", scope: "global" });
    gate.resolve();
    await settle();
    expect(installAndPersist).toHaveBeenCalledTimes(3);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reload.mock.invocationCallOrder[0]).toBeGreaterThan(installAndPersist.mock.invocationCallOrder[2]);
  });

  it("#E6b three failed package jobs give no reload", async () => {
    const reload = vi.fn(async () => emptySummary);
    wrapper.setReloadSessions(reload);
    installAndPersist.mockRejectedValue(new Error("boom"));
    for (const n of ["1", "2", "3"]) await wrapper.run({ action: "install", source: `npm:${n}`, scope: "global" });
    await settle();
    expect(reload).not.toHaveBeenCalled();
  });

  it("#E6c exclusive jobs alone give no reload", async () => {
    const reload = vi.fn(async () => emptySummary);
    wrapper.setReloadSessions(reload);
    await wrapper.runExclusive(async () => "toggle");
    await wrapper.runExclusive(async () => "cleanup");
    await settle();
    expect(reload).not.toHaveBeenCalled();
  });

  it("#E6d two ok + one cancelled give one reload", async () => {
    const reload = vi.fn(async () => emptySummary);
    wrapper.setReloadSessions(reload);
    const gate = deferred();
    installAndPersist.mockImplementationOnce(() => gate.promise);
    await wrapper.run({ action: "install", source: "npm:1", scope: "global" });
    await vi.waitFor(() => expect(installAndPersist).toHaveBeenCalled());
    await wrapper.run({ action: "install", source: "npm:2", scope: "global" });
    const c = await wrapper.run({ action: "install", source: "npm:3", scope: "global" });
    wrapper.cancel(c.operationId);
    gate.resolve();
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("all-cancelled queue gives no reload", async () => {
    const reload = vi.fn(async () => emptySummary);
    wrapper.setReloadSessions(reload);
    const gate = deferred();
    const blocker = wrapper.runExclusive(() => gate.promise);
    const j = await wrapper.run({ action: "install", source: "npm:1", scope: "global" });
    wrapper.cancel(j.operationId);
    gate.resolve();
    await blocker;
    await settle();
    expect(reload).not.toHaveBeenCalled();
  });

  it("#E7 the drain reload does not hold the queue; a job enqueued during it starts at once and drains once more", async () => {
    const slow = deferred<typeof emptySummary>();
    const reload = vi.fn().mockImplementationOnce(() => slow.promise).mockResolvedValue(emptySummary);
    wrapper.setReloadSessions(reload);
    await wrapper.run({ action: "install", source: "npm:y", scope: "global" });
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));

    await wrapper.run({ action: "install", source: "npm:z", scope: "global" });
    await vi.waitFor(() => expect(installAndPersist).toHaveBeenCalledWith("npm:z", { local: false }));
    // first reload is still pending (slow unresolved) yet z ran and drained
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
    slow.resolve(emptySummary);
  });

  it("move and reset no longer reload on their own; one drain reload covers them", async () => {
    const reload = vi.fn(async () => emptySummary);
    wrapper.setReloadSessions(reload);
    fakeSettings.global = ["npm:m"];
    await wrapper.move({ entry: "npm:m", fromScope: "global", toScope: "local", toCwd: "/proj" });
    await wrapper.reset({ source: "/x", publishedSource: "npm:x", scope: "global" });
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("the drain summary is reported to the drained listener", async () => {
    wrapper.setReloadSessions(async () => ({ reloaded: 2, deferred: 1, failed: 0 }));
    const drained = vi.fn();
    wrapper.setDrainedListener(drained);
    await wrapper.run({ action: "install", source: "npm:1", scope: "global" });
    await vi.waitFor(() => expect(drained).toHaveBeenCalledWith({ reloaded: 2, deferred: 1, failed: 0 }));
  });

  // task 4.2: what server.ts broadcasts is exactly these listener calls, in this order
  it("two queued installs: queue state frames, both completions, then one drained", async () => {
    wrapper.setReloadSessions(async () => ({ reloaded: 1, deferred: 0, failed: 0 }));
    const events: string[] = [];
    wrapper.setQueueListener((st) => events.push(`state:${st.running ? 1 : 0}+${st.queued.length}`));
    wrapper.setCompleteListener((r) => events.push(`complete:${r.source}`));
    wrapper.setDrainedListener(() => events.push("drained"));
    const gate = deferred();
    installAndPersist.mockImplementationOnce(() => gate.promise);
    await wrapper.run({ action: "install", source: "npm:a", scope: "global" });
    await wrapper.run({ action: "install", source: "npm:b", scope: "global" });
    gate.resolve();
    await vi.waitFor(() => expect(events).toContain("drained"));
    const kinds = events.map((e) => e.split(":")[0]);
    expect(kinds.filter((k) => k === "complete")).toHaveLength(2);
    expect(kinds.filter((k) => k === "drained")).toHaveLength(1);
    expect(kinds[kinds.length - 1]).toBe("drained");
    expect(kinds.indexOf("state")).toBeLessThan(kinds.indexOf("complete"));
    // the queue went 1 running + 1 queued at some point, and ended idle
    expect(events).toContain("state:1+1");
    expect(events.filter((e) => e.startsWith("state:")).pop()).toBe("state:0+0");
    expect(events.indexOf("complete:npm:a")).toBeLessThan(events.indexOf("complete:npm:b"));
  });

  describe("#E8 pi-core swap ordering", () => {
    const skipSets = (reload: ReturnType<typeof vi.fn>) => reload.mock.calls.map((c) => [...(c[0] as Set<string>)].sort());

    it("(a) install ok, then swap, then drain: skips the swapped ids", async () => {
      const reload = vi.fn(async () => emptySummary);
      wrapper.setReloadSessions(reload);
      const gate = deferred();
      const blocker = wrapper.runExclusive(() => gate.promise);
      await wrapper.run({ action: "install", source: "npm:1", scope: "global" });
      const swap = wrapper.runExclusive(async () => wrapper.noteRespawned(["s1", "s2"]));
      gate.resolve();
      await Promise.all([blocker, swap]);
      await settle();
      expect(skipSets(reload)).toEqual([["s1", "s2"]]);
    });

    it("(b) swap, then install ok, then drain: skips nothing", async () => {
      const reload = vi.fn(async () => emptySummary);
      wrapper.setReloadSessions(reload);
      await wrapper.runExclusive(async () => wrapper.noteRespawned(["s1", "s2"]));
      await wrapper.run({ action: "install", source: "npm:1", scope: "global" });
      await settle();
      expect(skipSets(reload)).toEqual([[]]);
    });

    it("(c) swap with s2 respawn failed (only s1 recorded) after an earlier install: skips s1", async () => {
      const reload = vi.fn(async () => emptySummary);
      wrapper.setReloadSessions(reload);
      const gate = deferred();
      const blocker = wrapper.runExclusive(() => gate.promise);
      await wrapper.run({ action: "install", source: "npm:1", scope: "global" });
      const swap = wrapper.runExclusive(async () => wrapper.noteRespawned(["s1"]));
      gate.resolve();
      await Promise.all([blocker, swap]);
      await settle();
      expect(skipSets(reload)).toEqual([["s1"]]);
    });
  });
});
