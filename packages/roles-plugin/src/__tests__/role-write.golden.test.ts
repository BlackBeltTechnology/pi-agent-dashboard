// @vitest-environment node
/**
 * Task 1.9: role write-path goldens, recorded in P1 through the WS verb →
 * bridge handler and driven since P6 (task 6.3) through the roles plugin REST
 * routes (`restDriver`) behind the swappable driver adapter: the write
 * outcome (incl. the refusals for an invalid name, an unknown preset and a
 * built-in removal), the `roles_list` frame, and providers.json after the
 * write (exact bytes, parsed, file mode). See change: extract-roles-from-core.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import {
  loadAliasFixture,
  useTmpHome,
  writeProvidersJson,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { type RoleWrite, restDriver } from "./fixtures/role-write-driver.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

const fixture = loadAliasFixture();
const driver = restDriver();
const CONFIGS = ["standard", "fast-only", "empty-roles", "absent", "malformed"];
const WRITES: Array<[string, RoleWrite]> = [
  ["set-active", { verb: "role_set", role: "fast", modelId: "openai/gpt-5" }],
  ["set-implicit-add", { verb: "role_set", role: "newrole", modelId: "anthropic/claude-haiku-4-5:low" }],
  ["set-preset", { verb: "role_set", role: "fast", modelId: "openai/gpt-5:high", preset: "cheap" }],
  ["set-unknown-preset", { verb: "role_set", role: "fast", modelId: "openai/gpt-5", preset: "nope" }],
  ["set-invalid-name", { verb: "role_set", role: "bad name", modelId: "openai/gpt-5" }],
  ["remove-custom", { verb: "role_remove", role: "reviewer" }],
  ["remove-builtin", { verb: "role_remove", role: "fast" }],
  ["remove-invalid-name", { verb: "role_remove", role: "bad name" }],
  ["preset-load", { verb: "role_preset_load", presetName: "cheap" }],
  ["preset-load-unknown", { verb: "role_preset_load", presetName: "nope" }],
  ["preset-save", { verb: "role_preset_save", presetName: "p2" }],
  ["preset-save-from", { verb: "role_preset_save", presetName: "p3", fromPreset: "cheap" }],
  ["preset-save-from-unknown", { verb: "role_preset_save", presetName: "p4", fromPreset: "nope" }],
  ["preset-delete", { verb: "role_preset_delete", presetName: "cheap" }],
  ["preset-delete-unknown", { verb: "role_preset_delete", presetName: "nope" }],
  ["request-roles", { verb: "request_roles" }],
];

let tmp: ReturnType<typeof useTmpHome>;
beforeAll(() => {
  tmp = useTmpHome();
});
afterAll(() => tmp.restore());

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

describe("role write-path goldens", () => {
  for (const config of CONFIGS) {
    for (const [name, write] of WRITES) {
      it(`role-write/${config}|${name}`, async () => {
        writeProvidersJson(tmp.home, fixture.configs[config] ?? null);
        const result = await driver.write(write);
        assertGolden(`role-write/${config}|${name}`, { ...result, file: fileState() });
      });
    }
  }
});
