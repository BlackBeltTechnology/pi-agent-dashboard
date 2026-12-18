/**
 * Copy-parity (change: extract-roles-from-core, task 3.1): the roles plugin's
 * resolver copy (`src/shared/alias-resolver.ts`) and the in-core resolver
 * (`extension/src/role-manager.ts` `lookupRole` + the `@` fallback of
 * `provider-register.ts`) give identical outputs over the parity corpus.
 * Deleted with the core copy in P7 (task 7.1).
 *
 *   1. `lookupRoleAlias` vs core `lookupRole` (incl. the throw) for every `@` row.
 *   2. `expandRoleAlias` vs today's verbatim answer (`fixtureExpansion`, from the
 *      layer-(a) resolver goldens) for every bare `@` row.
 *   3. Seam: core `model:resolve` with NO provider (in-core fallback) vs core +
 *      the roles plugin bridge provider, every corpus row except the
 *      divergence-3 rows (listed in `alias-parity.divergences.json`).
 */
import { splitCanonicalLevel } from "@blackbelt-technology/pi-dashboard-shared/model-ref.js";
import { loadRoleConfig } from "@blackbelt-technology/pi-dashboard-shared/role-config-store.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  fixtureExpansion,
  loadAliasFixture,
  useTmpHome,
  writeProvidersJson,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import {
  activateOnRealBus,
  mutableRegistry,
  type PiEventBus,
  probeView,
  setProviderMode,
  settle,
} from "../../../extension/src/__tests__/helpers/alias-seam-harness.js";
import { lookupRole } from "../../../extension/src/role-manager.js";
import activateRolesBridge from "../bridge/index.js";
import { expandRoleAlias, lookupRoleAlias } from "../shared/alias-resolver.js";
import { loadAliasParityDivergences } from "./fixtures/alias-parity.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

const fixture = loadAliasFixture();
const divergences = loadAliasParityDivergences();
const aliasCases = Object.entries(fixture.cases).filter(([, c]) => c.ref.startsWith("@"));
let tmp: ReturnType<typeof useTmpHome>;
let coreOnly: PiEventBus;
let withPlugin: PiEventBus;

/** Call `fn`; a throw becomes `{ throws: <message> }` so both copies compare as data. */
function capture<T>(fn: () => T): T | { throws: string } {
  try {
    return fn();
  } catch (err) {
    return { throws: (err as Error).message };
  }
}

beforeAll(async () => {
  tmp = useTmpHome();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await setProviderMode("fallback");
  const registry = mutableRegistry(fixture.registry);
  coreOnly = await activateOnRealBus(registry);
  withPlugin = await activateOnRealBus(registry, (bus) => activateRolesBridge({ events: bus }));
});
afterAll(() => tmp.restore());

describe("1. lookupRoleAlias === core lookupRole", () => {
  for (const [caseId, { config, ref }] of aliasCases) {
    it(caseId, () => {
      writeProvidersJson(tmp.home, fixture.configs[config] ?? null);
      expect(capture(() => lookupRoleAlias(ref, loadRoleConfig().roles))).toEqual(capture(() => ({ ...lookupRole(ref) })));
    });
  }
});

describe("2. expandRoleAlias === today's verbatim answer (bare refs)", () => {
  for (const [caseId, { config, ref }] of aliasCases.filter(([, c]) => !splitCanonicalLevel(c.ref).level)) {
    it(caseId, () => {
      writeProvidersJson(tmp.home, fixture.configs[config] ?? null);
      expect(expandRoleAlias(ref, loadRoleConfig().roles)).toEqual(fixtureExpansion(config, ref));
    });
  }
});

describe("3. model:resolve: in-core fallback === roles plugin provider (non-divergent rows)", () => {
  async function resolveOn(bus: PiEventBus, ref: string) {
    const probe: Record<string, unknown> = { ref };
    bus.emit("model:resolve", probe);
    const sync = probeView(probe);
    await settle();
    return { sync, settled: probeView(probe) };
  }
  for (const [caseId, { config, ref }] of Object.entries(fixture.cases)) {
    if (divergences[`model-resolve/${caseId}`] !== undefined) continue;
    it(caseId, async () => {
      writeProvidersJson(tmp.home, fixture.configs[config] ?? null);
      expect(await resolveOn(withPlugin, ref)).toEqual(await resolveOn(coreOnly, ref));
    });
  }
});
