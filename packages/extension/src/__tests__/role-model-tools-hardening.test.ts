/**
 * A27 (divergence 4): the agent `update_roles` writer through the hardened
 * bridge store (`shared/role-config-store.ts`) — a truncated `providers.json`
 * is refused (`success: false`, bytes unchanged) instead of being rebuilt from
 * `{}`; a valid 0644 file is written 0600 with `providers` bit-identical.
 * Run with an ephemeral HOME. See change: extract-roles-from-core (task 6.7).
 */
import { chmodSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerRoleModelTools } from "../role-model-tools.js";

const CONFIG = () => join(homedir(), ".pi", "agent", "providers.json");

beforeEach(() => {
  mkdirSync(join(homedir(), ".pi", "agent"), { recursive: true });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  rmSync(CONFIG(), { force: true });
  vi.restoreAllMocks();
});

async function setRole(): Promise<{ details: { success: boolean } }> {
  const tools = new Map<string, { execute: (...a: unknown[]) => Promise<unknown> }>();
  registerRoleModelTools({ registerTool: (t: never) => tools.set((t as { name: string }).name, t), events: { on: () => {} } } as never, {
    getRegistry: () => undefined,
  } as never);
  return (await tools.get("update_roles")?.execute("id", { action: "set_role", role: "fast", ref: "a/b" }, null, null, {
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
