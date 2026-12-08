/**
 * Shared fixtures of `push-webhook-transport.test.ts` and its `push-webhook-transport.budget.test.ts` sibling:
 * a real local `http.createServer` receiver, the session-attention payload and a webhook push token.
 *
 * See change: migrate-budget-assertions (B-srv-117; design D3).
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { PushPayload, PushToken } from "../../push/push-transports/types.js";

export interface Receiver {
  port: number;
  requests: Array<{ method: string; url: string; headers: http.IncomingHttpHeaders; body: string }>;
  connections: number;
  close(): Promise<void>;
}

export async function receiver(handler: (req: http.IncomingMessage, res: http.ServerResponse) => void): Promise<Receiver> {
  const requests: Receiver["requests"] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => {
      body += c;
    });
    req.on("end", () => {
      requests.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body });
      handler(req, res);
    });
  });
  const rec: Receiver = {
    port: 0,
    requests,
    connections: 0,
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
  server.on("connection", () => {
    rec.connections++;
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  rec.port = (server.address() as AddressInfo).port;
  return rec;
}

export const payload: PushPayload = {
  type: "session_attention",
  trigger: "turn_end",
  sessionId: "abc-123",
  title: "proj: turn finished",
  body: "m1",
  url: "/session/abc-123",
};

export const token = (url: string, label?: string): PushToken => ({
  id: "t1",
  deviceToken: url,
  transport: "webhook",
  ...(label ? { label } : {}),
  registeredAt: 0,
  lastUsedAt: 0,
});
