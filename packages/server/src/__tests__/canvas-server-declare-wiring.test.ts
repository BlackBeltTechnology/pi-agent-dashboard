/**
 * `canvas_server_declare` over the real gateway socket (R4): the session is the connection's, a dashboard-own port is
 * refused through the live-server manager, an ordinary loopback port is accepted. The chip fan-out and every other
 * rule are covered at handler level in canvas-server-declare.test.ts.
 * See change: enable-remote-preview-origins-by-default (D5; test-plan #RE11).
 */
import * as fs from "node:fs";
import * as net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createServer, type DashboardServer, type ServerConfig } from "../server.js";

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const baseConfig: ServerConfig = {
  port: 0, piPort: 0, host: "127.0.0.1", gatewayTcp: true, dev: true, autoShutdown: false, shutdownIdleSeconds: 999, tunnel: false,
};

describe("canvas_server_declare wiring", () => {
  let server: DashboardServer;
  let tmp: string;
  const sockets: WebSocket[] = [];
  let dashboardPort = 0;

  beforeEach(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ew-csd-")));
  });
  afterEach(async () => {
    for (const s of sockets) s.close();
    sockets.length = 0;
    await server.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  async function bridge() {
    // A concrete port: the manager's own-port set comes from the CONFIGURED ports (port:0 would list 0).
    dashboardPort = await freePort();
    server = await createServer({ ...baseConfig, port: dashboardPort });
    await server.start();
    const ws = new WebSocket(`ws://127.0.0.1:${server.piPort()}`);
    const frames: any[] = [];
    ws.on("message", (raw) => {
      try { frames.push(JSON.parse(String(raw))); } catch { /* ignore */ }
    });
    await new Promise<void>((resolve) => ws.on("open", () => resolve()));
    sockets.push(ws);
    ws.send(JSON.stringify({ type: "session_register", sessionId: "s1", cwd: "/tmp", source: "cli" }));
    await wait(150);
    return { ws, frames };
  }
  const declare = (ws: WebSocket, over: Record<string, unknown>) =>
    ws.send(JSON.stringify({ type: "canvas_server_declare", requestId: "r1", sessionId: "s1", port: 5299, path: "/", ...over }));
  const results = (frames: any[]) => frames.filter((f) => f.type === "canvas_server_declare_result");

  it("an ordinary loopback port is accepted (ok:true) and answered on the announcing socket", async () => {
    const { ws, frames } = await bridge();
    declare(ws, { title: "Mock site" });
    await wait(150);
    expect(results(frames)).toEqual([{ type: "canvas_server_declare_result", requestId: "r1", ok: true }]);
  });

  it("the dashboard's own port is refused (ok:false)", async () => {
    const { ws, frames } = await bridge();
    declare(ws, { port: dashboardPort });
    await wait(150);
    expect(results(frames)).toEqual([{ type: "canvas_server_declare_result", requestId: "r1", ok: false }]);
  });

  it("a frame naming ANOTHER session is dropped by the ownership gate: no answer, no chip", async () => {
    const { ws, frames } = await bridge();
    declare(ws, { sessionId: "someone-else" });
    await wait(150);
    expect(results(frames)).toEqual([]);
  });

  it("an invalid path is refused (ok:false)", async () => {
    const { ws, frames } = await bridge();
    declare(ws, { path: "/a/../b" });
    await wait(150);
    expect(results(frames)).toEqual([{ type: "canvas_server_declare_result", requestId: "r1", ok: false }]);
  });
});
