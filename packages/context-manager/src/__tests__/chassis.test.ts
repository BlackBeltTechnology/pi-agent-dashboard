// Chassis composition (test-plan #E8): `tool_result` consumers at orders 10 and 20
// each append a line and return `details` (replace semantics); `tool_call` stops at
// the first block. Also: ascending order whatever the bind order, replace-by-owner,
// the bound-before-event rule, other hooks, and nothing dispatched unless `active`.
// See change: context-manager-kernel (task 5.1).
import { describe, expect, it } from "vitest";
import { bindConsumers, type Consumer, listConsumers } from "../chassis.js";
import { binder, kernelExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";

const env = useKernelEnv();

const text = (event: Record<string, unknown>): string =>
  (event.content as { text: string }[]).map((c) => c.text).join("|");
const append =
  (line: string, details: unknown) =>
  (event: Record<string, unknown>): unknown => ({
    content: [{ type: "text", text: `${text(event)}|${line}` }],
    details: { ...(event.details as object), [line]: details },
  });
const resultEvent = {
  toolName: "read",
  toolCallId: "c1",
  input: {},
  content: [{ type: "text", text: "base" }],
  details: { orig: true },
  isError: false,
};

describe("chassis composition (E8)", () => {
  it("tool_result: order 10 then 20 whatever the bind order; details = the order-20 return", async () => {
    const seen: string[] = [];
    const c = (order: number): Consumer => ({
      hook: "tool_result",
      order,
      fn: (event) => {
        seen.push(`${order}:${text(event)}`);
        return order === 20 ? { content: [{ type: "text", text: `${text(event)}|line-20` }], details: { by: 20 } } : append("line-10", 10)(event);
      },
    });
    const fake = createFakePi({
      cwd: env.cwd,
      extensions: [kernelExtension(env.loadDir), binder("o", () => [c(20), c(10)])],
    });
    await fake.start();
    const result = await fake.toolResult(resultEvent);
    expect(text(result as Record<string, unknown>)).toBe("base|line-10|line-20");
    expect(result?.details).toEqual({ by: 20 });
    expect(seen).toEqual(["10:base", "20:base|line-10"]); // the next consumer sees the updated result
  });

  it("tool_result: no consumer returns anything → pi sees no modification", async () => {
    const fake = createFakePi({
      cwd: env.cwd,
      extensions: [kernelExtension(env.loadDir), binder("o", () => [{ hook: "tool_result", order: 1, fn: () => undefined }])],
    });
    await fake.start();
    expect(await fake.toolResult(resultEvent)).toBeUndefined();
  });

  it("tool_call: dispatch stops at the first block", async () => {
    const called: string[] = [];
    const fake = createFakePi({
      cwd: env.cwd,
      extensions: [
        kernelExtension(env.loadDir),
        binder("o", () => [
          { hook: "tool_call", order: 20, fn: () => void called.push("20") },
          { hook: "tool_call", order: 10, fn: () => (called.push("10"), { block: true, reason: "no" }) },
          { hook: "tool_call", order: 30, fn: () => (called.push("30"), { block: true, reason: "later" }) },
        ]),
      ],
    });
    await fake.start();
    expect(await fake.toolCall({ toolName: "bash", toolCallId: "c1", input: {} })).toEqual({ block: true, reason: "no" });
    expect(called).toEqual(["10"]);
  });

  it("tool_call: a non-blocking return is passed on to pi, the next consumer still runs", async () => {
    const called: string[] = [];
    const fake = createFakePi({
      cwd: env.cwd,
      extensions: [
        kernelExtension(env.loadDir),
        binder("o", () => [
          { hook: "tool_call", order: 1, fn: () => (called.push("1"), undefined) },
          { hook: "tool_call", order: 2, fn: () => (called.push("2"), { note: true }) },
        ]),
      ],
    });
    await fake.start();
    expect(await fake.toolCall({ toolName: "bash", toolCallId: "c1", input: {} })).toEqual({ note: true });
    expect(called).toEqual(["1", "2"]);
  });

  it("equal orders keep registration order; consumers of two owners interleave by order", async () => {
    const called: string[] = [];
    const mk = (tag: string, order: number): Consumer => ({ hook: "tool_call", order, fn: () => void called.push(tag) });
    const fake = createFakePi({
      cwd: env.cwd,
      extensions: [kernelExtension(env.loadDir), binder("a", () => [mk("a5", 5), mk("a5b", 5), mk("a50", 50)]), binder("b", () => [mk("b10", 10)])],
    });
    await fake.start();
    await fake.toolCall({ toolName: "bash", toolCallId: "c1", input: {} });
    expect(called).toEqual(["a5", "a5b", "b10", "a50"]);
  });

  it("the other hooks are dispatched to their consumers with the event and ctx", async () => {
    const seen: string[] = [];
    const mk = (hook: Consumer["hook"]): Consumer => ({
      hook,
      order: 1,
      fn: (event, ctx) => void seen.push(`${hook}:${String(event.type)}:${typeof (ctx as { cwd: string }).cwd}`),
    });
    const fake = createFakePi({
      cwd: env.cwd,
      extensions: [kernelExtension(env.loadDir), binder("o", () => [mk("turn_start"), mk("before_agent_start"), mk("session_shutdown")])],
    });
    await fake.start();
    await fake.turnStart();
    await fake.beforeAgentStart({ messageType: "user", prompt: "hi" });
    await fake.emit("session_shutdown", { reason: "quit" });
    expect(seen).toEqual([
      "turn_start:turn_start:string",
      "before_agent_start:before_agent_start:string",
      "session_shutdown:session_shutdown:string",
    ]);
  });
});

describe("registration (replace-by-owner, bound-before-event)", () => {
  it("binding an owner again replaces all of its previous entries", () => {
    const sm = {};
    const noop = () => undefined;
    bindConsumers(sm, "a", [
      { hook: "tool_call", order: 1, fn: noop },
      { hook: "tool_result", order: 1, fn: noop },
    ]);
    bindConsumers(sm, "b", [{ hook: "tool_result", order: 2, fn: noop }]);
    bindConsumers(sm, "a", [{ hook: "tool_result", order: 3, fn: noop }]);
    expect(listConsumers(sm)).toEqual([
      { owner: "b", hook: "tool_result", order: 2 },
      { owner: "a", hook: "tool_result", order: 3 },
    ]);
  });

  it("an owner that binds during an event is not dispatched for it; from the next event on it is", async () => {
    const called: string[] = [];
    const fake = createFakePi({
      cwd: env.cwd,
      extensions: [
        kernelExtension(env.loadDir),
        binder("first", () => [
          {
            hook: "tool_call",
            order: 1,
            fn: (_event, ctx) => {
              called.push("first");
              bindConsumers((ctx as { sessionManager: object }).sessionManager, "late", [
                { hook: "tool_call", order: 2, fn: () => void called.push("late") },
              ]);
            },
          },
        ]),
      ],
    });
    await fake.start();
    await fake.toolCall({ toolName: "bash", toolCallId: "c1", input: {} });
    expect(called).toEqual(["first"]);
    await fake.toolCall({ toolName: "bash", toolCallId: "c2", input: {} });
    expect(called).toEqual(["first", "first", "late"]);
  });

  it("an owner that replaces itself during an event leaves that event's snapshot intact", async () => {
    const called: string[] = [];
    const fake = createFakePi({
      cwd: env.cwd,
      extensions: [
        kernelExtension(env.loadDir),
        binder("o", () => [
          {
            hook: "tool_call",
            order: 1,
            fn: (_event, ctx) => {
              called.push("a");
              bindConsumers((ctx as { sessionManager: object }).sessionManager, "o", []);
            },
          },
          { hook: "tool_call", order: 2, fn: () => void called.push("b") },
        ]),
      ],
    });
    await fake.start();
    await fake.toolCall({ toolName: "bash", toolCallId: "c1", input: {} });
    expect(called).toEqual(["a", "b"]);
    await fake.toolCall({ toolName: "bash", toolCallId: "c2", input: {} });
    expect(called).toEqual(["a", "b"]);
  });
});

describe("dispatch only while active", () => {
  it("a refused session dispatches nothing", async () => {
    const called: string[] = [];
    const oldPkg = {
      name: "ctx",
      sourceInfo: { source: "npm:context-mode@1.0.0" },
      factory: (pi: unknown) =>
        (pi as { registerTool: (t: unknown) => void }).registerTool({ name: "ctx_execute", description: "x", parameters: {} }),
    };
    const fake = createFakePi({
      cwd: env.cwd,
      extensions: [oldPkg, kernelExtension(env.loadDir), binder("o", () => [{ hook: "tool_call", order: 1, fn: () => void called.push("x") }])],
    });
    await fake.start();
    await fake.toolCall({ toolName: "bash", toolCallId: "c1", input: {} });
    expect(called).toEqual([]);
  });
});
