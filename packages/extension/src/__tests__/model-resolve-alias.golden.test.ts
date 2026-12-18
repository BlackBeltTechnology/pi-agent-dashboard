/**
 * P2 seam goldens for the core `model:resolve` alias path on pi's REAL bus
 * (change: extract-roles-from-core, tasks 2.2 + 2.10 / test-plan A7).
 *
 * - Fixture provider PRESENT: every corpus row compares against the unchanged
 *   1.4 `model-resolve/<case>` golden, except rows whose ref carries a
 *   canonical `:<level>` (divergence 3 — recorded in P3 when the real provider
 *   lands); those assert the new ref-level behaviour explicitly.
 * - Fixture provider ABSENT: covered by `model-resolve.golden.test.ts`
 *   (in-core fallback, unchanged).
 * - A7: listener order core→provider vs provider→core gives identical probes.
 */
import { splitCanonicalLevel } from "@blackbelt-technology/pi-dashboard-shared/model-ref.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  attachFixtureBusProvider,
  fixtureExpansion,
  loadAliasFixture,
  useTmpHome,
  writeProvidersJson,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { activateOnRealBus, mutableRegistry, type PiEventBus, probeView, settle } from "./helpers/alias-seam-harness.js";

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
afterAll(() => tmp.restore());

/** Divergence 3 (lands for users in P3): the ref level beats the literal level. */
function expectRefLevelWins(config: string, base: string, level: string, sync: Record<string, unknown>): void {
  const bare = fixtureExpansion(config, base);
  if (!bare?.literal) {
    expect(sync.error).toBe(bare?.error);
    return;
  }
  if (sync.model !== undefined) expect(sync.thinkingLevel).toBe(level);
  else expect(sync.error).toMatch(/^No model matched /);
}

async function resolveOn(bus: PiEventBus, ref: string) {
  const probe: Record<string, unknown> = { ref };
  bus.emit("model:resolve", probe);
  const sync = probeView(probe);
  await settle();
  return { sync, settled: probeView(probe) };
}

describe("model:resolve with the fixture alias provider present (real bus)", () => {
  for (const [caseId, { config, ref }] of Object.entries(fixture.cases)) {
    it(caseId, async () => {
      current = config;
      // The provider path must not depend on disk; write it anyway so a leak
      // into the in-core fallback would still be caught by the golden.
      writeProvidersJson(tmp.home, fixture.configs[config] ?? null);
      const actual = await resolveOn(busA, ref);
      const { base, level } = ref.startsWith("@") ? splitCanonicalLevel(ref) : { base: ref, level: undefined };
      if (!level) {
        assertGolden(`model-resolve/${caseId}`, actual);
        return;
      }
      expectRefLevelWins(config, base, level, actual.sync);
    });
  }
});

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
