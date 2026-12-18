/**
 * Layer-(c) integration goldens (change: extract-roles-from-core, task 3.1):
 * core `model:resolve` (`provider-register.ts`) on pi's REAL bus with the REAL
 * roles-plugin bridge entry as the `@` alias provider, every parity-corpus case
 * against the `model-resolve/<case>` golden. Runs in both provider modes
 * (`fallback` = core fallback still compiled in, `provider-only` = fallback
 * disabled by the test flag). Canonical `@x:<level>` rows carry divergence 3
 * (`alias-parity.divergences.json`). A7: plugin-first vs core-first load order
 * gives identical probes.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  loadAliasFixture,
  useTmpHome,
  writeProvidersJson,
} from "../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import {
  activateOnRealBus,
  mutableRegistry,
  type PiEventBus,
  PROVIDER_MODES,
  probeView,
  setProviderMode,
  settle,
} from "../../../../extension/src/__tests__/helpers/alias-seam-harness.js";
import activateRolesBridge from "../index.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

const fixture = loadAliasFixture();
let tmp: ReturnType<typeof useTmpHome>;
let coreFirst: PiEventBus;
let pluginFirst: PiEventBus;

beforeAll(async () => {
  tmp = useTmpHome();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const registry = mutableRegistry(fixture.registry);
  coreFirst = await activateOnRealBus(registry);
  activateRolesBridge({ events: coreFirst });
  pluginFirst = await activateOnRealBus(registry, (bus) => activateRolesBridge({ events: bus }));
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
  describe(`model:resolve with the roles plugin bridge provider (${mode})`, () => {
    beforeAll(() => setProviderMode(mode));

    for (const [caseId, { config, ref }] of Object.entries(fixture.cases)) {
      it(caseId, async () => {
        writeProvidersJson(tmp.home, fixture.configs[config] ?? null);
        const a = await resolveOn(coreFirst, ref);
        assertGolden(`model-resolve/${caseId}`, a);
        const b = await resolveOn(pluginFirst, ref);
        expect(b).toEqual(a);
      });
    }
  });
}
