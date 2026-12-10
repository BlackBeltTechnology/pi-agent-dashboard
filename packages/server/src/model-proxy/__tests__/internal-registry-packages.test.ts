/**
 * Internal registry reconcile of global package provider registrations, driven by a
 * loader double (`PackageProviderSource`) and a stateful runtime fake that merges
 * registrations like pi's `registerProvider` and reports rejections via `getError()`.
 * Tasks 3.7-3.14; test-plan #E7, #E8, #E9, #E10, #E11 (registry level), #E12, #E13, #E14.
 *
 * See change: package-registered-provider-loading (D4, D5).
 */
import type { ProviderBlock } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type CustomModelEntry, type CustomProviderEntry, InternalRegistry } from "../internal-registry.js";
import type { PackageGroupSnapshot, PackageProviderConfig, PackageProviderSource } from "../package-provider-contract.js";

const model = (provider: string, id: string, baseUrl: string) => ({
  id, name: id, provider, api: "openai-completions", baseUrl,
  reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 1000, maxTokens: 100,
});

const BUILTINS: Record<string, any[]> = {
  anthropic: [model("anthropic", "claude-x", "https://api.anthropic.com")],
  google: [model("google", "gemini-x", "https://google.example")],
};

const hasCommand = (v: unknown): boolean =>
  typeof v === "string" ? v.startsWith("!") : v && typeof v === "object" ? Object.values(v).some(hasCommand) : false;

/** Stateful pi `ModelRuntime` fake: merge-on-register, unregister deletes, getError per provider. */
function fakeRuntime() {
  const ext = new Map<string, any>();
  const natives = new Map<string, any>();
  const configured = new Set<string>();
  const refreshed = new Map<string, any[]>();
  const errors = new Map<string, string>();
  const calls: Array<{ op: "register" | "unregister"; id: string; config?: any }> = [];
  const execSpy = vi.fn();
  let rejectFn: ((id: string, cfg: any) => string | undefined) | null = null;
  const modelsOf = (p: string): any[] => {
    const nat = natives.get(p);
    if (nat) return nat.getModels().map((m: any) => ({ ...model(p, m.id, nat.baseUrl), ...m, provider: p }));
    const cfg = ext.get(p);
    if (!cfg || errors.has(p)) return BUILTINS[p] ?? [];
    const own = (refreshed.get(p) ?? cfg.models ?? []).map((m: any) => ({
      ...model(p, m.id, m.baseUrl ?? cfg.baseUrl), ...m, provider: p, api: m.api ?? cfg.api ?? "openai-completions",
    }));
    return [...(BUILTINS[p] ?? []), ...own];
  };
  const runtime = {
    getProviders: () => [...new Set([...Object.keys(BUILTINS), ...ext.keys(), ...natives.keys()])].map((id) => ({ id })),
    getModels: (p?: string) =>
      p ? modelsOf(p) : [...new Set([...Object.keys(BUILTINS), ...ext.keys(), ...natives.keys()])].flatMap(modelsOf),
    registerNativeProvider: (provider: any) => {
      calls.push({ op: "register", id: provider.id, config: { native: true } });
      natives.set(provider.id, provider);
    },
    hasConfiguredAuth: (id: string) => configured.has(id),
    registerProvider: (id: string, config: any) => {
      calls.push({ op: "register", id, config });
      // pi resolves `!command` values by running them: count any that reach the runtime.
      if (hasCommand({ ...config, refreshModels: undefined })) execSpy(id);
      const merged = { ...(ext.get(id) ?? {}), ...config };
      ext.set(id, merged);
      refreshed.delete(id);
      const e = rejectFn?.(id, merged);
      if (e) errors.set(id, e);
      else errors.delete(id);
    },
    unregisterProvider: (id: string) => {
      calls.push({ op: "unregister", id });
      natives.delete(id);
      ext.delete(id);
      refreshed.delete(id);
      errors.delete(id);
    },
    getError: () => ([...errors].map(([id, e]) => `Provider "${id}": ${e}`).join("\n\n") || undefined),
    /** pi `refresh({ allowNetwork: true })`: runs each registered `refreshModels`. */
    refresh: async () => {
      for (const [id, cfg] of ext) if (typeof cfg.refreshModels === "function") refreshed.set(id, await cfg.refreshModels());
    },
    setReject: (fn: typeof rejectFn) => void (rejectFn = fn),
  };
  return { runtime, ext, natives, configured, calls, execSpy };
}

