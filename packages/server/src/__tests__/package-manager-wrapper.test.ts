import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SubprocessAdapter } from "@blackbelt-technology/pi-dashboard-shared/platform/subprocess-adapter.js";
import { registerDefaultTools } from "@blackbelt-technology/pi-dashboard-shared/tool-registry/definitions.js";
import { OverridesStore, ToolRegistry } from "@blackbelt-technology/pi-dashboard-shared/tool-registry/index.js";
import Fastify from "fastify";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSafePackageManagerClass, PackageManagerWrapper, PackageOperationBusyError } from "../package/package-manager-wrapper.js";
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
    const id = await wrapper.run({ action: "install", source: "npm:test", scope: "global" });
    expect(id).toMatch(/^[0-9a-f-]+$/);
  });

  it("throws PackageOperationBusyError on concurrent operations", async () => {
    let resolveInstall!: () => void;
    installAndPersist.mockImplementation(() => new Promise<void>((r) => { resolveInstall = r; }));

    await wrapper.run({ action: "install", source: "npm:a", scope: "global" });
    // Wait for the dynamic import + installAndPersist to be called
    await vi.waitFor(() => expect(installAndPersist).toHaveBeenCalled());

    await expect(
      wrapper.run({ action: "install", source: "npm:b", scope: "global" }),
    ).rejects.toThrow(PackageOperationBusyError);

    resolveInstall();
    await vi.waitFor(() => expect(wrapper.isBusy()).toBe(false));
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

    const opId = await wrapper.run({ action: "install", source: "npm:test", scope: "global" });
    await vi.waitFor(() => expect(wrapper.isBusy()).toBe(false));

    expect(progressEvents.length).toBe(2);
    expect(progressEvents[0].opId).toBe(opId);
    expect(progressEvents[0].event.type).toBe("start");
    expect(progressEvents[1].event.type).toBe("complete");
  });

  it("calls reloadSessions on success", async () => {
    const reloadFn = vi.fn().mockResolvedValue(3);
    wrapper.setReloadSessions(reloadFn);

    const completions: any[] = [];
    wrapper.setCompleteListener((result) => completions.push(result));

    await wrapper.run({ action: "install", source: "npm:test", scope: "global" });
    await vi.waitFor(() => expect(wrapper.isBusy()).toBe(false));

    expect(reloadFn).toHaveBeenCalledOnce();
    expect(completions[0].success).toBe(true);
    expect(completions[0].sessionsReloaded).toBe(3);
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

    const opId = await wrapper.run({ action: "install", source: "npm:@acme/pi-provider", scope: "global" });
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

    const moveId = await wrapper.move({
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
