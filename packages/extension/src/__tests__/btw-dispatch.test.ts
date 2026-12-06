/**
 * `btw_command` through the bridge dispatcher: the prompt allowance, and the
 * independence of side-thread Stop and main abort.
 * test-plan #E18 #E19 #X4 #X5 (tasks 3.20, 3.21, 3.56, 3.57). See change: add-btw-side-thread.
 */
import { describe, expect, it, vi } from "vitest";
import { createCommandHandler } from "../command-handler.js";
import { createInboundLimits } from "../inbound-limits.js";
import { makeStubInstance } from "./helpers/bridge-instance-stub.js";
import { deferred, makeBtwHarness, tick } from "./helpers/btw-harness.js";

vi.mock("../bridge.js", () => {
  throw new Error("bridge.ts (the entry point) was loaded by an extracted handler module");
});
vi.mock("../provider-register.js", () => ({
  reloadProviders: vi.fn(async () => ({ added: [], removed: [], changed: [] })),
  buildProviderCatalogue: vi.fn(() => []),
  toModelInfo: vi.fn((m: unknown) => m),
}));
vi.mock("../model-refresh.js", () => ({ refreshAfterCredentialsReload: vi.fn(async () => {}) }));

const dispatchModule = import("../bridge-handlers/dispatch.js");

function setup(rate = "30/10", extra: Record<string, unknown> = {}) {
  const h = makeBtwHarness();
  h.addMain("user", "main request");
  h.ctl.hydrate();
  const limits = createInboundLimits({ env: { PI_DASHBOARD_BRIDGE_PROMPT_RATE: rate }, now: () => 0 });
  const stub = makeStubInstance({ inboundLimits: limits, btw: h.ctl, pathGate: { onServerMessage: vi.fn(() => false) }, polling: { gitTracker: null }, prStatus: { refresh: vi.fn() }, mcpRegistrar: { onMinted: vi.fn() }, ...extra } as never);
  const run = async (msg: Record<string, unknown>) =>
    (await dispatchModule).handleInboundMessage(stub.inst, { sessionId: "S1", ...msg } as never);
  const feedbacks = () =>
    stub.connection.send.mock.calls
      .map((c) => c[0])
      .filter((m) => m?.type === "event_forward" && m.event?.eventType === "command_feedback")
      .map((m) => m.event.data as { command: string; status: string; message: string });
  return { h, limits, stub, run, feedbacks };
}

describe("rate bound (E18, E19)", () => {
  it("E18: 30 asks are answered at 30/10; the 31st is refused naming the limit and makes no model call", async () => {
    const { h, run, feedbacks } = setup("30/10");
    for (let i = 0; i < 30; i++) {
      await run({ type: "btw_command", op: "ask", text: `q${i}` });
      await h.ctl.whenIdle(); // dispatch is detached: await each answer's completion
    }
    expect(h.streamSimple).toHaveBeenCalledTimes(30);
    expect(feedbacks()).toEqual([]);
    await run({ type: "btw_command", op: "ask", text: "q31" });
    expect(h.streamSimple).toHaveBeenCalledTimes(30);
    const fb = feedbacks();
    expect(fb).toHaveLength(1);
    expect(fb[0]).toMatchObject({ command: "btw_command", status: "error" });
    expect(fb[0].message).toContain("30");
    expect(h.lastState().notice?.code).toBe("rate_limited");
  });

  it("E19: with the allowance exhausted only the model-calling ops are refused; inject-prepare and clear still work", async () => {
    const { h, stub, run, feedbacks } = setup("30/10");
    // thread with 2 done turns (spent through the controller, then exhaust the bucket)
    await h.ask("Q1");
    await h.ask("Q2");
    while (stub.inst.inboundLimits.takePrompt(stub.inst.shared)) {
      /* drain */
    }
    const calls = h.streamSimple.mock.calls.length;

    // inject prepare: no model call → no allowance → a draft
    await run({ type: "btw_command", op: "handoff_prepare", mode: "inject" });
    const draft = h.lastState().draft;
    expect(draft?.mode).toBe("inject");

    const refused = [
      { op: "ask", text: "q" },
      { op: "new", text: "a question" },
      { op: "handoff_prepare", mode: "summarize" },
      { op: "handoff_confirm", handoffId: draft?.handoffId },
    ];
    for (const cmd of refused) await run({ type: "btw_command", ...cmd });
    expect(feedbacks()).toHaveLength(4);
    expect(feedbacks().every((f) => f.command === "btw_command" && f.status === "error")).toBe(true);
    expect(h.streamSimple.mock.calls.length).toBe(calls);
    expect(h.sendUserMessage).not.toHaveBeenCalled();
    expect(h.records().filter((r) => r.kind === "handoff")).toHaveLength(0);

    await run({ type: "btw_command", op: "clear" });
    expect(h.records().at(-1)?.kind).toBe("cleared");
    expect(feedbacks()).toHaveLength(4); // clear drew nothing and was not refused
  });

  it("a btw_command for another session id is ignored", async () => {
    const { h, run } = setup();
    await run({ type: "btw_command", sessionId: "OTHER", op: "ask", text: "q" });
    expect(h.streamSimple).not.toHaveBeenCalled();
  });
});

