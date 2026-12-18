/**
 * The REST and plugin `/reload` bypass is closed: a `/reload` prompt reaching a
 * BUSY session never goes straight to the bridge — it rides the shared reload
 * queue (one `deferred` notice) and fires once the session is idle.
 *
 * REST: fastify `inject` on `POST /api/session/:id/prompt` with the real
 * `routeReloadPrompt` wired as server.ts does. Plugin: `sendToSession` is an
 * inline closure in server.ts (not separately constructible without a full
 * server), so its routing — `routeReloadPrompt(..., "plugin")` followed by
 * `routed === "continue" ? send() : routed !== "error"` — is exercised directly.
 *
 * See change: fix-reload-during-run (test-plan #E16).
 */
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ReloadHostContext, routeReloadPrompt } from "../browser-handlers/session-action-handler.js";
import { _resetForwardedReloads } from "../rpc-keeper/dispatch-reload.js";
import { _resetReloadLiveness, _setReloadLiveness } from "../rpc-keeper/reload-liveness.js";
import { registerSessionApi } from "../session/session-api.js";

const spawn = vi.hoisted(() => vi.fn());
vi.mock("../spawn-process/process-manager.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  spawnPiSession: spawn,
}));
vi.mock("../spawn-process/spawn-register-watchdog.js", () => ({ armSpawnWatchdog: vi.fn() }));

function host() {
  const sessions: Record<string, { id: string; cwd: string; sessionFile: string; status: string }> = {
    S1: { id: "S1", cwd: "/p", sessionFile: "/p/s.jsonl", status: "streaming" },
  };
  const feedback: string[] = [];
  const sendToSession = vi.fn().mockReturnValue(true);
  const pids: Record<string, number | undefined> = { S1: 1234 };
  const ctx = {
    sessionManager: { get: (id: string) => sessions[id], update: vi.fn(), unregister: vi.fn() },
    piGateway: { sendToSession, isSessionConnected: () => true },
    headlessPidRegistry: {
      getPid: (id: string) => pids[id],
      listSessions: () => [],
      killBySessionId: async (id: string) => {
        pids[id] = undefined;
        return true;
      },
      register: vi.fn(),
    },
    eventStore: {
      insertEvent: (_sid: string, e: { data: { status: string } }) => {
        feedback.push(e.data.status);
        return 1;
      },
    },
    broadcast: vi.fn(),
  } as unknown as ReloadHostContext;
  _setReloadLiveness("S1", { everConnected: true });
  return { ctx, sessions, feedback, sendToSession };
}

async function restApp(h: ReturnType<typeof host>) {
  const app = Fastify();
  registerSessionApi(app, {
    sessionManager: h.ctx.sessionManager as never,
    piGateway: h.ctx.piGateway as never,
    browserGateway: { headlessPidRegistry: h.ctx.headlessPidRegistry } as never,
    routeReloadPrompt: (sid, msg, forward) => routeReloadPrompt(sid, msg, h.ctx, forward, "rest"),
  });
  await app.ready();
  return app;
}

const sentTexts = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.map((c) => (c[1] as { text?: string })?.text);

describe("REST / plugin /reload bypass is closed (#E16)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    spawn.mockReset();
    spawn.mockResolvedValue({ success: true, pid: 4242, process: { _fake: true } });
    _resetForwardedReloads();
    _resetReloadLiveness();
  });
  afterEach(() => {
    _resetForwardedReloads();
    _resetReloadLiveness();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("#E16 REST POST /prompt {text:'/reload'} on a busy session: not sent to the bridge, one deferred, respawns once idle", async () => {
    const h = host();
    const app = await restApp(h);
    const res = await app.inject({ method: "POST", url: "/api/session/S1/prompt", payload: { text: "/reload" } });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual({ reload: "deferred" });
    expect(sentTexts(h.sendToSession)).not.toContain("/reload");
    expect(h.feedback).toEqual(["deferred"]);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(spawn).not.toHaveBeenCalled();
    h.sessions.S1.status = "idle";
    await vi.advanceTimersByTimeAsync(2_100);
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(sentTexts(h.sendToSession)).not.toContain("/reload");
    expect(h.feedback.filter((s) => s === "deferred")).toHaveLength(1);
    expect(h.feedback.filter((s) => s === "error")).toHaveLength(0);
    await app.close();
  });

  it("#E16 REST POST /prompt {text:'/reload x'} on a busy session: held, then forwarded unchanged once idle", async () => {
    const h = host();
    const app = await restApp(h);
    const res = await app.inject({ method: "POST", url: "/api/session/S1/prompt", payload: { text: "/reload x" } });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toEqual({ reload: "deferred" });
    expect(h.sendToSession).not.toHaveBeenCalled();
    expect(h.feedback).toEqual(["deferred"]);
    h.sessions.S1.status = "idle";
    await vi.advanceTimersByTimeAsync(2_100);
    expect(sentTexts(h.sendToSession)).toEqual(["/reload x"]);
    await app.close();
  });

  it("#E16 plugin sendToSession(id,'/reload') on a busy session: not sent to the bridge, one deferred, fires once idle", async () => {
    const h = host();
    const send = vi.fn(() => h.sendToSession("S1", { text: "/reload" }));
    const routed = routeReloadPrompt("S1", { text: "/reload" }, h.ctx, send, "plugin");
    // plugin sendToSession result mapping, as in server.ts
    const ok = routed === "continue" ? send() : routed !== "error";
    expect(routed).toBe("deferred");
    expect(ok).toBe(true);
    expect(send).not.toHaveBeenCalled();
    expect(h.sendToSession).not.toHaveBeenCalled();
    expect(h.feedback).toEqual(["deferred"]);
    h.sessions.S1.status = "idle";
    await vi.advanceTimersByTimeAsync(2_100);
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(h.sendToSession).not.toHaveBeenCalled();
  });

  it("#E16 plugin sendToSession(id,'/reload x') on a busy session is held, then sent unchanged once idle", async () => {
    const h = host();
    const send = vi.fn(() => h.sendToSession("S1", { text: "/reload x" }));
    const routed = routeReloadPrompt("S1", { text: "/reload x" }, h.ctx, send, "plugin");
    expect(routed).toBe("deferred");
    expect(send).not.toHaveBeenCalled();
    h.sessions.S1.status = "idle";
    await vi.advanceTimersByTimeAsync(2_100);
    expect(send).toHaveBeenCalledTimes(1);
    expect(sentTexts(h.sendToSession)).toEqual(["/reload x"]);
  });
});
