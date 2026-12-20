/**
 * A27 (divergence 4): the agent `update_roles` writer through the hardened
 * bridge store (`../../shared/role-config-store.ts`, moved into the roles
 * plugin with the tool in P7) — a truncated `providers.json`
 * is refused (`success: false`, bytes unchanged) instead of being rebuilt from
 * `{}`; a valid 0644 file is written 0600 with `providers` bit-identical.
 * Run with an ephemeral HOME. See change: extract-roles-from-core (task 6.7).
 */
import { chmodSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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

const CONFIG = () => join(tmp.home, ".pi", "agent", "providers.json");

beforeEach(() => {
  writeProvidersJson(tmp.home, null);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

async function setRole(): Promise<{ details: { success: boolean } }> {
  return (await pluginRoleTools().get("update_roles")?.execute("id", { action: "set_role", role: "fast", ref: "a/b" }, null, null, {
    ui: { confirm: async () => true },
  })) as { details: { success: boolean } };
}

describe("A27: update_roles over the hardened bridge store", () => {
  it("a truncated providers.json is refused: success false, bytes unchanged", async () => {
    const corrupt = '{"providers":{"x":{"apiKey":"k"}}';
    writeFileSync(CONFIG(), corrupt);
    const result = await setRole();
    expect(result.details.success).toBe(false);
    expect(readFileSync(CONFIG(), "utf8")).toBe(corrupt);
  });

  it("a valid 0644 file: the write lands, mode becomes 0600, `providers` is bit-identical", async () => {
    const providers = { x: { apiKey: "k", headers: { a: "b" } } };
    writeFileSync(CONFIG(), JSON.stringify({ providers, roles: { coding: "c/d" } }, null, 2));
    chmodSync(CONFIG(), 0o644);
    const result = await setRole();
    expect(result.details.success).toBe(true);
    const after = JSON.parse(readFileSync(CONFIG(), "utf8"));
    expect(after.roles).toEqual({ coding: "c/d", fast: "a/b" });
    expect(JSON.stringify(after.providers)).toBe(JSON.stringify(providers));
    expect(statSync(CONFIG()).mode & 0o777).toBe(0o600);
  });
});
