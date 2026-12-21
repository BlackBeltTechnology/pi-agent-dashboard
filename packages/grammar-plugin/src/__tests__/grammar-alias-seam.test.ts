/**
 * Grammar `llm.role` alias refs over the host `model.aliases` facade (change:
 * extract-roles-from-core, P4):
 *  - B8 (4.11): the grammar plugin registered BEFORE any alias provider; the
 *    provider registers `@fast → anthropic/h` afterwards; a check calls the LLM
 *    with `anthropic/h` (the facade is looked up per check, never captured).
 *  - B9 (4.12, grammar half): no provider → "model role unassigned" naming
 *    `@fast`, no LLM call. (Automation half: automation-plugin
 *    `model-resolver-alias.test.ts`.)
 * Seam: S-aliases, through the plugin's real `registerPlugin(ctx)` + route.
 */
import { createAliasProviderRegistry, createPluginServiceRegistry } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { MODEL_ALIASES_SERVICE } from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";
import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMapServerAliasProvider } from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { DEFAULT_GRAMMAR } from "../grammar-config.js";
import registerPlugin from "../server/index.js";

afterEach(() => vi.restoreAllMocks());

async function boot() {
  const services = createPluginServiceRegistry({ warn: () => {} });
  const aliases = createAliasProviderRegistry({ log: () => {}, warn: () => {} });
  services.set(MODEL_ALIASES_SERVICE, aliases.facade);
  const finds: string[][] = [];
  const streamed: unknown[] = [];
  const app = Fastify();
  await registerPlugin({
    fastify: app,
    modelRuntime: {
      getModelRegistry: async () => ({
        find: async (provider: string, id: string) => {
          finds.push([provider, id]);
          return { provider, id };
        },
        getApiKeyAndHeaders: async () => ({ apiKey: "k", headers: {} }),
      }),
      streamSimple: (opts: { model: unknown }) => {
        streamed.push(opts.model);
        return (async function* () {
          yield { type: "done", message: { content: [{ type: "text", text: '{"correctedText":"ok","suggestions":[]}' }] } };
        })();
      },
    },
    getPluginConfig: () => ({ ...DEFAULT_GRAMMAR, enabled: true, llm: { role: "@fast" } }),
    updatePluginConfig: async () => {},
    consume: <T>(name: string) => services.get<T>(name),
    logger: { info: () => {}, warn: () => {}, error: () => {} },
    onShutdown: () => () => {},
  } as never);
  await app.ready();
  const check = async () => {
    const res = await app.inject({ method: "POST", url: "/api/grammar/check", payload: { text: "this is a sentence" } });
    return res.json() as { success?: boolean; error?: string; code?: string };
  };
  return { app, aliases, finds, streamed, check };
}

describe("grammar alias refs over model.aliases", () => {
  it("B8: provider registered after the plugin is used on the next check", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { app, aliases, finds, streamed, check } = await boot();
    aliases.register("roles", createMapServerAliasProvider(() => ({ fast: "anthropic/h" })));
    const out = await check();
    expect(JSON.stringify(out)).not.toMatch(/model role .* has no model assigned|model_role_unassigned/);
    expect(finds).toEqual([["anthropic", "h"]]);
    expect(streamed).toEqual([{ provider: "anthropic", id: "h" }]);
    await app.close();
  });

  it("B9 (grammar half): no provider → model role unassigned naming @fast, no LLM call", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { app, finds, streamed, check } = await boot();
    const out = await check();
    expect(JSON.stringify(out)).toContain("grammar model role @fast has no model assigned");
    expect(finds).toEqual([]);
    expect(streamed).toEqual([]);
    await app.close();
  });
});
