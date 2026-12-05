import http from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";

/**
 * A root-absolute dev-server stand-in for the default-pool specs (#RF2, #RF3, #RX4): `/` is a page whose `<script src="/app.js">` is
 * ROOT-ABSOLUTE and whose script opens a WebSocket back to `/ws` on the page's own host. It binds `127.0.0.1` (the live-server gate only
 * accepts loopback targets) and records the cookie / authorization headers of EVERY request, upgrades included — so a spec can assert
 * that no `pi_dash_*` credential ever reaches the upstream.
 *
 * Page outcome convention (read from the framed document): `#asset` is "pending" until `/app.js` ran, then "asset-loaded"; `#ws` is
 * "pending" until the echo came back, then "echo:ping". Under a `/preview/<pid>/` base the dashboard forwards the FULL path, so the
 * upstream serves `/preview/<pid>/<rest>` as `/<rest>` (a base-aware dev server); the page's `/app.js` is still requested at the
 * dashboard root, where it does not exist — exactly the tier-5 breakage the viewer hint explains.
 * See change: enable-remote-preview-origins-by-default (test-plan #RF2, #RF3, #RX4).
 */
interface PoolUpstreamRequest {
  method: string;
  url: string;
  cookie?: string;
  authorization?: string;
  upgrade?: boolean;
}

export interface PoolUpstream {
  port: number;
  /** `http://127.0.0.1:<port>` — the previewed target. */
  url: string;
  requests: PoolUpstreamRequest[];
  /** Requests carrying a `pi_dash_*` cookie or any `Authorization` header (must stay empty). */
  leaked(): PoolUpstreamRequest[];
  close(): Promise<void>;
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>pool upstream</title></head><body>
<h1 id="static">pool upstream</h1><p id="asset">pending</p><p id="ws">pending</p>
<script src="/app.js"></script></body></html>`;

const APP_JS = `document.getElementById("asset").textContent = "asset-loaded";
const ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws");
ws.addEventListener("open", () => ws.send("ping"));
ws.addEventListener("message", (e) => { document.getElementById("ws").textContent = "echo:" + e.data; });
`;

export async function startPoolUpstream(): Promise<PoolUpstream> {
  const requests: PoolUpstreamRequest[] = [];
  const record = (req: http.IncomingMessage, upgrade: boolean): void => {
    requests.push({
      method: req.method ?? "GET",
      url: req.url ?? "/",
      cookie: req.headers.cookie,
      authorization: req.headers.authorization,
      ...(upgrade ? { upgrade: true } : {}),
    });
  };
  const server = http.createServer((req, res) => {
    record(req, false);
    const pathname = new URL(req.url ?? "/", "http://x").pathname.replace(/^\/preview\/[^/]+/, "") || "/";
    const send = (status: number, type: string, body: string) => {
      res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
      res.end(body);
    };
    if (pathname === "/") return send(200, "text/html; charset=utf-8", PAGE);
    if (pathname === "/app.js") return send(200, "text/javascript; charset=utf-8", APP_JS);
    return send(404, "text/plain; charset=utf-8", "upstream-404");
  });
  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    record(req, true);
    wss.handleUpgrade(req, socket, head, (ws) => ws.on("message", (m) => ws.send(String(m))));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    port,
    url: `http://127.0.0.1:${port}`,
    requests,
    leaked: () => requests.filter((r) => /pi_dash_/.test(r.cookie ?? "") || r.authorization !== undefined),
    close: () =>
      new Promise<void>((resolve) => {
        for (const c of wss.clients) c.terminate();
        wss.close();
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
