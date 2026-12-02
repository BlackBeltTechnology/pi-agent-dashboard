/**
 * Shared rig for the bridge-contention tests: a real `createPiGateway` on an OS-assigned loopback port plus
 * real `ws` clients. Used by `contention-performance.test.ts` (blocking, P3) and its budget sibling.
 * See change: fix-duplicate-bridge-registration; migrate-budget-assertions.
 */
import { WebSocket } from "ws";
import { createPiGateway } from "../pi/pi-gateway.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";

export const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function waitForOpen(ws: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    if (ws.readyState === WebSocket.OPEN) return resolve();
    ws.on("open", () => resolve());
    ws.on("error", reject);
    setTimeout(() => reject(new Error("open timeout")), 3000);
  });
}

export async function waitForBind(gateway: { address(): number | string | null }): Promise<number> {
  for (let i = 0; i < 200; i++) {
    const port = gateway.address();
    if (typeof port === "number") return port;
    await delay(10);
  }
  throw new Error("gateway did not bind a port");
}

/** One gateway + the client sockets opened against it; call `cleanup()` from `afterEach`. */
export function createContentionRig() {
  let gateway: ReturnType<typeof createPiGateway> | undefined;
  const sockets: WebSocket[] = [];

  async function start(opts: Record<string, unknown> = {}) {
    const sessionManager = createMemorySessionManager();
    const gw = createPiGateway(sessionManager, { pingInterval: 0, ...opts });
    gateway = gw;
    gw.start(0, "127.0.0.1");
    const port = await waitForBind(gw);
    return { sessionManager, port };
  }

  async function client(port: number) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    ws.on("error", () => {});
    sockets.push(ws);
    await waitForOpen(ws);
    return ws;
  }

  function reg(ws: WebSocket, sessionId: string, extra: Record<string, unknown> = {}) {
    ws.send(JSON.stringify({ type: "session_register", sessionId, cwd: "/w", source: "tui", ...extra }));
  }

  function cleanup() {
    for (const ws of sockets) ws.terminate();
    sockets.length = 0;
    gateway?.stop();
  }

  return {
    start,
    client,
    reg,
    cleanup,
    get gateway(): ReturnType<typeof createPiGateway> {
      if (!gateway) throw new Error("gateway not started");
      return gateway;
    },
  };
}
