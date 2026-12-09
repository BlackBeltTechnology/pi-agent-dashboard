/**
 * The bridge bounds helper's output at exactly the 64 KiB UTF-8 limit is accepted
 * by the server gateway (both sides use the same byte unit; no envelope growth).
 * test-plan #E23. See change: add-context-breakdown-view (task 7.1).
 */
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { applyBounds } from "../../../extension/src/context-breakdown/bounds.js";
import { createBreakdownRelay } from "../context-breakdown-relay.js";
import { createPiGateway } from "../pi/pi-gateway.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { mkBreakdown } from "./helpers/context-breakdown-fixtures.js";

const gateways: Array<{ stop: () => void }> = [];
const sockets: WebSocket[] = [];
afterEach(() => {
  for (const ws of sockets.splice(0)) ws.terminate();
  for (const g of gateways.splice(0)) g.stop();
});
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("bounds helper ↔ server size gate agreement", () => {
  it("E23: bounds output of exactly 65,536 bytes is stored", async () => {
    const gw = createPiGateway(createMemorySessionManager(), { pingInterval: 0 });
    const relay = createBreakdownRelay({ sendToSubscribers: () => {} });
    gw.onEvent = (sid, msg) => { if (msg.type === "context_breakdown") relay.set(sid, msg as never); };
    gw.start(0, "127.0.0.1");
    gateways.push(gw);
    let addr = gw.address();
    for (let i = 0; typeof addr !== "number" && i < 300; i++) { await delay(10); addr = gw.address(); }

    // Pad to exactly 65,536 bytes: multi-byte tool names, then ASCII in `model`.
    const sizeOf = (m: unknown) => Buffer.byteLength(JSON.stringify(m), "utf8");
    const base = { ...mkBreakdown("S-A"), model: "" };
    const withTools = (tools: typeof base.tools) =>
      ({ ...base, tools, counts: { ...base.counts, tools: tools.length } }) as typeof base;
    const tools: typeof base.tools = [...base.tools];
    const padTool = (i: number, n: number) => ({ name: `${i}-${"≈".repeat(n)}`, kind: "unknown" as const, chars: 1 });
    while (tools.length < 290 && 65_536 - sizeOf(withTools(tools)) > 900) tools.push(padTool(tools.length, 190));
    const rest = 65_536 - sizeOf(withTools(tools));
    tools.push(padTool(tools.length, Math.max(1, Math.min(190, Math.floor((rest - 80) / 3)))));
    let bounded = withTools(tools);
    const rem = 65_536 - sizeOf(bounded);
    expect(rem).toBeGreaterThanOrEqual(0);
    expect(rem).toBeLessThanOrEqual(200);
    bounded = { ...bounded, model: "m".repeat(rem) };
    expect(sizeOf(bounded)).toBe(65_536);
    expect(applyBounds(bounded)).toEqual(bounded);

    const ws = new WebSocket(`ws://127.0.0.1:${addr}`);
    ws.on("error", () => {});
    sockets.push(ws);
    await new Promise<void>((res, rej) => { ws.once("open", () => res()); ws.once("error", rej); });
    ws.send(JSON.stringify({ type: "session_register", sessionId: "S-A", cwd: "/tmp/cb", source: "tui" }));
    await delay(100);
    ws.send(JSON.stringify(bounded));
    for (let i = 0; !relay.get("S-A") && i < 300; i++) await delay(10);
    expect(relay.get("S-A")).toEqual(bounded);
  });
});
