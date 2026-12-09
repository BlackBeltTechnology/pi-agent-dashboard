// Part of the pi-blackhole fork; not upstream code.
/**
 * `bind.ts`: the shim `pi` collects registrations without touching the real `pi`; `publish()` registers
 * them with the kernel; and when several factory instances live in one process (in-process subagents)
 * each session's events reach its own instance, found by `ctx.sessionManager` (attached by the kernel at
 * `session_start`), with the latest published instance as the fallback for a session that never attached.
 * See change: context-manager-blackhole-fork (task 5.9).
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listConsumers, registerChassis, unregisterConsumers } from "../../chassis.js";
import { consumerTools, getSubcommand, resetExtensionPoints } from "../../extension-points.js";
import { BLACKHOLE_OWNER, BOUNDARY_FIRST, createBinder } from "../bind.js";

afterEach(() => {
  unregisterConsumers(BLACKHOLE_OWNER);
  resetExtensionPoints();
});

const realPi = () => ({ on: vi.fn(), registerTool: vi.fn(), registerCommand: vi.fn(), registerFlag: vi.fn(), getFlag: vi.fn(() => "flag-value") });

/** A factory instance: one shim, a `turn_end` body, a tool and a subcommand that report which instance ran. */
function instance(name: string, log: string[]) {
  const pi = realPi();
  const binder = createBinder(pi as unknown as ExtensionAPI);
  const shim = binder.pi();
  shim.on("turn_end", (() => void log.push(`${name}:turn_end`)) as never);
  shim.registerTool({ name: "recall", parameters: { type: "object" }, execute: async () => (log.push(`${name}:tool`), { content: [] }) } as never);
  shim.registerCommand("context memory", { handler: async () => void log.push(`${name}:memory`) } as never);
  return { pi, binder, handle: binder.publish() };
}

/** The chassis' `turn_end` handler, as pi would call it. */
function chassisTurnEnd(): (event: object, ctx: object) => Promise<unknown> {
  const handlers = new Map<string, (event: object, ctx: object) => Promise<unknown>>();
  registerChassis({ on: (hook, fn) => void handlers.set(hook, fn as never) }, () => true);
  return handlers.get("turn_end") as never;
}

describe("the shim pi", () => {
  it("collects on / registerTool / registerCommand and delegates everything else to the real pi", () => {
    const pi = realPi();
    const shim = createBinder(pi as unknown as ExtensionAPI).pi();
    shim.on("turn_end", (() => {}) as never);
    shim.registerTool({ name: "recall", parameters: {} } as never);
    shim.registerCommand("context memory", { handler: async () => {} } as never);
    shim.registerFlag("context-export", { type: "string" });

    expect(pi.on).not.toHaveBeenCalled();
    expect(pi.registerTool).not.toHaveBeenCalled();
    expect(pi.registerCommand).not.toHaveBeenCalled();
    expect(pi.registerFlag).toHaveBeenCalledWith("context-export", { type: "string" });
    expect(shim.getFlag("context-export")).toBe("flag-value");
  });

  it("refuses an event outside the chassis hooks and a command outside /context", () => {
    const shim = createBinder(realPi() as unknown as ExtensionAPI).pi();
    expect(() => shim.on("tool_execution_start" as never, (() => {}) as never)).toThrow(/not a context-manager chassis hook/);
    expect(() => shim.registerCommand("blackhole", { handler: async () => {} } as never)).toThrow(/must be a \/context subcommand/);
  });

  it("orders the boundary-first shim's boundary hooks first and leaves its other hooks in registration order", () => {
    const binder = createBinder(realPi() as unknown as ExtensionAPI);
    binder.pi().on("turn_end", (() => {}) as never); // order 0
    binder.pi().on("agent_start", (() => {}) as never); // order 1
    binder.boundaryFirstPi().on("agent_start", (() => {}) as never); // order 2: not a boundary hook
    binder.boundaryFirstPi().on("turn_end", (() => {}) as never);
    binder.boundaryFirstPi().on("agent_before_settle", (() => {}) as never);
    binder.publish();

    const mine = listConsumers({}).filter((c) => c.owner === BLACKHOLE_OWNER);
    expect(mine.filter((c) => c.order === BOUNDARY_FIRST).map((c) => c.hook)).toEqual(["turn_end", "agent_before_settle"]);
    expect(mine.filter((c) => c.hook === "agent_start").map((c) => c.order)).toEqual([1, 2]);
    expect(mine.filter((c) => c.hook === "turn_end" && c.order !== BOUNDARY_FIRST).map((c) => c.order)).toEqual([0]);
  });
});

describe("routing across factory instances", () => {
  it("sends a session's events, tool calls and subcommands to the instance attached to it", async () => {
    const log: string[] = [];
    const a = instance("A", log);
    const b = instance("B", log); // the later factory call replaced A's registrations
    const sessionA = {};
    const sessionB = {};
    a.handle.attach(sessionA);
    b.handle.attach(sessionB);
    const turnEnd = chassisTurnEnd();
    const ui = { notify: vi.fn() };

    await turnEnd({ type: "turn_end" }, { sessionManager: sessionA, cwd: "/", ui });
    await turnEnd({ type: "turn_end" }, { sessionManager: sessionB, cwd: "/", ui });
    expect(log).toEqual(["A:turn_end", "B:turn_end"]);

    const tool = consumerTools().find((t) => t.def.name === "recall")?.def as unknown as { execute: (...a: unknown[]) => unknown };
    await tool.execute("id", {}, undefined, undefined, { sessionManager: sessionA });
    await tool.execute("id", {}, undefined, undefined, { sessionManager: sessionB });
    await getSubcommand("memory")?.("", { sessionManager: sessionA } as never);
    await getSubcommand("memory")?.("", { sessionManager: sessionB } as never);
    expect(log.slice(2)).toEqual(["A:tool", "B:tool", "A:memory", "B:memory"]);
  });

  it("falls back to the latest published instance for a session that never attached", async () => {
    const log: string[] = [];
    instance("A", log);
    instance("B", log);
    await chassisTurnEnd()({ type: "turn_end" }, { sessionManager: {}, cwd: "/", ui: { notify: vi.fn() } });
    expect(log).toEqual(["B:turn_end"]);
  });

  it("registers one consumer set however many instances were published", () => {
    const log: string[] = [];
    instance("A", log);
    instance("B", log);
    const tools = consumerTools().filter((t) => t.owner === BLACKHOLE_OWNER);
    expect(tools).toHaveLength(1);
  });
});
