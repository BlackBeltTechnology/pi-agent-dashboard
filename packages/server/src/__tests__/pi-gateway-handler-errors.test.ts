import { format } from "node:util";
/**
 * A throwing event handler is a server bug, not a malformed frame: it must be
 * logged, and must not take the connection or the following frames with it.
 * See change: harden-protocol-reconnect.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { createPiGateway } from "../pi/pi-gateway.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";

describe("pi-gateway handler errors", () => {
  let gateway: ReturnType<typeof createPiGateway> | undefined;
  let client: WebSocket | undefined;

  afterEach(() => {
    client?.terminate();
    gateway?.stop();
    vi.restoreAllMocks();
  });

  async function start(onEvent: (sessionId: string, msg: { type: string }) => void): Promise<WebSocket> {
    const gw = createPiGateway(createMemorySessionManager(), { pingInterval: 0 });
    gateway = gw;
    gw.onEvent = onEvent as typeof gw.onEvent;
    gw.start(0, "127.0.0.1");
    await vi.waitFor(() => expect(typeof gw.address()).toBe("number"));
    const ws = new WebSocket(`ws://127.0.0.1:${gw.address()}`);
    client = ws;
    await new Promise((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
    return ws;
  }

  const forward = (ws: WebSocket, secret = "") =>
    ws.send(JSON.stringify({ type: "event_forward", sessionId: "S", event: { eventType: "x", data: { secret } } }));

  it("logs a throwing handler once per window, without the payload, and keeps processing", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    let calls = 0;
    const seen: string[] = [];
    const ws = await start((_sid, msg) => {
      if (msg.type === "session_register") return;
      if (msg.type === "event_forward") {
        calls++;
        // Real errors quote their input, also over several lines and as properties.
        const { secret } = (msg as unknown as { event: { data: { secret: string } } }).event.data;
        throw Object.assign(new TypeError(`bad value ${secret}\n    at ${secret}`), { input: secret });
      }
      seen.push(msg.type);
    });
    ws.send(JSON.stringify({ type: "session_register", sessionId: "S", cwd: "/tmp/x", source: "tui" }));
    forward(ws, "hunter2");
    forward(ws);
    ws.send(JSON.stringify({ type: "commands_list", sessionId: "S", commands: [] }));
    await vi.waitFor(() => expect(seen).toEqual(["commands_list"]));

    expect(calls).toBe(2);
    const lines = error.mock.calls.filter((c) => String(c[0]).includes("handler error"));
    expect(lines).toHaveLength(1);
    expect(String(lines[0]![0])).toContain("type=event_forward");
    expect(String(lines[0]![0])).toContain("session=S");
    const rendered = format(...lines[0]!);
    expect(rendered).toContain("TypeError");
    expect(rendered).toMatch(/pi-gateway-handler-errors\.test\.ts:\d+/);
    expect(rendered).not.toContain("hunter2");
  });

  it("ignores a frame that is valid JSON but not an object", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const seen: string[] = [];
    const ws = await start((_sid, msg) => void seen.push(msg.type));
    ws.send(JSON.stringify({ type: "session_register", sessionId: "S", cwd: "/tmp/x", source: "tui" }));
    ws.send(JSON.stringify("hunter2"));
    ws.send("null");
    ws.send("42");
    ws.send(JSON.stringify({ type: "commands_list", sessionId: "S", commands: [] }));
    await vi.waitFor(() => expect(seen).toContain("commands_list"));
    expect(error.mock.calls.map((c) => format(...c)).join("\n")).not.toMatch(/handler error|hunter2/);
  });

  it("logs a throwing register handler", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const ws = await start(() => {
      throw new Error("register exploded");
    });
    ws.send(JSON.stringify({ type: "session_register", sessionId: "S", cwd: "/tmp/x", source: "tui" }));
    await vi.waitFor(() =>
      expect(error.mock.calls.some((c) => String(c[0]).includes("handler error") && String(c[0]).includes("type=session_register"))).toBe(true),
    );
  });

  it("still ignores a malformed frame quietly", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const seen: string[] = [];
    const ws = await start((_sid, msg) => seen.push(msg.type));
    ws.send("{nope");
    ws.send(JSON.stringify({ type: "session_register", sessionId: "S", cwd: "/tmp/x", source: "tui" }));
    await vi.waitFor(() => expect(seen).toContain("session_register"));
    expect(error.mock.calls.filter((c) => String(c[0]).includes("handler error"))).toHaveLength(0);
  });
});
