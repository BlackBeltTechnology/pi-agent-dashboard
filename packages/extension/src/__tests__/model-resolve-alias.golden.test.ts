/**
 * P2 seam goldens for the core `model:resolve` alias path on pi's REAL bus
 * (change: extract-roles-from-core, tasks 2.2 + 2.10 / test-plan A7).
 *
 * - Fixture provider PRESENT: every corpus row compares against its
 *   `model-resolve/<case>` golden — the unchanged 1.4 value, or for a
 *   canonical `@x:<level>` row the divergence-3 value recorded in P3 (task 3.1).
 *   Runs in both provider modes (P3+: `fallback` and `provider-only`).
 * - Fixture provider ABSENT: covered by `model-resolve.golden.test.ts`
 *   (in-core fallback, unchanged).
 * - A7: listener order core→provider vs provider→core gives identical probes.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  attachFixtureBusProvider,
  loadAliasFixture,
  useTmpHome,
  writeProvidersJson,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import {
  activateOnRealBus,
  mutableRegistry,
  type PiEventBus,
  PROVIDER_MODES,
  probeView,
  setProviderMode,
  settle,
} from "./helpers/alias-seam-harness.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

const fixture = loadAliasFixture();
let tmp: ReturnType<typeof useTmpHome>;
let current = "standard";
let busA: PiEventBus; // core registered first, then provider
let busB: PiEventBus; // provider registered first, then core

beforeAll(async () => {
  tmp = useTmpHome();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const registry = mutableRegistry(fixture.registry);
  busA = await activateOnRealBus(registry);
  attachFixtureBusProvider(busA, () => current);
  busB = await activateOnRealBus(registry, (bus) => attachFixtureBusProvider(bus, () => current));
});
afterAll(async () => {
  await setProviderMode("fallback");
  tmp.restore();
});

async function resolveOn(bus: PiEventBus, ref: string) {
  const probe: Record<string, unknown> = { ref };
  bus.emit("model:resolve", probe);
  const sync = probeView(probe);
  await settle();
  return { sync, settled: probeView(probe) };
}

for (const mode of PROVIDER_MODES) {
  describe(`model:resolve with the fixture alias provider present (real bus, ${mode})`, () => {
    beforeAll(() => setProviderMode(mode));
    for (const [caseId, { config, ref }] of Object.entries(fixture.cases)) {
      it(caseId, async () => {
        current = config;
        // The provider path must not depend on disk; write it anyway so a leak
        // into the in-core fallback would still be caught by the golden.
        writeProvidersJson(tmp.home, fixture.configs[config] ?? null);
        assertGolden(`model-resolve/${caseId}`, await resolveOn(busA, ref));
      });
    }
  });
}

describe("A7: listener load order does not change the probe", () => {
  for (const [caseId, { config, ref }] of Object.entries(fixture.cases)) {
    it(caseId, async () => {
      current = config;
      writeProvidersJson(tmp.home, fixture.configs[config] ?? null);
      const pick = (p: Record<string, unknown>) => ({
        model: (p.model as { id?: string } | undefined)?.id,
        thinkingLevel: p.thinkingLevel,
        error: p.error,
        available: p.available,
      });
      const a = await resolveOn(busA, ref);
      const b = await resolveOn(busB, ref);
      expect(pick(b.sync)).toEqual(pick(a.sync));
      expect(pick(b.settled)).toEqual(pick(a.settled));
    });
  }
});
