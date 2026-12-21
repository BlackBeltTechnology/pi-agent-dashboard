/**
 * roles-plugin bridge `@` alias provider on pi's REAL bus (change:
 * extract-roles-from-core, P3). Test-plan A5 (3.9), A9 (3.10), plus the
 * `model:alias-defaults` answer. Provider-only (P7 deleted the in-core
 * fallback). A5's last clause (no core copy of either string) is asserted below.
 */
import { loadRoleConfig } from "../../shared/role-config-store.js";
import * as piAgent from "@earendil-works/pi-coding-agent";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  loadAliasFixture,
  useTmpHome,
  writeProvidersJson,
} from "../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import {
  activateOnRealBus,
  mutableRegistry,
  type PiEventBus,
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

  it("model:resolve @fast: today's error, diagnostics merged into a pre-seeded available", async () => {
    writeProvidersJson(tmp.home, CONFIG);
    const bus = await activateOnRealBus(mutableRegistry(fixture.registry), (b) => activateRolesBridge({ events: b }));
    const probe: Record<string, unknown> = { ref: "@fast", available: { models: ["x"] } };
    bus.emit("model:resolve", probe);
    expect(probe.error).toBe('Role "@fast" is not assigned in ~/.pi/agent/providers.json#roles.');
    expect(probe.available).toEqual({ models: ["x"], roles: loadRoleConfig().roles });
    expect(probe.model).toBeUndefined();
  });

  it("direct model:expand-alias answer carries today's short reason", () => {
    writeProvidersJson(tmp.home, CONFIG);
    const probe: Record<string, unknown> = { ref: "@fast" };
    pluginBus().emit("model:expand-alias", probe);
    expect(probe.reason).toBe("role 'fast' not configured yet");
    expect(probe.literal).toBeUndefined();
  });

  /**
   * @structural-pin "core keeps no copy of the role error strings" is a property of the core source tree, not of any runtime path
   */
  it("core keeps neither string: no production file under packages/extension/src contains them (7.1)", () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "../../../../extension/src");
    const files = (readdirSync(root, { recursive: true }) as string[]).filter(
      (f) => /\.(ts|tsx|js|mjs)$/.test(f) && !f.split(/[\\/]/).includes("__tests__"),
    );
    expect(files.length).toBeGreaterThan(50);
    const hits = files.filter((f) => {
      const src = readFileSync(join(root, f), "utf8");
      return src.includes("is not assigned in ~/.pi/agent/providers.json#roles") || src.includes("not configured yet");
    });
    expect(hits).toEqual([]);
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
