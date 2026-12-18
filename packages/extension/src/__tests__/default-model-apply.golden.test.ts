/**
 * Task 1.10 (bridge half): Default-model goldens through the bridge
 * `default-model-apply` seam over the alias-default matrix — `setModel` and
 * level calls at `session_start`, the pending value when the model is not in
 * the registry yet, and the provider-ready retry (re-resolved per call). Since
 * P5 (task 5.1) the alias is expanded via `model:expand-alias` on pi's real bus
 * with the recorded fixture provider attached (was `readRoleConfigFromDisk`).
 * See change: extract-roles-from-core.
 */
import * as piAgent from "@earendil-works/pi-coding-agent";
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import {
  attachFixtureBusProvider,
  loadAliasFixture,
  useTmpHome,
  writeProvidersJson,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { applyDefaultModel } from "../default-model-apply.js";
import type { PiEventBus } from "./helpers/alias-seam-harness.js";

const { createEventBus } = piAgent as unknown as { createEventBus: () => PiEventBus };

vi.mock("node:os", async (orig) =>
  (await import("../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

const fixture = loadAliasFixture();
let tmp: ReturnType<typeof useTmpHome>;
beforeAll(() => {
  tmp = useTmpHome();
});
afterAll(() => tmp.restore());

const flush = () => new Promise((r) => setTimeout(r, 0));

/** One `applyDefaultModel` call against a registry holding `models`; records every effect. */
async function apply(
  cfg: { defaultModel: string; defaultThinkingLevel: string },
  models: typeof fixture.registry,
  events: PiEventBus,
) {
  const calls: unknown[] = [];
  const pending = applyDefaultModel({
    loadConfig: () => cfg,
    events,
    registry: { find: (p: string, id: string) => models.find((m) => m.provider === p && m.id === id) },
    setModel: async (m) => {
      const { provider, id } = m as { provider: string; id: string };
      calls.push(["setModel", `${provider}/${id}`]);
    },
    setThinkingLevel: (level) => calls.push(["setThinkingLevel", level]),
    onApplied: () => calls.push(["onApplied"]),
    log: (msg) => calls.push(["log", msg]),
  });
  await flush();
  return { pending, calls };
}

describe("bridge default-model-apply goldens", () => {
  for (const config of fixture.defaults.configs) {
    for (const defaultModel of fixture.defaults.models) {
      for (const level of fixture.defaults.thinkingLevels) {
        const id = `${config}|${defaultModel}|${level}`;
        it(id, async () => {
          writeProvidersJson(tmp.home, fixture.configs[config] ?? null);
          const bus = createEventBus();
          attachFixtureBusProvider(bus, () => config);
          const cfg = { defaultModel, defaultThinkingLevel: level };
          assertGolden(`default-apply/${id}`, {
            sessionStart: await apply(cfg, fixture.registry, bus),
            notYetRegistered: await apply(cfg, [], bus),
            retry: await apply(cfg, fixture.registry, bus),
          });
        });
      }
    }
  }
});
