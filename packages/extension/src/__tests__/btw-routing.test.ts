/**
 * Command-routing step 8b: `/btw` and `/btw:<sub>` send_prompt text goes to the
 * side-thread controller — before the multi-line passthrough, extension dispatch
 * and steer / follow-up buffering.
 * test-plan #E1 #E2 #E3 #E4 #E5 #E7 #E8 #E9 #E15 #X13 (tasks 3.9–3.13, 3.15–3.18, 3.63).
 * See change: add-btw-side-thread.
 */
import type { ServerToExtensionMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCommandHandler } from "../command-handler.js";
import { makeBtwHarness } from "./helpers/btw-harness.js";

function createMockPi(commands: Array<{ name: string; source: string }> = []) {
  return {
    sendMessage: vi.fn(),
    sendUserMessage: vi.fn(),
    getCommands: vi.fn().mockReturnValue(commands),
    setSessionName: vi.fn(),
    getSessionName: vi.fn(),
    on: vi.fn(),
    exec: vi.fn(),
    events: { emit: vi.fn() },
  };
}

const prompt = (text: string, extra: Record<string, unknown> = {}): ServerToExtensionMessage =>
  ({ type: "send_prompt", sessionId: "s1", text, ...extra }) as ServerToExtensionMessage;

const feedbackOf = (sink: ReturnType<typeof vi.fn>) =>
  sink.mock.calls
    .map((c) => c[0])
    .filter((m) => m?.type === "event_forward" && m.event?.eventType === "command_feedback")
    .map((m) => m.event.data as { command: string; status: string; message: string });

afterEach(() => {
  delete process.env.PI_EXT_TEAM_TOOLS;
});