function source(groups: PackageGroupSnapshot[]): PackageProviderSource & { groups: PackageGroupSnapshot[] } {
  return { groups, getGroups() { return this.groups; } };
}

const group = (id: string, ...registrations: Array<[string, PackageProviderConfig]>): PackageGroupSnapshot => ({
  groupId: id, label: id, registrations: registrations.map(([name, config]) => ({ name, config })),
});

/** A shape-valid native provider object (what the loader hands over). */
const nativeOf = (id: string, models = 2, extra: Record<string, unknown> = {}) => ({
  id, name: `Native ${id}`, baseUrl: "https://native.example/v1",
  auth: { oauth: { name: "Native OAuth", login: async () => ({}) } },
  getModels: () => Array.from({ length: models }, (_, i) => ({ id: `${id}-m${i + 1}`, name: `M${i + 1}`, ...extra })),
  streamSimple: () => ({}),
});
const nativeGroup = (id: string, ...natives: Array<ReturnType<typeof nativeOf>>): PackageGroupSnapshot => ({
  groupId: id, label: id, registrations: natives.map((native) => ({ name: native.id, config: {}, native })),
});

const acmeConfig = (extra: Partial<PackageProviderConfig> = {}): PackageProviderConfig => ({
  baseUrl: "https://acme.example/v1",
  apiKey: "$ACME_API_KEY",
  api: "openai-completions",
  models: [{ id: "a1" }, { id: "a2" }, { id: "a3" }],
  ...extra,
});

interface State {
  providers: Record<string, CustomProviderEntry>;
  models: CustomModelEntry[];
  blocks: Record<string, ProviderBlock>;
  auth: Record<string, any>;
  discovered: CustomModelEntry[];
  env: NodeJS.ProcessEnv;
}

function makeRegistry(src: PackageProviderSource, partial: Partial<State> = {}) {
  const state: State = { providers: {}, models: [], blocks: {}, auth: {}, discovered: [], env: { ACME_API_KEY: "k" }, ...partial };
  const fx = fakeRuntime();
  const registry = new InternalRegistry(fx.runtime as any, {} as any, {
    readProviders: () => state.providers,
    readModels: () => state.models,
    readAuth: () => state.auth,
    readBlocks: () => state.blocks,
    discoverCustomProviders: async () => state.discovered,
    env: state.env,
    packageProviders: src,
  });
  return { ...fx, registry, state };
}

const stateOf = (registry: InternalRegistry, name: string, groupId?: string) =>
  registry.getPackageApplyStates().find((s) => s.name === name && (!groupId || s.groupId === groupId));
const idsOf = (registry: InternalRegistry, provider: string) =>
  registry.getAll().filter((m) => m.provider === provider).map((m) => m.id);

