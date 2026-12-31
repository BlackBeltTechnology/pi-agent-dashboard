import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ServerToExtensionMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDashboardExecEnv, createCommandHandler, isTeamConfinedSession, parseSendPrompt, tryExecSlashTemplate } from "../command-handler.js";
import { RetryTracker } from "../retry-tracker.js";
import { readBridgeSource } from "./helpers/bridge-source.js";

// Mock the tool registry so `!`/`!!` bash resolution is deterministic
// across hosts. `bashMock` is mutated per-test to simulate found / missing.
// See change: register-bash-and-tool-install-help.
const registryMock = vi.hoisted(() => ({
  bash: { ok: true, path: "/usr/bin/bash" } as { ok: boolean; path: string | null },
}));
vi.mock("@blackbelt-technology/pi-dashboard-shared/tool-registry/index.js", () => ({
  getDefaultRegistry: () => ({
    resolve: (name: string) =>
      name === "bash"
        ? {
            name: "bash",
            ok: registryMock.bash.ok,
            path: registryMock.bash.path,
            source: registryMock.bash.ok ? "system" : null,
            tried: [],
            resolvedAt: 0,
          }
        : { name, ok: false, path: null, source: null, tried: [], resolvedAt: 0 },
  }),
}));

/**
 * @structural-pin bridge.ts cannot be instantiated in a test; the fallback expansion call site and slash-dispatch wiring are pinned in text
 */
