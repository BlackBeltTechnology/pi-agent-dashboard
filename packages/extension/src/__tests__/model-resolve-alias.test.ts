/**
 * Core `model:resolve` alias seam on pi's REAL bus (change:
 * extract-roles-from-core, P2). Test-plan rows A1 (2.8), A6 (2.9), A8 (2.11),
 * A10 (2.12), B19 (2.20), B20 (2.21). Load order (A7) + corpus parity live in
 * `model-resolve-alias.golden.test.ts`. From P3 every case runs in both
 * provider modes (`fallback`, `provider-only` = in-core fallback disabled by
 * the test flag); A10 (n,–) asserts the fallback in one and the generic error
 * in the other.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  attachFixtureBusProvider,
  fixtureExpansion,
  loadAliasFixture,
  readRecordedGolden,
  useTmpHome,
  writeProvidersJson,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import {
  activateOnRealBus,
  type MutableRegistry,
  mutableRegistry,
  type PiEventBus,
  PROVIDER_MODES,
  type ProviderMode,
  probeView,
  setProviderMode,
  settle,
} from "./helpers/alias-seam-harness.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);
vi.mock("../role-manager.js", async (orig) => {
  const actual = await orig<typeof import("../role-manager.js")>();
  return { ...actual, lookupRole: vi.fn(actual.lookupRole) };
});

const fixture = loadAliasFixture();
let tmp: ReturnType<typeof useTmpHome>;
let registry: MutableRegistry;
let lookupRoleSpy: ReturnType<typeof vi.fn>;
let warn: ReturnType<typeof vi.spyOn>;

type Probe = Record<string, unknown> & { ref: string };
type Expand = { ref: string; literal?: string; error?: string; reason?: string; available?: Record<string, unknown> };

/** Inline `@` provider answering from a map; records every offered probe. */
function mapProvider(map: () => Record<string, string>, seen: Expand[] = []) {
  return (bus: PiEventBus) => {
    bus.on("model:alias-providers", (d) => void (d as { prefixes: string[] }).prefixes.push("@"));
    bus.on("model:expand-alias", (d) => {
      const p = d as Expand;
      if (!p.ref.startsWith("@") || p.literal !== undefined || p.error !== undefined) return;
      seen.push({ ...p });
      const lit = map()[p.ref.slice(1)];
      if (lit) p.literal = lit;
      else p.error = `Role "${p.ref}" is not assigned in ~/.pi/agent/providers.json#roles.`;
    });
  };
}

function emit(bus: PiEventBus, ref: string, seed: Record<string, unknown> = {}): Probe {
  const probe: Probe = { ...seed, ref };
  bus.emit("model:resolve", probe);
  return probe;
}

beforeAll(async () => {
  tmp = useTmpHome();
  vi.spyOn(console, "error").mockImplementation(() => {});
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  registry = mutableRegistry(fixture.registry);
  // First activation captures the shared mutable registry for the module.
  await activateOnRealBus(registry);
  lookupRoleSpy = (await import("../role-manager.js")).lookupRole as unknown as ReturnType<typeof vi.fn>;
});
afterAll(async () => {
  await setProviderMode("fallback");
  tmp.restore();
});
beforeEach(() => {
  registry.models = fixture.registry.map((m) => ({ ...m, name: m.id }));
  registry.auth = async (m) => ({ ok: true, apiKey: `key-${m.provider}`, headers: {} });
  lookupRoleSpy.mockClear();
  warn.mockClear();
});

