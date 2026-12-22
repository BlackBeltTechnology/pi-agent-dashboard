/**
 * `permessage-deflate` on the browser socket, over a real TCP connection
 * (change: reduce-live-stream-bandwidth, D7).
 */
import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClientOptions, WebSocket } from "ws";
import { type RealBrowserWsHarness, startRealBrowserWs, until } from "./helpers/real-browser-ws.js";

const KB = 1024;
const MAX_WS_BUFFER = 4 * KB * KB; // gateway default

interface Internals {
  _socket: { bytesRead: number; pause(): void };
  _extensions: Record<string, { params: Record<string, unknown> }>;
}
const internals = (ws: WebSocket) => ws as unknown as Internals;

describe("browser socket compression", () => {
  let h: RealBrowserWsHarness;
  beforeEach(async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    h = await startRealBrowserWs();
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await h.close();
  });

  /** A client past its bootstrap frames, recording `probe` payloads. */
  async function client(opts?: ClientOptions) {
    const ws = await h.connect(opts);
    const probes: string[] = [];
    let ready = false;
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString()) as { type: string; text?: string };
      if (msg.type === "probe") probes.push(msg.text ?? "");
      if (msg.type === "plugin_action_error") ready = true;
    });
    ws.send(JSON.stringify({ type: "plugin_action", pluginId: "none", action: "x" }));
    await until(() => ready);
    return { ws, probes };
  }
  const probe = (text: string) => h.gateway.broadcast({ type: "probe", text } as never);

  it("negotiates with no context takeover on both sides", async () => {
    const { ws } = await client();
    expect(ws.extensions).toBe("permessage-deflate");
    expect(internals(ws)._extensions["permessage-deflate"].params).toEqual({
      server_no_context_takeover: true,
      client_no_context_takeover: true,
    });
  });

  it("serves a client without the extension uncompressed", async () => {
    const { ws, probes } = await client({ perMessageDeflate: false });
    expect(ws.extensions).toBe("");
    const before = internals(ws)._socket.bytesRead;
    const text = "a".repeat(64 * KB);
    probe(text);
    await until(() => probes.length === 1);
    expect(probes).toEqual([text]);
    expect(internals(ws)._socket.bytesRead - before).toBeGreaterThan(64 * KB);
  });

  it("compresses a 64 KB message and leaves a 1 KB one alone", async () => {
    const { ws, probes } = await client();
    const wireBytesOf = async (text: string) => {
      const before = internals(ws)._socket.bytesRead;
      const count = probes.length;
      probe(text);
      await until(() => probes.length === count + 1);
      expect(probes[count]).toBe(text);
      return internals(ws)._socket.bytesRead - before;
    };
    expect(await wireBytesOf("a".repeat(KB))).toBeGreaterThan(KB);
    expect(await wireBytesOf("a".repeat(64 * KB))).toBeLessThan(4 * KB);
  });

  it("keeps send order: a large message, then a small one", async () => {
    const { ws, probes } = await client();
    expect(ws.extensions).toBe("permessage-deflate");
    const large = randomBytes(256 * KB).toString("hex");
    probe(large);
    probe("small");
    await until(() => probes.length === 2);
    expect(probes[0] === large).toBe(true);
    expect(probes[1]).toBe("small");
  });

  it("still sheds at the send-buffer limit when the client stops reading", async () => {
    const { ws } = await client();
    expect(ws.extensions).toBe("permessage-deflate");
    internals(ws)._socket.pause();
    const [server] = [...h.gateway.wss.clients];
    const frame = randomBytes(512 * KB).toString("hex"); // 1 MB of text, ~0.5 MB deflated
    let peak = 0;
    for (let i = 0; i < 60 && h.gateway.getDroppedFrameStats().total === 0; i++) {
      probe(frame);
      peak = Math.max(peak, server.bufferedAmount);
      await new Promise((r) => setTimeout(r, 5));
    }
    expect(h.gateway.getDroppedFrameStats().total).toBeGreaterThan(0);
    expect(peak).toBeLessThanOrEqual(MAX_WS_BUFFER + frame.length + KB);
  });
});
