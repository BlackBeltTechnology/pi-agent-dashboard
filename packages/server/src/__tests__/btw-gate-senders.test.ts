/**
 * Side-thread gate + relay against the REAL server: a fake bridge registers
 * over the pi WebSocket (with / without `capabilities`), browsers connect over
 * `/ws`, REST goes over HTTP. Every sender funnels through the one gate in
 * `piGateway.sendToSession`.
 *
 * Covers test-plan #E11 (old bridge via REST), #E12 (plugin send + initial
 * prompt), #E14 (REST `/btw:inject` forwarded), #X8 (server restart), #X14
 * (bridge lost, wired), #X15 (bridge reconnect, wired), #X17 (capability only
 * after hydration) and #P2 (relay latency budget). Harness glue follows
 * `session-api.test.ts` (real bridge WS + REST) and
 * `event-wiring-preferences-before-initial-prompt.test.ts` (initial prompt).
 * See change: add-btw-side-thread (tasks 4.5, 4.6, 4.8, 4.10, 4.12, 4.13, 4.14, 4.15).
 */
import { type BtwStateSnapshot, emptyBtwState } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { sendPromptExplainingBtwRefusal } from "../btw-gate.js";
import { createServer, type DashboardServer } from "../server.js";
import { proofFetch, proofWebSocket } from "../test-support/local-credential-stamp.js";

let server: DashboardServer;
let httpPort: number;
let piPort: number;
const open: WebSocket[] = [];

beforeAll(async () => {
  server = await createServer({
    port: 0, piPort: 0, host: "127.0.0.1", dev: true,
    autoShutdown: false, shutdownIdleSeconds: 999, tunnel: false,
  });
  await server.start();
  httpPort = server.httpPort()!;
  piPort = server.piPort()!;
});

afterAll(async () => {
  await server.stop();
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const ws of open.splice(0)) {
    try { ws.close(); } catch { /* */ }
  }
});

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** Poll with `setImmediate` only, so it keeps working while `setTimeout` is faked. */
async function untilImmediate(pred: () => boolean, maxTurns = 5000): Promise<void> {
  for (let i = 0; i < maxTurns && !pred(); i++) await new Promise((r) => setImmediate(r));
  if (!pred()) throw new Error("untilImmediate: condition not met");
}

interface Bridge {
  ws: WebSocket;
  /** Inbound frames by type. */
  got: Array<Record<string, any>>;
  send(msg: Record<string, unknown>): void;
  prompts(): Array<Record<string, any>>;
  btwCommands(): Array<Record<string, any>>;
}

/** A fake bridge: registers `id` (optionally with capabilities / driver) and records what the server sends it. */
async function connectBridge(id: string, extra: Record<string, unknown> = {}): Promise<Bridge> {
  const ws = new WebSocket(`ws://127.0.0.1:${piPort}`);
  open.push(ws);
  const got: Array<Record<string, any>> = [];
  ws.on("message", (raw) => {
    try { got.push(JSON.parse(String(raw))); } catch { /* */ }
  });
  await new Promise<void>((resolve, reject) => {
    ws.on("open", () => resolve());
    ws.on("error", reject);
  });
  ws.send(JSON.stringify({ type: "session_register", sessionId: id, cwd: `/tmp/${id}`, source: "cli", ...extra }));
  ws.send(JSON.stringify({ type: "replay_complete", sessionId: id }));
  await vi.waitFor(() => expect(server.sessionManager.get(id)).toBeDefined());
  await tick(80);
  return {
    ws,
    got,
    send: (m) => ws.send(JSON.stringify(m)),
    prompts: () => got.filter((m) => m.type === "send_prompt"),
    btwCommands: () => got.filter((m) => m.type === "btw_command"),
  };
}

interface Browser {
  ws: WebSocket;
  got: Array<Record<string, any>>;
  send(msg: Record<string, unknown>): void;
  btw(): Array<Record<string, any>>;
}

async function connectBrowser(): Promise<Browser> {
  const ws = proofWebSocket(`ws://127.0.0.1:${httpPort}/ws`);
  open.push(ws);
  const got: Array<Record<string, any>> = [];
  ws.on("message", (raw) => {
    try { got.push(JSON.parse(String(raw))); } catch { /* */ }
  });
  await new Promise<void>((resolve, reject) => {
    ws.on("open", () => resolve());
    ws.on("error", reject);
  });
  return {
    ws,
    got,
    send: (m) => ws.send(JSON.stringify(m)),
    btw: () => got.filter((m) => m.type === "btw_state" || m.type === "btw_delta"),
  };
}