describe("CommandHandler", () => {
  function createMockPi() {
    return {
      sendMessage: vi.fn(),
      sendUserMessage: vi.fn(),
      getCommands: vi.fn().mockReturnValue([
        { name: "test", description: "Test cmd", source: "extension" as const },
      ]),
      setSessionName: vi.fn(),
      getSessionName: vi.fn(),
      on: vi.fn(),
      exec: vi.fn(),
    };
  }

  it("should call sendUserMessage on send_prompt when idle", async () => {
    const pi = createMockPi();
    const handler = createCommandHandler(pi as any, "s1");

    const msg: ServerToExtensionMessage = {
      type: "send_prompt",
      sessionId: "s1",
      text: "Hello agent",
    };

    await handler.handle(msg);

    expect(pi.sendUserMessage).toHaveBeenCalledWith("Hello agent", { deliverAs: "followUp" });
  });

  // Team sessions (add-team-plugin D7): host-action prompts bypass the tool_call guard, so they are refused.
  describe("team-confined sessions (PI_EXT_TEAM_TOOLS)", () => {
    afterEach(() => {
      process.env.PI_EXT_TEAM_TOOLS = undefined;
      delete process.env.PI_EXT_TEAM_TOOLS;
    });

    it("refuses bash / slash / reload / new / model / shutdown / mgmt prompts; plain text still flows", async () => {
      process.env.PI_EXT_TEAM_TOOLS = "chat";
      const pi = createMockPi();
      const execSpy = vi.fn();
      (pi as any).exec = execSpy;
      const shutdown = vi.fn();
      const reload = vi.fn();
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { eventSink, shutdown, reload });
      for (const text of ["!cat ~/.ssh/id_rsa", "!!id", "/reload", "/new", "/quit", "/model a/b", "/some-extension-command arg"]) {
        await handler.handle({ type: "send_prompt", sessionId: "s1", text } as ServerToExtensionMessage);
      }
      expect(execSpy).not.toHaveBeenCalled();
      expect(shutdown).not.toHaveBeenCalled();
      expect(reload).not.toHaveBeenCalled();
      expect(pi.sendUserMessage).not.toHaveBeenCalled();
      expect(eventSink).toHaveBeenCalledWith({ type: "prompt_received", sessionId: "s1", fresh: false });
      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "just a question" } as ServerToExtensionMessage);
      expect(pi.sendUserMessage).toHaveBeenCalledWith("just a question", { deliverAs: "followUp" });
    });

    it("an unconfined (non-team) session keeps every route", () => {
      expect(isTeamConfinedSession({})).toBe(false);
      expect(isTeamConfinedSession({ PI_EXT_TEAM_TOOLS: "files" })).toBe(true);
    });
  });

  // Non-turn commands never produce a user message_start, so the bridge settles
  // any optimistic idle pendingPrompt with `prompt_received {fresh:false}` (drop)
  // instead of letting it hang to the 30s timeout.
  // See change: optimistic-prompt-progress (CodeRabbit follow-up).
  it("emits prompt_received{fresh:false} for a non-turn command (bash)", async () => {
    const pi = createMockPi();
    const eventSink = vi.fn();
    const handler = createCommandHandler(pi as any, "s1", { eventSink });

    await handler.handle({ type: "send_prompt", sessionId: "s1", text: "!ls" } as ServerToExtensionMessage);

    expect(eventSink).toHaveBeenCalledWith(
      expect.objectContaining({ type: "prompt_received", sessionId: "s1", fresh: false }),
    );
  });

  it("retry_session triggers a non-user custom turn", async () => {
    const pi = createMockPi();
    const handler = createCommandHandler(pi as any, "s1");

    await handler.handle({ type: "retry_session", sessionId: "s1" } as ServerToExtensionMessage);

    expect(pi.sendMessage).toHaveBeenCalledOnce();
    expect(pi.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ customType: "pi-dashboard:retry", display: false }),
      { triggerTurn: true },
    );
    expect(pi.sendUserMessage).not.toHaveBeenCalled();
  });

  // test-plan #7: an un-upgraded client still sends the /__dashboard_retry
  // send_prompt sentinel; the bridge routes it to the SAME retry dispatch and
  // never replays it as a user message. Deprecated alias, kept for the
  // version-skew window. See change:
  // replace-dashboard-retry-command-with-protocol-message.
  it("#7 legacy /__dashboard_retry sentinel still triggers a retry, no user replay", async () => {
    const pi = createMockPi();
    const handler = createCommandHandler(pi as any, "s1");

    await handler.handle({
      type: "send_prompt",
      sessionId: "s1",
      text: "/__dashboard_retry",
    } as ServerToExtensionMessage);

    expect(pi.sendMessage).toHaveBeenCalledOnce();
    expect(pi.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ customType: "pi-dashboard:retry", display: false }),
      { triggerTurn: true },
    );
    expect(pi.sendUserMessage).not.toHaveBeenCalled();
  });

  // test-plan #6: the manual retry disarms the RetryTracker chain before the
  // re-drive so its native agent_start is never mapped onto the auto-retry
  // counter surface.
  it("#6 retry_session disarms the retry chain before dispatch", async () => {
    const pi = createMockPi();
    const disarmRetryChain = vi.fn();
    const handler = createCommandHandler(pi as any, "s1", { disarmRetryChain });

    await handler.handle({ type: "retry_session", sessionId: "s1" } as ServerToExtensionMessage);

    expect(disarmRetryChain).toHaveBeenCalledOnce();
    expect(pi.sendMessage).toHaveBeenCalledOnce();
  });

  // test-plan #4: a SYNCHRONOUS throw from pi.sendMessage surfaces as a single
  // auto_retry_end{success:false, attempt:0}; no agent_start, not classified as
  // an abort.
  it("#4 retry_session sync dispatch failure emits auto_retry_end", async () => {
    const pi = createMockPi();
    pi.sendMessage.mockImplementation(() => {
      throw new Error("retry dispatch failed");
    });
    const eventSink = vi.fn();
    const handler = createCommandHandler(pi as any, "s1", { eventSink });

    await expect(
      handler.handle({ type: "retry_session", sessionId: "s1" } as ServerToExtensionMessage),
    ).resolves.toBeUndefined();

    const failures = eventSink.mock.calls.filter(
      ([m]) => m?.event?.eventType === "auto_retry_end",
    );
    expect(failures).toHaveLength(1); // exactly one — sync path must not also hit .catch()
    expect(eventSink).toHaveBeenCalledWith({
      type: "event_forward",
      sessionId: "s1",
      event: {
        eventType: "auto_retry_end",
        timestamp: expect.any(Number),
        data: { success: false, attempt: 0, finalError: "retry dispatch failed" },
      },
    });
  });

  // test-plan #5: pi.sendMessage is async at runtime; an ASYNC rejection must
  // ALSO emit auto_retry_end via the .catch() path (not only the sync
  // try/catch), or the dispatch failure strands the retry surface.
  it("#5 retry_session async rejection also emits auto_retry_end", async () => {
    const pi = createMockPi();
    pi.sendMessage.mockImplementation(() => Promise.reject(new Error("async boom")));
    const eventSink = vi.fn();
    const handler = createCommandHandler(pi as any, "s1", { eventSink });

    await handler.handle({ type: "retry_session", sessionId: "s1" } as ServerToExtensionMessage);
    // Drain the microtask queue so the .catch() handler runs.
    await new Promise((r) => setTimeout(r, 0));

    const failures = eventSink.mock.calls.filter(
      ([m]) => m?.event?.eventType === "auto_retry_end",
    );
    expect(failures).toHaveLength(1); // exactly one — async path must not also hit sync try/catch
    expect(eventSink).toHaveBeenCalledWith({
      type: "event_forward",
      sessionId: "s1",
      event: {
        eventType: "auto_retry_end",
        timestamp: expect.any(Number),
        data: { success: false, attempt: 0, finalError: "async boom" },
      },
    });
  });

  // test-plan #10: a retry_session that lands while the session streams (guard
  // bypassed) degrades to a single pi dispatch — pi queues it internally; the
  // bridge never double-dispatches or corrupts state.
  it("#10 retry_session while streaming dispatches exactly once", async () => {
    const pi = createMockPi();
    const eventSink = vi.fn();
    const handler = createCommandHandler(pi as any, "s1", {
      eventSink,
      isStreaming: () => true,
    });

    await handler.handle({ type: "retry_session", sessionId: "s1" } as ServerToExtensionMessage);

    expect(pi.sendMessage).toHaveBeenCalledOnce();
    expect(pi.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ customType: "pi-dashboard:retry", display: false }),
      { triggerTurn: true },
    );
    // No failure event on a successful (queued) dispatch.
    expect(eventSink).not.toHaveBeenCalledWith(
      expect.objectContaining({
        event: expect.objectContaining({ eventType: "auto_retry_end" }),
      }),
    );
  });

  it("should ignore messages for different sessionIds", async () => {
    const pi = createMockPi();
    const handler = createCommandHandler(pi as any, "s1");

    const msg: ServerToExtensionMessage = {
      type: "send_prompt",
      sessionId: "s2",
      text: "Hello",
    };

    await handler.handle(msg);
    expect(pi.sendUserMessage).not.toHaveBeenCalled();
  });

  it("should send images with valid mimeType via sendUserMessage", async () => {
    const pi = createMockPi();
    const handler = createCommandHandler(pi as any, "s1");

    await handler.handle({
      type: "send_prompt",
      sessionId: "s1",
      text: "check this",
      images: [
        { type: "image", data: "abc123", mimeType: "image/png" },
      ],
    });

    expect(pi.sendUserMessage).toHaveBeenCalledWith([
      { type: "text", text: "check this" },
      { type: "image", data: "abc123", mimeType: "image/png" },
    ], { deliverAs: "followUp" });
  });

  it("should drop images with invalid mimeType and send text only", async () => {
    const pi = createMockPi();
    const handler = createCommandHandler(pi as any, "s1");

    await handler.handle({
      type: "send_prompt",
      sessionId: "s1",
      text: "check this",
      images: [
        { type: "image", data: "abc123", mimeType: "image/bmp" },
      ],
    });

    // Invalid mimeType → dropped, sends text only
    expect(pi.sendUserMessage).toHaveBeenCalledWith("check this", { deliverAs: "followUp" });
  });

  it("should drop images with undefined or null mimeType", async () => {
    const pi = createMockPi();
    const handler = createCommandHandler(pi as any, "s1");

    await handler.handle({
      type: "send_prompt",
      sessionId: "s1",
      text: "check this",
      images: [
        { type: "image", data: "abc123", mimeType: undefined as any },
        { type: "image", data: "abc123", mimeType: null as any },
      ],
    });

    expect(pi.sendUserMessage).toHaveBeenCalledWith("check this", { deliverAs: "followUp" });
  });

  it("should drop images with empty or non-string data", async () => {
    const pi = createMockPi();
    const handler = createCommandHandler(pi as any, "s1");

    await handler.handle({
      type: "send_prompt",
      sessionId: "s1",
      text: "check this",
      images: [
        { type: "image", data: "", mimeType: "image/png" },
      ],
    });

    expect(pi.sendUserMessage).toHaveBeenCalledWith("check this", { deliverAs: "followUp" });
  });

  it("should drop non-object image entries", async () => {
    const pi = createMockPi();
    const handler = createCommandHandler(pi as any, "s1");

    await handler.handle({
      type: "send_prompt",
      sessionId: "s1",
      text: "check this",
      images: [null as any, "bad" as any],
    });

    expect(pi.sendUserMessage).toHaveBeenCalledWith("check this", { deliverAs: "followUp" });
  });

  it("should keep valid images and drop invalid ones", async () => {
    const pi = createMockPi();
    const handler = createCommandHandler(pi as any, "s1");

    await handler.handle({
      type: "send_prompt",
      sessionId: "s1",
      text: "check this",
      images: [
        { type: "image", data: "good", mimeType: "image/jpeg" },
        { type: "image", data: "bad", mimeType: "image/bmp" },
        { type: "image", data: "also-good", mimeType: "image/webp" },
      ],
    });

    expect(pi.sendUserMessage).toHaveBeenCalledWith([
      { type: "text", text: "check this" },
      { type: "image", data: "good", mimeType: "image/jpeg" },
      { type: "image", data: "also-good", mimeType: "image/webp" },
    ], { deliverAs: "followUp" });
  });

  it("should handle rename_session by calling setSessionName and returning confirmation", async () => {
    const pi = createMockPi();
    const handler = createCommandHandler(pi as any, "s1");

    const result = await handler.handle({
      type: "rename_session",
      sessionId: "s1",
      name: "My New Name",
    });

    expect(pi.setSessionName).toHaveBeenCalledWith("My New Name");
    expect(result).toEqual({
      type: "session_name_update",
      sessionId: "s1",
      name: "My New Name",
    });
  });

  it("should call shutdown option when shutdown message received", async () => {
    const pi = createMockPi();
    const shutdown = vi.fn();
    const handler = createCommandHandler(pi as any, "s1", { shutdown });

    await handler.handle({ type: "shutdown", sessionId: "s1" } as ServerToExtensionMessage);
    expect(shutdown).toHaveBeenCalled();
  });

  it("should not crash when shutdown called without option", async () => {
    const pi = createMockPi();
    const handler = createCommandHandler(pi as any, "s1");

    // Should not throw
    await handler.handle({ type: "shutdown", sessionId: "s1" } as ServerToExtensionMessage);
  });

  it("should call abort option when abort message received", async () => {
    const pi = createMockPi();
    const abort = vi.fn();
    const handler = createCommandHandler(pi as any, "s1", { abort });

    await handler.handle({ type: "abort", sessionId: "s1" } as ServerToExtensionMessage);
    expect(abort).toHaveBeenCalled();
  });

  it("should not crash when abort called without option", async () => {
    const pi = createMockPi();
    const handler = createCommandHandler(pi as any, "s1");

    // Should not throw
    await handler.handle({ type: "abort", sessionId: "s1" } as ServerToExtensionMessage);
  });

  it("abort schedules persistent-abort retries (rawAbort) until isIdle returns true", async () => {
    // Persistent-abort scheduler uses rawAbort (not the full wrapper) for
    // repeated 200ms ticks. See change:
    // unify-status-banner-and-terminal-limit-stop.
    vi.useFakeTimers();
    const pi = createMockPi();
    const abort = vi.fn();
    const rawAbort = vi.fn();
    let idleAfter = 3; // become idle after 3 polls
    const isIdle = vi.fn(() => --idleAfter <= 0);
    const isStreaming = vi.fn(() => true); // stays streaming, only isIdle gates
    const handler = createCommandHandler(pi as any, "s1", { abort, rawAbort, isIdle, isStreaming, eventSink: vi.fn() });

    await handler.handle({ type: "abort", sessionId: "s1" } as ServerToExtensionMessage);
    expect(abort).toHaveBeenCalledOnce();   // wrapper-abort: exactly once
    expect(rawAbort).not.toHaveBeenCalled(); // ticks haven't fired yet

    // Advance through the persistent-abort schedule. Each 200ms tick
    // checks streaming transition, then isIdle, then calls rawAbort.
    vi.advanceTimersByTime(200); // tick 1: idleAfter 3→2, rawAbort
    vi.advanceTimersByTime(200); // tick 2: idleAfter 2→1, rawAbort
    vi.advanceTimersByTime(200); // tick 3: idleAfter 1→0, isIdle true, no rawAbort, scheduler stops
    vi.advanceTimersByTime(1000); // no more rawAborts

    expect(abort.mock.calls.length).toBe(1);     // wrapper still only once
    expect(rawAbort.mock.calls.length).toBe(2);  // 2 ticks before isIdle returned true
    vi.useRealTimers();
  });

  it("persistent-abort scheduler stops after 2 seconds even if never idle", async () => {
    vi.useFakeTimers();
    const pi = createMockPi();
    const abort = vi.fn();
    const rawAbort = vi.fn();
    const isIdle = vi.fn(() => false);            // never idle
    const isStreaming = vi.fn(() => true);        // stays streaming
    const handler = createCommandHandler(pi as any, "s1", { abort, rawAbort, isIdle, isStreaming, eventSink: vi.fn() });

    await handler.handle({ type: "abort", sessionId: "s1" } as ServerToExtensionMessage);

    vi.advanceTimersByTime(2500); // safely past 2s cap
    // Wrapper-abort: exactly once. Raw-abort: ~10 ticks (2000ms / 200ms).
    expect(abort.mock.calls.length).toBe(1);
    const rawCalls = rawAbort.mock.calls.length;
    expect(rawCalls).toBeGreaterThanOrEqual(9);
    expect(rawCalls).toBeLessThanOrEqual(10);

    // Past cap, no more calls
    const before = rawAbort.mock.calls.length;
    vi.advanceTimersByTime(1000);
    expect(rawAbort.mock.calls.length).toBe(before);
    vi.useRealTimers();
  });

  it("persistent-abort scheduler stops on isAgentStreaming true→false transition", async () => {
    // See change: unify-status-banner-and-terminal-limit-stop. Once pi's
    // agent_end has flipped streaming off, the scheduler must stop —
    // continuing would risk aborting a fresh user re-send.
    vi.useFakeTimers();
    const pi = createMockPi();
    const abort = vi.fn();
    const rawAbort = vi.fn();
    let streaming = true;
    const isStreaming = vi.fn(() => streaming);
    const isIdle = vi.fn(() => false); // isIdle never reports idle
    const handler = createCommandHandler(pi as any, "s1", { abort, rawAbort, isIdle, isStreaming, eventSink: vi.fn() });

    await handler.handle({ type: "abort", sessionId: "s1" } as ServerToExtensionMessage);
    expect(abort).toHaveBeenCalledOnce();

    vi.advanceTimersByTime(200); // tick 1: still streaming, rawAbort fires
    vi.advanceTimersByTime(200); // tick 2: still streaming, rawAbort fires
    expect(rawAbort.mock.calls.length).toBe(2);

    // pi's agent_end flips streaming off
    streaming = false;

    vi.advanceTimersByTime(200); // tick 3: streaming transitioned, scheduler stops
    vi.advanceTimersByTime(2000); // no more rawAborts even past the 2s cap
    expect(rawAbort.mock.calls.length).toBe(2);
    vi.useRealTimers();
  });

  it("abort synthesizes auto_retry_end event without finalError after invoking abort callback", async () => {
    // The hardcoded "Aborted by user" finalError placeholder was removed.
    // The synth still fires (to clear retryState) but no longer sets
    // SessionState.lastError to a misleading string — the real provider
    // error surfaces via pi's subsequent agent_end / orderer synth.
    // See change: unify-status-banner-and-terminal-limit-stop.
    const pi = createMockPi();
    const tracker = new RetryTracker();
    tracker.observeMessageEnd("s1", { role: "assistant", stopReason: "error", errorMessage: "503" });
    const calls: Array<{ name: string; arg?: unknown }> = [];
    const abort = vi.fn(() => {
      tracker.noteAbort("s1");
      calls.push({ name: "abort" });
    });
    const eventSink = vi.fn((m: unknown) => {
      // The callback must have installed cancellation before the optimistic
      // retry-end reaches the wire. Late provider events cannot reopen it.
      tracker.observeMessageEnd("s1", { role: "assistant", stopReason: "error", errorMessage: "late" });
      calls.push({ name: "eventSink", arg: m });
    });
    const handler = createCommandHandler(pi as any, "s1", { abort, eventSink });

    await handler.handle({ type: "abort", sessionId: "s1" } as ServerToExtensionMessage);

    expect(abort).toHaveBeenCalledOnce();
    expect(tracker.isRetrying("s1")).toBe(false);
    expect(eventSink).toHaveBeenCalledOnce();
    // Order: abort() first, then synthesized event
    expect(calls[0]!.name).toBe("abort");
    expect(calls[1]!.name).toBe("eventSink");
    const evt = (calls[1]!.arg as any);
    expect(evt.type).toBe("event_forward");
    expect(evt.sessionId).toBe("s1");
    expect(evt.event.eventType).toBe("auto_retry_end");
    expect(evt.event.data).toEqual({ success: false, attempt: -1 });
    expect(evt.event.data.finalError).toBeUndefined();
    expect(typeof evt.event.timestamp).toBe("number");
  });

  it("should handle request_commands message", async () => {
    const pi = createMockPi();
    const handler = createCommandHandler(pi as any, "s1");

    const msg: ServerToExtensionMessage = {
      type: "request_commands",
      sessionId: "s1",
    };

    const result = await handler.handle(msg);
    expect(pi.getCommands).toHaveBeenCalled();
    expect(result).toBeDefined();
    expect(result?.type).toBe("commands_list");
  });

  it("request_commands sends no flow list and never probes pi-flows (plugin-owned catalog)", async () => {
    const pi = createMockPi();
    const emit = vi.fn();
    (pi as any).events = { emit };
    const eventSink = vi.fn();
    const handler = createCommandHandler(pi as any, "s1", { eventSink });

    const result = await handler.handle({ type: "request_commands", sessionId: "s1" });
    expect(result?.type).toBe("commands_list");
    expect(eventSink).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalledWith("flow:list-flows", expect.anything());
  });

  it("should filter hidden commands (starting with __) from commands list", async () => {
    const pi = createMockPi();
    pi.getCommands.mockReturnValue([
      { name: "test", description: "Test cmd", source: "extension" as const },
      { name: "__dashboard", source: "extension" as const },
      { name: "__internal", source: "extension" as const },
      { name: "review", description: "Review", source: "prompt" as const },
    ]);
    const handler = createCommandHandler(pi as any, "s1");

    const result = await handler.handle({ type: "request_commands", sessionId: "s1" });
    expect(result?.type).toBe("commands_list");
    const commands = (result as any).commands;
    expect(commands).toHaveLength(2);
    expect(commands.map((c: any) => c.name)).toEqual(["test", "review"]);
  });

  it("should handle list_sessions gracefully when SessionManager is unavailable", async () => {
    const pi = createMockPi();
    const handler = createCommandHandler(pi as any, "s1");

    const result = await handler.handle({
      type: "list_sessions",
      sessionId: "s1",
      cwd: "/some/path",
    } as any);

    // Should return empty array on import failure
    expect(result).toBeDefined();
    expect(result!.type).toBe("sessions_list");
    expect((result as any).sessions).toEqual([]);
  });

  it("should use sessionId getter for dynamic session ID", async () => {
    const pi = createMockPi();
    let currentId = "s1";
    const handler = createCommandHandler(pi as any, () => currentId);

    // Message for s1 should work
    await handler.handle({ type: "send_prompt", sessionId: "s1", text: "hello" });
    expect(pi.sendUserMessage).toHaveBeenCalledWith("hello", { deliverAs: "followUp" });

    pi.sendUserMessage.mockClear();

    // Change the session ID
    currentId = "s2";

    // Now message for s1 should be ignored
    await handler.handle({ type: "send_prompt", sessionId: "s1", text: "ignored" });
    expect(pi.sendUserMessage).not.toHaveBeenCalled();

    // And message for s2 should work
    await handler.handle({ type: "send_prompt", sessionId: "s2", text: "accepted" });
    expect(pi.sendUserMessage).toHaveBeenCalledWith("accepted", { deliverAs: "followUp" });
  });

  describe("command routing", () => {
    it("should route !!command as silent bash execution", async () => {
      const pi = createMockPi();
      const exec = vi.fn().mockResolvedValue({ stdout: "output", stderr: "", code: 0, killed: false, truncated: false });
      (pi as any).exec = exec;
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { eventSink });

      registryMock.bash = { ok: true, path: "/usr/bin/bash" };
      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "!!ls -la" });

      // Spawns the registry-resolved absolute path, not the literal "sh".
      expect(exec).toHaveBeenCalledWith("/usr/bin/bash", ["-c", "ls -la"], expect.objectContaining({ timeout: 30000 }));
      expect(pi.sendUserMessage).not.toHaveBeenCalled();
      expect(eventSink).toHaveBeenCalledWith(expect.objectContaining({
        type: "event_forward",
        event: expect.objectContaining({
          eventType: "bash_output",
          data: expect.objectContaining({ command: "ls -la", excludeFromContext: true }),
        }),
      }));
    });

    it("should route !command as bash execution + LLM send", async () => {
      const pi = createMockPi();
      const exec = vi.fn().mockResolvedValue({ stdout: "file.txt", stderr: "", code: 0, killed: false, truncated: false });
      (pi as any).exec = exec;
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { eventSink });

      registryMock.bash = { ok: true, path: "/usr/bin/bash" };
      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "!ls" });

      expect(exec).toHaveBeenCalledWith("/usr/bin/bash", ["-c", "ls"], expect.objectContaining({ timeout: 30000 }));
      expect(pi.sendUserMessage).toHaveBeenCalled();
      expect(eventSink).toHaveBeenCalledWith(expect.objectContaining({
        type: "event_forward",
        event: expect.objectContaining({
          eventType: "bash_output",
          data: expect.objectContaining({ command: "ls", excludeFromContext: false }),
        }),
      }));
    });

    // test-plan #E10: single-bang idle send carries exactly { deliverAs: "followUp" }.
    // See change: update-pi-core-1-3-adopt-apis (design D3).
    it("E10: !git status sends `$ git status…` once with exactly { deliverAs: \"followUp\" }", async () => {
      const pi = createMockPi();
      (pi as any).exec = vi.fn().mockResolvedValue({ stdout: "hi", stderr: "", code: 0, killed: false, truncated: false });
      const handler = createCommandHandler(pi as any, "s1", { eventSink: vi.fn() });

      registryMock.bash = { ok: true, path: "/usr/bin/bash" };
      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "!git status" });

      expect(pi.sendUserMessage).toHaveBeenCalledTimes(1);
      const [message, options] = pi.sendUserMessage.mock.calls[0];
      expect(message).toMatch(/^\$ git status\nhi/);
      expect(options).toStrictEqual({ deliverAs: "followUp" });
    });

    // test-plan #E11: pi >= 1.2 is busy while a run starts, and a prompt() on a
    // busy session without `streamingBehavior` is rejected.
    it("E11: !ls on a streaming session is never sent without deliverAs", async () => {
      const pi = createMockPi();
      (pi as any).exec = vi.fn().mockResolvedValue({ stdout: "hi", stderr: "", code: 0, killed: false, truncated: false });
      const rejected: unknown[] = [];
      pi.sendUserMessage.mockImplementation((_content: unknown, options?: { deliverAs?: string }) => {
        if (!options?.deliverAs) rejected.push(_content);
      });
      const handler = createCommandHandler(pi as any, "s1", {
        eventSink: vi.fn(),
        isStreaming: () => true,
      });

      registryMock.bash = { ok: true, path: "/usr/bin/bash" };
      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "!ls" });

      expect(pi.sendUserMessage).toHaveBeenCalledTimes(1);
      expect(pi.sendUserMessage.mock.calls[0][1]).toStrictEqual({ deliverAs: "followUp" });
      expect(rejected).toEqual([]);
    });

    // test-plan #E12: the silent paths still never reach the LLM.
    it("E12: !!ls stays silent (bash_output only, no sendUserMessage)", async () => {
      const pi = createMockPi();
      (pi as any).exec = vi.fn().mockResolvedValue({ stdout: "out", stderr: "", code: 0, killed: false, truncated: false });
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { eventSink });

      registryMock.bash = { ok: true, path: "/usr/bin/bash" };
      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "!!ls" });

      expect(pi.sendUserMessage).not.toHaveBeenCalled();
      expect(eventSink).toHaveBeenCalledWith(expect.objectContaining({
        event: expect.objectContaining({ eventType: "bash_output" }),
      }));
    });

    // test-plan #X1: compaction rejects every prompt path; the output card must
    // still render and the handler must settle.
    it("X1: a sendUserMessage that throws (compaction) still emits bash_output and resolves", async () => {
      const pi = createMockPi();
      (pi as any).exec = vi.fn().mockResolvedValue({ stdout: "out", stderr: "", code: 0, killed: false, truncated: false });
      pi.sendUserMessage.mockImplementation(() => {
        throw new Error("Cannot submit a prompt while compaction is in progress");
      });
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { eventSink });

      registryMock.bash = { ok: true, path: "/usr/bin/bash" };
      await expect(
        handler.handle({ type: "send_prompt", sessionId: "s1", text: "!ls" }),
      ).resolves.not.toThrow();

      expect(eventSink).toHaveBeenCalledWith(expect.objectContaining({
        type: "event_forward",
        event: expect.objectContaining({
          eventType: "bash_output",
          data: expect.objectContaining({ output: expect.stringContaining("out"), excludeFromContext: false }),
        }),
      }));
    });

    it("emits a MissingToolError and never spawns when bash is unresolved", async () => {
      // See change: register-bash-and-tool-install-help (task 3.4).
      registryMock.bash = { ok: false, path: null };
      const pi = createMockPi();
      const exec = vi.fn();
      (pi as any).exec = exec;
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { eventSink });

      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "!ls" });

      // Never attempts a spawn, never sends to the LLM.
      expect(exec).not.toHaveBeenCalled();
      expect(pi.sendUserMessage).not.toHaveBeenCalled();
      // Emits exactly one bash_output event carrying the missing-tool payload.
      const bashEvents = eventSink.mock.calls
        .map((c) => c[0] as any)
        .filter((m) => m?.event?.eventType === "bash_output");
      expect(bashEvents).toHaveLength(1);
      expect(bashEvents[0].event.data.missingTool).toEqual({ kind: "missing-tool", toolName: "bash" });
      registryMock.bash = { ok: true, path: "/usr/bin/bash" }; // reset
    });

    it("should fall through for empty bang commands", async () => {
      const pi = createMockPi();
      const handler = createCommandHandler(pi as any, "s1");

      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "!" });
      expect(pi.sendUserMessage).toHaveBeenCalledWith("!", { deliverAs: "followUp" });

      pi.sendUserMessage.mockClear();
      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "!!" });
      expect(pi.sendUserMessage).toHaveBeenCalledWith("!!", { deliverAs: "followUp" });
    });

    it("should route /compact to ctx.compact()", async () => {
      const pi = createMockPi();
      const compact = vi.fn();
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { compact, eventSink });

      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "/compact" });

      expect(compact).toHaveBeenCalledWith(expect.not.objectContaining({ customInstructions: expect.anything() }));
      expect(pi.sendUserMessage).not.toHaveBeenCalled();
      expect(eventSink).toHaveBeenCalledWith(expect.objectContaining({
        type: "event_forward",
        event: expect.objectContaining({
          eventType: "command_feedback",
          data: expect.objectContaining({ command: "/compact", status: "started" }),
        }),
      }));
    });

    it("should route /compact with custom instructions", async () => {
      const pi = createMockPi();
      const compact = vi.fn();
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { compact, eventSink });

      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "/compact summarize only code" });

      expect(compact).toHaveBeenCalledWith(expect.objectContaining({ customInstructions: "summarize only code" }));
    });

    // pi's `ctx.compact()` returns at once and reports the outcome through its callbacks only (issue #1463).
    type CompactCallbacks = { onComplete?: () => void; onError?: (error: Error) => void };
    async function compactFeedback(compact?: (options: CompactCallbacks) => void): Promise<unknown[]> {
      const eventSink = vi.fn();
      const handler = createCommandHandler(createMockPi() as any, "s1", { compact, eventSink });
      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "/compact" });
      return eventSink.mock.calls.map(([msg]) => msg.event).filter((e) => e?.eventType === "command_feedback").map((e) => e.data);
    }
    const compactStarted = { command: "/compact", status: "started" };

    it("reports /compact as completed only when pi calls onComplete", async () => {
      expect(await compactFeedback(() => {})).toEqual([compactStarted]);
      expect(await compactFeedback((o) => o.onComplete?.())).toEqual([compactStarted, { command: "/compact", status: "completed" }]);
    });

    it.each([
      ["pi calls onError", (o: CompactCallbacks) => o.onError?.(new Error("Already compacted"))],
      ["compact throws", () => { throw new Error("Already compacted"); }],
    ])("reports /compact as failed when %s", async (_name, compact) => {
      expect(await compactFeedback(compact)).toEqual([
        compactStarted,
        { command: "/compact", status: "error", message: "Already compacted" },
      ]);
    });

    it("reports /compact as failed when compaction is not available", async () => {
      expect(await compactFeedback(undefined)).toEqual([
        compactStarted,
        { command: "/compact", status: "error", message: "Compaction is not available in this session" },
      ]);
    });

    it("should route /slash commands through sessionPrompt when available", async () => {
      const pi = createMockPi();
      const sessionPrompt = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { sessionPrompt });

      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "/some-command args" });

      expect(sessionPrompt).toHaveBeenCalledWith("/some-command args", undefined, undefined);
      expect(pi.sendUserMessage).not.toHaveBeenCalled();
    });

    it("should emit command_feedback for slash commands", async () => {
      const pi = createMockPi();
      const sessionPrompt = vi.fn();
      const eventSink = vi.fn();
      const reload = vi.fn(async () => ({ ok: true }) as const);
      const handler = createCommandHandler(pi as any, "s1", { sessionPrompt, eventSink, reload });

      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "/reload" });

      expect(eventSink).toHaveBeenCalledWith(expect.objectContaining({
        type: "event_forward",
        event: expect.objectContaining({
          eventType: "command_feedback",
          data: expect.objectContaining({ command: "/reload", status: "completed" }),
        }),
      }));
    });

    it("should NOT emit command_feedback for unrecognized slash commands (no sessionPrompt)", async () => {
      // Per fix-extension-slash-commands-in-dashboard, unrecognized slashes
      // (not extension commands, not bridge-handled) fall through to
      // sendUserMessage with NO command_feedback events. Only registered
      // extension commands emit started/{completed,error}.
      const pi = createMockPi();
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { eventSink });

      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "/some-command" });

      // Slash fallback forwards delivery (default 'followUp'). See change: add-steering-message.
      expect(pi.sendUserMessage).toHaveBeenCalledWith("/some-command", { deliverAs: "followUp" });
      const feedbackCalls = eventSink.mock.calls.filter(
        (c) => (c[0] as any)?.event?.eventType === "command_feedback",
      );
      expect(feedbackCalls).toHaveLength(0);
    });

    it("should fallback to sendUserMessage when sessionPrompt is not available for slash commands", async () => {
      const pi = createMockPi();
      const handler = createCommandHandler(pi as any, "s1");

      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "/some-command args" });

      expect(pi.sendUserMessage).toHaveBeenCalledWith("/some-command args", { deliverAs: "followUp" });
    });

    it("should route /quit to shutdown", async () => {
      const pi = createMockPi();
      const shutdown = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { shutdown });

      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "/quit" });

      expect(shutdown).toHaveBeenCalled();
      expect(pi.sendUserMessage).not.toHaveBeenCalled();
    });

    it("should route /exit to shutdown", async () => {
      const pi = createMockPi();
      const shutdown = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { shutdown });

      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "/exit" });

      expect(shutdown).toHaveBeenCalled();
      expect(pi.sendUserMessage).not.toHaveBeenCalled();
    });

    // test-plan #E11 — `/quit`, `/exit` and the server `{type:"shutdown"}` message all
    // reach the one `shutdown` option (which runs `runBridgeShutdown`), once per input.
    // See change: update-pi-core-1-6-adopt-apis.
    it("E11: /quit, /exit and a server shutdown message call the shutdown option once each; near-misses do not", async () => {
      const pi = createMockPi();
      const shutdown = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { shutdown });
      let calls = 0;
      for (const msg of [
        { type: "send_prompt", sessionId: "s1", text: "/quit" },
        { type: "send_prompt", sessionId: "s1", text: "/exit" },
        { type: "shutdown", sessionId: "s1" },
      ] as ServerToExtensionMessage[]) {
        await handler.handle(msg);
        calls += 1;
        expect(shutdown).toHaveBeenCalledTimes(calls);
      }
      for (const text of ["/quitx", "/exit now"]) {
        await handler.handle({ type: "send_prompt", sessionId: "s1", text });
      }
      expect(shutdown).toHaveBeenCalledTimes(calls);
    });
    // test-plan #X3 — pi 1.5.1 refuses `ctx.reload()` while a response streams or a
    // compaction runs; the bridge reports it as a `/reload` error, it never throws.
    it("X3: a reload refused while streaming becomes one /reload error feedback carrying pi's message", async () => {
      const pi = createMockPi();
      const eventSink = vi.fn();
      const reason = "Wait for the current response to finish before reloading.";
      const reload = vi.fn(async () => {
        throw new Error(reason);
      });
      const handler = createCommandHandler(pi as any, "s1", { reload, eventSink });
      await expect(
        handler.handle({ type: "send_prompt", sessionId: "s1", text: "/reload" }),
      ).resolves.not.toThrow();
      const feedback = eventSink.mock.calls
        .map((c) => c[0])
        .filter((m: any) => m?.event?.eventType === "command_feedback")
        .map((m: any) => m.event.data);
      expect(feedback).toHaveLength(1);
      expect(feedback[0]).toMatchObject({ command: "/reload", status: "error" });
      expect(feedback[0].message).toContain(reason);
    });
    it("should route /reload to reload callback", async () => {
      const pi = createMockPi();
      const reload = vi.fn(async () => ({ ok: true }) as const);
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { reload, eventSink });

      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "/reload" });

      expect(reload).toHaveBeenCalled();
      expect(pi.sendUserMessage).not.toHaveBeenCalled();
      expect(eventSink).toHaveBeenCalledWith(expect.objectContaining({
        type: "event_forward",
        event: expect.objectContaining({
          eventType: "command_feedback",
          data: expect.objectContaining({ command: "/reload", status: "completed" }),
        }),
      }));
    });

    it("should not crash when /reload called without option", async () => {
      const pi = createMockPi();
      const handler = createCommandHandler(pi as any, "s1");

      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "/reload" });
      expect(pi.sendUserMessage).not.toHaveBeenCalled();
    });

    // ── Feedback honesty (test-plan #X6, #X7) ──
    // The handler used to emit `command_feedback {status:"completed"}`
    // UNCONDITIONALLY — whether `options.reload` existed, ran, or silently
    // no-op'd. That false success is the core defect this change fixes.
    // See change: fix-out-of-band-reload.
    it("#X6 emits `error` and NO `completed` when no reload path exists", async () => {
      const pi = createMockPi();
      const eventSink = vi.fn();
      // No `reload` option wired: the handler must still report an error.
      const handler = createCommandHandler(pi as any, "s1", { eventSink });

      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "/reload" });

      const feedback = eventSink.mock.calls
        .map((c) => c[0])
        .filter((m: any) => m?.event?.eventType === "command_feedback")
        .map((m: any) => m.event.data);
      expect(feedback).toHaveLength(1);
      expect(feedback[0]).toMatchObject({ command: "/reload", status: "error" });
      expect(feedback.some((f: any) => f.status === "completed")).toBe(false);
    });

    it("#X7 reports a SYNCHRONOUS throw from a stale captured reload fn", async () => {
      const pi = createMockPi();
      const eventSink = vi.fn();
      // The captured fn is single-use: the first `ctx.reload()` invalidates the
      // runner, so the second call throws synchronously out of `assertActive()`
      // — which a `.catch()` on the returned promise cannot catch. The mock
      // THROWS rather than pre-converting, so this exercises the handler's own
      // guard instead of asserting on a value the test itself constructed.
      const reload = vi.fn(() => {
        throw new Error("session runner is no longer active");
      });
      const handler = createCommandHandler(pi as any, "s1", { reload, eventSink });

      await expect(
        handler.handle({ type: "send_prompt", sessionId: "s1", text: "/reload" }),
      ).resolves.not.toThrow();

      const feedback = eventSink.mock.calls
        .map((c) => c[0])
        .filter((m: any) => m?.event?.eventType === "command_feedback")
        .map((m: any) => m.event.data);
      expect(feedback).toHaveLength(1);
      expect(feedback[0]).toMatchObject({ command: "/reload", status: "error" });
      expect(feedback[0].message).toContain("no longer active");
    });

    it("#X7 reports an ASYNCHRONOUS reload rejection, never a false completed", async () => {
      // `ctx.reload()` returns a promise. Emitting `completed` before it
      // settles is the same false success this change removes.
      const pi = createMockPi();
      const eventSink = vi.fn();
      const reload = vi.fn(async () => {
        throw new Error("reload aborted mid-flight");
      });
      const handler = createCommandHandler(pi as any, "s1", { reload, eventSink });

      await expect(
        handler.handle({ type: "send_prompt", sessionId: "s1", text: "/reload" }),
      ).resolves.not.toThrow();

      const feedback = eventSink.mock.calls
        .map((c) => c[0])
        .filter((m: any) => m?.event?.eventType === "command_feedback")
        .map((m: any) => m.event.data);
      expect(feedback).toHaveLength(1);
      expect(feedback[0]).toMatchObject({ command: "/reload", status: "error" });
      expect(feedback[0].message).toContain("aborted mid-flight");
      expect(feedback.some((f: any) => f.status === "completed")).toBe(false);
    });

    // The reloaded bridge instance owns the terminal feedback on an in-process
    // reload, so a `handedOff` outcome must emit nothing here.
    // See change: fix-terminal-session-dashboard-reload (test-plan #E10).
    it.each([
      { name: "handedOff", outcome: { ok: true, handedOff: true } as const, expected: [] as object[] },
      {
        name: "error",
        outcome: { ok: false, reason: "x" } as const,
        expected: [{ command: "/reload", status: "error", message: "x" }],
      },
      { name: "ok", outcome: { ok: true } as const, expected: [{ command: "/reload", status: "completed" }] },
    ])("#E10 reload outcome $name \u2192 matching terminal feedback count", async ({ outcome, expected }) => {
      const pi = createMockPi();
      const eventSink = vi.fn();
      const reload = vi.fn(async () => outcome);
      const handler = createCommandHandler(pi as any, "s1", { reload, eventSink });

      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "/reload" });

      const feedback = eventSink.mock.calls
        .map((c) => c[0])
        .filter((m: any) => m?.event?.eventType === "command_feedback")
        .map((m: any) => m.event.data);
      expect(feedback).toEqual(expected);
    });

    it("should route /new to spawnNew callback", async () => {
      const pi = createMockPi();
      const spawnNew = vi.fn();
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { spawnNew, eventSink });

      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "/new" });

      expect(spawnNew).toHaveBeenCalled();
      expect(pi.sendUserMessage).not.toHaveBeenCalled();
      expect(eventSink).toHaveBeenCalledWith(expect.objectContaining({
        type: "event_forward",
        event: expect.objectContaining({
          eventType: "command_feedback",
          data: expect.objectContaining({ command: "/new", status: "completed" }),
        }),
      }));
    });

    it("should pass plain text through to sendUserMessage", async () => {
      const pi = createMockPi();
      const handler = createCommandHandler(pi as any, "s1");

      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "explain this code" });

      expect(pi.sendUserMessage).toHaveBeenCalledWith("explain this code", { deliverAs: "followUp" });
    });

    it("should handle bash execution with non-zero exit code", async () => {
      const pi = createMockPi();
      const exec = vi.fn().mockResolvedValue({ stdout: "", stderr: "not found", code: 127, killed: false, truncated: false });
      (pi as any).exec = exec;
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { eventSink });

      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "!!badcmd" });

      expect(eventSink).toHaveBeenCalledWith(expect.objectContaining({
        type: "event_forward",
        event: expect.objectContaining({
          eventType: "bash_output",
          data: expect.objectContaining({ exitCode: 127, output: "not found" }),
        }),
      }));
    });

    // pi's ExecResult is { stdout, stderr, code, killed, truncated } (no `exitCode`);
    // bash_output.exitCode is its `code`, so a failed or over-cap run is never `0`.
    // See change: update-pi-core-1-5-adopt-apis (test-plan #E65 #E66).
    it.each([
      [{ code: 0, killed: false, truncated: false }, 0],
      [{ code: 2, killed: false, truncated: false }, 2],
      [{ code: 1, killed: true, truncated: true }, 1],
      [{ code: 143, killed: true, truncated: false }, 143],
      [{ code: 0, killed: true, truncated: false }, 0],
    ])("E65: !ls forwards ExecResult.code %j as exitCode %i", async (res, exitCode) => {
      const pi = createMockPi();
      (pi as any).exec = vi.fn().mockResolvedValue({ stdout: "x", stderr: "", ...res });
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { eventSink });
      registryMock.bash = { ok: true, path: "/usr/bin/bash" };
      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "!ls" });
      expect(eventSink).toHaveBeenCalledWith(expect.objectContaining({
        event: expect.objectContaining({
          eventType: "bash_output",
          data: expect.objectContaining({ exitCode, output: "x" }),
        }),
      }));
    });

    // test-plan #X4 — pi 1.6.0 reports 128 + signal for a signal-terminated command, so a
    // `!` command killed on timeout is a failing exit, no longer `0`.
    // See change: update-pi-core-1-6-adopt-apis.
    it("X4: a !command killed on timeout (pi 1.6 shape code 143) forwards a non-zero exitCode", async () => {
      const pi = createMockPi();
      (pi as any).exec = vi.fn().mockResolvedValue({ stdout: "", stderr: "", code: 143, killed: true, truncated: false });
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { eventSink });
      registryMock.bash = { ok: true, path: "/usr/bin/bash" };
      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "!sleep 5" });
      const out = eventSink.mock.calls
        .map((c) => c[0])
        .filter((m: any) => m?.event?.eventType === "bash_output");
      expect(out).toHaveLength(1);
      expect(out[0].event.data.exitCode).toBe(143);
      expect(out[0].event.data.exitCode).not.toBe(0);
    });
    it("E65: a rejected exec forwards exitCode 1 with the error text", async () => {
      const pi = createMockPi();
      (pi as any).exec = vi.fn().mockRejectedValue(new Error("spawn failed"));
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { eventSink });
      registryMock.bash = { ok: true, path: "/usr/bin/bash" };
      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "!ls" });
      expect(eventSink).toHaveBeenCalledWith(expect.objectContaining({
        event: expect.objectContaining({
          eventType: "bash_output",
          data: expect.objectContaining({ exitCode: 1, output: "spawn failed" }),
        }),
      }));
    });

    it("E66: !! forwards ExecResult.code with excludeFromContext", async () => {
      const pi = createMockPi();
      (pi as any).exec = vi.fn().mockResolvedValue({ stdout: "", stderr: "err", code: 2, killed: false, truncated: false });
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { eventSink });
      registryMock.bash = { ok: true, path: "/usr/bin/bash" };
      await handler.handle({ type: "send_prompt", sessionId: "s1", text: "!!docker ps" });
      expect(eventSink).toHaveBeenCalledWith(expect.objectContaining({
        event: expect.objectContaining({
          eventType: "bash_output",
          data: expect.objectContaining({ exitCode: 2, excludeFromContext: true }),
        }),
      }));
    });
  });

  describe("set_model", () => {
    it("should call setModel with provider and modelId", async () => {
      const pi = createMockPi();
      const setModel = vi.fn().mockResolvedValue(undefined);
      const handler = createCommandHandler(pi as any, "s1", { setModel });

      await handler.handle({
        type: "set_model",
        sessionId: "s1",
        provider: "anthropic",
        modelId: "claude-sonnet-4-20250514",
      } as ServerToExtensionMessage);

      expect(setModel).toHaveBeenCalledWith("anthropic", "claude-sonnet-4-20250514");
    });

    it("should not throw when setModel option is not provided", async () => {
      const pi = createMockPi();
      const handler = createCommandHandler(pi as any, "s1");

      await expect(handler.handle({
        type: "set_model",
        sessionId: "s1",
        provider: "anthropic",
        modelId: "unknown-model",
      } as ServerToExtensionMessage)).resolves.toBeUndefined();
    });

    it("should route /model slash command through setModel callback", async () => {
      const pi = createMockPi();
      const setModel = vi.fn().mockResolvedValue(undefined);
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { setModel, eventSink });

      await handler.handle({
        type: "send_prompt",
        sessionId: "s1",
        text: "/model anthropic/claude-haiku-4-5",
      });

      expect(setModel).toHaveBeenCalledWith("anthropic", "claude-haiku-4-5");
      expect(pi.sendUserMessage).not.toHaveBeenCalled();
      expect(eventSink).toHaveBeenCalledWith(expect.objectContaining({
        type: "event_forward",
        event: expect.objectContaining({
          eventType: "command_feedback",
          data: expect.objectContaining({ command: "/model anthropic/claude-haiku-4-5", status: "completed" }),
        }),
      }));
    });
  });
});

