// Part of the pi-blackhole fork; not upstream code.
/**
 * `context` replay through the chassis (design B7, tasks 4.22 / 4.30; test-plan #E23): the fork's
 * append-only replay (`registerCompactionContextHook`) bound as the `context` consumer returns exactly
 * the messages the upstream handler returns when called directly on the same input.
 */
import { afterEach, describe, expect, it } from "vitest";
import { registerChassis, registerConsumer, unregisterConsumers } from "../../chassis.js";
import { buildAppendOnlyDetails } from "../core/compaction-chain.js";
import { registerCompactionContextHook } from "../hooks/compaction-context.js";

type Handler = (event: any, ctx: any) => unknown;

/** Upstream's own call: the hook registered on a plain `pi`. */
function directHandler(): Handler {
  let handler: Handler | undefined;
  registerCompactionContextHook({ on: (_n: string, h: Handler) => void (handler = h) } as never, { config: { debugLog: false }, ensureConfig: () => {} } as never);
  return handler!;
}

/** The chassis: the kernel's one `pi.on("context")`, with the fork's hook bound as a load-time consumer. */
function chassisHandler(): Handler {
  const handlers = new Map<string, Handler>();
  registerChassis({ on: (n: string, h: Handler) => void handlers.set(n, h) } as never, () => true);
  unregisterConsumers("blackhole");
  const shim = {
    on: (hook: never, handler: Handler) => registerConsumer({ hook, owner: "blackhole", order: 0, handler }),
  };
  registerCompactionContextHook(shim as never, { config: { debugLog: false }, ensureConfig: () => {} } as never);
  return handlers.get("context")!;
}

afterEach(() => unregisterConsumers("blackhole"));

const chain = (firstKept: string) =>
  buildAppendOnlyDetails({
    branchEntries: [],
    manualRebase: false,
    freshSummary: "[Goal]\nfirst",
    aggregateSummary: "[Goal]\nfirst",
    trailingSummary: "current tail",
    currentCoverage: { firstCoveredEntryId: "m1", lastCoveredEntryId: "m2", firstKeptEntryId: firstKept, sourceMessageCount: 2 },
    tokensBefore: 1000,
    sections: ["Goal"],
    previousSummaryUsed: false,
  }).details;

const messages = () => [
  { role: "compactionSummary", summary: "complete fallback", tokensBefore: 1000, timestamp: 10 },
  { role: "user", content: "raw tail", timestamp: 20 },
];

describe("E23: the context consumer through the chassis", () => {
  it("an append-mode compaction chain: the messages are byte-equal to the upstream handler's output", async () => {
    const branch = [{ id: "c1", type: "compaction", timestamp: 10, summary: "complete fallback", firstKeptEntryId: "m3", details: chain("m3") }];
    const ctx = { sessionManager: { getBranch: () => branch } };
    const upstream = (await directHandler()({ messages: messages() }, ctx)) as { messages: unknown[] };
    const viaChassis = (await chassisHandler()({ messages: messages() }, ctx)) as { messages: unknown[] };
    expect(upstream.messages).toHaveLength(3); // the replay really replaced the fallback summary
    expect(JSON.stringify(viaChassis)).toBe(JSON.stringify(upstream));
  });

  it("a self-retaining entry (firstKeptEntryId = its own id) replays like upstream's empty sentinel", async () => {
    const entry = (firstKept: string) => ({ id: "c1", type: "compaction", timestamp: 10, summary: "complete fallback", firstKeptEntryId: firstKept, details: chain("") });
    const ctxFor = (e: unknown) => ({ sessionManager: { getBranch: () => [e] } });
    const sentinel = await chassisHandler()({ messages: messages() }, ctxFor(entry("")));
    const retained = await chassisHandler()({ messages: messages() }, ctxFor(entry("c1")));
    expect(JSON.stringify(retained)).toBe(JSON.stringify(sentinel));
  });

  it("nothing to replay, or a projection that cannot be proved safe: no override, like upstream (and no throw through the chassis)", async () => {
    const plain = { sessionManager: { getBranch: () => [{ id: "u1", type: "message", message: { role: "user", content: "x" } }] } };
    const broken = { sessionManager: { getBranch: () => { throw new Error("branch unavailable"); } } };
    for (const ctx of [plain, broken]) {
      const upstream = await directHandler()({ messages: messages() }, ctx);
      const viaChassis = await chassisHandler()({ messages: messages() }, ctx);
      expect(upstream).toBeUndefined();
      expect(viaChassis).toBeUndefined();
    }
  });
});
