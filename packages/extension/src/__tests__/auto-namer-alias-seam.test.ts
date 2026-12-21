/**
 * Auto-naming over the generic alias seam (change: extract-roles-from-core,
 * task 4.4) on pi's REAL bus with the recorded fixture `@` provider:
 *  - A22 (4.7): naming × fast assignment combos — expand order, literal, the
 *    exact stop text, no `registry.find` during selection; all = 1.7 goldens.
 *  - A23 (4.8): `@naming` assigned to an unregistered model → `@fast` never
 *    offered; the hard-stop text = the 1.7 golden.
 *  - A24 (4.9): the `namingModelRefs` override wins over `model:alias-defaults`;
 *    no override + no provider → one error, no call, config bytes unchanged.
 *  - A25 (4.10): neither assigned → stopped; the provider then maps `@fast` to
 *    a registered model → the next terminal turn names the session (today's
 *    behaviour: a new literal clears a `role` stop).
 * Seam: bridge auto-namer.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as piAgent from "@earendil-works/pi-coding-agent";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  attachFixtureBusProvider,
  fixtureExpansion,
  loadAliasFixture,
  useTmpHome,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { createAutoNamer } from "../auto-session-namer.js";
import { resolveNamingModel } from "../naming-model.js";
import type { PiEventBus } from "./helpers/alias-seam-harness.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

const { createEventBus } = piAgent as unknown as { createEventBus: () => PiEventBus };
const fixture = loadAliasFixture();
let tmp: ReturnType<typeof useTmpHome>;
beforeAll(() => {
  tmp = useTmpHome();
});
afterAll(() => tmp.restore());

interface World {
  bus: PiEventBus;
  expanded: string[];
  finds: string[][];
  streamed: unknown[];
  errors: string[];
  outcomes: Array<{ outcome: string; reason?: string; modelRef?: string }>;
  applied: string[];
  findsDuringSelection: number[];
  namer: ReturnType<typeof createAutoNamer>;
}

/** A namer on a real bus; `config()` picks the fixture provider's corpus config (`null` = no provider). */
function world(config: () => string | null, overrides?: { namingModelRefs?: string[] }): World {
  const bus = createEventBus();
  const expanded: string[] = [];
  const cfg = config();
  if (cfg !== null) attachFixtureBusProvider(bus, () => config() ?? "absent", (p) => expanded.push(p.ref));
  const w = { bus, expanded, finds: [], streamed: [], errors: [], outcomes: [], applied: [], findsDuringSelection: [] } as unknown as World;
  w.namer = createAutoNamer({
    getAutoNameSessions: () => true,
    resolveNamingModel: () => {
      const before = w.finds.length;
      const sel = resolveNamingModel(bus, overrides);
      w.findsDuringSelection.push(w.finds.length - before);
      return sel;
    },
    getRegistry: () => ({
      find: (provider: string, id: string) => {
        w.finds.push([provider, id]);
        return fixture.registry.find((m) => m.provider === provider && m.id === id);
      },
      getApiKeyAndHeaders: async () => ({ apiKey: "sk-test", headers: {} }),
    }),
    loadStreamSimple: async () => (model: unknown) => {
      w.streamed.push(model);
      return (async function* () {
        yield { type: "text_delta", delta: "Auth Refactor" };
        yield { type: "done", reason: "stop", message: { content: [] } };
      })();
    },
    getTranscript: () => ({ userMsg: "Refactor the auth middleware for tokens", assistantReply: "on it" }),
    applyName: (t: string) => w.applied.push(t),
    reportUserRename: () => {},
    emitError: (r: string) => w.errors.push(r),
    reportOutcome: (o: { outcome: string; reason?: string; modelRef?: string }) => w.outcomes.push(o),
    persistState: () => {},
  } as never);
  return w;
}

