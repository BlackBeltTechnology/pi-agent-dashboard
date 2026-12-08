/**
 * Real-server harness for the side-thread (btw) gate tests: a fake bridge registers over the pi
 * WebSocket, browsers connect over `/ws`. Shared by `btw-gate-senders.test.ts` and
 * `btw-gate-senders.budget.test.ts`. State (server, ports, open sockets) lives in the closure of
 * `createBtwGateHarness()`; each test file calls `h.start()` in `beforeAll`, `h.stop()` in
 * `afterAll`, `h.closeSockets()` in `afterEach`.
 *
 * See change: migrate-budget-assertions.
 */
import { type BtwStateSnapshot, emptyBtwState } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import { expect, vi } from "vitest";
import { WebSocket } from "ws";
import { createServer, type DashboardServer } from "../../server.js";
import { proofWebSocket } from "../../test-support/local-credential-stamp.js";

export const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

export const running = (turnId = "T", partial = "abc", seq = 3): BtwStateSnapshot => ({
  ...emptyBtwState(),
  busy: true,
  inFlight: { turnId, kind: "turn", question: "why?", partial, seq, startedAt: 1 },
});

export interface Bridge {
  ws: WebSocket;
  /** Inbound frames by type. */
  got: Array<Record<string, any>>;
  send(msg: Record<string, unknown>): void;
  prompts(): Array<Record<string, any>>;
  btwCommands(): Array<Record<string, any>>;
}

export interface Browser {
  ws: WebSocket;
  got: Array<Record<string, any>>;
  send(msg: Record<string, unknown>): void;
  btw(): Array<Record<string, any>>;
}

export function createBtwGateHarness() {
  let server!: DashboardServer;
  let httpPort = 0;
  let piPort = 0;
  const open: WebSocket[] = [];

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

  return {
    async start() {
      server = await createServer({
        port: 0, piPort: 0, host: "127.0.0.1", dev: true,
        autoShutdown: false, shutdownIdleSeconds: 999, tunnel: false,
      });
      await server.start();
      httpPort = server.httpPort()!;
      piPort = server.piPort()!;
    },
    async stop() {
      await server.stop();
    },
    closeSockets() {
      for (const ws of open.splice(0)) {
        try { ws.close(); } catch { /* */ }
      }
    },
    get server() { return server; },
    get httpPort() { return httpPort; },
    get piPort() { return piPort; },
    /** Track an externally-opened socket so `closeSockets()` closes it. */
    track(ws: WebSocket) { open.push(ws); },
    connectBridge,
    connectBrowser,
    subscribe,
  };
}
