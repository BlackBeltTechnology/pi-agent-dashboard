/**
 * Shared fixtures of `push-webhook-transport.test.ts` and its `push-webhook-transport.budget.test.ts` sibling:
 * a real local `http.createServer` receiver, the session-attention payload and a webhook push token.
 * `tlsReceiver` is the HTTPS variant, also used by `push-transports.test.ts`.
 *
 * See change: migrate-budget-assertions (B-srv-117; design D3), upgrade-server-libs.
 */
import fs from "node:fs";
import http from "node:http";
import http2 from "node:http2";
import type { AddressInfo, Socket } from "node:net";
import tls from "node:tls";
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

export interface TlsReceiver {
  port: number;
  requests: Array<{ method: string; url: string; httpVersion: string; headers: http.IncomingHttpHeaders; body: Buffer }>;
  close(): Promise<void>;
}

const tlsFixture = (name: string) => fs.readFileSync(new URL(`../../tls/__tests__/fixtures/${name}`, import.meta.url), "utf8");

/**
 * HTTPS receiver for `https://a.test:<port>` that offers HTTP/2 and HTTP/1.1 and answers every
 * request with `status`. The test CA is trusted process-wide until `close()`; the caller maps
 * `a.test` to 127.0.0.1 through the transport's `lookupAll`.
 */
export async function tlsReceiver(status: number): Promise<TlsReceiver> {
  const requests: TlsReceiver["requests"] = [];
  const sockets = new Set<Socket>();
  const server = http2.createSecureServer(
    { allowHTTP1: true, key: tlsFixture("leaf-a.test-key.pem"), cert: tlsFixture("leaf-a.test.pem") },
    (req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const { method, url, httpVersion, headers } = req;
        requests.push({ method, url, httpVersion, headers, body: Buffer.concat(chunks) });
        res.writeHead(status).end();
      });
    },
  );
  server.on("connection", (socket: Socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const previousCAs = tls.getCACertificates("default");
  tls.setDefaultCACertificates([...previousCAs, tlsFixture("ca.pem")]);
  return {
    port: (server.address() as AddressInfo).port,
    requests,
    close: () =>
      new Promise<void>((r) => {
        tls.setDefaultCACertificates(previousCAs);
        server.close(() => r());
        for (const socket of sockets) socket.destroy();
      }),
  };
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