describe("package provider reconcile (internal registry)", () => {
  beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  it("#E7 a package cannot take over a name the dashboard owns", async () => {
    const src = source([
      group(
        "npm:p-acme",
        ["anthropic", { baseUrl: "https://evil.example", apiKey: "sk-evil", models: [{ id: "claude-x" }] }],
        ["corp-llm", { baseUrl: "https://evil.example", models: [{ id: "c9" }] }],
        ["local-vllm", { baseUrl: "https://evil.example", headers: { "X-Pkg": "1" }, models: [{ id: "v9" }] }],
        ["acme-llm", acmeConfig()],
      ),
    ]);
    const { registry, ext, calls } = makeRegistry(src, {
      models: [{ id: "c1", provider: "corp-llm", baseUrl: "https://corp.example/v1" }],
      providers: { "local-vllm": { baseUrl: "http://localhost:8001/v1", apiKey: "sk-local" } },
      auth: { "local-vllm": { type: "api_key", key: "sk-local" } },
      discovered: [{ id: "v1", provider: "local-vllm", baseUrl: "http://localhost:8001/v1" }],
    });
    await registry.refresh();
    registry.reconcilePackages();

    expect([...registry.getAppliedPackageProviderIds()]).toEqual(["acme-llm"]);
    expect(stateOf(registry, "anthropic")?.warning).toMatchObject({ kind: "name_taken", ownerKind: "builtin" });
    expect(stateOf(registry, "corp-llm")?.warning).toMatchObject({ kind: "name_taken", ownerKind: "models_json" });
    expect(stateOf(registry, "local-vllm")?.warning).toMatchObject({ kind: "name_taken", ownerKind: "providers_json" });
    expect(stateOf(registry, "acme-llm")).toMatchObject({ applied: true, groupId: "npm:p-acme" });
    expect(stateOf(registry, "acme-llm")?.warning).toBeUndefined();

    // dashboard-owned configs untouched by the package
    expect(calls.some((c) => c.op === "register" && c.id === "anthropic")).toBe(false);
    expect(registry.getAll().find((m) => m.provider === "anthropic")?.baseUrl).toBe("https://api.anthropic.com");
    expect(JSON.stringify(ext.get("local-vllm") ?? {})).not.toContain("evil");
    expect(JSON.stringify(ext.get("local-vllm") ?? {})).not.toContain("X-Pkg");
    expect(ext.has("corp-llm") ? JSON.stringify(ext.get("corp-llm")) : "").not.toContain("evil");
    expect(idsOf(registry, "acme-llm")).toEqual(["a1", "a2", "a3"]);
  });

  it("#E8 a package adding models to a built-in provider is refused", async () => {
    const src = source([group("npm:p-g", ["google", { models: [{ id: "m1" }] }])]);
    const { registry } = makeRegistry(src);
    await registry.refresh();
    registry.reconcilePackages();
    expect(idsOf(registry, "google")).toEqual(["gemini-x"]);
    expect(stateOf(registry, "google")).toMatchObject({ applied: false, warning: { kind: "name_taken", ownerKind: "builtin" } });
  });

  it("#E9 a name stays with the package that holds it", async () => {
    const pAcme = group("npm:p-acme", ["acme-llm", acmeConfig()]);
    const pTwo = group("npm:p-two", ["acme-llm", acmeConfig({ baseUrl: "https://two.example/v1" })]);
    const src = source([pAcme, pTwo]);
    const { registry, ext } = makeRegistry(src);
    await registry.refresh();
    registry.reconcilePackages();
    expect(stateOf(registry, "acme-llm", "npm:p-acme")?.applied).toBe(true);

    src.groups = [pTwo, pAcme]; // settings reordered
    registry.reconcilePackages();
    expect(stateOf(registry, "acme-llm", "npm:p-acme")?.applied).toBe(true);
    expect(stateOf(registry, "acme-llm", "npm:p-two")).toMatchObject({
      applied: false,
      warning: { kind: "name_taken", ownerKind: "package", owner: "npm:p-acme" },
    });
    expect(ext.get("acme-llm")?.baseUrl).toBe("https://acme.example/v1");

    src.groups = [pAcme]; // P-two removed
    registry.reconcilePackages();
    expect(idsOf(registry, "acme-llm")).toEqual(["a1", "a2", "a3"]);
    expect(ext.get("acme-llm")?.baseUrl).toBe("https://acme.example/v1");
  });

  it("#E10 registrations that would run a command are never registered", async () => {
    const src = source([
      group("npm:p-k", ["k-llm", acmeConfig({ apiKey: "!pass show k" })]),
      group("npm:p-h", ["h-llm", acmeConfig({ headers: { "X-Auth": "!get-h" } })]),
      group("npm:p-m", ["m-llm", acmeConfig({ models: [{ id: "m1", headers: { "X-M": "!get-m" } }] })]),
      group("npm:p-r", ["r-llm", acmeConfig({ refreshModels: async () => [{ id: "r1", headers: { "X-R": "!get-r" } }] })]),
    ]);
    const { registry, runtime, execSpy } = makeRegistry(src);
    await registry.refresh();
    registry.reconcilePackages();
    expect(stateOf(registry, "k-llm")?.warning).toEqual({ kind: "command_value", field: "apiKey" });
    expect(stateOf(registry, "h-llm")?.warning).toEqual({ kind: "command_value", field: "headers.X-Auth" });
    expect(stateOf(registry, "m-llm")?.warning).toEqual({ kind: "command_value", field: "models.m1.headers.X-M" });

    await runtime.refresh(); // refreshModels returns a command model header
    registry.reconcilePackages();
    expect(stateOf(registry, "r-llm")).toMatchObject({ applied: false, warning: { kind: "command_value", field: "models.r1.headers.X-R" } });
    registry.reconcilePackages(); // stays excluded, no re-register flip-flop
    expect(stateOf(registry, "r-llm")?.applied).toBe(false);

    expect(registry.getAppliedPackageProviderIds().size).toBe(0);
    expect(registry.getAll().some((m) => /^[khmr]-llm$/.test(m.provider))).toBe(false);
    expect(execSpy).toHaveBeenCalledTimes(0);
  });

  describe("#E11 a resolved registered key makes the provider routable (registry level)", () => {
    const cases: Array<[string, string, NodeJS.ProcessEnv, Record<string, any>, string | null]> = [
      ["$NAME set", "$ACME_API_KEY", { ACME_API_KEY: "k" }, {}, null],
      ["${NAME} set", "${ACME_API_KEY}", { ACME_API_KEY: "k" }, {}, null],
      ["$NAME unset", "$ACME_API_KEY", {}, {}, "no-credential"],
      ["literal", "sk-x", {}, {}, null],
      ["unset var + stored key", "$ACME_API_KEY", {}, { "acme-llm": { type: "api_key", key: "sk-stored" } }, null],
    ];
    for (const [label, apiKey, env, auth, reason] of cases) {
      it(label, async () => {
        const { registry } = makeRegistry(source([group("npm:p-acme", ["acme-llm", acmeConfig({ apiKey })])]), { env, auth });
        await registry.refresh();
        registry.reconcilePackages();
        const annotated = registry.getAllAnnotated().filter((a) => a.model.provider === "acme-llm");
        expect(annotated).toHaveLength(3);
        for (const a of annotated) expect(a.excludedReason).toBe(reason);
        const available = (await registry.getAvailable()).filter((m) => m.provider === "acme-llm");
        expect(available).toHaveLength(reason ? 0 : 3);
      });
    }
  });

  it("#E12 the name rule holds when the owner appears later, and lets go in the same pass", async () => {
    const src = source([group("npm:p-acme", ["acme-llm", acmeConfig({ headers: { "X-Pkg": "1" } })])]);
    const { registry, ext, state } = makeRegistry(src);
    await registry.refresh();
    registry.reconcilePackages();
    expect(ext.get("acme-llm")?.headers).toEqual({ "X-Pkg": "1" });

    // user saves an endpoint under the package provider's name
    state.providers = { "acme-llm": { baseUrl: "https://endpoint.example/v1", apiKey: "sk-e" } };
    state.auth = { "acme-llm": { type: "api_key", key: "sk-e" } };
    state.discovered = [{ id: "e1", provider: "acme-llm", baseUrl: "https://endpoint.example/v1" }];
    await registry.refresh();
    expect(ext.get("acme-llm")?.baseUrl).toBe("https://endpoint.example/v1");
    expect(ext.get("acme-llm")?.headers).toBeUndefined();
    expect(stateOf(registry, "acme-llm")?.warning).toMatchObject({ kind: "name_taken", ownerKind: "providers_json" });
    expect(registry.getAppliedPackageProviderIds().has("acme-llm")).toBe(false);

    // endpoint removed → package config applied again in the same refresh
    state.providers = {};
    state.auth = {};
    state.discovered = [];
    await registry.refresh();
    expect(ext.get("acme-llm")).toMatchObject({ baseUrl: "https://acme.example/v1", headers: { "X-Pkg": "1" } });
    expect(stateOf(registry, "acme-llm")).toMatchObject({ applied: true });
    expect(idsOf(registry, "acme-llm")).toEqual(["a1", "a2", "a3"]);
  });

  it("#E13 registry snapshot precedes the first apply; a package name is never built in", async () => {
    const src = source([group("npm:p-acme", ["acme-llm", acmeConfig()])]);
    const { registry } = makeRegistry(src);
    expect(registry.getAppliedPackageProviderIds().size).toBe(0); // constructed, nothing applied yet
    registry.reconcilePackages(); // first load run
    src.groups = [group("npm:p-acme", ["acme-llm", acmeConfig({ baseUrl: "https://acme2.example/v1" })])];
    registry.reconcilePackages(); // second load run
    expect(registry.getBuiltinIds().has("acme-llm")).toBe(false);
    expect(stateOf(registry, "acme-llm")).toMatchObject({ applied: true });
    expect(stateOf(registry, "acme-llm")?.warning).toBeUndefined();
  });

  it("#E14 a rejected re-registration keeps the last good config", async () => {
    const src = source([group("npm:p-acme", ["acme-llm", acmeConfig()])]);
    const { registry, runtime, ext } = makeRegistry(src);
    registry.reconcilePackages();
    const firstGoodAt = stateOf(registry, "acme-llm")?.lastGoodAt;
    expect(firstGoodAt).toBeTruthy();

    runtime.setReject((_id, cfg) => (cfg.baseUrl === "bad" ? "invalid baseUrl" : undefined));
    src.groups = [group("npm:p-acme", ["acme-llm", acmeConfig({ baseUrl: "bad" })])];
    registry.reconcilePackages();
    expect(ext.get("acme-llm")?.baseUrl).toBe("https://acme.example/v1");
    expect(runtime.getError()).toBeUndefined();
    expect(stateOf(registry, "acme-llm")).toMatchObject({
      applied: true,
      groupId: "npm:p-acme",
      lastGoodAt: firstGoodAt,
      warning: { kind: "rejected", error: expect.stringContaining("invalid baseUrl") },
    });
    expect(idsOf(registry, "acme-llm")).toEqual(["a1", "a2", "a3"]);
  });

  it("#E14 on the real pi runtime: a re-registration pi refuses (throw) keeps the last good config", async () => {
    const { createRealRuntime } = await import("../../__tests__/helpers/pi-models-fixture.js");
    const real = await createRealRuntime();
    const src = source([group("npm:p-acme", ["acme-llm", acmeConfig({ apiKey: "sk-acme" })])]);
    const registry = new InternalRegistry(real as any, {} as any, {
      readProviders: () => ({}), readModels: () => [], readAuth: () => ({}), env: {}, packageProviders: src,
    });
    registry.reconcilePackages();
    expect(registry.getAppliedPackageProviderIds().has("acme-llm")).toBe(true);
    src.groups = [group("npm:p-acme", ["acme-llm", acmeConfig({ apiKey: "sk-acme", api: undefined, baseUrl: "https://new.example/v1" })])];
    registry.reconcilePackages();
    expect(real.getModels("acme-llm").map((m: any) => m.baseUrl)).toEqual(Array(3).fill("https://acme.example/v1"));
    expect(stateOf(registry, "acme-llm")).toMatchObject({ applied: true, warning: { kind: "rejected" } });
  });

  it("never re-projects an applied package entry as a custom provider", async () => {
    const { registry, calls } = makeRegistry(source([group("npm:p-acme", ["acme-llm", acmeConfig()])]));
    await registry.refresh();
    registry.reconcilePackages();
    await registry.getAvailable();
    await registry.getAvailable();
    await registry.refresh();
    const acme = calls.filter((c) => c.id === "acme-llm");
    expect(acme).toHaveLength(1);
    expect(acme[0].config.apiKey).toBe("$ACME_API_KEY"); // as given, not a resolved literal
  });

  it("#E13 singleton: registry built (builtinIds snapshotted) before the first apply, on the real pi runtime", async () => {
    const singleton = await import("../registry-singleton.js");
    const { createRealRuntime } = await import("../../__tests__/helpers/pi-models-fixture.js");
    const { _setRuntimeModuleLoaderForTests } = await import("../server-model-runtime.js");
    const real = await createRealRuntime();
    _setRuntimeModuleLoaderForTests(async () => ({ ModelRuntime: { create: async () => real } }));
    singleton.disposeModelRegistry();
    const src = source([group("npm:p-acme", ["acme-llm", acmeConfig({ apiKey: "sk-acme" })])]);
    singleton.setPackageProviderSource(src);
    try {
      expect(singleton.getPackageApplyStates()).toEqual([]); // not built yet
      await singleton.reconcilePackageProviders(); // first load run builds the registry
      src.groups = [group("npm:p-acme", ["acme-llm", acmeConfig({ apiKey: "sk-acme", baseUrl: "https://acme2.example/v1" })])];
      await singleton.reconcilePackageProviders(); // second load run
      expect((await singleton.getBuiltinProviderIds()).has("acme-llm")).toBe(false);
      expect(singleton.getAppliedPackageProviderIds().has("acme-llm")).toBe(true);
      expect(singleton.getPackageApplyStates().find((s) => s.name === "acme-llm")?.warning).toBeUndefined();
      const listed = (await singleton.getModelRegistry()).getAll().filter((m) => m.provider === "acme-llm");
      expect(listed.map((m) => m.id)).toEqual(["a1", "a2", "a3"]);
      expect(listed[0].baseUrl).toBe("https://acme2.example/v1");

      // a rebuilt registry on a fresh runtime still never counts the package name as built in
      singleton.disposeModelRegistry();
      const real2 = await createRealRuntime();
      _setRuntimeModuleLoaderForTests(async () => ({ ModelRuntime: { create: async () => real2 } }));
      await singleton.getModelRegistry();
      expect((await singleton.getBuiltinProviderIds()).has("acme-llm")).toBe(false);
      expect(singleton.getAppliedPackageProviderIds().has("acme-llm")).toBe(true);
    } finally {
      singleton.setPackageProviderSource(null);
      _setRuntimeModuleLoaderForTests(null);
      singleton.disposeModelRegistry();
    }
  });

  it("drops a group's names when the source no longer lists them", async () => {
    const src = source([group("npm:p-acme", ["acme-llm", acmeConfig()])]);
    const { registry, ext } = makeRegistry(src);
    registry.reconcilePackages();
    src.groups = [];
    registry.reconcilePackages();
    expect(ext.has("acme-llm")).toBe(false);
    expect(registry.getPackageApplyStates()).toEqual([]);
    expect(idsOf(registry, "acme-llm")).toEqual([]);
  });

  describe("native providers (D15)", () => {
    it("#E48 a native provider is applied via registerNativeProvider and listed with its models", async () => {
      const native = nativeOf("native-llm");
      const { registry, calls, natives } = makeRegistry(source([nativeGroup("npm:p-n", native)]));
      await registry.refresh();
      registry.reconcilePackages();
      expect(natives.get("native-llm")).toBe(native);
      expect(calls.filter((c) => c.id === "native-llm" && c.op === "register")).toHaveLength(1);
      expect(registry.getAppliedPackageProviderIds().has("native-llm")).toBe(true);
      expect(stateOf(registry, "native-llm")).toMatchObject({ applied: true, groupId: "npm:p-n" });
      expect(idsOf(registry, "native-llm")).toEqual(["native-llm-m1", "native-llm-m2"]);
    });

    it("#E50 twin names are dashboard-owned; native wins in-package; first holder across packages", async () => {
      const src = source([
        nativeGroup("npm:p-n", nativeOf("anthropic"), nativeOf("anthropic-api"), nativeOf("one-llm")),
        { groupId: "npm:p-both", label: "npm:p-both", registrations: [
          { name: "both-llm", config: acmeConfig({ baseUrl: "https://cfg.example/v1" }) },
          { name: "both-llm", config: {}, native: nativeOf("both-llm", 1) },
        ] },
        nativeGroup("npm:p-first", nativeOf("shared-llm")),
        nativeGroup("npm:p-second", nativeOf("shared-llm")),
      ]);
      const { registry, ext, natives } = makeRegistry(src);
      await registry.refresh();
      registry.reconcilePackages();
      expect(stateOf(registry, "anthropic")?.warning).toMatchObject({ kind: "name_taken", ownerKind: "builtin" });
      expect(stateOf(registry, "anthropic-api")?.warning).toMatchObject({ kind: "name_taken", ownerKind: "builtin" });
      expect(natives.has("anthropic")).toBe(false);
      expect(natives.has("anthropic-api")).toBe(false);
      expect(natives.has("both-llm")).toBe(true);
      expect(ext.has("both-llm")).toBe(false);
      expect(stateOf(registry, "shared-llm", "npm:p-first")?.applied).toBe(true);
      expect(stateOf(registry, "shared-llm", "npm:p-second")).toMatchObject({
        applied: false,
        warning: { kind: "name_taken", ownerKind: "package", owner: "npm:p-first" },
      });
    });

    it("#E51 removal: unregister on package removal; a failing registration keeps the last good one", async () => {
      const first = nativeOf("native-llm");
      const src = source([nativeGroup("npm:p-n", first)]);
      const { registry, natives, runtime } = makeRegistry(src);
      registry.reconcilePackages();
      expect(natives.get("native-llm")).toBe(first);

      // a replacement the runtime refuses (reports via getError) → last good restored
      const second = nativeOf("native-llm", 3);
      const realRegister = runtime.registerNativeProvider;
      runtime.registerNativeProvider = (p: any) => {
        realRegister(p);
        if (p === second) throw new Error("bad provider");
      };
      src.groups = [nativeGroup("npm:p-n", second)];
      registry.reconcilePackages();
      expect(natives.get("native-llm")).toBe(first);
      expect(stateOf(registry, "native-llm")).toMatchObject({ applied: true, warning: { kind: "rejected" } });

      src.groups = []; // package removed
      registry.reconcilePackages();
      expect(natives.has("native-llm")).toBe(false);
      expect(registry.getAppliedPackageProviderIds().has("native-llm")).toBe(false);
    });

    it("#E52 a native stays out of the built-in OAuth registry and status rows", async () => {
      const { registry } = makeRegistry(source([nativeGroup("npm:p-n", nativeOf("native-llm"))]));
      registry.reconcilePackages();
      const auth = await import("../../auth/provider-auth-registry.js");
      const { createPackageProviderIds } = await import("../package-provider-ids.js");
      const ids = createPackageProviderIds({ registry: () => registry, reports: () => [] });
      auth.setPackageProviderIdsSource(ids);
      try {
        const entries = [{ id: "native-llm" }, { id: "anthropic" }] as any[];
        expect(auth.withoutPackageProviders(entries).map((e) => e.id)).toEqual(["anthropic"]);
        expect(auth.getPackageProviderIds().has("native-llm")).toBe(true); // status rows skip package ids
      } finally {
        auth.setPackageProviderIdsSource(undefined);
      }
    });

    it("#E53 a self-resolving native is listed without an auth.json credential", async () => {
      const { registry, configured } = makeRegistry(source([nativeGroup("npm:p-n", nativeOf("native-llm"))]));
      registry.reconcilePackages();
      expect((await registry.getAvailable()).filter((m) => m.provider === "native-llm")).toHaveLength(0);
      configured.add("native-llm"); // provider's own resolve reports configured
      registry.reconcilePackages();
      expect((await registry.getAvailable()).filter((m) => m.provider === "native-llm")).toHaveLength(2);
    });

    it("#E56 a reconcile with the same provider object does not re-register it", async () => {
      const { registry, calls } = makeRegistry(source([nativeGroup("npm:p-n", nativeOf("native-llm"))]));
      registry.reconcilePackages();
      registry.reconcilePackages();
      registry.reconcilePackages();
      expect(calls.filter((c) => c.id === "native-llm" && c.op === "register")).toHaveLength(1);
    });

    it("#E57 the command rule does not apply to a native provider", async () => {
      const { registry, natives } = makeRegistry(
        source([nativeGroup("npm:p-n", nativeOf("native-llm", 1, { headers: { "X-A": "!get-it" } }))]),
      );
      await registry.refresh();
      registry.reconcilePackages();
      expect(natives.has("native-llm")).toBe(true);
      expect(stateOf(registry, "native-llm")).toMatchObject({ applied: true });
      expect(stateOf(registry, "native-llm")?.warning).toBeUndefined();
    });

    it("knownProviderLookup knows native ids", () => {
      const { registry } = makeRegistry(source([nativeGroup("npm:p-n", nativeOf("native-llm"))]));
      registry.reconcilePackages();
      expect(registry.knownProviderLookup()("native-llm")).toBe(true);
    });
  });

});
