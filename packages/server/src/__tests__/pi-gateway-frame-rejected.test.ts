/**
 * A bridge frame the gateway's `ws` server rejects (over `maxPayload`) is
 * logged once with its session id (or transport) and never escapes as an
 * uncaught exception; other sessions are unaffected.
 * Covers test-plan rows X3, X4, X5. Harness: `pi-gateway-socket-transport.test.ts`.
 * See change: bound-bridge-event-payloads (D3).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { createPiGateway } from "../pi/pi-gateway.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { dialUds, opened } from "./helpers/gateway-uds-kit.js";

let tmp: string;
let sockPath: string;
let gateway: ReturnType<typeof createPiGateway> | null = null;
const sockets: WebSocket[] = [];
let lines: string[];
let uncaught: ReturnType<typeof vi.fn<(err: Error) => void>>;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pi-gw-reject-"));
  sockPath = path.join(tmp, "gateway-9999.sock");
  lines = [];
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  });
  uncaught = vi.fn<(err: Error) => void>();
  process.on("uncaughtException", uncaught);
});

afterEach(async () => {
  process.off("uncaughtException", uncaught);
  vi.restoreAllMocks();
  for (const s of sockets.splice(0)) s.terminate();
  gateway?.stop();
  await gateway?.stopped();
  gateway = null;
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Write a raw masked binary frame header declaring a 101 MiB payload (no body). */
function sendOversizeHeader(ws: WebSocket): void {
  const len = 101 * 1024 * 1024;
  const header = Buffer.alloc(14);
  header[0] = 0x82; // FIN + binary
  header[1] = 0x80 | 127; // masked, 64-bit length
  header.writeBigUInt64BE(BigInt(len), 2);
  header.writeUInt32BE(0x01020304, 10); // mask key
  (ws as unknown as { _socket: { write: (b: Buffer) => void } })._socket.write(header);
}

async function start() {
  const sessionManager = createMemorySessionManager();
  gateway = createPiGateway(sessionManager, { pingInterval: 0 });
  const events: Array<{ sessionId: string; type: string }> = [];
  gateway.onEvent = (sessionId, msg) => events.push({ sessionId, type: msg.type });
  await gateway.startOnSocket(sockPath);
  return { events };
}

async function register(sessionId: string): Promise<WebSocket> {
  const ws = dialUds(sockPath, sockets);
  await opened(ws);
  ws.send(JSON.stringify({ type: "session_register", sessionId, cwd: tmp, pid: process.pid }));
  for (let i = 0; i < 100 && !gateway!.isSessionConnected(sessionId); i++) await wait(10);
  expect(gateway!.isSessionConnected(sessionId)).toBe(true);
  return ws;
}

const rejections = () => lines.filter((l) => l.startsWith("[gateway] frame rejected"));

describe("pi-gateway frame rejection attribution", () => {
  it("X3: oversized frame from a registered bridge is logged once with its session id", async () => {
    await start();
    const ws = await register("S");
    sendOversizeHeader(ws);
    await wait(150);
    expect(rejections()).toEqual([
      "[gateway] frame rejected session=S code=WS_ERR_UNSUPPORTED_MESSAGE_LENGTH reason=Max payload size exceeded",
    ]);
    expect(uncaught).not.toHaveBeenCalled();
  });

  it("X4: rejection before registration names the transport", async () => {
    await start();
    const ws = dialUds(sockPath, sockets);
    await opened(ws);
    sendOversizeHeader(ws);
    await wait(150);
    expect(rejections()).toHaveLength(1);
    expect(rejections()[0]).toContain("session=unix ");
    expect(uncaught).not.toHaveBeenCalled();
  });

  it("X5: other sessions are unaffected", async () => {
    const { events } = await start();
    const s = await register("S");
    const t = await register("T");
    sendOversizeHeader(s);
    await wait(150);
    const before = events.filter((e) => e.sessionId === "T" && e.type === "event_forward").length;
    t.send(JSON.stringify({ type: "event_forward", sessionId: "T", event: { eventType: "x", timestamp: 1, data: {} } }));
    for (let i = 0; i < 100 && events.filter((e) => e.sessionId === "T" && e.type === "event_forward").length === before; i++) {
      await wait(10);
    }
    expect(t.readyState).toBe(1);
    expect(events.filter((e) => e.sessionId === "T" && e.type === "event_forward").length).toBe(before + 1);
    expect(uncaught).not.toHaveBeenCalled();
  });
});
