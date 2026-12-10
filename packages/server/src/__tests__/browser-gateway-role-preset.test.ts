/**
 * Gateway hop: `role_set.preset` / `role_preset_save.fromPreset` are forwarded
 * unchanged to the bridge; absent stays absent (old-bridge path).
 * See change: settings-hotfix (D3).
 */

import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { createBrowserGateway } from "../pairing/browser-gateway.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import type { PiGateway } from "../pi/pi-gateway.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";

function makeFakeWs() {
  const ws = new EventEmitter() as EventEmitter & {
    send: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    readyState: number;
    OPEN: number;
  };
  ws.send = vi.fn();
  ws.close = vi.fn();
  ws.readyState = 1;
  ws.OPEN = 1;
  return ws;
}

function makeStubPiGateway(): PiGateway {
  return {
    start: vi.fn(),
    stop: vi.fn(),
    sendToSession: vi.fn(),
    getConnectedSessionIds: vi.fn(() => []),
    hasSession: vi.fn(() => false),
    onEvent: vi.fn(),
  } as unknown as PiGateway;
}

async function send(msg: object) {
  const piGateway = makeStubPiGateway();
  const gateway = createBrowserGateway(
    createMemorySessionManager(),
    createMemoryEventStore(() => false),
    piGateway,
  );
  const ws = makeFakeWs();
  gateway.wss.emit("connection", ws, {});
  ws.emit("message", Buffer.from(JSON.stringify(msg)));
  await new Promise((r) => setImmediate(r));
  return (piGateway.sendToSession as ReturnType<typeof vi.fn>).mock.calls[0][1] as Record<string, unknown>;
}

describe("browser-gateway role preset forwarding", () => {
  it("forwards role_set preset", async () => {
    const out = await send({ type: "role_set", sessionId: "s", role: "vision", modelId: "a/b", preset: "Proxy" });
    expect(out).toEqual({ type: "role_set", sessionId: "s", role: "vision", modelId: "a/b", preset: "Proxy" });
  });
  it("omits preset when absent", async () => {
    const out = await send({ type: "role_set", sessionId: "s", role: "vision", modelId: "a/b" });
    expect("preset" in out).toBe(false);
  });
  it("forwards role_preset_save fromPreset", async () => {
    const out = await send({ type: "role_preset_save", sessionId: "s", presetName: "N", fromPreset: "Proxy" });
    expect(out).toEqual({ type: "role_preset_save", sessionId: "s", presetName: "N", fromPreset: "Proxy" });
  });
  it("omits fromPreset when absent", async () => {
    const out = await send({ type: "role_preset_save", sessionId: "s", presetName: "N" });
    expect("fromPreset" in out).toBe(false);
  });
});
