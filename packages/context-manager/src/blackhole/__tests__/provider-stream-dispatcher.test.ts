// Part of the pi-blackhole fork; not upstream code.
/**
 * B9 / test-plan #X3: `providerIdleTimeoutMs` reads undici's global dispatcher
 * through `Symbol.for("undici.globalDispatcher.1|2")`, a Node internal. When
 * neither symbol is set the OM worker stream must still run, with no idle
 * timeout applied and nothing thrown.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runObserver } from "../om/agents/observer/agent.js";
import { createProviderFetch } from "../om/provider-stream.js";

const SYMBOLS = [Symbol.for("undici.globalDispatcher.1"), Symbol.for("undici.globalDispatcher.2")];

function fakeAgentLoop(onConfig: (config: any) => void): any {
  return ((_prompts: any[], _context: any, config: any) => ({
    async *[Symbol.asyncIterator]() {
      // No streaming events needed.
    },
    result: async () => {
      onConfig(config);
      return {};
    },
  })) as any;
}

const baseArgs = {
  model: {} as any,
  apiKey: "test",
  priorReflections: [],
  priorObservations: [],
  chunk: "[Source entry id: entry-a]\nUser asked for a memory update.",
  allowedSourceEntryIds: ["entry-a"],
  sourceEntryTimestamps: { "entry-a": "2026-05-02 10:30" },
};

describe("undici dispatcher absent (providerIdleTimeoutMs set)", () => {
  const saved = new Map<symbol, unknown>();

  beforeEach(() => {
    for (const sym of SYMBOLS) {
      saved.set(sym, (globalThis as Record<symbol, unknown>)[sym]);
      // Node defines these non-configurable (cannot be deleted); undefined is "unset".
      (globalThis as Record<symbol, unknown>)[sym] = undefined;
    }
  });

  afterEach(() => {
    for (const sym of SYMBOLS) {
      (globalThis as Record<symbol, unknown>)[sym] = saved.get(sym);
    }
  });

  it("createProviderFetch degrades to no idle timeout without throwing", () => {
    expect(() => createProviderFetch(120_000)).not.toThrow();
    expect(createProviderFetch(120_000)).toBeUndefined();
  });

  it("the observer worker stream runs and its loop config carries no provider fetch", async () => {
    let seen: any = "unset";
    await expect(
      runObserver({
        ...baseArgs,
        agentLoop: fakeAgentLoop((config) => {
          seen = config;
        }),
        providerIdleTimeoutMs: 120_000,
      }),
    ).resolves.not.toThrow();
    expect(seen).not.toBe("unset");
    expect(seen.fetch).toBeUndefined();
  });

  it("control: with a dispatcher present the idle-timeout fetch is applied", () => {
    (globalThis as Record<symbol, unknown>)[SYMBOLS[1]] = { dispatch: () => true };
    expect(createProviderFetch(120_000)).toBeTypeOf("function");
  });
});
