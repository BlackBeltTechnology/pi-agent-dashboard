/**
 * Shared fixtures of `preview-dispatch.test.ts` and its `preview-dispatch.budget.test.ts` sibling: a recording
 * upstream HTTP server, a `LiveServerManager` stub and the session principal / resolved-origins builders.
 *
 * See change: migrate-budget-assertions (B-srv-90; design D3).
 */
import http from "node:http";
import type { AddressInfo, Socket } from "node:net";
import type { ResolvedPreviewOrigins } from "@blackbelt-technology/pi-dashboard-shared/preview-origins.js";
import type { CapabilityPrincipal } from "../../live-server/live-capability.js";
import type { LiveServerManager } from "../../live-server/live-server-manager.js";

export const principal: CapabilityPrincipal = { kind: "session", tier: "control", sessionKey: "s1" };
export const resolved = (over: Partial<ResolvedPreviewOrigins> = {}): ResolvedPreviewOrigins => ({
  enabled: true,
  tiers: [1],
  issues: [],
  ...over,
});

export interface Seen {
  url?: string;
  host?: string;
  origin?: string;
  cookie?: string;
  method?: string;
  body?: string;
}

export class Upstream {
  readonly seen: Seen[] = [];
  readonly upgrades: Seen[] = [];
  readonly server: http.Server;
  private readonly sockets = new Set<Socket>();
  port = 0;
  constructor() {
    this.server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        this.seen.push({
          url: req.url,
          host: req.headers.host,
          origin: req.headers.origin as string | undefined,
          cookie: req.headers.cookie,
          method: req.method,
          body: Buffer.concat(chunks).toString(),
        });
        res.writeHead(404, { "content-type": "text/plain" });
        res.end("upstream-404");
      });
    });
    this.server.on("upgrade", (req, socket) => {
      this.upgrades.push({ url: req.url, host: req.headers.host, origin: req.headers.origin as string | undefined });
      socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n");
    });
    this.server.on("connection", (s) => {
      this.sockets.add(s);
      s.on("close", () => this.sockets.delete(s));
    });
  }
  async start() {
    await new Promise<void>((r) => this.server.listen(0, "127.0.0.1", r));
    this.port = (this.server.address() as AddressInfo).port;
  }
  async stop() {
    for (const s of this.sockets) s.destroy();
    await new Promise<void>((r) => this.server.close(() => r()));
  }
}

export const manager = (port: () => number): LiveServerManager =>
  ({
    get: (id: string) => (id === "vite-5173" ? { id, label: id, host: "127.0.0.1", port: port() } : undefined),
    getStatic: () => undefined,
    use: () => {},
  }) as unknown as LiveServerManager;
