/**
 * A26 (task 7.5, seam: S-tools): a session gets `list_roles` / `update_roles`
 * ONLY from the roles plugin bridge entry. Fixed `providers.json` (roles,
 * rolePresets, activePreset, removedRoles, provider creds) + a hydrated
 * registry, delivered by one `session_start`:
 *   (a) core lifecycle + roles plugin bridge loaded → `list_roles` and a
 *       confirmed `update_roles set_role` deep-equal their 1.8 goldens (result
 *       JSON + resulting file bytes/mode), and core registered neither tool;
 *   (b) plugin disabled (core lifecycle only) → registered tool names include
 *       `list_models` and exclude `list_roles` / `update_roles`.
 * Integration test (allowlisted `integration-keep` edge). See change:
 * extract-roles-from-core (P7).
 */
import { chmodSync, existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  loadAliasFixture,
  useTmpHome,
  writeProvidersJson,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import activateRolesBridge from "../../../roles-plugin/src/bridge/index.js";
import { makeStubInstance } from "./helpers/bridge-instance-stub.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);
// Session provisioning touches the real PATH / fs; irrelevant to tool registration.
vi.mock("../openspec-cli-shim.js", () => ({ provisionOpenspecCli: () => {} }));

const fixture = loadAliasFixture();
let tmp: ReturnType<typeof useTmpHome>;
beforeAll(() => {
  tmp = useTmpHome();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(() => tmp.restore());

type Tool = { name: string; execute: (...a: unknown[]) => Promise<unknown> };

/**
 * Core `session_start` (the real `registerSessionStart`) on a stub instance,
 * optionally with the roles plugin bridge on the same pi. Fires every
 * `session_start` handler once with the hydrated registry; a core handler
 * failing on an unstubbed field AFTER tool registration is tolerated (as E9).
 * Returns the tools registered by core alone and by the whole session.
 */
async function startSession(withRolesPlugin: boolean) {
  const { registerSessionStart } = await import("../bridge-handlers/lifecycle.js");
  const all = new Map<string, Tool>();
  let owner = "core";
  const byOwner = new Map<string, string[]>();
  const { inst, pi } = makeStubInstance({
    pathGate: { onSessionStart: vi.fn() } as never,
    mcpRegistrar: { onSessionStart: vi.fn() } as never,
    usageDrain: { baseline: vi.fn(() => undefined) } as never,
    abortLatch: { clear: vi.fn() } as never,
    wrapAppendMessageForCtx: vi.fn(),
    wrapCustomPersistenceForCtx: vi.fn(),
  });
  (pi as unknown as { registerTool: (t: Tool) => void }).registerTool = (t: Tool) => {
    all.set(t.name, t);
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), t.name]);
  };
  registerSessionStart(inst);
  if (withRolesPlugin) {
    owner = "roles";
    activateRolesBridge(pi as never);
  }
  const registry = { getAvailable: () => fixture.registry, getAll: () => fixture.registry };
  const ctx = { sessionManager: { getSessionId: () => "S1", getCwd: () => tmp.home }, hasUI: false, modelRegistry: registry };
  for (const fn of pi.handlers.get("session_start") ?? []) {
    owner = fn === pi.handlers.get("session_start")?.[0] ? "core" : "roles";
    await Promise.resolve(fn({ type: "session_start", reason: "startup" }, ctx)).catch(() => {});
  }
  return { all, core: byOwner.get("core") ?? [], plugin: byOwner.get("roles") ?? [] };
}

/** The corpus config as the 1.8 recording wrote it (mode 0644). */
function writeConfig(raw: string | null) {
  writeProvidersJson(tmp.home, raw);
  if (raw !== null) chmodSync(join(tmp.home, ".pi", "agent", "providers.json"), 0o644);
}

function fileState() {
  const file = join(tmp.home, ".pi", "agent", "providers.json");
  if (!existsSync(file)) return null;
  const raw = readFileSync(file, "utf8");
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {}
  return { raw, parsed, mode: (statSync(file).mode & 0o777).toString(8) };
}

describe("A26: role tools only from the roles plugin bridge", () => {
  it("(a) plugin loaded: list_roles + confirmed set_role equal the 1.8 goldens; core registered neither", async () => {
    const { all, core } = await startSession(true);
    expect(core).toContain("list_models");
    expect(core).not.toContain("list_roles");
    expect(core).not.toContain("update_roles");

    writeConfig(fixture.configs.standard ?? null);
    const listed = await all.get("list_roles")!.execute("id", {}, null, null, {});
    assertGolden("role-tools/standard|list_roles", { result: listed, file: fileState() });

    writeConfig(fixture.configs.standard ?? null);
    const confirms: unknown[] = [];
    const ctx = { ui: { confirm: async (title: string, body: string) => (confirms.push({ title, body }), true) } };
    const result = await all.get("update_roles")!.execute("id", { action: "set_role", role: "fast", ref: "openai/gpt-5" }, null, null, ctx);
    assertGolden("role-tools/standard|set-active", { result, confirms, file: fileState() });
  });

  it("(b) plugin disabled: session start registers list_models, no list_roles / update_roles", async () => {
    const { all } = await startSession(false);
    const names = [...all.keys()];
    expect(names).toContain("list_models");
    expect(names).not.toContain("list_roles");
    expect(names).not.toContain("update_roles");
  });
});
