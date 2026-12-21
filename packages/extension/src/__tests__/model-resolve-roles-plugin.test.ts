/**
 * Core `model:resolve` on pi's REAL bus with the REAL roles plugin bridge entry
 * as the `@` alias provider (change: extract-roles-from-core, P3).
 * Test-plan A2 (3.6), A3 (3.7), A4 (3.8). Provider-only: P7 deleted the
 * in-core fallback.
 *
 * Integration test: loads the roles plugin (allowlisted `integration-keep`
 * test edge); core's own seam tests use the recorded fixture provider.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  loadAliasFixture,
  useTmpHome,
  writeProvidersJson,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { loadAliasParityDivergences } from "../../../roles-plugin/src/__tests__/fixtures/alias-parity.js";
import activateRolesBridge from "../../../roles-plugin/src/bridge/index.js";
import {
  activateOnRealBus,
  type MutableRegistry,
  mutableRegistry,
  type PiEventBus,
  probeView,
  settle,
} from "./helpers/alias-seam-harness.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

const fixture = loadAliasFixture();
let tmp: ReturnType<typeof useTmpHome>;
let registry: MutableRegistry;
let consoleError: ReturnType<typeof vi.spyOn>;

beforeAll(async () => {
  tmp = useTmpHome();
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  registry = mutableRegistry(fixture.registry);
});
afterAll(() => tmp.restore());

/** A bus with core + (optionally) the roles plugin bridge entry; `seen` records every offered expansion ref. */
async function bus(withPlugin: boolean, seen: string[] = []): Promise<PiEventBus> {
  return activateOnRealBus(registry, (b) => {
    b.on("model:expand-alias", (d) => void seen.push((d as { ref: string }).ref));
    if (withPlugin) activateRolesBridge({ events: b });
  });
}

function emit(b: PiEventBus, ref: string): Record<string, unknown> {
  const probe: Record<string, unknown> = { ref };
  b.emit("model:resolve", probe);
  return probe;
}

describe("A2 (3.6): @fast:low — develop vs roles plugin (divergence 3)", () => {
  const FAST = JSON.stringify({ roles: { fast: "anthropic/claude-haiku-4-5" } });

  it("no provider (P7, develop's in-core path deleted): generic error, no thrown handler", async () => {
    writeProvidersJson(tmp.home, FAST);
    const b = await bus(false);
    consoleError.mockClear();
    const p = emit(b, "@fast:low");
    await settle();
    expect(p.error).toBe('No alias provider answered "@fast:low".');
    for (const k of ["model", "thinkingLevel"]) expect(Object.hasOwn(p, k)).toBe(false);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("after 3.1 (roles plugin provider): resolves with the ref level", async () => {
    writeProvidersJson(tmp.home, FAST);
    const b = await bus(true);
    consoleError.mockClear();
    const p = emit(b, "@fast:low");
    expect((p.model as { id: string }).id).toBe("claude-haiku-4-5");
    expect(p.thinkingLevel).toBe("low");
    await settle();
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("divergence list: exactly the canonical-level @ model:resolve rows → reason 3", () => {
    const level = /\|@[^:]*:(off|minimal|low|medium|high|xhigh|max)$/;
    const mr = Object.entries(loadAliasParityDivergences()).filter(([id]) => id.startsWith("model-resolve/"));
    const expected = Object.keys(fixture.cases)
      .filter((c) => level.test(c))
      .map((c) => `model-resolve/${c}`)
      .sort();
    expect(mr.map(([id]) => id).sort()).toEqual(expected);
    for (const [, reason] of mr) expect(reason).toBe(3);
  });
});

describe("A3 (3.7): non-canonical suffix stays in the name", () => {
  it("@fast:weird is offered whole; develop error text, no level", async () => {
    writeProvidersJson(tmp.home, fixture.configs.standard ?? null);
    const seen: string[] = [];
    const p = emit(await bus(true, seen), "@fast:weird");
    expect(seen).toEqual(["@fast:weird"]);
    expect(Object.hasOwn(p, "thinkingLevel")).toBe(false);
    // Develop's in-core text (recorded before P7 deleted that path).
    expect(p.error).toBe('Role "@fast:weird" is not assigned in ~/.pi/agent/providers.json#roles.');
    expect(p.model).toBeUndefined();
  });

  it("@fast:bogus matches its develop golden", async () => {
    writeProvidersJson(tmp.home, fixture.configs.standard ?? null);
    const p = emit(await bus(true), "@fast:bogus");
    const sync = probeView(p);
    await settle();
    assertGolden("model-resolve/standard|@fast:bogus", { sync, settled: probeView(p) });
  });
});

describe("A4 (3.8): bare @", () => {
  it("(a) roles plugin listener: today's text, now from the plugin", async () => {
    writeProvidersJson(tmp.home, fixture.configs.standard ?? null);
    const seen: string[] = [];
    const p = emit(await bus(true, seen), "@");
    expect(seen).toEqual(["@"]);
    expect(p.error).toBe('Invalid role alias "@": empty role name.');
    expect(p.model).toBeUndefined();
  });

  it("(b) no listener: generic error", async () => {
    const p = emit(await bus(false), "@");
    expect(p.error).toBe('No alias provider answered "@".');
    expect(p.model).toBeUndefined();
  });
});