async function subscribe(b: Browser, sessionId: string) {
  b.send({ type: "subscribe", sessionId });
  await tick(100);
}

const postPrompt = (id: string, text: string) =>
  proofFetch(`http://127.0.0.1:${httpPort}/api/session/${id}/prompt`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text }),
  });

const feedback = (sid: string) =>
  server.eventStore
    .getEvents(sid, 1)
    .map((e) => e.event as { eventType: string; data: { message?: string } })
    .filter((e) => e.eventType === "command_feedback");

const running = (turnId = "T", partial = "abc", seq = 3): BtwStateSnapshot => ({
  ...emptyBtwState(),
  busy: true,
  inFlight: { turnId, kind: "turn", question: "why?", partial, seq, startedAt: 1 },
});

describe("btw gate — non-browser senders", () => {
  it("E11: old bridge (no capabilities) — REST `/btw hello` is refused, nothing forwarded; plain `hello` still is", async () => {
    const bridge = await connectBridge("e11-old");
    const res = await postPrompt("e11-old", "/btw hello");
    expect(res.status).toBe(409);
    const body = (await res.json()) as any;
    expect(body).toMatchObject({ success: false, transmitted: false });
    expect(body.error).toMatch(/side thread unavailable/i);
    await tick(100);
    expect(bridge.prompts()).toHaveLength(0);

    const plain = await postPrompt("e11-old", "hello");
    expect(plain.status).toBe(200);
    await vi.waitFor(() => expect(bridge.prompts()).toHaveLength(1));
    expect(bridge.prompts()[0]?.text).toBe("hello");
  });

  it("E14: REST `/btw:inject` to a capable session is forwarded unchanged (no preview for non-browser origin)", async () => {
    const bridge = await connectBridge("e14-cap", { capabilities: { btw: 1 } });
    const res = await postPrompt("e14-cap", "/btw:inject");
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(bridge.prompts()).toHaveLength(1));
    expect(bridge.prompts()[0]).toMatchObject({ type: "send_prompt", sessionId: "e14-cap", text: "/btw:inject" });
  });

  it("E12: plugin send `/btw hi` to a team-confined (no btw) and a bridge-less session is refused with an explanation", async () => {
    const confined = await connectBridge("e12-team"); // registered without `btw`
    server.sessionManager.register({ id: "e12-bridgeless", cwd: "/tmp/e12-bl", source: "cli" } as never); // no socket at all
    const sendToSession = vi.fn(() => true);
    const deps = {
      sessionManager: server.sessionManager,
      piGateway: { sendToSession },
      eventStore: server.eventStore,
      broadcastEvent: (sid: string, seq: number, ev: any) => server.browserGateway.broadcastEvent(sid, seq, ev),
    };
    for (const id of ["e12-team", "e12-bridgeless"]) {
      const sent = sendPromptExplainingBtwRefusal(deps, id, { type: "send_prompt", sessionId: id, text: "/btw hi" });
      expect(sent).toBe(false);
      expect(feedback(id).at(-1)?.data.message).toMatch(/side thread unavailable/i);
    }
    await tick(100);
    expect(sendToSession).not.toHaveBeenCalled();
    expect(confined.prompts()).toHaveLength(0);
    // The gate is btw-only: a plain plugin prompt still goes out.
    expect(sendPromptExplainingBtwRefusal(deps, "e12-team", { type: "send_prompt", sessionId: "e12-team", text: "plain" })).toBe(true);
    expect(sendToSession).toHaveBeenCalledTimes(1);
  });

  it("E12: an initial prompt `/btw hi` for a session that registers without btw is refused with an explanation", async () => {
    const cwd = "/tmp/e12-initial";
    expect(server.pendingInitialPromptRegistry.enqueue(cwd, "/btw hi")).toBe(true);
    const ws = new WebSocket(`ws://127.0.0.1:${piPort}`);
    open.push(ws);
    const inbound: Array<Record<string, any>> = [];
    ws.on("message", (raw) => {
      try { inbound.push(JSON.parse(String(raw))); } catch { /* */ }
    });
    await new Promise<void>((resolve) => ws.on("open", () => resolve()));
    ws.send(JSON.stringify({ type: "session_register", sessionId: "e12-init", cwd, source: "cli" }));
    ws.send(JSON.stringify({ type: "replay_complete", sessionId: "e12-init" }));
    await vi.waitFor(() => expect(feedback("e12-init")).toHaveLength(1));
    expect(feedback("e12-init")[0]?.data.message).toMatch(/side thread unavailable/i);
    expect(inbound.filter((m) => m.type === "send_prompt")).toHaveLength(0);
  });

  it("X17: capability absent while resuming, then reported — btw_command refused, then forwarded once", async () => {
    const bridge = await connectBridge("x17");
    const browser = await connectBrowser();
    await subscribe(browser, "x17");

    browser.send({ type: "btw_command", sessionId: "x17", op: "ask", text: "hi" });
    await vi.waitFor(() => expect(feedback("x17")).toHaveLength(1));
    expect(feedback("x17")[0]?.data.message).toMatch(/side thread unavailable/i);
    expect(bridge.btwCommands()).toHaveLength(0);
    expect(server.sessionManager.get("x17")?.capabilities).toBeUndefined();

    // Thread restored: the bridge re-registers and reports the capability.
    bridge.send({ type: "session_register", sessionId: "x17", cwd: "/tmp/x17", source: "cli", capabilities: { btw: 1 } });
    await vi.waitFor(() => expect(server.sessionManager.get("x17")?.capabilities).toEqual({ btw: 1 }));
    browser.send({ type: "btw_command", sessionId: "x17", op: "ask", text: "hi" });
    await vi.waitFor(() => expect(bridge.btwCommands()).toHaveLength(1));
    expect(bridge.btwCommands()[0]).toMatchObject({ sessionId: "x17", op: "ask", text: "hi" });

    // A later register that drops the flag clears it again (absent → cleared).
    bridge.send({ type: "session_register", sessionId: "x17", cwd: "/tmp/x17", source: "cli" });
    await vi.waitFor(() => expect(server.sessionManager.get("x17")?.capabilities).toBeUndefined());
  });
});

