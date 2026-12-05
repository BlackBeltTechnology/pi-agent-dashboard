/**
 * A `grant_response` from a socket that holds no live prompt capability settles nothing and records no
 * grant; the capable socket's answer still works.
 * See change: redesign-settings-ux-and-onboarding (test-plan #AX23).
 */
import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccessPlaneRegistry, type HeldAccessPlane } from "../access/access-plane.js";
import { GrantCoordinator } from "../access/grant-coordinator.js";
import { requirePromptCapability } from "../access/grant-response-gate.js";
import { __resetPromptChannels } from "../access/prompt-channel.js";
import { createBrowserGateway } from "../pairing/browser-gateway.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import type { PiGateway } from "../pi/pi-gateway.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";

function fakeWs() {
  const ws = new EventEmitter() as EventEmitter & Record<string, unknown>;
  Object.assign(ws, { send: vi.fn(), close: vi.fn(), readyState: 1, OPEN: 1, bufferedAmount: 0 });
  return ws;
}
const flush = () => new Promise((r) => setTimeout(r, 20));
const deliver = async (ws: EventEmitter, msg: unknown) => {
  ws.emit("message", Buffer.from(JSON.stringify(msg)));
  await flush();
};

let errorSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  errorSpy.mockRestore();
  __resetPromptChannels();
});

describe("AX23 — an answer without the issued prompt capability is refused", () => {
  it("settles nothing and records 0 grants; the capable socket's answer is honoured", async () => {
    const gateway = createBrowserGateway(createMemorySessionManager(), createMemoryEventStore(() => false), {
      start: vi.fn(),
      stop: vi.fn(),
      sendToSession: vi.fn(),
      getConnectedSessionIds: vi.fn(() => []),
      hasSession: vi.fn(() => false),
      onEvent: vi.fn(),
    } as unknown as PiGateway);
    // Only a request carrying `x-capable` is issued a capability.
    gateway.setPromptCapabilityPolicy((h) => (h as Record<string, unknown>)["x-capable"] === "1");
    const bare = fakeWs();
    const capable = fakeWs();
    gateway.wss.emit("connection", bare, { headers: { origin: "http://127.0.0.1:8000", host: "127.0.0.1:8000" } });
    gateway.wss.emit("connection", capable, {
      headers: { origin: "http://127.0.0.1:8000", host: "127.0.0.1:8000", "x-capable": "1" },
    });
    await flush();

    const grant = vi.fn(async () => ({ ok: true as const, store: "access-grants.json" }));
    const planes = new AccessPlaneRegistry();
    planes.register({
      id: "filesystem",
      mode: "held",
      yoloEligible: true,
      store: "access-grants.json",
      subjectOf: (raw: string) => raw || null,
      keyOf: (s: string) => s,
      describe: () => ({ mode: "held", verdicts: ["allow-once", "allow-always", "deny"], store: "access-grants.json" }),
      grant,
    } satisfies HeldAccessPlane);
    const sent: Array<{ type: string; promptId?: string; plane?: string; subject?: string }> = [];
    const coordinator = new GrantCoordinator({
      planes,
      broadcast: (m) => sent.push(m as never),
      hostGateMode: () => "enforce",
      promptEnabled: () => true,
      killSwitch: () => false,
      operatorChannels: () => 1,
      onTransition: () => {},
    });
    gateway.registerHandler(
      "grant_response",
      requirePromptCapability(gateway.holdsLiveCapability, (msg) => void coordinator.onResponse(msg)),
    );

    coordinator.onDenial(
      { plane: "filesystem", rawSubject: "/work/repo", origin: "s1", channel: "sock", requestHoldsCapability: true },
      true,
    );
    const prompt = sent.find((m) => m.type === "grant_request")!;
    const answer = { type: "grant_response", promptId: prompt.promptId, plane: prompt.plane, subject: prompt.subject, verdict: "allow-always" };

    await deliver(bare, answer);
    expect(grant).not.toHaveBeenCalled();
    expect(coordinator.registry.get(prompt.promptId!)).toBeDefined(); // still pending
    expect(coordinator.recentVerdicts()).toHaveLength(0);

    await deliver(capable, answer);
    expect(grant).toHaveBeenCalledTimes(1);
    expect(coordinator.registry.get(prompt.promptId!)).toBeUndefined();
  });
});
