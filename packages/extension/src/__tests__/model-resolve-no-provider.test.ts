/**
 * B18 (task 7.10, seam: S-resolve): with the in-core fallback deleted (P7), an
 * `@` ref and NO `model:expand-alias` listener on pi's REAL bus gives the
 * generic error synchronously, leaves `probe.model` unset, and never reads
 * `providers.json` (core reads no role storage). Activation's own provider
 * reads happen before the counted window. See change: extract-roles-from-core.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadAliasFixture, useTmpHome, writeProvidersJson } from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { activateOnRealBus, mutableRegistry } from "./helpers/alias-seam-harness.js";

const reads = vi.hoisted(() => ({ paths: [] as string[] }));

vi.mock("node:os", async (orig) =>
  (await import("../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);
vi.mock("node:fs", async (orig) => {
  const actual = await orig<typeof import("node:fs")>();
  const record =
    <F extends (...a: any[]) => any>(fn: F) =>
    (...a: Parameters<F>): ReturnType<F> => {
      reads.paths.push(String(a[0]));
      return fn(...a);
    };
  const wrapped = {
    ...actual,
    readFileSync: record(actual.readFileSync),
    existsSync: record(actual.existsSync),
    openSync: record(actual.openSync),
    statSync: record(actual.statSync),
  };
  return { ...wrapped, default: wrapped };
});

const fixture = loadAliasFixture();
let tmp: ReturnType<typeof useTmpHome>;
beforeAll(() => {
  tmp = useTmpHome();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterAll(() => tmp.restore());

describe("B18: no alias provider → generic error, no providers.json read", () => {
  it("@coding: generic error in the emit tick, model unset, 0 providers.json reads", async () => {
    writeProvidersJson(tmp.home, JSON.stringify({ roles: { coding: "anthropic/claude-haiku-4-5" } }));
    const bus = await activateOnRealBus(mutableRegistry(fixture.registry));
    // The spy sees activation's own providers.json read (proves it is wired).
    expect(reads.paths.some((p) => p.includes("providers.json"))).toBe(true);
    reads.paths.length = 0;
    const probe: Record<string, unknown> = { ref: "@coding" };
    bus.emit("model:resolve", probe);
    expect(probe.error).toBe('No alias provider answered "@coding".');
    expect(probe.model).toBeUndefined();
    expect(reads.paths.filter((p) => p.includes("providers.json"))).toEqual([]);
  });
});
