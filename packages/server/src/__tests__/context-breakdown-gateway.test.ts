/**
 * `context_breakdown` through the REAL pi-gateway message loop: binding to the
 * socket's own session, strict shape + 64 KiB UTF-8 gate, relay + fan-out.
 * Delivery is observed at `onEvent` (the hook the ownership gate guards), which
 * is wired to a `breakdownRelay` whose subscriber is a collecting array.
 *
 * test-plan #X5–#X12c. See change: add-context-breakdown-view (tasks 4.12–4.21).
 */
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createBreakdownRelay } from "../context-breakdown-relay.js";
import { createPiGateway } from "../pi/pi-gateway.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { bytesOf, frameOfBytes, mkBreakdown, tool } from "./helpers/context-breakdown-fixtures.js";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const gateways: Array<{ stop: () => void }> = [];
const sockets: WebSocket[] = [];

afterEach(() => {
  for (const ws of sockets.splice(0)) ws.terminate();
  for (const g of gateways.splice(0)) g.stop();
});

async function until(pred: () => boolean, timeout = 3000): Promise<void> {
  const end = Date.now() + timeout;
  while (!pred()) {
    if (Date.now() > end) throw new Error("until: timeout");
    await delay(10);
  }
}

async function start() {
  const sessions = createMemorySessionManager();
  const gw = createPiGateway(sessions, { pingInterval: 0 });
  const browser: any[] = [];
  const relay = createBreakdownRelay({ sendToSubscribers: (_sid, m) => browser.push(m) });
  gw.onEvent = (sid, msg) => {
    if (msg.type === "context_breakdown") relay.set(sid, msg as never);
  };
  gw.start(0, "127.0.0.1");
  gateways.push(gw);
  const end = Date.now() + 3000;
  let addr = gw.address();
  while (typeof addr !== "number" && Date.now() < end) { await delay(10); addr = gw.address(); }
  return { gw, sessions, relay, browser, port: addr as number };
}

async function client(port: number) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  ws.on("error", () => {});
  sockets.push(ws);
  await new Promise<void>((res, rej) => { ws.once("open", () => res()); ws.once("error", rej); });
  return ws;
}

const reg = (ws: WebSocket, sessionId: string, extra: Record<string, unknown> = {}) =>
  ws.send(JSON.stringify({ type: "session_register", sessionId, cwd: "/tmp/cb", source: "tui", ...extra }));
const sendFrame = (ws: WebSocket, m: unknown) => ws.send(JSON.stringify(m));

async function registered(port: number, sid: string) {
  const h = await client(port);
  reg(h, sid);
  await delay(100);
  return h;
}

