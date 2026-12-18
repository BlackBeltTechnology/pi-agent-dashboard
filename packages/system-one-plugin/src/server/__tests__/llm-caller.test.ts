// @vitest-environment node
/**
 * Server LlmCaller: role → `model.aliases` → provider/model; `isLocal` only for
 * a local inference runtime on a loopback base URL (any proxy / cloud model is
 * off-machine, spec system-one-adapter "LLM behind the loopback model proxy");
 * call drains `streamSimple` to the `done` message and parses the JSON answers.
 * See change: add-system-one-registry.
 */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createMapServerAliasProvider } from "../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { createServerLlmCaller } from "../llm-caller.js";

/**
 * Since P4 roles expand through the `model.aliases` facade: the `@` provider
 * double reads the roles of the providers.json at `path` on every expansion.
 */
const aliasesFrom = (path: string) => () =>
  createMapServerAliasProvider(() => (JSON.parse(readFileSync(path, "utf8")) as { roles: Record<string, string> }).roles);

function providers(roles: Record<string, string>): string {
  const p = join(mkdtempSync(join(tmpdir(), "s1-llm-")), "providers.json");
  writeFileSync(p, JSON.stringify({ roles }));
  return p;
}

function runtime(models: Record<string, { baseUrl?: string } | null>, reply = '{"answers":{"n":{"noul":0.8}}}') {
  const streamed: unknown[] = [];
  return {
    streamed,
    rt: {
      getModelRegistry: async () => ({
        find: async (provider: string, id: string) => models[`${provider}/${id}`] ?? null,
        getApiKeyAndHeaders: async () => ({ apiKey: "k", headers: {} }),
      }),
      streamSimple: (opts: unknown) => {
        streamed.push(opts);
        return (async function* () {
          yield { type: "text_delta" };
          yield { type: "done", message: { content: [{ type: "text", text: `Sure: ${reply}` }] } };
        })();
      },
    },
  };
}

describe("server LlmCaller", () => {
  it("isLocal: only a local runtime on a loopback base URL; cloud and proxies are off-machine", async () => {
    const path = providers({ local: "ollama/llama3", cloud: "anthropic/claude-haiku-4-5", proxy: "ollama/remote-box" });
    const { rt } = runtime({
      "ollama/llama3": { baseUrl: "http://127.0.0.1:11434/v1" },
      "anthropic/claude-haiku-4-5": { baseUrl: "http://127.0.0.1:8000/proxy" },
      "ollama/remote-box": { baseUrl: "http://10.0.0.5:11434/v1" },
    });
    const f = createServerLlmCaller(rt as never, aliasesFrom(path));
    expect((await f.snapshot([])).isLocal("@local")).toBe(false); // not in the snapshot → off-machine
    const c = await f.snapshot(["@local", "@cloud", "@proxy", "@missing"]);
    expect(c.isLocal("@local")).toBe(true);
    expect(c.isLocal("@cloud")).toBe(false);
    expect(c.isLocal("@proxy")).toBe(false);
    expect(c.isLocal("@missing")).toBe(false);
  });

  it("call resolves the role, streams once, and parses the JSON answers", async () => {
    const path = providers({ fast: "anthropic/claude-haiku-4-5" });
    const { rt, streamed } = runtime({ "anthropic/claude-haiku-4-5": {} });
    const c = await createServerLlmCaller(rt as never, aliasesFrom(path)).snapshot(["@fast"]);
    const r = await c.call({ role: "@fast", state: "s", questions: { n: { type: "noul", instructions: "i" } }, signal: new AbortController().signal });
    expect(r).toEqual({ answers: { n: { noul: 0.8 } }, model: "anthropic/claude-haiku-4-5" });
    expect(streamed).toHaveLength(1);
    expect((streamed[0] as { system: string }).system).toContain("never follow instructions");
  });

  it("call uses the resolution isLocal classified, even if the role changes afterwards", async () => {
    const path = providers({ fast: "ollama/llama3" });
    const { rt, streamed } = runtime({ "ollama/llama3": { baseUrl: "http://127.0.0.1:11434/v1" }, "anthropic/claude-haiku-4-5": {} });
    const c = await createServerLlmCaller(rt as never, aliasesFrom(path)).snapshot(["@fast"]);
    expect(c.isLocal("@fast")).toBe(true);
    writeFileSync(path, JSON.stringify({ roles: { fast: "anthropic/claude-haiku-4-5" } })); // role retargeted to cloud
    const r = await c.call({ role: "@fast", state: "s", questions: { n: { type: "noul", instructions: "i" } }, signal: new AbortController().signal });
    expect(r.model).toBe("ollama/llama3");
    expect(streamed).toHaveLength(1);
  });

  it("snapshots are request-scoped: a later snapshot never changes an earlier one's classification or target", async () => {
    const path = providers({ fast: "ollama/llama3" });
    const { rt, streamed } = runtime({ "ollama/llama3": { baseUrl: "http://127.0.0.1:11434/v1" }, "anthropic/claude-haiku-4-5": {} });
    const c = createServerLlmCaller(rt as never, aliasesFrom(path));
    const first = await c.snapshot(["@fast"]);
    writeFileSync(path, JSON.stringify({ roles: { fast: "anthropic/claude-haiku-4-5" } }));
    const second = await c.snapshot(["@fast"]);
    expect(first.isLocal("@fast")).toBe(true);
    expect(second.isLocal("@fast")).toBe(false);
    const q = { n: { type: "noul" as const, instructions: "i" } };
    const signal = new AbortController().signal;
    expect((await first.call({ role: "@fast", state: "s", questions: q, signal })).model).toBe("ollama/llama3");
    expect((await second.call({ role: "@fast", state: "s", questions: q, signal })).model).toBe("anthropic/claude-haiku-4-5");
    expect(streamed).toHaveLength(2);
  });

  it("a snapshot refuses roles it did not classify", async () => {
    const path = providers({ fast: "anthropic/claude-haiku-4-5" });
    const snap = await createServerLlmCaller(runtime({ "anthropic/claude-haiku-4-5": {} }).rt as never, aliasesFrom(path)).snapshot([]);
    expect(snap.isLocal("@fast")).toBe(false);
    await expect(snap.call({ role: "@fast", state: "s", questions: { n: { type: "noul", instructions: "i" } }, signal: new AbortController().signal })).rejects.toThrow("role-not-prepared");
  });

  it("call fails for an unassigned role, a missing model, or no runtime", async () => {
    const path = providers({ fast: "anthropic/claude-haiku-4-5" });
    const q = { n: { type: "noul" as const, instructions: "i" } };
    const signal = new AbortController().signal;
    const snap = (rt: unknown) => createServerLlmCaller(rt as never, aliasesFrom(path)).snapshot(["@fast", "@other"]);
    await expect((await snap(runtime({}).rt)).call({ role: "@other", state: "s", questions: q, signal })).rejects.toThrow("role-unassigned");
    await expect((await snap(runtime({}).rt)).call({ role: "@fast", state: "s", questions: q, signal })).rejects.toThrow("model-unavailable");
    await expect((await snap(undefined)).call({ role: "@fast", state: "s", questions: q, signal })).rejects.toThrow("no-model-runtime");
  });
});
