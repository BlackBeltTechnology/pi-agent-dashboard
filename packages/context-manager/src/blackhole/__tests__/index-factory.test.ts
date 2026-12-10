// Forked from pi-blackhole v0.5.20 tests/index-factory.test.ts (MIT, © 2026 k0valik).
// @ts-nocheck -- ported upstream test; pi 1.8 / vitest 4 typings are stricter than upstream's pinned pi 1.6.1 (see FORK.md "Test port")
/**
 * Entrypoint wiring test: the factory hands every upstream `register*` function a
 * shim `pi` that only collects, then publishes the collection to the kernel
 * (chassis consumers, the consumer tool, `/context` subcommands) — it never calls
 * the real `pi.on` itself (spec: observational-memory, "Registration follows the kernel").
 *
 * Every sibling module of `index.ts` is mocked so this stays a wiring test —
 * no Pi host, no config file, no network.
 * (Upstream's version asserted the inline-compaction adapter probe, dropped with
 * `om/inline-compaction.ts`, design B2.)
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listConsumers, unregisterConsumers } from "../../chassis.js";
import { consumerTools, getSubcommand, resetExtensionPoints, subcommandNames } from "../../extension-points.js";

const seen: Record<string, ExtensionAPI> = {};
const remember = (name: string) => (pi: ExtensionAPI) => {
  seen[name] = pi;
};

vi.mock("../hooks/before-compact.js", () => ({
  registerBeforeCompactHook: (pi: ExtensionAPI) => {
    seen.beforeCompact = pi;
    pi.on("session_before_compact", () => undefined);
  },
}));
vi.mock("../hooks/compact-failed.js", () => ({ registerCompactFailedHook: remember("compactFailed") }));
vi.mock("../hooks/compaction-context.js", () => ({
  registerCompactionContextHook: (pi: ExtensionAPI) => {
    pi.on("context", () => undefined);
  },
}));
vi.mock("../hooks/cosmetic-output.js", () => ({ registerPreCompactionOutput: remember("cosmetic") }));
vi.mock("../commands/pi-vcc.js", () => ({
  registerPiVccCommand: (pi: ExtensionAPI) => {
    pi.registerCommand("context compact", { handler: async () => {} } as never);
  },
}));
vi.mock("../commands/memory.js", () => ({
  registerMemoryCommand: (pi: ExtensionAPI) => {
    pi.registerCommand("context memory", { handler: async () => {} } as never);
  },
}));
vi.mock("../commands/vcc-recall.js", () => ({ registerVccRecallCommand: remember("recallCommand") }));
vi.mock("../commands/blackhole-export.js", () => ({
  registerBlackholeExportCommand: remember("exportCommand"),
  registerBlackholeExportFlag: (pi: ExtensionAPI) => {
    seen.exportFlag = pi;
    pi.registerFlag("context-export", { type: "string" });
    pi.on("session_start", () => undefined);
  },
}));
vi.mock("../om/consolidation.js", () => ({
  registerConsolidationTrigger: (pi: ExtensionAPI) => {
    pi.on("session_start", () => undefined);
    pi.on("turn_end", () => undefined);
  },
}));
vi.mock("../om/compaction-trigger.js", () => ({
  registerCompactionTrigger: (pi: ExtensionAPI) => {
    seen.compactionTrigger = pi;
    pi.on("agent_start", () => undefined);
    pi.on("turn_end", () => undefined);
    pi.on("agent_before_settle", () => undefined);
  },
}));
vi.mock("../tools/recall.js", () => ({
  registerRecallTool: (pi: ExtensionAPI) => {
    pi.registerTool({ name: "recall", parameters: { type: "object" }, execute: async () => ({}) } as never);
  },
}));
vi.mock("../om/provider-stream.js", () => ({ captureRegisteredProviderStreams: vi.fn() }));
vi.mock("../om/runtime.js", () => ({ Runtime: class Runtime {} }));

function createPiSpy() {
  return {
    on: vi.fn(),
    registerTool: vi.fn(),
    registerCommand: vi.fn(),
    registerFlag: vi.fn(),
    appendEntry: vi.fn(),
  };
}

const reset = (): void => {
  unregisterConsumers("blackhole");
  resetExtensionPoints();
  for (const key of Object.keys(seen)) delete seen[key];
};
beforeEach(reset);
afterEach(reset);

describe("extension factory wiring", () => {
  it("never touches the real pi.on, registerTool or registerCommand; flags go to the real pi", async () => {
    const pi = createPiSpy();
    const { default: factory } = await import("../index.js");
    const handle = await factory(pi as unknown as ExtensionAPI);

    expect(pi.on).not.toHaveBeenCalled();
    expect(pi.registerTool).not.toHaveBeenCalled();
    expect(pi.registerCommand).not.toHaveBeenCalled();
    expect(pi.registerFlag).toHaveBeenCalledWith("context-export", { type: "string" });
    expect(typeof handle.attach).toBe("function");
    for (const shim of Object.values(seen)) expect(shim).not.toBe(pi);
  });

  it("binds every hook body as an owner-blackhole chassis consumer", async () => {
    const { default: factory } = await import("../index.js");
    await factory(createPiSpy() as unknown as ExtensionAPI);

    const mine = listConsumers({}).filter((c) => c.owner === "blackhole");
    expect(mine.map((c) => c.hook).sort()).toEqual(
      [
        "agent_before_settle",
        "agent_start", // index.ts: provider-stream capture + notice-gate reset
        "agent_start", // compaction trigger
        "context",
        "session_before_compact",
        "session_start", // consolidation
        "session_start", // headless export flag
        "turn_end", // consolidation
        "turn_end", // compaction trigger
      ].sort(),
    );
  });

  it("orders the compaction trigger's boundary consumers before every other consumer's", async () => {
    const { default: factory } = await import("../index.js");
    await factory(createPiSpy() as unknown as ExtensionAPI);

    const mine = listConsumers({}).filter((c) => c.owner === "blackhole");
    const boundary = mine.filter((c) => c.hook === "turn_end" || c.hook === "agent_before_settle");
    const lowest = Math.min(...boundary.map((c) => c.order));
    const first = boundary.filter((c) => c.order === lowest);
    expect(first.map((c) => c.hook).sort()).toEqual(["agent_before_settle", "turn_end"]);
    // the other turn_end consumer (consolidation) keeps its registration order, after the trigger's
    const turnEnd = mine.filter((c) => c.hook === "turn_end").map((c) => c.order);
    expect(turnEnd).toHaveLength(2);
    expect(Math.min(...turnEnd)).toBe(lowest);
    expect(Math.max(...turnEnd)).toBeGreaterThan(lowest);
    // non-boundary hooks of the trigger keep upstream's registration order (index.ts's agent_start first)
    const agentStart = mine.filter((c) => c.hook === "agent_start").map((c) => c.order);
    expect(agentStart).toEqual([...agentStart].sort((a, b) => a - b));
    expect(Math.min(...agentStart)).toBeGreaterThan(lowest);
  });

  it("hands `recall` to the kernel's tool lifecycle and the commands to /context", async () => {
    const { default: factory } = await import("../index.js");
    await factory(createPiSpy() as unknown as ExtensionAPI);

    expect(consumerTools().map((t) => [t.owner, t.def.name])).toEqual([["blackhole", "recall"]]);
    expect(subcommandNames()).toEqual(["status", "compact", "memory"]);
    expect(getSubcommand("compact")).toBeTypeOf("function");
  });

  it("replaces its earlier registration when the factory runs again (a /reload)", async () => {
    const { default: factory } = await import("../index.js");
    await factory(createPiSpy() as unknown as ExtensionAPI);
    const before = listConsumers({}).filter((c) => c.owner === "blackhole").length;
    await factory(createPiSpy() as unknown as ExtensionAPI);

    expect(listConsumers({}).filter((c) => c.owner === "blackhole")).toHaveLength(before);
    expect(consumerTools()).toHaveLength(1);
  });
});
