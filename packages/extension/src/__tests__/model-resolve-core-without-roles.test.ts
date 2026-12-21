/**
 * A11 (task 8.7, ci, seam: S-resolve): core without the roles plugin. Run by
 * `scripts/run-core-without-roles.mjs` (CI step "Core without roles") with
 * `packages/roles-plugin` moved out of the tree and its workspace link removed,
 * so nothing can load it; under that env the test first proves the package is
 * absent. In a normal run the same assertions hold (core never loads it).
 *
 * On pi's REAL bus with NO alias provider: `@fast` gets the generic error and no
 * model; a literal ref deep-equals its provider-present golden. The literal is
 * the corpus row `standard|anthropic/claude-haiku-4-5` (the corpus is immutable
 * and has no `anthropic/claude-opus-4-8` row). See change: extract-roles-from-core.
 */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadAliasFixture, useTmpHome, writeProvidersJson } from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { activateOnRealBus, mutableRegistry, type PiEventBus, probeView } from "./helpers/alias-seam-harness.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const ROLES_PKG = "@blackbelt-technology/pi-dashboard-roles-plugin";
const WITHOUT_ROLES = process.env.PI_DASHBOARD_CORE_WITHOUT_ROLES === "1";

/** Lets every handler the emit scheduled settle (a field filled after an `await` shows). */
const flush = () => new Promise<void>((r) => setImmediate(r));

const fixture = loadAliasFixture();
let tmp: ReturnType<typeof useTmpHome>;
let bus: PiEventBus;

beforeAll(async () => {
  tmp = useTmpHome();
  vi.spyOn(console, "error").mockImplementation(() => {}); // the real bus logs swallowed handler errors
  vi.spyOn(console, "warn").mockImplementation(() => {});
  writeProvidersJson(tmp.home, fixture.configs.standard ?? null);
  bus = await activateOnRealBus(mutableRegistry(fixture.registry));
});
afterAll(() => tmp.restore());

describe("A11: core without the roles plugin", () => {
  it.runIf(WITHOUT_ROLES)("the roles plugin is neither on disk nor resolvable inside this tree", () => {
    expect(existsSync(join(REPO_ROOT, "packages", "roles-plugin"))).toBe(false);
    // A local git worktree may still resolve an ANCESTOR checkout's link; CI has none (resolution throws).
    let resolved: string | null = null;
    try {
      resolved = createRequire(import.meta.url).resolve(`${ROLES_PKG}/package.json`);
    } catch {}
    expect(resolved === null || !resolved.startsWith(REPO_ROOT)).toBe(true);
  });

  it('@fast gets the generic error and no model (fast IS assigned in providers.json)', async () => {
    const probe: Record<string, unknown> = { ref: "@fast" };
    bus.emit("model:resolve", probe);
    expect(probe.error).toBe('No alias provider answered "@fast".');
    expect(probe.model).toBeUndefined();
    await flush();
    expect(probeView(probe)).toStrictEqual({ ref: "@fast", error: 'No alias provider answered "@fast".' });
  });

  it("a literal ref deep-equals its provider-present golden", async () => {
    const probe: Record<string, unknown> = { ref: "anthropic/claude-haiku-4-5" };
    bus.emit("model:resolve", probe);
    const sync = probeView(probe);
    await flush();
    assertGolden("model-resolve/standard|anthropic/claude-haiku-4-5", { sync, settled: probeView(probe) });
  });
});
