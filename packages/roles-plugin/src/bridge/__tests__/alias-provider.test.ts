/**
 * roles-plugin bridge `@` alias provider on pi's REAL bus (change:
 * extract-roles-from-core, P3). Test-plan A5 (3.9), A9 (3.10), plus the
 * `model:alias-defaults` answer. Core rows run in both provider modes.
 *
 * A5's last clause ("grep of packages/extension/src finds neither string")
 * holds only after 7.1 deletes the core copy; task 7.1 asserts it.
 */
import { loadRoleConfig } from "@blackbelt-technology/pi-dashboard-shared/role-config-store.js";
import * as piAgent from "@earendil-works/pi-coding-agent";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  loadAliasFixture,
  useTmpHome,
  writeProvidersJson,
} from "../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import {
  activateOnRealBus,
  mutableRegistry,
  type PiEventBus,
  PROVIDER_MODES,
  setProviderMode,
} from "../../../../extension/src/__tests__/helpers/alias-seam-harness.js";
import activateRolesBridge from "../index.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

const { createEventBus } = piAgent as unknown as { createEventBus: () => PiEventBus };
const fixture = loadAliasFixture();
let tmp: ReturnType<typeof useTmpHome>;

beforeAll(() => {
  tmp = useTmpHome();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => setProviderMode("fallback"));
afterAll(() => tmp.restore());

/** A bus carrying only the roles plugin bridge entry. */
function pluginBus(): PiEventBus {
  const bus = createEventBus();
  activateRolesBridge({ events: bus });
  return bus;
}

describe("A5 (3.9): unassigned role", () => {
  // `fast` unassigned: the role exists by name (default) but has no model.
  const CONFIG = JSON.stringify({ roles: { planning: "anthropic/claude-opus-4-5" } });

  for (const mode of PROVIDER_MODES) {
    it(`model:resolve @fast: today's error, diagnostics merged into a pre-seeded available (${mode})`, async () => {
      await setProviderMode(mode);
      writeProvidersJson(tmp.home, CONFIG);
      const bus = await activateOnRealBus(mutableRegistry(fixture.registry), (b) => activateRolesBridge({ events: b }));
      const probe: Record<string, unknown> = { ref: "@fast", available: { models: ["x"] } };
      bus.emit("model:resolve", probe);
      expect(probe.error).toBe('Role "@fast" is not assigned in ~/.pi/agent/providers.json#roles.');
      expect(probe.available).toEqual({ models: ["x"], roles: loadRoleConfig().roles });
      expect(probe.model).toBeUndefined();
    });
  }

  it("direct model:expand-alias answer carries today's short reason", () => {
    writeProvidersJson(tmp.home, CONFIG);
    const probe: Record<string, unknown> = { ref: "@fast" };
    pluginBus().emit("model:expand-alias", probe);
    expect(probe.reason).toBe("role 'fast' not configured yet");
    expect(probe.literal).toBeUndefined();
  });
});

describe("A9 (3.10): an answered probe is never overwritten", () => {
  it("first listener's literal wins; the roles plugin (second) stays silent", () => {
    writeProvidersJson(tmp.home, JSON.stringify({ roles: { fast: "b/y" } }));
    const bus = createEventBus();
    bus.on("model:expand-alias", (d) => {
      (d as { literal?: string }).literal = "a/x";
    });
    activateRolesBridge({ events: bus });
    const probe: Record<string, unknown> = { ref: "@fast" };
    bus.emit("model:expand-alias", probe);
    expect(probe.literal).toBe("a/x");
    expect(Object.hasOwn(probe, "error")).toBe(false);
  });
});

describe("model:alias-defaults", () => {
  it("answers naming / brief / completion-test; leaves an answered probe alone", () => {
    writeProvidersJson(tmp.home, JSON.stringify({ roles: { coding: "openai/gpt-5", fast: "anthropic/claude-haiku-4-5" } }));
    const bus = pluginBus();
    const refs = (purpose: string) => {
      const probe: { purpose: string; refs?: string[] } = { purpose };
      bus.emit("model:alias-defaults", probe);
      return probe.refs;
    };
    expect(refs("naming")).toEqual(["@naming", "@fast"]);
    expect(refs("brief")).toEqual(["@fast"]);
    expect(refs("completion-test")).toEqual(["@fast", "@coding"]);
    const answered = { purpose: "naming", refs: ["@coding"] };
    bus.emit("model:alias-defaults", answered);
    expect(answered.refs).toEqual(["@coding"]);
  });
});