describe("parseSendPrompt", () => {
  it("should detect !! prefix (silent bash)", () => {
    const result = parseSendPrompt("!!ls -la");
    expect(result).toEqual({ type: "bash", command: "ls -la", excludeFromContext: true });
  });

  it("should detect ! prefix (bash with LLM)", () => {
    const result = parseSendPrompt("!git status");
    expect(result).toEqual({ type: "bash", command: "git status", excludeFromContext: false });
  });

  it("should return passthrough for empty !! ", () => {
    const result = parseSendPrompt("!!");
    expect(result).toEqual({ type: "passthrough", text: "!!" });
  });

  it("should return passthrough for empty !", () => {
    const result = parseSendPrompt("!");
    expect(result).toEqual({ type: "passthrough", text: "!" });
  });

  it("should detect /compact without args", () => {
    const result = parseSendPrompt("/compact");
    expect(result).toEqual({ type: "compact", customInstructions: undefined });
  });

  it("should detect /compact with args", () => {
    const result = parseSendPrompt("/compact focus on code changes");
    expect(result).toEqual({ type: "compact", customInstructions: "focus on code changes" });
  });

  it("should detect generic slash commands", () => {
    const result = parseSendPrompt("/some-command arg1 arg2");
    expect(result).toEqual({ type: "slash", text: "/some-command arg1 arg2" });
  });

  it("should return passthrough for plain text", () => {
    const result = parseSendPrompt("explain this code");
    expect(result).toEqual({ type: "passthrough", text: "explain this code" });
  });

  it("should return passthrough for text with / in the middle", () => {
    const result = parseSendPrompt("look at src/index.ts");
    expect(result).toEqual({ type: "passthrough", text: "look at src/index.ts" });
  });

  it("should trim bang command text", () => {
    const result = parseSendPrompt("!!  ls -la  ");
    expect(result).toEqual({ type: "bash", command: "ls -la", excludeFromContext: true });
  });

  it("should return passthrough for !! with only whitespace after", () => {
    const result = parseSendPrompt("!!   ");
    expect(result).toEqual({ type: "passthrough", text: "!!   " });
  });

  it("should detect /quit as shutdown", () => {
    expect(parseSendPrompt("/quit")).toEqual({ type: "shutdown" });
  });

  it("should detect /exit as shutdown", () => {
    expect(parseSendPrompt("/exit")).toEqual({ type: "shutdown" });
  });

  it("should detect /reload as reload", () => {
    expect(parseSendPrompt("/reload")).toEqual({ type: "reload" });
  });

  it("should detect /new as new", () => {
    expect(parseSendPrompt("/new")).toEqual({ type: "new" });
  });

  it("should detect /model provider/id as model command", () => {
    expect(parseSendPrompt("/model anthropic/claude-haiku-4-5")).toEqual({
      type: "model",
      provider: "anthropic",
      modelId: "claude-haiku-4-5",
    });
  });

  it("should treat /model without slash in arg as generic slash", () => {
    expect(parseSendPrompt("/model something")).toEqual({ type: "slash", text: "/model something" });
  });

  it("should treat bare /model as generic slash", () => {
    expect(parseSendPrompt("/model")).toEqual({ type: "slash", text: "/model" });
  });

  it("should detect /flows:new as generic slash (routed by bridge sessionPrompt)", () => {
    expect(parseSendPrompt("/flows:new create a test flow")).toEqual({
      type: "slash",
      text: "/flows:new create a test flow",
    });
  });

  it("should detect /flows:delete as generic slash (routed by session.prompt)", () => {
    expect(parseSendPrompt("/flows:delete my-flow")).toEqual({
      type: "slash",
      text: "/flows:delete my-flow",
    });
  });
});

