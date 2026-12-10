/**
 * PackageProviderLoader — global package provider load with an injected pi module.
 * Harness exemplar: packages/server/src/__tests__/pi-resource-activation-timeout.test.ts.
 *
 * See change: package-registered-provider-loading (test-plan #E2-#E6, #E15-#E20, #X1, #X2).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PACKAGE_LOAD_BUDGET_MS,
  PackageProviderLoader,
  type PackageProviderLoaderDeps,
} from "../package-provider-loader.js";

// ── Fake pi ────────────────────────────────────────────────────────────────

interface FakeApi {
  registerProvider(name: string, config: Record<string, unknown>): void;
  unregisterProvider(name: string): void;
  registerNativeProvider(provider: { id: string }): void;
  registerVirtualModel(def: { provider: string; id: string }): void;
}
type Factory = (api: FakeApi) => void | Promise<void>;

interface Resolved {
  path: string;
  enabled: boolean;
  metadata: { source: string; scope: string; origin: "package" | "top-level"; packageRoot?: string };
}

interface FakeWorld {
  extensions: Resolved[];
  configured: Array<{ source: string; scope: "user" | "project"; filtered: boolean; installedPath?: string }>;
  factories: Record<string, Factory>;
}

function makeFakePi(world: FakeWorld) {
  const calls = {
    settingsCreate: [] as unknown[][],
    pmCtor: [] as unknown[],
    install: 0,
    discover: [] as Array<{ paths: string[]; cwd: string; agentDir?: string }>,
    factoryCalls: {} as Record<string, number>,
  };
  const pi = {
    SettingsManager: {
      create: (...args: unknown[]) => {
        calls.settingsCreate.push(args);
        return { tag: "sm" };
      },
    },
    DefaultPackageManager: class {
      constructor(opts: unknown) {
        calls.pmCtor.push(opts);
      }
      async resolve(onMissing?: (s: string) => Promise<string>) {
        for (const c of world.configured) {
          if (!world.extensions.some((e) => e.metadata.source === c.source)) await onMissing?.(c.source);
        }
        return { extensions: world.extensions, skills: [], prompts: [], themes: [] };
      }
      listConfiguredPackages() {
        return world.configured;
      }
      async install() {
        calls.install++;
      }
      async installAndPersist() {
        calls.install++;
      }
    },
    async discoverAndLoadExtensions(paths: string[], cwd: string, agentDir?: string) {
      calls.discover.push({ paths, cwd, agentDir });
      // Mirrors pi's createExtensionRuntime(): queue until something replaces the functions.
      const runtime: any = {
        pendingProviderRegistrations: [],
        pendingNativeProviderRegistrations: [],
        pendingVirtualModelRegistrations: [],
        registerProvider: (name: string, config: unknown, extensionPath = "<unknown>") => {
          runtime.pendingProviderRegistrations.push({ name, config, extensionPath });
        },
        registerNativeProvider: (provider: unknown, extensionPath = "<unknown>") => {
          runtime.pendingNativeProviderRegistrations.push({ provider, extensionPath });
        },
        unregisterProvider: (name: string) => {
          runtime.pendingProviderRegistrations = runtime.pendingProviderRegistrations.filter(
            (r: { name: string }) => r.name !== name,
          );
        },
        registerVirtualModel: (definition: unknown, extensionPath = "<unknown>") => {
          runtime.pendingVirtualModelRegistrations.push({ definition, extensionPath });
        },
      };
      const errors: Array<{ path: string; error: string }> = [];
      for (const p of paths) {
        calls.factoryCalls[p] = (calls.factoryCalls[p] ?? 0) + 1;
        // pi's api reads the runtime's CURRENT function at call time (loader.js:209-213).
        const api: FakeApi = {
          registerProvider: (n, c) => runtime.registerProvider(n, c, p),
          unregisterProvider: (n) => runtime.unregisterProvider(n, p),
          registerNativeProvider: (prov) => runtime.registerNativeProvider(prov, p),
          registerVirtualModel: (d) => runtime.registerVirtualModel(d, p),
        };
        try {
          await world.factories[p]?.(api);
        } catch (err) {
          errors.push({ path: p, error: err instanceof Error ? err.message : String(err) });
        }
      }
      return { extensions: [], errors, runtime };
    },
  };
  return { pi, calls };
}

// ── Fixtures ───────────────────────────────────────────────────────────────

let tmp: string;
let agentDir: string;
let neutralDir: string;

function writePkg(name: string, version = "1.0.0"): string {
  const root = path.join(tmp, "pkgs", name.replace(/[@/]/g, "_"), version);
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name, version }));
  return root;
}

function pkgExt(source: string, name: string, version = "1.0.0", scope = "user"): Resolved {
  const packageRoot = writePkg(name, version);
  return {
    path: path.join(packageRoot, "index.ts"),
    enabled: true,
    metadata: { source, scope, origin: "package", packageRoot },
  };
}

function autoExt(file: string): Resolved {
  return {
    path: path.join(agentDir, "extensions", file),
    enabled: true,
    metadata: { source: "auto", scope: "user", origin: "top-level" },
  };
}

const acmeModels = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `acme-m${i + 1}` }));
const acmeFactory =
  (models = 3): Factory =>
  (api) => {
    api.registerProvider("acme-llm", { baseUrl: "https://acme.test/v1", api: "openai-completions", models: acmeModels(models) });
  };

function makeLoader(world: FakeWorld, extra: Partial<PackageProviderLoaderDeps> = {}) {
  const fake = makeFakePi(world);
  const reconcile = vi.fn(async () => {});
  const log = vi.fn();
  const broadcast = vi.fn();
  const loader = new PackageProviderLoader({
    loadPi: async () => fake.pi,
    agentDir,
    neutralDir,
    listManagedOwnership: () => ({}),
    reconcile,
    getApplyStates: () => [],
    log,
    broadcast,
    ...extra,
  });
  return { loader, fake, reconcile, log, broadcast };
}

const names = (loader: PackageProviderLoader) =>
  loader.getGroups().flatMap((g) => g.registrations.map((r) => r.name));

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ppl-"));
  agentDir = path.join(tmp, "agent");
  neutralDir = path.join(tmp, "neutral");
  fs.mkdirSync(agentDir, { recursive: true });
});

afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ── Resolution (D2) ────────────────────────────────────────────────────────

describe("package resolution (D2)", () => {
  it("#E2 never loads project-scope packages; settings opened untrusted in the neutral dir", async () => {
    const folder = path.join(tmp, "folder");
    fs.mkdirSync(path.join(folder, ".pi"), { recursive: true });
    const folderSettings = path.join(folder, ".pi", "settings.json");
    fs.writeFileSync(folderSettings, JSON.stringify({ packages: ["npm:@x/local"] }));
    const readSpy = vi.spyOn(fs, "readFileSync");
    const local = pkgExt("npm:@x/local", "@x/local", "1.0.0", "project");
    const { loader, fake } = makeLoader({
      extensions: [local],
      configured: [],
      factories: { [local.path]: (api) => api.registerProvider("local-llm", { models: [] }) },
    });
    await loader.requestRun({ trigger: "startup" });

    expect(names(loader)).not.toContain("local-llm");
    expect(fake.calls.settingsCreate).toEqual([[neutralDir, agentDir, { projectTrusted: false }]]);
    expect(fake.calls.pmCtor[0]).toMatchObject({ cwd: neutralDir, agentDir });
    expect(fake.calls.discover).toEqual([]);
    expect(readSpy.mock.calls.some((c) => String(c[0]) === folderSettings)).toBe(false);
    expect(fs.existsSync(neutralDir)).toBe(true);
    expect(fs.readdirSync(neutralDir)).toEqual([]);
    readSpy.mockRestore();
  });

  it("#E3 a package listed in both scopes loads once as a user package", async () => {
    const acme = pkgExt("npm:@acme/pi-provider", "@acme/pi-provider");
    const { loader, fake } = makeLoader({
      extensions: [acme],
      configured: [
        { source: "npm:@acme/pi-provider", scope: "user", filtered: false },
        { source: "npm:@acme/pi-provider", scope: "project", filtered: false },
      ],
      factories: { [acme.path]: acmeFactory() },
    });
    await loader.requestRun({ trigger: "startup" });
    expect(fake.calls.factoryCalls[acme.path]).toBe(1);
    expect(loader.getGroups()).toEqual([
      expect.objectContaining({ groupId: "npm:@acme/pi-provider", label: "npm:@acme/pi-provider" }),
    ]);
    expect(names(loader)).toEqual(["acme-llm"]);
  });

  it("#E4 drops the dashboard bridge and managed plugin bridges", async () => {
    const bridge = pkgExt("/opt/dash/extension", "@blackbelt-technology/pi-dashboard-extension");
    const pluginRoot = writePkg("@blackbelt-technology/some-plugin");
    const plugin: Resolved = {
      path: path.join(pluginRoot, "bridge.js"),
      enabled: true,
      metadata: { source: pluginRoot, scope: "user", origin: "package", packageRoot: pluginRoot },
    };
    const acme = pkgExt("npm:@acme/pi-provider", "@acme/pi-provider");
    const { loader, fake } = makeLoader(
      { extensions: [bridge, plugin, acme], configured: [], factories: { [acme.path]: acmeFactory() } },
      { listManagedOwnership: () => ({ [pluginRoot]: "plugin:some" }) },
    );
    await loader.requestRun({ trigger: "startup" });
    expect(fake.calls.discover.map((d) => d.paths)).toEqual([[acme.path]]);
    expect(fake.calls.discover[0]).toMatchObject({ cwd: neutralDir, agentDir: neutralDir });
  });

  it("#E5 missing / wrong-version packages are skipped; nothing installs; settings untouched", async () => {
    const settingsPath = path.join(agentDir, "settings.json");
    fs.writeFileSync(settingsPath, JSON.stringify({ packages: ["npm:@x/missing", "npm:@x/old@1.0.0"] }));
    const before = fs.readFileSync(settingsPath);
    const { loader, fake } = makeLoader({
      extensions: [],
      configured: [
        { source: "npm:@x/missing", scope: "user", filtered: false },
        { source: "npm:@x/old@1.0.0", scope: "user", filtered: false, installedPath: "/x/old" },
      ],
      factories: {},
    });
    await loader.requestRun({ trigger: "startup" });
    expect(loader.getStatus().skipped.map((s) => s.source).sort()).toEqual(["npm:@x/missing", "npm:@x/old@1.0.0"]);
    expect(fake.calls.install).toBe(0);
    expect(fs.readFileSync(settingsPath).equals(before)).toBe(true);
  });

  it("#E6 two auto extensions load as two groups", async () => {
    const a = autoExt("a.ts");
    const b = autoExt("b.ts");
    const { loader, fake } = makeLoader({
      extensions: [a, b],
      configured: [],
      factories: {
        [a.path]: (api) => api.registerProvider("a-llm", {}),
        [b.path]: (api) => api.registerProvider("b-llm", {}),
      },
    });
    await loader.requestRun({ trigger: "startup" });
    expect(fake.calls.discover.map((d) => d.paths)).toEqual([[a.path], [b.path]]);
    expect(loader.getGroups().map((g) => g.label)).toEqual([a.path, b.path]);
  });
});

// ── Reload policy, removal, late registrations (D1, D4.5-D4.7) ─────────────

describe("load + bind", () => {
  it("#E15 provider-less groups load once; provider groups reload; update adds a model", async () => {
    const plain = pkgExt("npm:@x/plain", "@x/plain");
    const world: FakeWorld = {
      extensions: [plain, pkgExt("npm:@acme/pi-provider", "@acme/pi-provider")],
      configured: [],
      factories: {},
    };
    const acmePath = world.extensions[1].path;
    world.factories[plain.path] = () => {};
    world.factories[acmePath] = acmeFactory(3);
    const { loader, fake } = makeLoader(world);
    await loader.requestRun({ trigger: "startup" });
    await loader.requestRun({ trigger: "activation" });
    // Update: new version, 4 models.
    const updated = pkgExt("npm:@acme/pi-provider", "@acme/pi-provider", "1.1.0");
    world.extensions[1] = updated;
    world.factories[updated.path] = acmeFactory(4);
    await loader.requestRun({ trigger: "package_operation" });

    expect(fake.calls.factoryCalls[plain.path]).toBe(1);
    expect(fake.calls.factoryCalls[acmePath]).toBe(2);
    expect(fake.calls.factoryCalls[updated.path]).toBe(1);
    const acme = loader.getGroups().find((g) => g.groupId === "npm:@acme/pi-provider")!;
    expect(acme.registrations[0].config.models).toHaveLength(4);
  });

  it("#E16 removal and last-good rules", async () => {
    const acme = pkgExt("npm:@acme/pi-provider", "@acme/pi-provider");
    const world: FakeWorld = { extensions: [acme], configured: [], factories: {} };
    world.factories[acme.path] = (api) => {
      api.registerProvider("acme-llm", {});
      api.registerProvider("acme-fast", {});
    };
    const { loader } = makeLoader(world);
    await loader.requestRun({ trigger: "startup" });
    expect(names(loader)).toEqual(["acme-llm", "acme-fast"]);

    // (a) reload registering only acme-llm
    world.factories[acme.path] = (api) => api.registerProvider("acme-llm", {});
    await loader.requestRun({ trigger: "t" });
    expect(names(loader)).toEqual(["acme-llm"]);

    // (b) reload throws → last good kept, failure reported
    world.factories[acme.path] = (api) => {
      api.registerProvider("acme-llm", {});
      api.registerProvider("acme-fast", {});
    };
    await loader.requestRun({ trigger: "t" });
    world.factories[acme.path] = () => {
      throw new Error("boom");
    };
    await loader.requestRun({ trigger: "t" });
    expect(names(loader)).toEqual(["acme-llm", "acme-fast"]);
    expect(loader.getStatus().failures).toEqual([{ source: "npm:@acme/pi-provider", error: "boom" }]);

    // (c) uninstall
    world.extensions = [];
    await loader.requestRun({ trigger: "t" });
    expect(names(loader)).toEqual([]);
  });

  it("#E17 late registrations go through the bound runtime; a replaced runtime is a no-op", async () => {
    const pkg = pkgExt("npm:@x/late", "@x/late");
    let firstApi: FakeApi | undefined;
    const world: FakeWorld = {
      extensions: [pkg],
      configured: [],
      factories: {
        [pkg.path]: (api) => {
          firstApi ??= api;
        },
      },
    };
    const { loader, reconcile } = makeLoader(world);
    await loader.requestRun({ trigger: "startup" });
    expect(names(loader)).toEqual([]);
    const before = reconcile.mock.calls.length;

    firstApi!.registerProvider("late-llm", { models: [{ id: "l1" }] });
    expect(names(loader)).toEqual(["late-llm"]);
    expect(reconcile.mock.calls.length).toBe(before + 1);

    // Reload (it registered a provider, so it re-runs); new instance registers nothing.
    await loader.requestRun({ trigger: "t" });
    expect(names(loader)).toEqual([]);
    expect(() => firstApi!.registerProvider("late-llm", {})).not.toThrow();
    expect(() => firstApi!.unregisterProvider("late-llm")).not.toThrow();
    expect(names(loader)).toEqual([]);
  });

  it("#E18 native providers and virtual models are skipped, not handed over", async () => {
    const pkg = pkgExt("npm:@x/native", "@x/native");
    const { loader } = makeLoader({
      extensions: [pkg],
      configured: [],
      factories: {
        [pkg.path]: (api) => {
          api.registerNativeProvider({ id: "native-p" });
          api.registerVirtualModel({ provider: "virt", id: "v1" });
        },
      },
    });
    await loader.requestRun({ trigger: "startup" });
    expect(names(loader)).toEqual([]);
    expect(loader.getStatus().skipped).toEqual(
      expect.arrayContaining([
        { source: "npm:@x/native", reason: "native_provider", name: "native-p" },
        { source: "npm:@x/native", reason: "virtual_model", name: "virt/v1" },
      ]),
    );
  });
});

// ── Serialisation, budget, failures ────────────────────────────────────────

describe("runs", () => {
  it("#E19 two triggers during a run cause exactly one more run", async () => {
    const pkg = pkgExt("npm:@acme/pi-provider", "@acme/pi-provider");
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const { loader, fake } = makeLoader({
      extensions: [pkg],
      configured: [],
      factories: {
        [pkg.path]: async (api) => {
          await gate;
          api.registerProvider("acme-llm", {});
        },
      },
    });
    const first = loader.requestRun({ trigger: "startup" });
    await vi.waitFor(() => expect(fake.calls.discover).toHaveLength(1));
    const second = loader.requestRun({ trigger: "a", operationIds: ["op1"] });
    const third = loader.requestRun({ trigger: "b", operationIds: ["op2"] });
    release();
    await Promise.all([first, second, third]);
    expect(fake.calls.discover).toHaveLength(2);
  });

  it("a throwing broadcast never rejects or hangs a run (first or queued)", async () => {
    const pkg = pkgExt("npm:@acme/pi-provider", "@acme/pi-provider");
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const { loader } = makeLoader(
      { extensions: [pkg], configured: [], factories: { [pkg.path]: async (api) => { await gate; api.registerProvider("acme-llm", {}); } } },
      { broadcast: () => { throw new Error("ws down"); } },
    );
    const first = loader.requestRun({ trigger: "startup" });
    const queued = loader.requestRun({ trigger: "refresh", operationIds: ["op1"] });
    release();
    await expect(first).resolves.toBeUndefined();
    await expect(queued).resolves.toBeUndefined();
  });

  it("a native provider re-registered late is listed once in skipped", async () => {
    const pkg = pkgExt("npm:@acme/pi-native", "@acme/pi-native");
    let lateApi: { registerNativeProvider(p: { id: string }): void } | undefined;
    const { loader } = makeLoader({
      extensions: [pkg],
      configured: [],
      factories: {
        [pkg.path]: async (api) => {
          api.registerNativeProvider({ id: "native-x" });
          lateApi = api;
        },
      },
    });
    await loader.requestRun({ trigger: "startup" });
    lateApi?.registerNativeProvider({ id: "native-x" });
    expect(loader.getStatus().skipped.filter((s) => s.name === "native-x")).toHaveLength(1);
  });

  it("#E20 a never-returning group times out; the next loads; state ready", async () => {
    vi.useFakeTimers();
    const p1 = pkgExt("npm:@x/hang", "@x/hang");
    const p2 = pkgExt("npm:@acme/pi-provider", "@acme/pi-provider");
    const { loader } = makeLoader({
      extensions: [p1, p2],
      configured: [],
      factories: { [p1.path]: () => new Promise<void>(() => {}), [p2.path]: acmeFactory() },
    });
    const run = loader.requestRun({ trigger: "startup" });
    await vi.advanceTimersByTimeAsync(PACKAGE_LOAD_BUDGET_MS);
    await run;
    expect(PACKAGE_LOAD_BUDGET_MS).toBe(20_000);
    expect(loader.getStatus().timedOut).toEqual(["npm:@x/hang"]);
    expect(names(loader)).toEqual(["acme-llm"]);
    expect(loader.getStatus().state).toBe("ready");
  });

  it("#X1 a failing package is reported and logged; others still load", async () => {
    const bad = pkgExt("npm:@x/bad", "@x/bad");
    const acme = pkgExt("npm:@acme/pi-provider", "@acme/pi-provider");
    const msg = "was compiled against a different Node.js version using NODE_MODULE_VERSION 115";
    const { loader, log } = makeLoader({
      extensions: [bad, acme],
      configured: [],
      factories: {
        [bad.path]: () => {
          throw new Error(msg);
        },
        [acme.path]: acmeFactory(),
      },
    });
    await loader.requestRun({ trigger: "startup" });
    expect(names(loader)).toEqual(["acme-llm"]);
    expect(loader.getStatus().failures).toEqual([{ source: "npm:@x/bad", error: msg }]);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain("npm:@x/bad");
  });

  it("#X2 a pi module without discoverAndLoadExtensions fails the run without throwing", async () => {
    const world: FakeWorld = { extensions: [pkgExt("npm:@x/a", "@x/a")], configured: [], factories: {} };
    const fake = makeFakePi(world);
    const { discoverAndLoadExtensions: _drop, ...piWithout } = fake.pi;
    const { loader } = makeLoader(world, { loadPi: async () => piWithout });
    await expect(loader.requestRun({ trigger: "startup" })).resolves.toBeUndefined();
    expect(loader.getStatus().state).toBe("failed");
    expect(loader.getStatus().error).toContain("discoverAndLoadExtensions");
  });

  it("broadcasts package_providers_changed with added/removed and operation ids", async () => {
    const acme = pkgExt("npm:@acme/pi-provider", "@acme/pi-provider");
    const world: FakeWorld = { extensions: [acme], configured: [], factories: { [acme.path]: acmeFactory() } };
    const { loader, broadcast } = makeLoader(world);
    await loader.requestRun({ trigger: "package_operation", operationIds: ["op-1"] });
    expect(broadcast).toHaveBeenLastCalledWith({
      type: "package_providers_changed",
      state: "ready",
      added: ["acme-llm"],
      removed: [],
      operationIds: ["op-1"],
    });
    world.extensions = [];
    await loader.requestRun({ trigger: "package_operation", operationIds: ["op-2"] });
    expect(broadcast).toHaveBeenLastCalledWith(
      expect.objectContaining({ added: [], removed: ["acme-llm"], operationIds: ["op-2"] }),
    );
    // No change, no operation → no broadcast.
    const n = broadcast.mock.calls.length;
    await loader.requestRun({ trigger: "t" });
    expect(broadcast.mock.calls.length).toBe(n);
  });

  it("refresh runs end with the runtime refresh hook", async () => {
    const refreshRuntime = vi.fn(async (_ids: string[]) => undefined);
    const { loader, reconcile } = makeLoader({ extensions: [], configured: [], factories: {} }, { refreshRuntime });
    await loader.requestRun({ trigger: "refresh", refresh: true });
    expect(refreshRuntime).toHaveBeenCalledTimes(1);
    expect(reconcile).toHaveBeenCalled();
  });
});