describe("serialized inbound pump is never held by a side-thread call (F21/F22 regression)", () => {
  it("btw_command ask dispatch settles while the side answer is still streaming, so a later abort is processed", async () => {
    const { h, run } = setup();
    h.setStreaming(true);
    h.queue({ deltas: ["abc"], hold: deferred() });
    let settled = false;
    const dispatched = run({ type: "btw_command", op: "ask", text: "q" }).then(() => { settled = true; });
    for (let i = 0; i < 5; i++) await tick();
    expect(settled).toBe(true);
    await dispatched;
    for (let i = 0; i < 5 && h.ctl.snapshot().inFlight?.partial !== "abc"; i++) await tick();
    expect(h.ctl.snapshot().inFlight?.partial).toBe("abc");
    await run({ type: "btw_command", op: "abort" });
    await h.ctl.whenIdle();
    expect(h.streamCalls[0].options.signal.aborted).toBe(true);
    expect(h.records().find((r) => r.kind === "turn")).toMatchObject({ status: "stopped", answer: "abc" });
  });

  it("send_prompt '/btw q' settles while the side answer is still streaming", async () => {
    const { h } = setup();
    h.queue({ deltas: ["abc"], hold: deferred() });
    const pi = { sendUserMessage: vi.fn(), getCommands: vi.fn().mockReturnValue([]), on: vi.fn() };
    const handler = createCommandHandler(pi as never, "S1", { eventSink: vi.fn(), btw: h.ctl });
    let settled = false;
    const handled = Promise.resolve(handler.handle({ type: "send_prompt", sessionId: "S1", text: "/btw q" } as never)).then(() => { settled = true; });
    for (let i = 0; i < 5; i++) await tick();
    expect(settled).toBe(true);
    await handled;
    expect(h.streamSimple).toHaveBeenCalledTimes(1);
    expect(pi.sendUserMessage).not.toHaveBeenCalled();
  });
});

describe("abort independence (X4, X5)", () => {
  function withMainAbort() {
    const abort = vi.fn();
    const s = setup("30/10");
    const pi = { sendUserMessage: vi.fn(), getCommands: vi.fn().mockReturnValue([]), on: vi.fn() };
    const commandHandler = createCommandHandler(pi as never, "S1", { eventSink: vi.fn(), abort, btw: s.h.ctl });
    s.stub.inst.commandHandler = commandHandler as never;
    return { ...s, abort };
  }

  it("X4: side Stop ('btw_command abort') ends the side turn as stopped and never calls the main abort", async () => {
    const { h, run, abort } = withMainAbort();
    h.setStreaming(true);
    h.queue({ deltas: ["abc"], hold: deferred() });
    const turn = run({ type: "btw_command", op: "ask", text: "q" });
    await tick();
    await run({ type: "btw_command", op: "abort" });
    await turn;
    expect(h.streamCalls[0].options.signal.aborted).toBe(true);
    expect(h.records().find((r) => r.kind === "turn")).toMatchObject({ status: "stopped", answer: "abc" });
    expect(abort).not.toHaveBeenCalled();
  });

  it("X5: the main session's abort does not touch the running side turn — it ends done", async () => {
    const { h, run, abort } = withMainAbort();
    h.setStreaming(true);
    const hold = deferred();
    h.queue({ deltas: ["full answer"], hold });
    const turn = run({ type: "btw_command", op: "ask", text: "q" });
    await tick();
    await run({ type: "abort" }); // main abort via the real command handler
    expect(abort).toHaveBeenCalledTimes(1);
    expect(h.streamCalls[0].options.signal.aborted).toBe(false);
    hold.resolve();
    await turn;
    await h.ctl.whenIdle();
    expect(h.records().find((r) => r.kind === "turn")).toMatchObject({ status: "done", answer: "full answer" });
  });
});