// See change: fix-input-state-consistency (#1136) — an image-only Explore sends
// the skill prefix + newline; the newline keeps it off the bare-slash route.
describe("parseSendPrompt — image-only Explore prefix", () => {
  it("S13: `/skill:openspec-explore\\n` is a passthrough, not a bare slash command", () => {
    expect(parseSendPrompt("/skill:openspec-explore\n")).toEqual({ type: "passthrough", text: "/skill:openspec-explore\n" });
    expect(parseSendPrompt("/skill:openspec-explore add-auth\n")).toEqual({
      type: "passthrough",
      text: "/skill:openspec-explore add-auth\n",
    });
  });
});

describe("CommandHandler delivery routing (pi-native queues)", () => {
  // After change: honest-mid-turn-queue-surface, the bridge appends to pi's
  // queues via pi.sendUserMessage{deliverAs} only. clear*Queue stubs remain
  // on the mock so we can assert they are NEVER called (negative assertion
  // locking in the absence). Pi's real ExtensionAPI exposes no clear*Queue
  // method; the stubs here model the policy, not the surface.
  function createMockPi() {
    return {
      sendUserMessage: vi.fn(),
      getCommands: vi.fn().mockReturnValue([]),
      setSessionName: vi.fn(),
      getSessionName: vi.fn(),
      on: vi.fn(),
      exec: vi.fn(),
      clearFollowUpQueue: vi.fn(),
      clearSteeringQueue: vi.fn(),
    };
  }

  it("passthrough followUp on IDLE session forwards to pi (no buffer)", async () => {
    // Idle path (default when isStreaming option absent): pi sees the
    // message; the bridge buffer is bypassed entirely.
    // See change: rework-mid-turn-prompt-queue (design.md D1).
    const pi = createMockPi();
    const onFollowupSent = vi.fn();
    const handler = createCommandHandler(pi as any, "s1", { onFollowupSent });

    await handler.handle({ type: "send_prompt", sessionId: "s1", text: "after done", delivery: "followUp" });

    expect(pi.clearFollowUpQueue).not.toHaveBeenCalled();
    expect(pi.sendUserMessage).toHaveBeenCalledWith("after done", { deliverAs: "followUp" });
    expect(onFollowupSent).not.toHaveBeenCalled(); // buffer untouched on idle path
  });

  it("passthrough followUp while STREAMING buffers in bridge and skips pi.sendUserMessage", async () => {
    // Streaming path: the bridge owns the follow-up buffer; pi never sees
    // the entry until the drain loop ships it on agent_end as a fresh turn.
    // See change: rework-mid-turn-prompt-queue (design.md D1).
    const pi = createMockPi();
    const onFollowupSent = vi.fn();
    const handler = createCommandHandler(pi as any, "s1", {
      isStreaming: () => true,
      onFollowupSent,
    });

    await handler.handle({ type: "send_prompt", sessionId: "s1", text: "buffered", delivery: "followUp" });

    // CRITICAL: pi.sendUserMessage MUST NOT be called for the streaming
    // follow-up path — the entry lives only in the bridge buffer.
    expect(pi.sendUserMessage).not.toHaveBeenCalled();
    expect(pi.clearFollowUpQueue).not.toHaveBeenCalled();
    expect(pi.clearSteeringQueue).not.toHaveBeenCalled();
    // onFollowupSent (→ bufferFollowupSend) IS called so the bridge can push
    // the text to bridgeFollowUp + emit queue_update. The images argument rides
    // with it — dropping it here was the bug fix-bridge-followup-image-drop fixes.
    expect(onFollowupSent).toHaveBeenCalledWith("buffered", undefined);
  });

  it("passthrough followUp while STREAMING hands the buffer its IMAGES", async () => {
    // The attachments must reach the bridge buffer, or the drain has nothing to
    // deliver and the model silently never sees the image.
    // See change: fix-bridge-followup-image-drop (test-plan #E1).
    const pi = createMockPi();
    const onFollowupSent = vi.fn();
    const handler = createCommandHandler(pi as any, "s1", {
      isStreaming: () => true,
      onFollowupSent,
    });
    const images = [{ type: "image", data: "PNGBYTES", mimeType: "image/png" }];

    await handler.handle({
      type: "send_prompt", sessionId: "s1", text: "describe", delivery: "followUp", images,
    } as any);

    expect(pi.sendUserMessage).not.toHaveBeenCalled();
    expect(onFollowupSent).toHaveBeenCalledWith("describe", images);
  });

  it("passthrough delivery absent defaults to followUp (idle path forwards to pi)", async () => {
    const pi = createMockPi();
    const handler = createCommandHandler(pi as any, "s1");

    await handler.handle({ type: "send_prompt", sessionId: "s1", text: "plain" });

    expect(pi.clearFollowUpQueue).not.toHaveBeenCalled();
    expect(pi.sendUserMessage).toHaveBeenCalledWith("plain", { deliverAs: "followUp" });
  });

  it("passthrough delivery steer does NOT call clearFollowUpQueue or clearSteeringQueue", async () => {
    const pi = createMockPi();
    const handler = createCommandHandler(pi as any, "s1");

    await handler.handle({ type: "send_prompt", sessionId: "s1", text: "focus on X", delivery: "steer" });

    expect(pi.clearFollowUpQueue).not.toHaveBeenCalled();
    expect(pi.clearSteeringQueue).not.toHaveBeenCalled();
    expect(pi.sendUserMessage).toHaveBeenCalledWith("focus on X", { deliverAs: "steer" });
  });

  it("passthrough with images preserves image content (v2: no pre-clear)", async () => {
    const pi = createMockPi();
    const images = [{ type: "image" as const, data: "AAA", mimeType: "image/png" }];
    const handler = createCommandHandler(pi as any, "s1");

    await handler.handle({ type: "send_prompt", sessionId: "s1", text: "img", images, delivery: "followUp" });

    expect(pi.clearFollowUpQueue).not.toHaveBeenCalled();
    expect(pi.sendUserMessage).toHaveBeenCalledTimes(1);
    const [content, opts] = pi.sendUserMessage.mock.calls[0];
    expect(opts).toEqual({ deliverAs: "followUp" });
    expect(Array.isArray(content)).toBe(true);
  });

  it("bash commands bypass delivery routing entirely (no clearFollowUpQueue call)", async () => {
    const pi = createMockPi();
    pi.exec = vi.fn().mockResolvedValue({ stdout: "hi", stderr: "", code: 0, killed: false, truncated: false });
    const handler = createCommandHandler(pi as any, "s1");

    await handler.handle({ type: "send_prompt", sessionId: "s1", text: "!ls" });

    // Bash handler forwards stdout via sendUserMessage as its result with its
    // own fixed `{ deliverAs: "followUp" }` (design D3); the delivery routing
    // and the queue clears are not involved.
    expect(pi.clearFollowUpQueue).not.toHaveBeenCalled();
    expect(pi.clearSteeringQueue).not.toHaveBeenCalled();
  });

  it("slash command with delivery=steer passes delivery to sessionPrompt; no pi call from handler", async () => {
    const pi = createMockPi();
    const sessionPrompt = vi.fn();
    const handler = createCommandHandler(pi as any, "s1", { sessionPrompt });

    await handler.handle({ type: "send_prompt", sessionId: "s1", text: "/some-command args", delivery: "steer" });

    expect(sessionPrompt).toHaveBeenCalledWith("/some-command args", "steer", undefined);
    expect(pi.sendUserMessage).not.toHaveBeenCalled();
  });

  it("abort no longer requires clearQueueOnAbort option", async () => {
    const pi = createMockPi();
    const abort = vi.fn();
    const handler = createCommandHandler(pi as any, "s1", { abort });

    await handler.handle({ type: "abort", sessionId: "s1" });

    expect(abort).toHaveBeenCalledTimes(1);
  });

  // attach_proposal_changed → onAttachProposalChanged mirror (task 3.4).
  // See change: inject-session-context-into-agent.
  describe("attach_proposal_changed", () => {
    it("matching sessionId → calls onAttachProposalChanged with the value", async () => {
      const pi = createMockPi();
      const onAttachProposalChanged = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { onAttachProposalChanged });

      await handler.handle({ type: "attach_proposal_changed", sessionId: "s1", attachedChange: "X" });

      expect(onAttachProposalChanged).toHaveBeenCalledWith("X");
    });

    it("null payload → clears (calls with null)", async () => {
      const pi = createMockPi();
      const onAttachProposalChanged = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { onAttachProposalChanged });

      await handler.handle({ type: "attach_proposal_changed", sessionId: "s1", attachedChange: null });

      expect(onAttachProposalChanged).toHaveBeenCalledWith(null);
    });

    it("mismatched sessionId → dropped by the guard, callback untouched", async () => {
      const pi = createMockPi();
      const onAttachProposalChanged = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { onAttachProposalChanged });

      await handler.handle({ type: "attach_proposal_changed", sessionId: "s2", attachedChange: "X" });

      expect(onAttachProposalChanged).not.toHaveBeenCalled();
    });

    it("malformed attachedChange (non-string, non-null) → dropped, callback untouched", async () => {
      const pi = createMockPi();
      const onAttachProposalChanged = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { onAttachProposalChanged });

      await handler.handle({ type: "attach_proposal_changed", sessionId: "s1", attachedChange: 123 as any });

      expect(onAttachProposalChanged).not.toHaveBeenCalled();
    });
  });
});