describe("context_breakdown gateway", () => {
  it("X5: a bound valid 10 KiB frame is stored and relayed deep-equal", async () => {
    const { port, relay, browser } = await start();
    const ws = await registered(port, "S-A");
    const m = frameOfBytes("S-A", 10 * 1024);
    sendFrame(ws, m);
    await until(() => relay.get("S-A") !== undefined);
    expect(relay.get("S-A")).toEqual(m);
    expect(browser).toEqual([m]);
  });

  it("X6: a frame naming another session is dropped; both relays unchanged", async () => {
    const { port, relay } = await start();
    const a = await registered(port, "S-A");
    const b = await registered(port, "S-B");
    const b0 = mkBreakdown("S-B", { measuredAt: 5 });
    sendFrame(b, b0);
    await until(() => relay.get("S-B") !== undefined);
    sendFrame(a, mkBreakdown("S-B", { measuredAt: 9 }));
    await delay(150);
    expect(relay.get("S-A")).toBeUndefined();
    expect(relay.get("S-B")).toEqual(b0);
  });

  it("X7: an unregistered socket cannot claim a session by sending a frame", async () => {
    const { port, relay, sessions, gw } = await start();
    const ws = await client(port);
    sendFrame(ws, mkBreakdown("S-C"));
    await delay(150);
    expect(relay.get("S-C")).toBeUndefined();
    expect(sessions.get("S-C")).toBeUndefined();
    expect(gw.isSessionConnected("S-C")).toBe(false);
  });

  it("X8: an unregistered socket naming a live session is dropped; owner keeps the entry", async () => {
    const { port, relay, gw } = await start();
    await registered(port, "S-A");
    const w2 = await client(port);
    sendFrame(w2, mkBreakdown("S-A"));
    await delay(150);
    expect(relay.get("S-A")).toBeUndefined();
    expect(gw.isSessionConnected("S-A")).toBe(true);
  });

  it("X9: a displaced socket cannot overwrite the new owner's breakdown", async () => {
    const { port, relay } = await start();
    const w1 = await client(port);
    reg(w1, "S-A", { pid: 4242 });
    await delay(100);
    const w2 = await client(port);
    reg(w2, "S-A", { pid: 4242 });
    await delay(300);
    const m2 = mkBreakdown("S-A", { measuredAt: 2 });
    sendFrame(w2, m2);
    await until(() => relay.get("S-A") !== undefined);
    sendFrame(w1, mkBreakdown("S-A", { measuredAt: 1 }));
    await delay(150);
    expect(relay.get("S-A")).toEqual(m2);
  });

  it("X10: a provisional socket cannot deliver a frame nor claim the session", async () => {
    const { port, relay, gw } = await start();
    const w = await client(port);
    reg(w, "S-P", { provisional: true });
    await delay(150);
    sendFrame(w, mkBreakdown("S-P"));
    await delay(150);
    expect(relay.get("S-P")).toBeUndefined();
    expect(gw.isSessionConnected("S-P")).toBe(false);
  });

  it("X11: 65,535 / 65,536 stored; 65,537, 80 KiB and a multibyte 66,000-byte frame dropped", async () => {
    const { port, relay } = await start();
    const ws = await registered(port, "S-A");
    const b0 = mkBreakdown("S-A", { measuredAt: 1 });
    sendFrame(ws, b0);
    await until(() => relay.get("S-A") !== undefined);

    for (const size of [65_535, 65_536]) {
      const m = frameOfBytes("S-A", size, "a", size);
      sendFrame(ws, m);
      await until(() => relay.get("S-A")?.measuredAt === size);
    }
    const kept = relay.get("S-A");
    const multibyte = frameOfBytes("S-A", 66_000, "≈", 7);
    expect(multibyte.tools.join("").length).toBeLessThan(65_536); // fewer chars than the cap, more bytes
    expect(JSON.stringify(multibyte).length).toBeLessThan(65_536);
    for (const m of [frameOfBytes("S-A", 65_537, "a", 8), frameOfBytes("S-A", 80 * 1024, "≈", 9), multibyte]) {
      expect(bytesOf(m)).toBeGreaterThan(65_536);
      sendFrame(ws, m);
    }
    await delay(250);
    expect(relay.get("S-A")).toEqual(kept);
  });

  it("X12: wrong types are dropped; B0 kept", async () => {
    const { port, relay } = await start();
    const ws = await registered(port, "S-A");
    const b0 = mkBreakdown("S-A", { measuredAt: 1 });
    sendFrame(ws, b0);
    await until(() => relay.get("S-A") !== undefined);
    const { chars: _c, ...noChars } = mkBreakdown("S-A", { measuredAt: 2 }) as any;
    const bad = [
      noChars,
      mkBreakdown("S-A", { measuredAt: 3, chars: { systemPrompt: 1, tools: "12", projectContext: 3, skills: 4 } }),
      mkBreakdown("S-A", { measuredAt: 4, tools: "nope" }),
      mkBreakdown("S-A", { measuredAt: 5, tools: [{ name: "t", kind: "evil", chars: 1 }] }),
    ];
    for (const m of bad) sendFrame(ws, m);
    await delay(250);
    expect(relay.get("S-A")).toEqual(b0);
  });

  it("X12b: unknown keys / oversize strings and lists / bad numbers are dropped; nothing leaks", async () => {
    const { port, relay, browser } = await start();
    const ws = await registered(port, "S-A");
    const b0 = mkBreakdown("S-A", { measuredAt: 1 });
    sendFrame(ws, b0);
    await until(() => relay.get("S-A") !== undefined);
    browser.length = 0;
    const bad = [
      { ...mkBreakdown("S-A", { measuredAt: 2 }), promptText: "SECRET" },
      mkBreakdown("S-A", { measuredAt: 3, tools: [{ ...tool("t"), schema: "SECRET" }] }),
      mkBreakdown("S-A", { measuredAt: 4, tools: [tool("n".repeat(201))] }),
      mkBreakdown("S-A", { measuredAt: 5, tools: Array.from({ length: 301 }, (_, i) => tool(`t${i}`)) }),
      mkBreakdown("S-A", { measuredAt: 6, chars: { systemPrompt: 1, tools: -1, projectContext: 3, skills: 4 } }),
      mkBreakdown("S-A", { measuredAt: 7, chars: { systemPrompt: 1, tools: 1.5, projectContext: 3, skills: 4 } }),
    ];
    for (const m of bad) sendFrame(ws, m);
    await delay(300);
    expect(relay.get("S-A")).toEqual(b0);
    expect(browser).toHaveLength(0);
    expect(JSON.stringify(browser)).not.toContain("SECRET");
  });

  it("X12c: boundary values are accepted and relayed deep-equal", async () => {
    const { port, relay, browser } = await start();
    const ws = await registered(port, "S-A");
    sendFrame(ws, mkBreakdown("S-A", { measuredAt: 1 }));
    await until(() => relay.get("S-A") !== undefined);
    const many = (n: number, f: (i: number) => object) => Array.from({ length: n }, (_, i) => f(i));
    const frames = [
      mkBreakdown("S-A", { measuredAt: 10, tools: [tool("n".repeat(200))] }),
      mkBreakdown("S-A", { measuredAt: 11, tools: many(300, (i) => tool(`t${i}`)) }),
      mkBreakdown("S-A", { measuredAt: 12, skills: many(300, (i) => ({ name: `s${i}`, chars: 1 })) }),
      mkBreakdown("S-A", { measuredAt: 13, contextFiles: many(50, (i) => ({ path: `/p${i}`, chars: 1 })) }),
      mkBreakdown("S-A", { measuredAt: 14, systemBlocks: many(50, (i) => ({ label: `b${i}`, kind: "other", chars: 1 })) }),
      mkBreakdown("S-A", { measuredAt: 15, tools: [tool("z", 0)] }),
    ];
    for (const m of frames) {
      browser.length = 0;
      sendFrame(ws, m);
      await until(() => relay.get("S-A")?.measuredAt === m.measuredAt);
      expect(relay.get("S-A")).toEqual(m);
      expect(browser).toEqual([m]);
    }
  });
});