describe("A22: naming × fast combos (fixture provider, no override)", () => {
  const combos = [
    { config: "standard", naming: true, fast: true },
    { config: "naming-only", naming: true, fast: false },
    { config: "fast-only", naming: false, fast: true },
    { config: "empty-roles", naming: false, fast: false },
  ];
  for (const c of combos) {
    it(`(${c.naming ? "y" : "n"},${c.fast ? "y" : "n"}) ${c.config}`, async () => {
      const w = world(() => c.config);
      await w.namer.maybeName();
      if (c.naming) expect(w.expanded).toEqual(["@naming"]);
      else expect(w.expanded).toEqual(["@naming", "@fast"]);
      if (!c.naming && c.fast) expect(w.outcomes[0]?.modelRef).toBe(fixtureExpansion(c.config, "@fast")?.literal);
      if (!c.naming && !c.fast) {
        expect(w.errors).toEqual([
          "auto-naming stopped: neither the @naming role nor the @fast role is configured (role 'naming' not configured yet; role 'fast' not configured yet)",
        ]);
        expect(w.streamed).toHaveLength(0);
      }
      expect(w.findsDuringSelection.every((n) => n === 0)).toBe(true);
      const sel = (({ refs: _r, ...s }) => s)(resolveNamingModel(w.bus, undefined));
      assertGolden(`auto-name/${c.config}`, {
        selection: sel,
        finds: w.finds,
        streamed: w.streamed,
        applied: w.applied,
        autoNameError: w.errors,
        outcomes: w.outcomes,
      });
    });
  }
});

describe("A23: @naming mapped to an unregistered model", () => {
  it("never offers @fast; the hard-stop text is the 1.7 golden", async () => {
    const w = world(() => "naming-ghost");
    await w.namer.maybeName();
    expect(w.expanded).toEqual(["@naming"]);
    const sel = (({ refs: _r, ...s }) => s)(resolveNamingModel(w.bus, undefined));
    assertGolden("auto-name/naming-ghost", {
      selection: sel,
      finds: w.finds,
      streamed: w.streamed,
      applied: w.applied,
      autoNameError: w.errors,
      outcomes: w.outcomes,
    });
  });
});

describe("A24: override precedence and the no-provider path", () => {
  it("(a) override [@coding] + provider: defaults probe unused; only @coding expanded", async () => {
    const w = world(() => "standard", { namingModelRefs: ["@coding"] });
    const defaults = vi.fn();
    w.bus.on("model:alias-defaults", defaults);
    await w.namer.maybeName();
    expect(defaults).not.toHaveBeenCalled();
    expect(w.expanded).toEqual(["@coding"]);
    expect(w.outcomes[0]?.modelRef).toBe(fixtureExpansion("standard", "@coding")?.literal);
  });

  it("(b) no override + no provider: one error, no call, later turns silent, config bytes unchanged", async () => {
    const dir = join(tmp.home, ".pi", "dashboard");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "config.json");
    writeFileSync(file, JSON.stringify({ port: 8000, autoNameSessions: true }, null, 2));
    const before = readFileSync(file);
    const { loadConfig } = await import("@blackbelt-technology/pi-dashboard-shared/config.js");
    const w = world(() => null, loadConfig());
    await w.namer.maybeName();
    await w.namer.maybeName();
    await w.namer.maybeName();
    expect(w.streamed).toHaveLength(0);
    expect(w.applied).toEqual([]);
    expect(w.errors).toEqual(["auto-naming stopped: no naming model is configured"]);
    expect(readFileSync(file).equals(before)).toBe(true);
  });
});

describe("A25: a stopped session names once the provider maps @fast", () => {
  it("next terminal turn applies the name", async () => {
    let config = "empty-roles";
    const w = world(() => config);
    await w.namer.maybeName();
    expect(w.outcomes.at(-1)?.outcome).toBe("stopped");
    config = "fast-only";
    await w.namer.maybeName();
    expect(w.outcomes.at(-1)).toMatchObject({ outcome: "applied", modelRef: fixtureExpansion("fast-only", "@fast")?.literal });
    expect(w.applied).toEqual(["Auth Refactor"]);
    expect(w.errors).toHaveLength(1);
  });
});
