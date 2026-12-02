/**
 * Shared helpers of `plugin-ws-route.test.ts` and its `plugin-ws-route.budget.test.ts` sibling:
 * dial / open a socket against the real upgrade handler and register a fake plugin WS scope on the
 * process-wide registry. `wssInstances` is the registry's `WebSocketServer` list each file closes in its own
 * `afterEach` (module state each file owns; the kit only appends).
 *
 * See change: migrate-budget-assertions (B-srv-89; design D3).
 */

import { getWsRouteRegistry } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import type { WebSocket as WsClient } from "ws";
import { WebSocket, WebSocketServer } from "ws";
import { withLocalProof } from "../../test-support/local-credential-stamp.js";

export const wssInstances: WebSocketServer[] = [];

export type DialResult =
  | { kind: "open" }
  | { kind: "status"; status: number }
  | { kind: "error" };

/** Dial and report HOW it ended: 101, a refusal status, or a transport error. */
export function dial(url: string, headers: Record<string, string> = {}): Promise<DialResult> {
  return new Promise((resolve) => {
    const ws = new WebSocket(url, { headers: withLocalProof(url, headers) });
    let settled = false;
    const done = (r: DialResult) => {
      if (settled) return;
      settled = true;
      try {
        ws.close();
      } catch {
        /* best-effort */
      }
      resolve(r);
    };
    ws.on("open", () => done({ kind: "open" }));
    ws.on("unexpected-response", (_req, res) => done({ kind: "status", status: res.statusCode ?? 0 }));
    ws.on("error", () => done({ kind: "error" }));
    setTimeout(() => done({ kind: "error" }), 5000);
  });
}

export const isStatus = (r: DialResult, code: number) => r.kind === "status" && r.status === code;
export const isOpen = (r: DialResult) => r.kind === "open";

/** Open a socket and keep it open (for teardown assertions). */
export function openSocket(url: string, headers: Record<string, string> = {}): Promise<WsClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers: withLocalProof(url, headers) });
    ws.on("open", () => resolve(ws));
    ws.on("unexpected-response", (_req, res) =>
      reject(new Error(`upgrade refused: HTTP ${res.statusCode}`)),
    );
    ws.on("error", (e) => reject(e));
  });
}

/** Resolve with the close code once the socket closes. */
export function closeCode(ws: WsClient): Promise<number> {
  return new Promise((resolve) => ws.on("close", (code) => resolve(code)));
}

/**
 * Register a fake plugin scope on the real registry, simulating a plugin
 * server entry's activation. `handleUpgrade` completes the WS handshake and
 * tracks the socket (as a real plugin must via `meta.trackSocket`).
 */
export function registerPluginScope(
  pluginId: string,
  scope: string,
  pathPrefix: string,
  admitOrigins: string[],
  opts: { requirePluginToken?: boolean; peerCredential?: "plugin"; onUpgrade?: () => void } = {},
): void {
  const registry = getWsRouteRegistry();
  const wss = new WebSocketServer({ noServer: true });
  wssInstances.push(wss);
  registry.beginActivation(pluginId);
  registry.register(pluginId, scope, {
    pathPrefix,
    admitOrigins,
    ...(opts.peerCredential ? { peerCredential: opts.peerCredential } : {}),
    handleUpgrade: (request, socket, head, meta) => {
      opts.onUpgrade?.();
      // Optional fake per-connection credential: `?token=good` (the plugin's
      // own secret — the ONLY credential core never evaluates).
      if (opts.requirePluginToken && !(request.url ?? "").includes("token=good")) {
        socket.destroy();
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => meta.trackSocket(ws));
    },
  });
  registry.endActivation(pluginId);
}

// The plugin id the toggle test uses — a real discovered plugin (client-only,
// no dependents) so POST /api/plugins/:id/toggle resolves it.
export const TOGGLE_PLUGIN_ID = "demo";
