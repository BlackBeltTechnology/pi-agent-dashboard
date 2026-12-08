/**
 * Shared helpers of `pi-gateway-socket-transport.test.ts` and its `pi-gateway-socket-transport.budget.test.ts`
 * sibling: dial a gateway over its unix socket and wait for a socket to open. The budget copy spawns nothing,
 * so the budget file must not import `spawn` (the `spawn` import stays in the blocking sibling).
 *
 * See change: migrate-budget-assertions (B-srv-79; design D3, D10).
 */
import { WebSocket } from "ws";

/** Dial the gateway over its unix socket, exactly as the bridge does; the socket is pushed on `sockets`. */
export function dialUds(sockPath: string, sockets: WebSocket[]): WebSocket {
  const ws = new WebSocket(`ws+unix://${sockPath}:/`);
  sockets.push(ws);
  return ws;
}

export const opened = (ws: WebSocket) =>
  new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
    setTimeout(() => reject(new Error("open timeout")), 3000);
  });
