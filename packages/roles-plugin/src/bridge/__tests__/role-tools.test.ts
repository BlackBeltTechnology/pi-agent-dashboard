/**
 * `list_roles` / `update_roles` as registered by the roles plugin bridge entry
 * (moved from core `packages/extension/src/__tests__/role-model-tools.test.ts`;
 * change: extract-roles-from-core, P7). Driven through the real `activate(pi)`
 * so the cases prove the PLUGIN-registered tools. See change:
 * add-agent-role-model-tools.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Type } from "typebox";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useTmpHome, writeProvidersJson } from "../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { pluginRoleTools } from "../../__tests__/fixtures/plugin-tools.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

let tmp: ReturnType<typeof useTmpHome>;
beforeAll(() => {
  tmp = useTmpHome();
});
afterAll(() => tmp.restore());
beforeEach(() => writeProvidersJson(tmp.home, null));

const CONFIG = () => join(tmp.home, ".pi", "agent", "providers.json");
const readFile = () => JSON.parse(readFileSync(CONFIG(), "utf-8"));

describe("registration", () => {
  it("the bridge entry registers exactly list_roles + update_roles (never list_models)", () => {
    expect([...pluginRoleTools().keys()].sort()).toEqual(["list_roles", "update_roles"]);
  });

  it("parameter schemas equal core's former typebox schemas", () => {
    const tools = pluginRoleTools();
    expect(tools.get("list_roles")?.parameters).toEqual(JSON.parse(JSON.stringify(Type.Object({}))));
    const core = Type.Object({
      action: Type.Union(
        [
          Type.Literal("set_role"),
          Type.Literal("remove_role"),
          Type.Literal("create_preset"),
          Type.Literal("load_preset"),
          Type.Literal("delete_preset"),
        ],
        { description: "Which mutation to perform." },
      ),
      role: Type.Optional(Type.String({ description: "Role name (set_role, remove_role)." })),
      ref: Type.Optional(
        Type.String({ description: "Model ref \"provider/id\" (set_role). Use list_models to find valid refs." }),
      ),
      preset: Type.Optional(
        Type.String({ description: "Target preset name for set_role (writes into that preset without loading it)." }),
      ),
      name: Type.Optional(Type.String({ description: "Preset name (create_preset, load_preset, delete_preset)." })),
    });
    expect(tools.get("update_roles")?.parameters).toEqual(JSON.parse(JSON.stringify(core)));
  });

  it("a host without registerTool (bare bus) registers nothing and does not throw", async () => {
    const { default: activate } = await import("../index.js");
    expect(() => activate({ events: { on: () => () => {}, emit: () => {} } })).not.toThrow();
  });
});

describe("list_roles", () => {
  it("returns bound roles only, presets, and activePreset — no models key", async () => {
    writeFileSync(CONFIG(), JSON.stringify({
      roles: { planning: "anthropic/claude-x", coding: "openai/gpt-5", vision: "" },
      rolePresets: [{ name: "cheap", roles: {} }, { name: "premium", roles: {} }],
      activePreset: "cheap",
    }));
    const res = await pluginRoleTools(null).get("list_roles")!.execute("id", {}, null, null, {});
    expect(res.details.roles).toEqual({ planning: "anthropic/claude-x", coding: "openai/gpt-5" });
    expect(res.details.roles.vision).toBeUndefined();
    expect(res.details.presets).toEqual(["cheap", "premium"]);
    expect(res.details.activePreset).toBe("cheap");
    expect("models" in res.details).toBe(false);
  });

  it("tolerates a malformed role slice", async () => {
    writeFileSync(CONFIG(), "{ not json");
    const res = await pluginRoleTools(null).get("list_roles")!.execute("id", {}, null, null, {});
    expect(res.details).toMatchObject({ roles: {}, unavailable: {}, presets: [], activePreset: null });
  });

  const reg = (...refs: string[]) => ({
    getAvailable: () => refs.map((r) => ({ provider: r.slice(0, r.indexOf("/")), id: r.slice(r.indexOf("/") + 1) })),
  });

  it("excludes a removed role even when still assigned", async () => {
    writeFileSync(CONFIG(), JSON.stringify({
      roles: { vision: "anthropic/claude-x", fast: "anthropic/claude-x" },
      removedRoles: ["vision"],
    }));
    const res = await pluginRoleTools(reg("anthropic/claude-x")).get("list_roles")!.execute("id", {}, null, null, {});
    expect(res.details.roles).toEqual({ fast: "anthropic/claude-x" });
    expect(res.details.unavailable).toEqual({});
  });

  it("moves roles whose model is not available into `unavailable` (level suffix stripped)", async () => {
    writeFileSync(CONFIG(), JSON.stringify({
      roles: { fast: "anthropic/claude-x:low", review: "local/missing-model", free: "ocg-free/ocg/m" },
    }));
    const tools = pluginRoleTools(reg("anthropic/claude-x", "ocg-free/ocg/m"));
    const res = await tools.get("list_roles")!.execute("id", {}, null, null, {});
    expect(res.details.roles).toEqual({ fast: "anthropic/claude-x:low", free: "ocg-free/ocg/m" });
    expect(res.details.unavailable).toEqual({ review: { ref: "local/missing-model", reason: "model-not-available" } });
    expect(res.details.registryReady).toBe(true);
  });

  it("unhydrated registry: no availability filter, registryReady:false + reason", async () => {
    writeFileSync(CONFIG(), JSON.stringify({ roles: { fast: "anthropic/claude-x" } }));
    const res = await pluginRoleTools().get("list_roles")!.execute("id", {}, null, null, {});
    expect(res.details.roles).toEqual({ fast: "anthropic/claude-x" });
    expect(res.details.registryReady).toBe(false);
    expect(typeof res.details.reason).toBe("string");
  });
});

describe("update_roles", () => {
  const confirmCtx = (confirmed: boolean) => ({ ui: { confirm: async () => confirmed } });
  const updateRoles = () => pluginRoleTools(null).get("update_roles")!;

  it("declining confirmation returns success:false and does NOT write", async () => {
    const res = await updateRoles().execute(
      "id", { action: "set_role", role: "review", ref: "anthropic/claude-x" }, null, null, confirmCtx(false),
    );
    expect(res.details.success).toBe(false);
    expect(existsSync(CONFIG())).toBe(false);
  });

  it("set_role creates a new role on first assignment (confirmed)", async () => {
    const res = await updateRoles().execute(
      "id", { action: "set_role", role: "review", ref: "anthropic/claude-x" }, null, null, confirmCtx(true),
    );
    expect(res.details.success).toBe(true);
    expect(readFile().roles.review).toBe("anthropic/claude-x");
    expect(readFile().roleNames).toContain("review");
  });

  it("set_role on the active map mirrors it into the active preset", async () => {
    writeFileSync(CONFIG(), JSON.stringify({
      roles: { fast: "a/b" },
      rolePresets: [{ name: "cheap", roles: { fast: "a/b" } }, { name: "other", roles: { fast: "x/y" } }],
      activePreset: "cheap",
    }));
    await updateRoles().execute("id", { action: "set_role", role: "fast", ref: "c/d" }, null, null, confirmCtx(true));
    const after = readFile();
    expect(after.roles.fast).toBe("c/d");
    expect(after.rolePresets[0].roles).toEqual(after.roles);
    expect(after.rolePresets[1].roles.fast).toBe("x/y");
  });

  it("set_role targets a named preset without loading it", async () => {
    writeFileSync(CONFIG(), JSON.stringify({
      roles: { coding: "old/model" },
      rolePresets: [{ name: "premium", roles: {} }],
      activePreset: null,
    }));
    await updateRoles().execute(
      "id", { action: "set_role", role: "coding", ref: "openai/gpt-5", preset: "premium" }, null, null, confirmCtx(true),
    );
    const after = readFile();
    expect(after.rolePresets[0].roles.coding).toBe("openai/gpt-5");
    expect(after.roles.coding).toBe("old/model"); // active map unchanged
  });

  it("remove_role purges from active map and every preset, preserving unrelated keys", async () => {
    writeFileSync(CONFIG(), JSON.stringify({
      providers: { p: { baseUrl: "u", apiKey: "k" } },
      autonomousMode: false,
      roles: { vision: "x/y" },
      rolePresets: [
        { name: "cheap", roles: { vision: "a/b" } },
        { name: "premium", roles: { vision: "c/d" } },
      ],
      activePreset: null,
    }));
    await updateRoles().execute("id", { action: "remove_role", role: "vision" }, null, null, confirmCtx(true));
    const after = readFile();
    expect(after.roles.vision).toBeUndefined();
    expect(after.rolePresets[0].roles.vision).toBeUndefined();
    expect(after.rolePresets[1].roles.vision).toBeUndefined();
    expect(after.providers).toEqual({ p: { baseUrl: "u", apiKey: "k" } });
    expect(after.autonomousMode).toBe(false);
  });

  it("create_preset / load_preset / delete_preset round-trip (confirmed)", async () => {
    writeFileSync(CONFIG(), JSON.stringify({ roles: { fast: "a/b" }, rolePresets: [], activePreset: null }));
    const tool = updateRoles();

    await tool.execute("id", { action: "create_preset", name: "snap" }, null, null, confirmCtx(true));
    expect(readFile().rolePresets).toEqual([{ name: "snap", roles: { fast: "a/b" } }]);

    await tool.execute("id", { action: "set_role", role: "fast", ref: "c/d" }, null, null, confirmCtx(true));
    await tool.execute("id", { action: "load_preset", name: "snap" }, null, null, confirmCtx(true));
    expect(readFile().roles.fast).toBe("a/b");
    expect(readFile().activePreset).toBe("snap");

    const del = await tool.execute("id", { action: "delete_preset", name: "snap" }, null, null, confirmCtx(true));
    expect(del.details.success).toBe(true);
    expect(readFile().rolePresets).toEqual([]);
    expect(readFile().activePreset).toBeNull();
  });
});
