/**
 * The reload PREDICATE (which `send_prompt` messages enter the reload path)
 * and the ladder's non-keeper branches (bridge forward, refusal, the PID
 * conjunct that stops a terminal-hosted session from being respawned).
 *
 * See change: fix-out-of-band-reload (test-plan #E3, #E4, #E5, #X3, #X8).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleSendPrompt } from "../browser-handlers/session-action-handler.js";
import { isBareReloadCommand } from "../browser-handlers/session-action-helpers.js";
import {
  _resetForwardedReloads,
  type DispatchReloadContext,
  dispatchReload,
} from "../rpc-keeper/dispatch-reload.js";
import { _resetReloadLiveness } from "../rpc-keeper/reload-liveness.js";

// The forwarded-reload watch is module-level; isolate it between tests.
// See change: fix-terminal-session-dashboard-reload.
beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  _resetForwardedReloads();
  _resetReloadLiveness();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function msg(overrides: Partial<{ text: string; images: unknown[]; sessionId: string }> = {}) {
  return {
    type: "send_prompt" as const,
    sessionId: overrides.sessionId ?? "S1",
    text: overrides.text ?? "/reload",
    images: overrides.images as any,
  };
}

interface HarnessOpts {
  status?: string;
  compacting?: boolean;
  connected?: boolean;
  pid?: number;
  sendOk?: boolean;
  missingSession?: boolean;
}

function harness(opts: HarnessOpts = {}) {
  const sendToSession = vi.fn(() => opts.sendOk ?? true);
  const respawn = vi.fn(async () => "completed" as const);
  const feedback: Array<{ command: string; status: string; message?: string }> = [];
  const ctx: DispatchReloadContext = {
    headlessPidRegistry: {
      getPid: () => opts.pid,
      listSessions: () => [],
    },
    getSession: () =>
      opts.missingSession
        ? undefined
        : { status: opts.status ?? "idle", compacting: opts.compacting },
    isSessionConnected: () => opts.connected ?? false,
    sendToSession,
    respawn,
    serverStartedAt: 0,
    emitCommandFeedback: (_sid, command, status, message) =>
      feedback.push({ command, status, message }),
  };
  return { ctx, sendToSession, respawn, feedback };
}

describe("isBareReloadCommand (test-plan #E5)", () => {
  it("returns true for the exact bare '/reload'", () => {
    expect(isBareReloadCommand(msg() as any)).toBe(true);
  });

  it("returns true when images is an empty array", () => {
    expect(isBareReloadCommand(msg({ images: [] }) as any)).toBe(true);
  });

  it("returns false for surrounding whitespace", () => {
    expect(isBareReloadCommand(msg({ text: " /reload" }) as any)).toBe(false);
    expect(isBareReloadCommand(msg({ text: "/reload " }) as any)).toBe(false);
  });

  it("returns false for '/reload now'", () => {
    expect(isBareReloadCommand(msg({ text: "/reload now" }) as any)).toBe(false);
  });

  it("returns false when images are attached", () => {
    expect(
      isBareReloadCommand(msg({ images: [{ type: "image", data: "xxx" }] }) as any),
    ).toBe(false);
  });

  it("returns false for unrelated commands and plain text", () => {
    expect(isBareReloadCommand(msg({ text: "/new" }) as any)).toBe(false);
    expect(isBareReloadCommand(msg({ text: "hello" }) as any)).toBe(false);
  });

  it("does NOT consult the session shape — the ladder decides delivery", () => {
    // Regression guard for the old `shouldInterceptReload`, whose headless-PID
    // conjunct made kill-and-respawn the default for every headless session.
    expect(isBareReloadCommand(msg({ sessionId: "anything" }) as any)).toBe(true);
  });
});

describe("dispatchReload — non-keeper branches", () => {
  it("forwards to the bridge for a tmux session, with no kill and no spawn (#E3)", async () => {
    const h = harness({ connected: true, pid: undefined });
    const outcome = await dispatchReload("S1", h.ctx);
    expect(outcome).toBe("forwarded");
    expect(h.sendToSession).toHaveBeenCalledWith("S1", "/reload");
    expect(h.respawn).not.toHaveBeenCalled();
  });

  it("respawns a headless session rather than forwarding, even with a live bridge (#E1)", async () => {
    // Respawn is the headless reload mechanism (it also rescues a session
    // whose bridge died), so a registered PID always wins over the connection.
    const h = harness({ connected: true, pid: 4242 });
    const outcome = await dispatchReload("S1", h.ctx);
    expect(outcome).toBe("respawn");
    expect(h.respawn).toHaveBeenCalledWith("S1", "reload");
    expect(h.sendToSession).not.toHaveBeenCalled();
  });

  it("NEVER respawns a session with no registered PID (#E4)", async () => {
    // A tmux session whose WS is momentarily down. Respawning here would
    // start a SECOND pi against the same session file.
    const h = harness({ connected: false, pid: undefined });
    const outcome = await dispatchReload("S1", h.ctx);
    expect(outcome).toBe("error");
    expect(h.respawn).not.toHaveBeenCalled();
    expect(h.feedback).toHaveLength(1);
    expect(h.feedback[0]).toMatchObject({ command: "/reload", status: "error" });
  });

  it("emits an honest error when the bridge send fails and there is no PID (#X3)", async () => {
    // The forward is gated on sendToSession's RETURN VALUE, not the probe: the
    // socket can close between the two. With no PID there is nothing to
    // respawn, so the reload must be reported as failed rather than dropped.
    const h = harness({ connected: true, sendOk: false, pid: undefined });
    const outcome = await dispatchReload("S1", h.ctx);
    expect(outcome).toBe("error");
    expect(h.respawn).not.toHaveBeenCalled();
    expect(h.feedback).toHaveLength(1);
    expect(h.feedback[0]).toMatchObject({ command: "/reload", status: "error" });
  });

  it("defers a compacting session: no respawn, one deferred notice, reloaded once idle (#X8)", async () => {
    vi.useFakeTimers();
    const h = harness({ compacting: true, pid: 4242, connected: true });
    const outcome = await dispatchReload("S1", h.ctx);
    expect(outcome).toBe("deferred");
    expect(h.respawn).not.toHaveBeenCalled();
    expect(h.feedback).toHaveLength(1);
    expect(h.feedback[0]).toMatchObject({ command: "/reload", status: "deferred" });
    expect(h.feedback[0].message).toMatch(/compaction/);
  });

  it("defers a connected streaming session: no respawn, one deferred notice, no error (#X5)", async () => {
    vi.useFakeTimers();
    const h = harness({ status: "streaming", connected: true, pid: 42 });
    const outcome = await dispatchReload("S1", h.ctx);
    expect(outcome).toBe("deferred");
    expect(h.respawn).not.toHaveBeenCalled();
    expect(h.feedback).toHaveLength(1);
    expect(h.feedback[0]).toMatchObject({ command: "/reload", status: "deferred" });
    expect(h.feedback[0].message).toMatch(/responding/);
    expect(h.feedback.some((f) => f.status === "error")).toBe(false);
  });

  it("emits an error for an unknown session", async () => {
    const h = harness({ missingSession: true });
    const outcome = await dispatchReload("S1", h.ctx);
    expect(outcome).toBe("error");
    expect(h.feedback).toHaveLength(1);
  });
});

// ── Arg-form `/reload …` text waits on the same busy rule (#E17) ─────────
// See change: fix-reload-during-run (test-plan #E17).
describe("handleSendPrompt — arg-form /reload gating (#E17)", () => {
  function promptCtx(status: string) {
    const sessions: Record<string, any> = {
      S1: { id: "S1", cwd: "/p", sessionFile: "/p/s.jsonl", status },
    };
    const feedback: Array<{ command: string; status: string }> = [];
    const sendToSession = vi.fn().mockReturnValue(true);
    const ctx = {
      ws: { readyState: 1 },
      sessionManager: { get: (sid: string) => sessions[sid], update: vi.fn(), unregister: vi.fn() },
      piGateway: { sendToSession, isSessionConnected: vi.fn().mockReturnValue(true) },
      headlessPidRegistry: { getPid: () => undefined, listSessions: () => [] },
      pendingResumeRegistry: { record: vi.fn(), consume: vi.fn() },
      pendingDashboardSpawns: new Map<string, number>(),
      eventStore: {
        insertEvent: (_sid: string, e: { data: { command: string; status: string } }) => {
          feedback.push({ command: e.data.command, status: e.data.status });
          return 1;
        },
      },
      broadcast: () => {},
      sendTo: () => {},
    } as any;
    return { ctx, sessions, sendToSession, feedback };
  }
  const prompt = { type: "send_prompt", sessionId: "S1", text: "/reload x" } as any;

  it("#E17 (a) busy: not forwarded while busy, one deferred notice, forwarded unchanged once idle", async () => {
    vi.useFakeTimers();
    const h = promptCtx("streaming");
    await handleSendPrompt(prompt, h.ctx);
    expect(h.sendToSession).not.toHaveBeenCalled();
    expect(h.feedback).toEqual([{ command: "/reload", status: "deferred" }]);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(h.sendToSession).not.toHaveBeenCalled();
    h.sessions.S1.status = "idle";
    await vi.advanceTimersByTimeAsync(2_100);
    expect(h.sendToSession).toHaveBeenCalledTimes(1);
    expect(h.sendToSession).toHaveBeenCalledWith("S1", prompt);
    expect(h.feedback).toEqual([{ command: "/reload", status: "deferred" }]);
  });

  it("#E17 (b) idle: forwarded unchanged at once, no deferred notice", async () => {
    vi.useFakeTimers();
    const h = promptCtx("idle");
    await handleSendPrompt(prompt, h.ctx);
    expect(h.sendToSession).toHaveBeenCalledTimes(1);
    expect(h.sendToSession).toHaveBeenCalledWith("S1", prompt);
    expect(h.feedback).toEqual([]);
  });
});