describe("tryExecSlashTemplate (executable: bash slash pipeline)", () => {
  const tmpDir = join(import.meta.dirname ?? __dirname, "__tmp_exec_slash__");
  const promptsDir = join(tmpDir, ".pi", "prompts");

  function mockPi() {
    return {
      sendUserMessage: vi.fn(),
      getCommands: vi.fn().mockReturnValue([]),
      exec: vi.fn().mockResolvedValue({ stdout: "OK", stderr: "", code: 0, killed: false, truncated: false }),
    };
  }

  beforeEach(() => {
    mkdirSync(promptsDir, { recursive: true });
    registryMock.bash = { ok: true, path: "/usr/bin/bash" };
  });
  afterEach(() => rmSync(tmpDir, { recursive: true, force: true }));

  it("runs an exec template as bash, emits bash_output with source slash-exec, no LLM", async () => {
    writeFileSync(join(promptsDir, "dash-health.md"), "---\nexecutable: bash\n---\necho hi");
    const pi = mockPi();
    const eventSink = vi.fn();

    const ran = await tryExecSlashTemplate(pi as any, "/dash-health", tmpDir, "s1", eventSink);

    expect(ran).toBe(true);
    expect(pi.sendUserMessage).not.toHaveBeenCalled();
    expect(eventSink).toHaveBeenCalledWith(expect.objectContaining({
      type: "event_forward",
      event: expect.objectContaining({
        eventType: "bash_output",
        data: expect.objectContaining({ source: "slash-exec", excludeFromContext: true }),
      }),
    }));
  });

  // See change: update-pi-core-1-5-adopt-apis (test-plan #E66).
  it("E66: an exec template forwards ExecResult.code as exitCode", async () => {
    writeFileSync(join(promptsDir, "dash-fail.md"), "---\nexecutable: bash\n---\nnope");
    const pi = mockPi();
    pi.exec.mockResolvedValue({ stdout: "", stderr: "nope: not found", code: 127, killed: false, truncated: false });
    const eventSink = vi.fn();
    expect(await tryExecSlashTemplate(pi as any, "/dash-fail", tmpDir, "s1", eventSink)).toBe(true);
    expect(eventSink).toHaveBeenCalledWith(expect.objectContaining({
      event: expect.objectContaining({
        eventType: "bash_output",
        data: expect.objectContaining({ exitCode: 127, source: "slash-exec" }),
      }),
    }));
  });

  it("excludeFromContext: false also sends to the LLM (mirrors ! semantics)", async () => {
    writeFileSync(
      join(promptsDir, "dash-capture.md"),
      "---\nexecutable: bash\nexcludeFromContext: false\n---\necho hi",
    );
    const pi = mockPi();
    const eventSink = vi.fn();

    const ran = await tryExecSlashTemplate(pi as any, "/dash-capture", tmpDir, "s1", eventSink);

    expect(ran).toBe(true);
    expect(eventSink).toHaveBeenCalled();
    // test-plan #E12: the third silent-path case sends like a single-bang.
    expect(pi.sendUserMessage).toHaveBeenCalledWith(expect.stringContaining("echo hi"), { deliverAs: "followUp" });
  });

  it("passes positional args after -- so $1, $2 bind in the body", async () => {
    writeFileSync(join(promptsDir, "dash-info.md"), '---\nexecutable: bash\n---\necho "$1 $2"');
    const pi = mockPi();

    await tryExecSlashTemplate(pi as any, "/dash-info abc 123", tmpDir, "s1", vi.fn());

    const argv = pi.exec.mock.calls[0]![1] as string[];
    expect(argv.slice(-3)).toEqual(["--", "abc", "123"]);
  });

  it("injects PI_DASHBOARD_PORT / PI_DASHBOARD_BASE into the script", async () => {
    writeFileSync(join(promptsDir, "dash-env.md"), "---\nexecutable: bash\n---\necho hi");
    const pi = mockPi();

    await tryExecSlashTemplate(pi as any, "/dash-env", tmpDir, "s1", vi.fn());

    const script = (pi.exec.mock.calls[0]![1] as string[])[1];
    expect(script).toContain("export PI_DASHBOARD_PORT=");
    expect(script).toContain("export PI_DASHBOARD_BASE=");
  });

  it("returns false for a non-exec (LLM) template, no bash_output", async () => {
    writeFileSync(join(promptsDir, "dash-llm.md"), "Just instructions for the LLM");
    const pi = mockPi();
    const eventSink = vi.fn();

    const ran = await tryExecSlashTemplate(pi as any, "/dash-llm", tmpDir, "s1", eventSink);

    expect(ran).toBe(false);
    expect(pi.exec).not.toHaveBeenCalled();
    expect(eventSink).not.toHaveBeenCalled();
  });
});

