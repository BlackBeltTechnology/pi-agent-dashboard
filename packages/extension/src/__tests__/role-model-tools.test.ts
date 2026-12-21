/**
 * Tests for the agent-facing `list_models` tool registered by
 * role-model-tools.ts. `list_roles` / `update_roles` moved to the roles plugin
 * bridge entry (`packages/roles-plugin/src/bridge/__tests__/role-tools.test.ts`).
 *
 * See change: add-agent-role-model-tools, extract-roles-from-core (P7).
 */

import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { activate as activateProviderRegister } from "../provider-register.js";
import { buildModelRows, registerRoleModelTools } from "../role-model-tools.js";

const CONFIG = () => join(homedir(), ".pi", "agent", "providers.json");

function resetConfig() {
  mkdirSync(join(homedir(), ".pi", "agent"), { recursive: true });
  if (existsSync(CONFIG())) rmSync(CONFIG());
}

// Minimal pi stub capturing registered tools.
function mkPi() {
  const tools = new Map<string, any>();
  const pi: any = {
    registerTool: (t: any) => tools.set(t.name, t),
    events: { on: () => {}, emit: async () => {} },
  };
  return { pi, tools };
}

// Fake pi ModelRegistry.
function makeRegistry(available: any[], all?: any[]) {
  return {
    getAvailable: () => available,
    getAll: () => all ?? available,
  };
}

beforeEach(resetConfig);
afterEach(resetConfig);

describe("list_models", () => {
  it("returns assignable refs with capability metadata", async () => {
    const { pi, tools } = mkPi();
    const registry = makeRegistry([
      { provider: "anthropic", id: "claude-x", reasoning: true, input: ["text", "image"], contextWindow: 200000, cost: { input: 3, output: 15 } },
    ]);
    registerRoleModelTools(pi, { getRegistry: () => registry });
    const res = await tools.get("list_models").execute("id", {}, null, null, {});
    const { models } = res.details;
    expect(models).toHaveLength(1);
    expect(models[0].ref).toBe("anthropic/claude-x");
    expect(models[0].provider).toBe("anthropic");
    expect(models[0].id).toBe("claude-x");
    expect(models[0].reasoning).toBe(true);
    expect(models[0].input).toEqual(["text", "image"]);
    expect(models[0].contextWindow).toBe(200000);
    expect(models[0].cost).toEqual({ input: 3, output: 15 });
  });

  it("works when roles are missing/malformed (roles-independent)", async () => {
    writeFileSync(CONFIG(), "{ not json");
    const { pi, tools } = mkPi();
    const registry = makeRegistry([{ provider: "openai", id: "gpt-5" }]);
    registerRoleModelTools(pi, { getRegistry: () => registry });
    const res = await tools.get("list_models").execute("id", {}, null, null, {});
    expect(res.details.models[0].ref).toBe("openai/gpt-5");
  });

  it("flags custom-registered providers with custom:true (matching ModelSelector source)", async () => {
    // Register a custom provider so getCustomProviderNames() knows it. The
    // provider-register activate() reads providers.json#providers.
    writeFileSync(CONFIG(), JSON.stringify({
      providers: { mycustom: { baseUrl: "http://x", apiKey: "$MYKEY" } },
    }));
    process.env.MYKEY = "";
    const fakePi: any = {
      events: { on: () => {} },
      on: () => {},
      registerProvider: () => {},
      unregisterProvider: () => {},
    };
    activateProviderRegister(fakePi);

    const { pi, tools } = mkPi();
    const registry = makeRegistry([{ provider: "mycustom", id: "foo-v2" }]);
    registerRoleModelTools(pi, { getRegistry: () => registry });
    const res = await tools.get("list_models").execute("id", {}, null, null, {});
    const row = res.details.models.find((m: any) => m.ref === "mycustom/foo-v2");
    expect(row).toBeDefined();
    expect(row.custom).toBe(true);
  });

  it("annotated mode surfaces uncredentialed models with excludedReason", async () => {
    const { pi, tools } = mkPi();
    const reachable = { provider: "anthropic", id: "claude-x" };
    const excluded = { provider: "mycustom", id: "foo-v2" };
    const registry = makeRegistry([reachable], [reachable, excluded]);
    registerRoleModelTools(pi, { getRegistry: () => registry });

    const def = await tools.get("list_models").execute("id", {}, null, null, {});
    expect(def.details.models.some((m: any) => m.ref === "mycustom/foo-v2")).toBe(false);

    const ann = await tools.get("list_models").execute("id", { annotated: true }, null, null, {});
    const row = ann.details.models.find((m: any) => m.ref === "mycustom/foo-v2");
    expect(row.excludedReason).toBe("no-credential");
    const inc = ann.details.models.find((m: any) => m.ref === "anthropic/claude-x");
    expect(inc.excludedReason).toBeNull();
  });

  it("buildModelRows returns [] when no registry is available", () => {
    expect(buildModelRows(null, false)).toEqual([]);
  });
});

describe("core registers no role tools", () => {
  it("registerRoleModelTools registers list_models only (no list_roles / update_roles)", () => {
    const { pi, tools } = mkPi();
    registerRoleModelTools(pi, { getRegistry: () => null });
    expect([...tools.keys()]).toEqual(["list_models"]);
  });
});