function providerPathCases(mode: ProviderMode): void {
  describe("A1: provider literal + ref level precedence", () => {
    it("expands the bare alias and lets the ref level win", async () => {
      registry.models = [
        { provider: "proxy", id: "cc/claude-sonnet-5-5", name: "s" },
        { provider: "anthropic", id: "claude-haiku-5-5", name: "h" },
      ];
      const seen: Expand[] = [];
      const bus = await activateOnRealBus(
        registry,
        mapProvider(() => ({ fast: "proxy/cc/claude-sonnet-5-5:high", coding: "anthropic/claude-haiku-5-5" }), seen),
      );
      const rows: Array<[string, string, string | undefined]> = [
        ["@fast", "cc/claude-sonnet-5-5", "high"],
        ["@fast:low", "cc/claude-sonnet-5-5", "low"],
        ["@coding", "claude-haiku-5-5", undefined],
        ["@coding:medium", "claude-haiku-5-5", "medium"],
      ];
      for (const [ref, id, level] of rows) {
        const p = emit(bus, ref);
        expect((p.model as { id: string }).id).toBe(id);
        if (level === undefined) expect(Object.hasOwn(p, "thinkingLevel")).toBe(false);
        else expect(p.thinkingLevel).toBe(level);
      }
      expect(seen.map((s) => s.ref)).toEqual(["@fast", "@fast", "@coding", "@coding"]);
    });
  });

  describe("A6: provider literal missing from the registry", () => {
    it("reports the develop error text with the 20-model cap", async () => {
      registry.models = Array.from({ length: 25 }, (_, i) => ({ provider: "p", id: `m${i}`, name: `m${i}` }));
      const bus = await activateOnRealBus(registry, mapProvider(() => ({ fast: "local/missing-model" })));
      const p = emit(bus, "@fast");
      expect(p.error).toBe('No model matched "@fast" (resolved to "local/missing-model").');
      expect((p.available as { models: string[] }).models.length).toBe(20);
      // Develop behaviour: the in-core path on the same providers.json.
      writeProvidersJson(tmp.home, JSON.stringify({ roles: { fast: "local/missing-model" } }));
      const fallback = await activateOnRealBus(registry);
      await setProviderMode("fallback");
      const develop = probeView(emit(fallback, "@fast"));
      await setProviderMode(mode);
      expect(probeView(p)).toEqual(develop);
    });
  });

  describe("A8: probe.model is set in the emit tick", () => {
    it("resolves synchronously while auth never settles", async () => {
      registry.auth = () => new Promise(() => {});
      const bus = await activateOnRealBus(registry, mapProvider(() => ({ fast: "anthropic/claude-haiku-4-5" })));
      const p = emit(bus, "@fast");
      expect(p.model).toBeDefined();
      expect(p.resolved).toBe("anthropic/claude-haiku-4-5");
      expect(p.auth).toBeUndefined();
      await settle();
      expect(p.auth).toBeUndefined();
    });
  });

  describe("A10: model:alias-providers presence decides the fallback", () => {
    it("(y,y) provider present and answering: provider literal, no fallback", async () => {
      writeProvidersJson(tmp.home, fixture.configs.standard ?? null);
      const bus = await activateOnRealBus(registry, (b) => attachFixtureBusProvider(b, () => "standard"));
      lookupRoleSpy.mockClear();
      const p = emit(bus, "@fast");
      expect(p.resolved).toBe(fixtureExpansion("standard", "@fast")?.literal?.replace(/:low$/, ""));
      expect(lookupRoleSpy).not.toHaveBeenCalled();
    });

    it("(y,n) provider present but silent: generic error, no fallback, one log line", async () => {
      const bus = await activateOnRealBus(registry, (b) => {
        b.on("model:alias-providers", (d) => void (d as { prefixes: string[] }).prefixes.push("@"));
      });
      lookupRoleSpy.mockClear();
      warn.mockClear();
      const p = emit(bus, "@x");
      expect(p.error).toBe('No alias provider answered "@x".');
      expect(p.model).toBeUndefined();
      expect(lookupRoleSpy).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain('"@x"');
    });

    if (mode === "fallback") {
      it("(n,–) no provider: in-core fallback, develop golden", async () => {
        writeProvidersJson(tmp.home, fixture.configs.standard ?? null);
        const bus = await activateOnRealBus(registry);
        lookupRoleSpy.mockClear();
        const p = emit(bus, "@fast");
        const sync = probeView(p);
        await settle();
        expect(lookupRoleSpy.mock.calls.length).toBeGreaterThanOrEqual(1);
        assertGolden("model-resolve/standard|@fast", { sync, settled: probeView(p) });
      });
    } else {
      it("(n,–) no provider, provider-only: generic error, no fallback", async () => {
        writeProvidersJson(tmp.home, fixture.configs.standard ?? null);
        const bus = await activateOnRealBus(registry);
        lookupRoleSpy.mockClear();
        const p = emit(bus, "@fast");
        expect(p.error).toBe('No alias provider answered "@fast".');
        expect(p.model).toBeUndefined();
        expect(lookupRoleSpy).not.toHaveBeenCalled();
      });
    }
  });

  describe("B19: no cross-call cache", () => {
    it("re-expands on every resolve and sees a rewritten providers.json", async () => {
      writeProvidersJson(tmp.home, JSON.stringify({ roles: { fast: "anthropic/claude-haiku-4-5" } }));
      const fp = join(tmp.home, ".pi", "agent", "providers.json");
      const seen: Expand[] = [];
      const bus = await activateOnRealBus(
        registry,
        mapProvider(() => (JSON.parse(readFileSync(fp, "utf8")) as { roles: Record<string, string> }).roles, seen),
      );
      expect(emit(bus, "@fast").resolved).toBe("anthropic/claude-haiku-4-5");
      writeProvidersJson(tmp.home, JSON.stringify({ roles: { fast: "openai/gpt-5-mini" } }));
      expect(emit(bus, "@fast").resolved).toBe("openai/gpt-5-mini");
      expect(seen).toHaveLength(2);
    });
  });

  describe("B20: provider diagnostics merge into probe.available", () => {
    it("keeps pre-existing fields and carries the provider error verbatim", async () => {
      const roles = { fast: "anthropic/claude-haiku-4-5:low", research: "openai/gpt-5" };
      const bus = await activateOnRealBus(registry, (b) => {
        b.on("model:alias-providers", (d) => void (d as { prefixes: string[] }).prefixes.push("@"));
        b.on("model:expand-alias", (d) => {
          const ans = fixtureExpansion("standard", (d as Expand).ref);
          Object.assign(d as Expand, { error: ans?.error, reason: ans?.reason, available: { roles } });
        });
      });
      const p = emit(bus, "@unknownrole", { available: { models: ["m1"] } });
      const golden = readRecordedGolden<{ sync: { error: string } }>("model-resolve/standard|@unknownrole");
      expect(p.error).toBe(golden.sync.error);
      expect(p.available).toEqual({ models: ["m1"], roles });
    });
  });
}

for (const mode of PROVIDER_MODES) {
  describe(`provider mode: ${mode}`, () => {
    beforeAll(() => setProviderMode(mode));
    providerPathCases(mode);
  });
}