describe("buildDashboardExecEnv port resolution", () => {
  const saved = { pi: process.env.PI_DASHBOARD_PORT, dash: process.env.DASHBOARD_PORT };
  afterEach(() => {
    if (saved.pi === undefined) delete process.env.PI_DASHBOARD_PORT;
    else process.env.PI_DASHBOARD_PORT = saved.pi;
    if (saved.dash === undefined) delete process.env.DASHBOARD_PORT;
    else process.env.DASHBOARD_PORT = saved.dash;
  });

  it("prefers DASHBOARD_PORT env over config.json (Docker harness: config has no port)", () => {
    delete process.env.PI_DASHBOARD_PORT;
    process.env.DASHBOARD_PORT = "18000";
    const env = buildDashboardExecEnv();
    expect(env.PI_DASHBOARD_PORT).toBe("18000");
    expect(env.PI_DASHBOARD_BASE).toBe("http://localhost:18000");
  });

  it("PI_DASHBOARD_PORT takes precedence over DASHBOARD_PORT", () => {
    process.env.PI_DASHBOARD_PORT = "9001";
    process.env.DASHBOARD_PORT = "18000";
    expect(buildDashboardExecEnv().PI_DASHBOARD_PORT).toBe("9001");
  });

  it("falls back to 8000 when no env and no config port", () => {
    delete process.env.PI_DASHBOARD_PORT;
    delete process.env.DASHBOARD_PORT;
    // Ephemeral HOME in tests has no ~/.pi/dashboard/config.json with a port.
    expect(buildDashboardExecEnv().PI_DASHBOARD_PORT).toBe("8000");
  });
});