describe("btw relay — through the real server", () => {
  it("X8: fresh server cache; bridge reconnects mid-answer and sends btw_state; a subscribing browser's first side-thread frame is that snapshot", async () => {
    const bridge = await connectBridge("x8", { capabilities: { btw: 1 } });
    bridge.send({ type: "btw_state", sessionId: "x8", state: running("T", "partial so far", 4) });
    await vi.waitFor(() => expect(server.browserGateway.btwRelay.getState("x8")?.inFlight?.seq).toBe(4));

    const browser = await connectBrowser();
    await subscribe(browser, "x8");
    const btw = browser.btw();
    expect(btw[0]).toMatchObject({ type: "btw_state", sessionId: "x8" });
    expect(btw[0]?.state.inFlight).toMatchObject({ question: "why?", partial: "partial so far", seq: 4 });
    // Never stored as a chat event.
    expect(server.eventStore.getEvents("x8", 1).some((e) => JSON.stringify(e.event).includes("btw_"))).toBe(false);
  });

  it("X14 (wired): bridge socket closes mid-answer; after the grace every subscriber sees the turn interrupted", async () => {
    const bridge = await connectBridge("x14", { capabilities: { btw: 1 } });
    const b1 = await connectBrowser();
    const b2 = await connectBrowser();
    await subscribe(b1, "x14");
    await subscribe(b2, "x14");
    bridge.send({ type: "btw_state", sessionId: "x14", state: running("T", "abc", 3) });
    await vi.waitFor(() => expect(b1.btw()).toHaveLength(1));

    const lost = vi.spyOn(server.browserGateway.btwRelay, "onBridgeLost");
    // Fake only setTimeout/clearTimeout from here: real socket I/O keeps flowing.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      bridge.ws.close();
      // The server noticed the close once the gateway handed it to the relay.
      await untilImmediate(() => lost.mock.calls.some(([id]) => id === "x14"));
      vi.advanceTimersByTime(10_001);
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() => expect(b1.btw().at(-1)?.state?.interrupted).toEqual({ turnId: "T", partial: "abc" }));
    await vi.waitFor(() => expect(b2.btw().at(-1)?.state?.interrupted).toEqual({ turnId: "T", partial: "abc" }));
    expect(b1.btw().at(-1)?.state?.inFlight).toBeNull();
  });

  it("X15 (wired): bridge reconnects before the grace; no interrupted mark; no gap or duplicate", async () => {
    const first = await connectBridge("x15", { capabilities: { btw: 1 } });
    const b1 = await connectBrowser();
    await subscribe(b1, "x15");
    first.send({ type: "btw_state", sessionId: "x15", state: running("T", "abc", 3) });
    await vi.waitFor(() => expect(b1.btw()).toHaveLength(1));

    const lost = vi.spyOn(server.browserGateway.btwRelay, "onBridgeLost");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let second: Bridge;
    try {
      first.ws.close();
      await untilImmediate(() => lost.mock.calls.some(([id]) => id === "x15"));
      vi.advanceTimersByTime(9000);
      second = await connectBridgeNoWait("x15", { capabilities: { btw: 1 } });
      second.send({ type: "btw_state", sessionId: "x15", state: running("T", "abcdef", 6) });
      for (const [seq, d] of [[6, "f"], [7, "g"], [8, "h"], [9, "i"]] as const) {
        second.send({ type: "btw_delta", sessionId: "x15", threadId: "th", turnId: "T", seq, delta: d });
      }
      await untilImmediate(() => b1.btw().filter((m) => m.type === "btw_delta").length >= 3);
      vi.advanceTimersByTime(10_000);
    } finally {
      vi.useRealTimers();
    }
    await tick(50);
    const btw = b1.btw();
    expect(btw.some((m) => m.state?.interrupted)).toBe(false);
    expect(btw.filter((m) => m.type === "btw_delta").map((m) => m.seq)).toEqual([7, 8, 9]);
    expect(server.browserGateway.btwRelay.getState("x15")?.inFlight).toMatchObject({ partial: "abcdefghi", seq: 9 });
  });

  it("P2: p95 relay latency (bridge frame in → browser socket) < 50 ms over 1000 deltas", async () => {
    const bridge = await connectBridge("p2", { capabilities: { btw: 1 } });
    const browser = await connectBrowser();
    await subscribe(browser, "p2");
    bridge.send({ type: "btw_state", sessionId: "p2", state: { ...running("T", "", 0) } });
    await vi.waitFor(() => expect(browser.btw()).toHaveLength(1));

    const sentAt = new Map<number, number>();
    const latencies: number[] = [];
    browser.ws.on("message", (raw) => {
      const now = performance.now();
      let m: any;
      try { m = JSON.parse(String(raw)); } catch { return; }
      if (m.type === "btw_delta") {
        const t0 = sentAt.get(m.seq);
        if (t0 !== undefined) latencies.push(now - t0);
      }
    });

    const N = 1000;
    for (let seq = 1; seq <= N; seq++) {
      sentAt.set(seq, performance.now());
      bridge.send({ type: "btw_delta", sessionId: "p2", threadId: "th", turnId: "T", seq, delta: "x" });
      if (seq % 5 === 0) await tick(1); // streamed pace, not one synchronous burst
    }
    await vi.waitFor(() => expect(latencies.length).toBe(N), { timeout: 10_000 });
    latencies.sort((a, b) => a - b);
    const p95 = latencies[Math.floor(N * 0.95) - 1]!;
    expect(p95).toBeLessThan(50);
    expect(server.browserGateway.btwRelay.getState("p2")?.inFlight?.partial).toBe("x".repeat(N));
  }, 30_000);
});

/** Re-register an id on a NEW socket (the old one is gone) without waiting for a session record. */
async function connectBridgeNoWait(id: string, extra: Record<string, unknown>): Promise<Bridge> {
  const ws = new WebSocket(`ws://127.0.0.1:${piPort}`);
  open.push(ws);
  const got: Array<Record<string, any>> = [];
  ws.on("message", (raw) => {
    try { got.push(JSON.parse(String(raw))); } catch { /* */ }
  });
  await new Promise<void>((resolve, reject) => {
    ws.on("open", () => resolve());
    ws.on("error", reject);
  });
  ws.send(JSON.stringify({ type: "session_register", sessionId: id, cwd: `/tmp/${id}`, source: "cli", ...extra }));
  return {
    ws,
    got,
    send: (m) => ws.send(JSON.stringify(m)),
    prompts: () => got.filter((m) => m.type === "send_prompt"),
    btwCommands: () => got.filter((m) => m.type === "btw_command"),
  };
}