describe("step 8b routing", () => {
  it("E1: /btwx is NOT a side-thread command — the controller is not called and the text reaches step 10", async () => {
    const pi = createMockPi();
    const handlePrompt = vi.fn();
    const handler = createCommandHandler(pi as never, "s1", { eventSink: vi.fn(), btw: { handlePrompt } });
    await handler.handle(prompt("/btwx hello"));
    expect(handlePrompt).not.toHaveBeenCalled();
    expect(pi.sendUserMessage).toHaveBeenCalledTimes(1);
    expect(pi.sendUserMessage.mock.calls[0][0]).toBe("/btwx hello");
  });

  it("E2: unknown subcommands (`/btw:frobnicate`, `/btw:`) are refused — no model call, no send, no record", async () => {
    const h = makeBtwHarness();
    h.ctl.hydrate();
    const pi = createMockPi();
    const sink = vi.fn();
    const handler = createCommandHandler(pi as never, "s1", { eventSink: sink, btw: h.ctl });
    for (const text of ["/btw:frobnicate", "/btw:"]) await handler.handle(prompt(text));
    expect(feedbackOf(sink).map((f) => f.message)).toEqual(["unknown side-thread command", "unknown side-thread command"]);
    expect(h.streamSimple).not.toHaveBeenCalled();
    expect(pi.sendUserMessage).not.toHaveBeenCalled();
    expect(h.appendEntry).not.toHaveBeenCalled();
  });

  it("E3: a REST-origin multi-line `/btw` question goes whole to the controller, never to the main agent", async () => {
    const pi = createMockPi();
    const handlePrompt = vi.fn();
    const sessionPrompt = vi.fn();
    const handler = createCommandHandler(pi as never, "s1", { eventSink: vi.fn(), btw: { handlePrompt }, sessionPrompt });
    await handler.handle(prompt("/btw why this?\nand that?"));
    expect(handlePrompt).toHaveBeenCalledTimes(1);
    expect(handlePrompt.mock.calls[0][0]).toEqual({ kind: "ask", question: "why this?\nand that?" });
    expect(pi.sendUserMessage).not.toHaveBeenCalled();
    expect(sessionPrompt).not.toHaveBeenCalled();
  });

  it("E4: bare `/btw` from a non-browser caller answers with feedback only — no model request, no record", async () => {
    const h = makeBtwHarness();
    h.ctl.hydrate();
    const sink = vi.fn();
    const handler = createCommandHandler(createMockPi() as never, "s1", { eventSink: sink, btw: h.ctl });
    await handler.handle(prompt("/btw"));
    expect(feedbackOf(sink)[0].message).toContain("opens in the dashboard");
    expect(h.streamSimple).not.toHaveBeenCalled();
    expect(h.appendEntry).not.toHaveBeenCalled();
  });

  it("E5: `/btw` wins over a third-party `btw` command — the handler never reaches extension dispatch", async () => {
    const pi = createMockPi([{ name: "btw", source: "extension" }]);
    const handlePrompt = vi.fn();
    const sessionPrompt = vi.fn();
    const handler = createCommandHandler(pi as never, "s1", { eventSink: vi.fn(), btw: { handlePrompt }, sessionPrompt });
    await handler.handle(prompt("/btw why hold steers?"));
    expect(handlePrompt).toHaveBeenCalledTimes(1);
    expect(handlePrompt.mock.calls[0][0]).toEqual({ kind: "ask", question: "why hold steers?" });
    expect(sessionPrompt).not.toHaveBeenCalled();
    expect(pi.sendUserMessage).not.toHaveBeenCalled();
  });

  it("E7: `/btw` while streaming with delivery steer is neither steered nor queued", async () => {
    const pi = createMockPi();
    const handlePrompt = vi.fn();
    const onSteerBuffered = vi.fn(); // the steer buffer's only entry point
    const onFollowupSent = vi.fn(); // bridgeFollowUp's only entry point
    const handler = createCommandHandler(pi as never, "s1", {
      eventSink: vi.fn(),
      btw: { handlePrompt },
      isStreaming: () => true,
      onSteerBuffered,
      onFollowupSent,
    });
    await handler.handle(prompt("/btw why?", { delivery: "steer" }));
    expect(handlePrompt).toHaveBeenCalledTimes(1);
    expect(onSteerBuffered).not.toHaveBeenCalled();
    expect(onFollowupSent).not.toHaveBeenCalled();
    expect(pi.sendUserMessage).not.toHaveBeenCalled();
  });

  it("E9: an attached image is refused (text-only side thread) — nothing forwarded anywhere", async () => {
    const h = makeBtwHarness();
    h.ctl.hydrate();
    const pi = createMockPi();
    const sink = vi.fn();
    const handler = createCommandHandler(pi as never, "s1", { eventSink: sink, btw: h.ctl });
    await handler.handle(prompt("/btw what is in this screenshot?", { images: [{ type: "image", data: "AAAA", mimeType: "image/png" }] }));
    expect(feedbackOf(sink)[0].message).toContain("text-only");
    expect(h.streamSimple).not.toHaveBeenCalled();
    expect(pi.sendUserMessage).not.toHaveBeenCalled();
  });

  it("E15: team-confined — `/btw` is refused with command_feedback and never sent or asked", async () => {
    process.env.PI_EXT_TEAM_TOOLS = "chat";
    const h = makeBtwHarness();
    h.ctl.hydrate();
    const pi = createMockPi();
    const sink = vi.fn();
    const handler = createCommandHandler(pi as never, "s1", { eventSink: sink, btw: h.ctl });
    await handler.handle(prompt("/btw hi"));
    expect(feedbackOf(sink)).toEqual([{ command: "/btw", status: "error", message: "side thread unavailable" }]);
    expect(pi.sendUserMessage).not.toHaveBeenCalled();
    expect(h.streamSimple).not.toHaveBeenCalled();
  });

  it("E8: a REST `/btw:summarize` while streaming queues only the generated summary, never the raw command", async () => {
    const h = makeBtwHarness();
    h.addMain("user", "main request");
    h.ctl.hydrate();
    h.queue({ deltas: ["A1"] }, { deltas: ["A2"] });
    await h.ask("Q1");
    await h.ask("Q2");
    h.setStreaming(true);
    h.queue({ deltas: ["SUMMARY-X"] });
    const onSteerBuffered = vi.fn();
    const pi = createMockPi();
    const handler = createCommandHandler(pi as never, "s1", {
      eventSink: vi.fn(),
      btw: h.ctl,
      isStreaming: () => true,
      onSteerBuffered,
      onFollowupSent: (text) => h.buffer.push({ text }), // would hold the RAW text if it leaked
    });
    await handler.handle(prompt("/btw:summarize"));
    // The side-thread op is detached from the inbound pump: wait for its completion.
    await vi.waitFor(() => expect(h.buffer.entries()).toHaveLength(1));
    const entries = h.buffer.entries();
    expect(entries).toHaveLength(1);
    expect(entries[0].text).toContain("SUMMARY-X");
    expect(entries[0].text).not.toContain("/btw:summarize");
    expect(onSteerBuffered).not.toHaveBeenCalled();
    const marks = h.records().filter((r) => r.kind === "handoff");
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ mode: "summarize", delivery: "queued" });
    expect(pi.sendUserMessage).not.toHaveBeenCalled();
  });

  it("X13: new bridge + old server — `/btw hi` as send_prompt is handled: command_feedback AND btw_state are sent, nothing reaches the main agent", async () => {
    const h = makeBtwHarness();
    h.ctl.hydrate();
    const pi = createMockPi();
    const sessionPrompt = vi.fn();
    const handler = createCommandHandler(pi as never, "s1", { eventSink: vi.fn(), btw: h.ctl, sessionPrompt });
    await handler.handle(prompt("/btw hi"));
    // The side-thread op is detached from the inbound pump: wait for its completion.
    await vi.waitFor(() => expect(h.lastState()?.thread?.turns[0]?.question).toBe("hi"));
    expect(h.feedback.length).toBeGreaterThanOrEqual(1);
    expect(h.states().length).toBeGreaterThanOrEqual(1);
    expect(pi.sendUserMessage).not.toHaveBeenCalled();
    expect(sessionPrompt).not.toHaveBeenCalled();
    expect(h.lastState().thread?.turns[0].question).toBe("hi");
  });
});