/**
 * Prompt acknowledgement handle + session-mismatch drop reporting.
 *
 * See change: fix-spawn-correlation-ttl-coupling (D6, D7).
 */
describe("CommandHandler — ack handle and dropped-message reporting", () => {
  function mockPi() {
    return {
      sendMessage: vi.fn(),
      sendUserMessage: vi.fn(),
      getCommands: vi.fn().mockReturnValue([]),
      setSessionName: vi.fn(),
      getSessionName: vi.fn(),
      on: vi.fn(),
      exec: vi.fn(),
    };
  }

  it("echoes the server's promptId on the passthrough acknowledgement", async () => {
    const events: any[] = [];
    const handler = createCommandHandler(mockPi() as any, "s1", {
      eventSink: (m) => events.push(m),
    });

    await handler.handle({
      type: "send_prompt",
      sessionId: "s1",
      text: "hello",
      promptId: "p-123",
    } as ServerToExtensionMessage);

    const ack = events.find((e) => e.type === "prompt_received");
    expect(ack.promptId).toBe("p-123");
    expect(ack.fresh).toBe(true);
  });

  it("emits no promptId when the prompt carried none (older callers)", async () => {
    const events: any[] = [];
    const handler = createCommandHandler(mockPi() as any, "s1", {
      eventSink: (m) => events.push(m),
    });

    await handler.handle({
      type: "send_prompt",
      sessionId: "s1",
      text: "hello",
    } as ServerToExtensionMessage);

    const ack = events.find((e) => e.type === "prompt_received");
    expect(ack).not.toHaveProperty("promptId");
  });

  // The `promptId` echo means "the bridge handed this to pi". A follow-up that
  // races a streaming turn is BUFFERED, so pi never sees it — acknowledging it
  // would report a delivery that did not happen.
  it("omits the promptId when the prompt is buffered instead of sent to pi", async () => {
    const events: any[] = [];
    const pi = mockPi();
    const handler = createCommandHandler(pi as any, "s1", {
      eventSink: (m) => events.push(m),
      isStreaming: () => true,
      onFollowupSent: () => {},
    });

    await handler.handle({
      type: "send_prompt",
      sessionId: "s1",
      text: "hello",
      delivery: "followUp",
      promptId: "p-buffered",
    } as ServerToExtensionMessage);

    const ack = events.find((e) => e.type === "prompt_received");
    expect(ack.fresh).toBe(false);
    expect(ack).not.toHaveProperty("promptId");
    // Buffered: pi was not called at all.
    expect(pi.sendUserMessage).not.toHaveBeenCalled();
  });

  it("holds a streaming steer: ack carries no promptId, the entry keeps it (bridge-owned-cancellable-steer D3)", async () => {
    const events: any[] = [];
    const pi = mockPi();
    const onSteerBuffered = vi.fn();
    const handler = createCommandHandler(pi as any, "s1", {
      eventSink: (m) => events.push(m),
      isStreaming: () => true,
      onSteerBuffered,
    });

    await handler.handle({
      type: "send_prompt",
      sessionId: "s1",
      text: "hello",
      delivery: "steer",
      promptId: "p-steer",
    } as ServerToExtensionMessage);

    const ack = events.find((e) => e.type === "prompt_received");
    expect(ack.fresh).toBe(false);
    expect(ack).not.toHaveProperty("promptId");
    expect(onSteerBuffered).toHaveBeenCalledWith("hello", undefined, "p-steer");
    // Held in the bridge: pi is not called until hand-off.
    expect(pi.sendUserMessage).not.toHaveBeenCalled();
  });

  // A slash command that falls through to `pi.sendUserMessage` DID reach pi, so
  // it must acknowledge; the bridge-owned handoff must receive the handle.
  it("acknowledges a slash prompt that falls through to pi", async () => {
    const events: any[] = [];
    const pi = mockPi();
    const handler = createCommandHandler(pi as any, "s1", {
      eventSink: (m) => events.push(m),
    });

    await handler.handle({
      type: "send_prompt",
      sessionId: "s1",
      text: "/some-unknown-skill",
      promptId: "p-slash",
    } as ServerToExtensionMessage);

    expect(pi.sendUserMessage).toHaveBeenCalled();
    const ack = events.find((e) => e.type === "prompt_received" && e.promptId === "p-slash");
    expect(ack).toBeTruthy();
  });

  // An idle send synchronously fires `agent_start`, so the streaming verdict has
  // to be captured BEFORE the pi call or every fresh turn reports `fresh:false`.
  it("reports fresh:true for a slash prompt sent while idle", async () => {
    const events: any[] = [];
    const pi = mockPi();
    let streaming = false;
    (pi.sendUserMessage as any).mockImplementation(() => {
      streaming = true; // pi flips idle→streaming synchronously
    });
    const handler = createCommandHandler(pi as any, "s1", {
      eventSink: (m) => events.push(m),
      isStreaming: () => streaming,
    });

    await handler.handle({
      type: "send_prompt",
      sessionId: "s1",
      text: "/some-unknown-skill",
      promptId: "p-idle",
    } as ServerToExtensionMessage);

    const ack = events.find((e) => e.promptId === "p-idle");
    expect(ack.fresh).toBe(true);
  });

  it("hands the promptId to the bridge-owned slash route", async () => {
    const seen: Array<[string, string | undefined, string | undefined]> = [];
    const handler = createCommandHandler(mockPi() as any, "s1", {
      sessionPrompt: (text, delivery, promptId) => {
        seen.push([text, delivery, promptId]);
      },
    });

    await handler.handle({
      type: "send_prompt",
      sessionId: "s1",
      text: "/flow-thing",
      promptId: "p-bridge",
    } as ServerToExtensionMessage);

    expect(seen).toEqual([["/flow-thing", undefined, "p-bridge"]]);
  });

  it("reports a session-id-mismatch drop instead of only console.error", async () => {
    const drops: any[] = [];
    vi.spyOn(console, "error").mockImplementation(() => {});
    const handler = createCommandHandler(mockPi() as any, "s1", {
      reportInboundDrop: (d) => drops.push(d),
    });

    const out = await handler.handle({
      type: "send_prompt",
      sessionId: "s_other",
      text: "hello",
    } as ServerToExtensionMessage);

    expect(out).toBeUndefined();
    expect(drops).toEqual([
      { dropClass: "session_mismatch", messageType: "send_prompt", droppedSessionId: "s_other" },
    ]);
    vi.restoreAllMocks();
  });

  it("reports nothing for a message addressed to this session", async () => {
    const drops: any[] = [];
    const handler = createCommandHandler(mockPi() as any, "s1", {
      reportInboundDrop: (d) => drops.push(d),
    });
    await handler.handle({
      type: "send_prompt",
      sessionId: "s1",
      text: "hello",
    } as ServerToExtensionMessage);
    expect(drops).toHaveLength(0);
  });
});

