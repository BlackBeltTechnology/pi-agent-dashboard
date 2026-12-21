/**
 * Server-side `@fast` resolution (test-plan #E18, #X4; tasks 4.1, D5).
 * See change: add-pending-question-stack.
 */
import { createAliasProviderRegistry } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMapServerAliasProvider } from "../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { createBriefModelResolver } from "../brief-model.js";

const model = { provider: "anthropic", id: "haiku" };
const registry = (found: unknown = model) => ({ find: vi.fn(async () => found) });

/**
 * Since P4 the ref expands through the alias seam: the `@` provider double
 * serves the roles of the providers.json text the resolver last read.
 */
function make(over: Partial<Parameters<typeof createBriefModelResolver>[0]> = {}) {
  let roles: Record<string, string> = {};
  const read = over.readProviders ?? (async () => JSON.stringify({ roles: { fast: "anthropic/haiku" } }));
  return createBriefModelResolver({
    getRegistry: async () => registry(),
    hasStreamFn: () => true,
    aliases: () => createMapServerAliasProvider(() => roles),
    ...over,
    readProviders: async () => {
      const raw = await read();
      try {
        roles = (JSON.parse(raw ?? "{}") as { roles?: Record<string, string> }).roles ?? {};
      } catch {
        roles = {};
      }
      return raw;
    },
  });
}

describe("createBriefModelResolver", () => {
  afterEach(() => vi.restoreAllMocks());

  it("bound role + known model → the registry model", async () => {
    const reg = registry();
    const res = await make({ getRegistry: async () => reg })();
    expect(res).toEqual({ ok: true, model });
    expect(reg.find).toHaveBeenCalledWith("anthropic", "haiku");
  });

  it("a thinking-level suffix on the binding is ignored for lookup", async () => {
    const reg = registry();
    await make({ readProviders: async () => JSON.stringify({ roles: { fast: "anthropic/haiku:low" } }), getRegistry: async () => reg })();
    expect(reg.find).toHaveBeenCalledWith("anthropic", "haiku");
  });

  it.each([
    ["no fast role", async () => JSON.stringify({ roles: { default: "a/b" } })],
    ["providers.json absent", async () => undefined],
    ["empty roles", async () => "{}"],
  ])("%s → unavailable", async (_n, readProviders) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await make({ readProviders })();
    expect(res.ok).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it("a malformed providers.json logs a constant message (never the parser text, which can quote file content)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await make({ readProviders: async () => '{"apiKey": "sk-leakyleakyleakyleaky" oops' })();
    expect(res).toEqual({ ok: false, reason: "providers.json malformed" });
    const logged = warn.mock.calls.flat().join(" ");
    expect(logged).not.toContain("sk-leaky");
    expect(logged).not.toMatch(/Unexpected|position|token/i);
  });

  it("fast → unknown model → unavailable", async () => {
    expect((await make({ getRegistry: async () => registry(null) })()).ok).toBe(false);
  });

  it("null registry → unavailable", async () => {
    expect((await make({ getRegistry: async () => null })()).ok).toBe(false);
  });

  it("a registry that throws → unavailable, never throws", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await make({ getRegistry: async () => { throw new Error("boom"); } })();
    expect(res.ok).toBe(false);
  });

  it("no stream function → unavailable", async () => {
    expect((await make({ hasStreamFn: () => false })()).ok).toBe(false);
  });

  it("malformed providers.json → unavailable, warning logged, no throw (test-plan #X4)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await make({ readProviders: async () => "{not json" })();
    expect(res.ok).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(/providers\.json/);
  });

  it("a read error other than ENOENT → unavailable + warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await make({ readProviders: async () => { throw Object.assign(new Error("denied"), { code: "EACCES" }); } })();
    expect(res.ok).toBe(false);
    expect(warn).toHaveBeenCalled();
  });
});

// See change: extract-roles-from-core (test-plan #B15, task 4.17).
describe("brief ref: override > provider default > none", () => {
  const facade = (provider?: Record<string, string>) => {
    const registry = createAliasProviderRegistry({ log: () => {}, warn: () => {} });
    if (provider) registry.register("roles", createMapServerAliasProvider(() => provider));
    return registry.facade;
  };
  const rows = [
    { name: "override @planning + provider", override: "@planning", provider: { planning: "anthropic/opus", fast: "anthropic/haiku" }, want: "@planning", find: ["anthropic", "opus"] },
    { name: "no override + provider brief→[@fast]", override: undefined, provider: { planning: "anthropic/opus", fast: "anthropic/haiku" }, want: "@fast", find: ["anthropic", "haiku"] },
    { name: "no override + no provider", override: undefined, provider: undefined, want: undefined, find: undefined },
    { name: "override @planning + no provider", override: "@planning", provider: undefined, want: "@planning", find: undefined },
  ] as const;
  for (const row of rows) {
    it(row.name, async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const f = facade(row.provider);
      const expand = vi.spyOn(f, "expand");
      const reg = registry();
      const res = await createBriefModelResolver({
        readProviders: async () => undefined,
        getRegistry: async () => reg,
        hasStreamFn: () => true,
        aliases: () => f,
        readOverrides: () => (row.override ? { briefModelRef: row.override } : {}),
      })();
      expect(expand.mock.calls.map((c) => c[0])).toEqual(row.want ? [row.want] : []);
      if (row.find) {
        expect(res.ok).toBe(true);
        expect(reg.find).toHaveBeenCalledWith(...row.find);
      } else {
        expect(res.ok).toBe(false);
        expect(reg.find).not.toHaveBeenCalled();
        if (row.want) expect(res).toEqual({ ok: false, reason: `No alias provider answered "${row.want}".` });
      }
    });
  }
});
