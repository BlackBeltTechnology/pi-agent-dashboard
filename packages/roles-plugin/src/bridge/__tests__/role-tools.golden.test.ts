/**
 * Task 1.8 (tools half): `list_roles` / `update_roles` `execute` goldens —
 * tool JSON, the `ask_user` confirmation text, and `providers.json` after each
 * call (exact bytes, parsed, file mode). Every action runs against several
 * parity-corpus configs, incl. preset targets, implicit add, built-in /
 * custom removal (purges every preset), unknown preset, declined confirmation,
 * and the malformed / absent file. Seam: tool `execute`.
 *
 * P7 (7.1/7.5, A26 a): the driver is the PLUGIN-registered tools — the real
 * roles plugin bridge entry `activate(pi)` + a `session_start` carrying the
 * registry (moved from core `role-model-tools.golden.test.ts`). Only the
 * divergence-4 case ids differ from develop.
 * See change: extract-roles-from-core.
 */
import { chmodSync, existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import {
  loadAliasFixture,
  useTmpHome,
  writeProvidersJson,
} from "../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { pluginRoleTools } from "../../__tests__/fixtures/plugin-tools.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

const fixture = loadAliasFixture();
const CONFIGS = ["standard", "fast-only", "empty-roles", "absent", "malformed"];
const ACTIONS: Array<[string, Record<string, unknown>]> = [
  ["set-active", { action: "set_role", role: "fast", ref: "openai/gpt-5" }],
  ["set-implicit-add", { action: "set_role", role: "newrole", ref: "anthropic/claude-haiku-4-5:low" }],
  ["set-preset", { action: "set_role", role: "fast", ref: "openai/gpt-5:high", preset: "cheap" }],
  ["set-preset-add", { action: "set_role", role: "brandnew", ref: "openai/gpt-5", preset: "cheap" }],
  ["set-unknown-preset", { action: "set_role", role: "fast", ref: "openai/gpt-5", preset: "nope" }],
  ["set-missing-ref", { action: "set_role", role: "fast" }],
  ["set-invalid-name", { action: "set_role", role: "bad name", ref: "openai/gpt-5" }],
  ["remove-builtin", { action: "remove_role", role: "fast" }],
  ["remove-custom", { action: "remove_role", role: "reviewer" }],
  ["remove-preset-only", { action: "remove_role", role: "presetonly" }],
  ["create-preset", { action: "create_preset", name: "p2" }],
  ["create-preset-overwrite", { action: "create_preset", name: "cheap" }],
  ["load-preset", { action: "load_preset", name: "cheap" }],
  ["load-unknown-preset", { action: "load_preset", name: "nope" }],
  ["delete-preset", { action: "delete_preset", name: "cheap" }],
  ["delete-unknown-preset", { action: "delete_preset", name: "nope" }],
  ["unknown-action", { action: "rename_role", role: "fast" }],
];

let tmp: ReturnType<typeof useTmpHome>;
beforeAll(() => {
  tmp = useTmpHome();
});
afterAll(() => tmp.restore());

/**
 * Write a corpus config as the recorded fixture file: mode 0644, what
 * develop's `process.umask(0o022)` produced (umask cannot be set in the
 * plugin's thread pool, so the mode is pinned directly).
 */
function writeConfig(raw: string | null) {
  writeProvidersJson(tmp.home, raw);
  if (raw !== null) chmodSync(join(tmp.home, ".pi", "agent", "providers.json"), 0o644);
}

function tools() {
  return pluginRoleTools({ getAvailable: () => fixture.registry, getAll: () => fixture.registry });
}

/** providers.json after the call: exact bytes, parsed JSON (null when unparsable), mode. */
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

describe("list_roles / update_roles goldens", () => {
  for (const config of CONFIGS) {
    it(`role-tools/${config}|list_roles`, async () => {
      writeConfig(fixture.configs[config] ?? null);
      const result = await tools().get("list_roles")?.execute("id", {}, null, null, {});
      assertGolden(`role-tools/${config}|list_roles`, { result, file: fileState() });
    });
    it(`role-tools/${config}|list_roles-unhydrated`, async () => {
      writeConfig(fixture.configs[config] ?? null);
      // No session_start yet → no registry (core's undefined `cachedModelRegistry`).
      const map = pluginRoleTools();
      assertGolden(`role-tools/${config}|list_roles-unhydrated`, { result: await map.get("list_roles")?.execute("id", {}, null, null, {}) });
    });
    for (const [name, params] of ACTIONS) {
      it(`role-tools/${config}|${name}`, async () => {
        writeConfig(fixture.configs[config] ?? null);
        const confirms: unknown[] = [];
        const ctx = { ui: { confirm: async (title: string, body: string) => (confirms.push({ title, body }), true) } };
        const result = await tools().get("update_roles")?.execute("id", params, null, null, ctx);
        assertGolden(`role-tools/${config}|${name}`, { result, confirms, file: fileState() });
      });
    }
    it(`role-tools/${config}|declined`, async () => {
      writeConfig(fixture.configs[config] ?? null);
      const ctx = { ui: { confirm: async () => false } };
      const result = await tools().get("update_roles")?.execute("id", ACTIONS[0][1], null, null, ctx);
      assertGolden(`role-tools/${config}|declined`, { result, file: fileState() });
    });
  }
});