/**
 * Extension-slash-command dispatch precedence + the two call sites' delivery
 * plumbing. Added by `retire-slash-dispatch-via-expand-prompt-templates`
 * (test-plan E15–E20).
 *
 * Level note: E15 (flow fast-path wins over extension dispatch) and E20
 * (bridge prompt/skill expansion fallback unchanged) live in `bridge.ts`'s
 * inline `sessionPrompt` closure, which has no runtime test seam and which this
 * change deliberately does NOT restructure (design D6 — routing order
 * unchanged). They are pinned here as SOURCE-ORDER guards over that closure —
 * the same technique `command-path-mapping.test.ts` and
 * `pi-version-tracker.test.ts` already use for untestable bridge internals.
 * E16, E17 and E19's command-handler half run against production code.
 */
describe("extension slash dispatch precedence (test-plan E15–E20)", () => {
  function mockPi(commands: Array<{ name: string; source: string }> = []) {
    return {
      sendMessage: vi.fn(),
      sendUserMessage: vi.fn(),
      getCommands: vi.fn(() => commands),
      setSessionName: vi.fn(),
      getSessionName: vi.fn(),
      on: vi.fn(),
      exec: vi.fn(),
      events: { emit: vi.fn() },
    };
  }

  function feedback(sink: ReturnType<typeof vi.fn>, eventType: string) {
    return sink.mock.calls
      .map((c) => c[0] as any)
      .filter((m) => m?.type === "event_forward" && m?.event?.eventType === eventType)
      .map((m) => m.event.data);
  }

  /** The `sessionPrompt` arrow-function body from bridge.ts (step 8/9/10 order). */
  function bridgeSessionPromptBlock(): string {
    const src = readBridgeSource("bridge.ts");
    const start = src.indexOf("sessionPrompt: async (text, delivery, promptId) => {");
    expect(start, "sessionPrompt closure not found in bridge.ts").toBeGreaterThan(-1);
    const end = src.indexOf("onSteerBuffered: bufferSteerSend,", start);
    expect(end, "sessionPrompt closure end not found").toBeGreaterThan(start);
    return src.slice(start, end);
  }

  it("E15 (retired): sessionPrompt has no flow fast-path — no flow:run emit, no flow probe", () => {
    // The bridge's own `/<flow-name>` step is gone; pi-flows' registered command
    // handles it. See change: flows-dock-chip-and-panel-actions (D8).
    const block = bridgeSessionPromptBlock();
    expect(block).not.toContain('pi.events.emit("flow:run"');
    expect(block).not.toContain("flow:list-flows");
    expect(block).toContain("tryDispatchExtensionCommand(");
  });

  it.each([
    ["idle", false],
    ["streaming", true],
  ])("E28: typed /batch:apply task (%s) rides extension dispatch with the step-9 deliverAs", async (_label, streaming) => {
    const pi = mockPi([{ name: "batch:apply", source: "extension" }]);
    const eventSink = vi.fn();
    const handler = createCommandHandler(pi as any, "s1", { eventSink, isStreaming: () => streaming });

    await handler.handle({ type: "send_prompt", sessionId: "s1", text: "/batch:apply task" } as ServerToExtensionMessage);

    expect(pi.sendUserMessage).toHaveBeenCalledTimes(1);
    expect(pi.sendUserMessage).toHaveBeenCalledWith("/batch:apply task", { expandPromptTemplates: true, deliverAs: "followUp" });
    expect(pi.events.emit).not.toHaveBeenCalledWith("flow:run", expect.anything());
    expect(pi.events.emit).not.toHaveBeenCalledWith("flow:list-flows", expect.anything());
  });

  // E60 (update-flows-plugin): a typed flow command needs no flow handler in
  // core — it is an ordinary extension command (command-routing note).
  it.each([
    ["idle", false],
    ["streaming", true],
  ])("E60: typed /deploy-prod fix it (%s) rides extension dispatch; no flow probe", async (_label, streaming) => {
    const pi = mockPi([{ name: "deploy-prod", source: "extension" }]);
    const handler = createCommandHandler(pi as any, "s1", { eventSink: vi.fn(), isStreaming: () => streaming });
    await handler.handle({ type: "send_prompt", sessionId: "s1", text: "/deploy-prod fix it" } as ServerToExtensionMessage);
    expect(pi.sendUserMessage).toHaveBeenCalledTimes(1);
    expect(pi.sendUserMessage).toHaveBeenCalledWith("/deploy-prod fix it", { expandPromptTemplates: true, deliverAs: "followUp" });
    expect(pi.events.emit).not.toHaveBeenCalledWith("flow:list-flows", expect.anything());
  });

  it("E16: typed /flows:new rides extension dispatch, not the fall-through", async () => {
    const pi = mockPi([{ name: "flows:new", source: "extension" }]);
    const eventSink = vi.fn();
    const handler = createCommandHandler(pi as any, "s1", { eventSink });

    await handler.handle({
      type: "send_prompt",
      sessionId: "s1",
      text: "/flows:new",
    } as ServerToExtensionMessage);

    // The dispatch signature: raw text + expandPromptTemplates. The step-10
    // fall-through would send `{deliverAs}` with an expanded (or raw) body and
    // no flag — asserting the flag pins that step 10 did NOT execute.
    expect(pi.sendUserMessage).toHaveBeenCalledTimes(1);
    expect(pi.sendUserMessage).toHaveBeenCalledWith("/flows:new", {
      expandPromptTemplates: true,
      deliverAs: "followUp",
    });
    expect(pi.events.emit).not.toHaveBeenCalled();
    expect(feedback(eventSink, "command_feedback").map((d) => d.status)).toEqual([
      "started",
      "completed",
    ]);
  });

  it("E17: extension dispatch beats an exec-mode (executable: bash) template of the same name", async () => {
    const tmpDir = join(import.meta.dirname ?? __dirname, "__tmp_slash_dispatch__");
    const promptsDir = join(tmpDir, ".pi", "prompts");
    const prevCwd = process.cwd();
    mkdirSync(promptsDir, { recursive: true });
    writeFileSync(
      join(promptsDir, "dashboard-foo.md"),
      "---\nexecutable: bash\n---\nprintf 'BASH_RAN'\n",
    );

    try {
      process.chdir(tmpDir);
      const pi = mockPi([{ name: "dashboard-foo", source: "extension" }]);
      const eventSink = vi.fn();
      const handler = createCommandHandler(pi as any, "s1", { eventSink });

      await handler.handle({
        type: "send_prompt",
        sessionId: "s1",
        text: "/dashboard-foo",
      } as ServerToExtensionMessage);

      expect(pi.sendUserMessage).toHaveBeenCalledWith("/dashboard-foo", {
        expandPromptTemplates: true,
        deliverAs: "followUp",
      });
      // The exec template never ran: no bash_output, and no emitted body.
      expect(feedback(eventSink, "bash_output")).toEqual([]);
      expect(JSON.stringify(eventSink.mock.calls)).not.toContain("BASH_RAN");
    } finally {
      process.chdir(prevCwd);
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("E19a: the command-handler call site forwards `delivery`", async () => {
    const pi = mockPi([{ name: "ctx-stats", source: "extension" }]);
    const handler = createCommandHandler(pi as any, "s1", { eventSink: vi.fn() });

    await handler.handle({
      type: "send_prompt",
      sessionId: "s1",
      text: "/ctx-stats",
      delivery: "steer",
    } as ServerToExtensionMessage);

    expect(pi.sendUserMessage).toHaveBeenCalledWith("/ctx-stats", {
      expandPromptTemplates: true,
      deliverAs: "steer",
    });
  });

  it("E19b: the bridge call site forwards `delivery` and the helper takes no `connection`", () => {
    const block = bridgeSessionPromptBlock();
    const callIdx = block.indexOf("tryDispatchExtensionCommand(");
    const call = block.slice(callIdx, block.indexOf(");", callIdx)).replace(/\s+/g, " ").trim();
    // Exact argument list: `connection` is gone from the parameter list, and the
    // only remaining mention is the FeedbackSink closure that publishes the
    // command_feedback events.
    expect(call).toBe(
      "tryDispatchExtensionCommand( pi, text, sessionId, (msg) => connection.send(msg), delivery,",
    );

    const helperSrc = readFileSync(
      join(import.meta.dirname ?? __dirname, "../slash-dispatch.ts"),
      "utf-8",
    );
    const sigStart = helperSrc.indexOf("export async function tryDispatchExtensionCommand(");
    const sig = helperSrc.slice(sigStart, helperSrc.indexOf("): Promise<boolean>", sigStart));
    expect(sig).toContain("delivery?:");
    expect(sig).not.toContain("connection");
  });

  it("E20: the bridge's prompt/skill expansion fallback is unchanged and carries no expandPromptTemplates flag", () => {
    const block = bridgeSessionPromptBlock();

    // Step 10/11: expand from disk, then send the EXPANDED text to pi with only
    // deliverAs. Adding `expandPromptTemplates` here would let pi expand an
    // `executable: bash` template's body into the model (design D2).
    const expandIdx = block.indexOf("expandPromptTemplateFromDisk(text, process.cwd(), pi)");
    expect(expandIdx, "step 10 disk expansion missing from the fallback").toBeGreaterThan(-1);

    const fallback = block.slice(expandIdx);
    expect(fallback).toMatch(/\(pi\.sendUserMessage as any\)\(expanded, \{ deliverAs \}\)/);
    expect(fallback).not.toMatch(/expandPromptTemplates\s*:/);
  });
});
