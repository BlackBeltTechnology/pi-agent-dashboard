/**
 * Side-thread gate + relay through the REAL `createBrowserGateway` message
 * loop (fake sockets, stub bridge gateway). Browser-origin senders only; the
 * REST / plugin / initial-prompt senders live in `btw-gate-senders.test.ts`.
 *
 * Covers test-plan #E10 (ACP-backed), #E13 (old browser hand-off), #E14
 * (browser-origin `/btw hello` forwarded), #E17 (access / unknown / ended) and
 * the browser half of #X7/#X8 (fan-out to two subscribers, cached state to a
 * late subscriber). Harness glue follows `acp-pi-only-guards.test.ts`
 * (refusal assertions), `access-prompt-routes.test.ts` (access refusal) and
 * `browser-gateway-owner-gate.test.ts` (real gateway + fake sockets).
 * See change: add-btw-side-thread (tasks 4.4, 4.7, 4.8, 4.9).
 */
import { EventEmitter } from "node:events";
import { emptyBtwState, type BtwStateSnapshot } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBrowserGateway } from "../pairing/browser-gateway.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import type { PiGateway } from "../pi/pi-gateway.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";

const owner = { iss: "https://kc/realms/app", sub: "user-1" };
const other = { iss: "https://kc/realms/app", sub: "user-2" };

function makeFakeWs(principal?: { iss: string; sub: string }) {
  const ws = new EventEmitter() as EventEmitter & {
    send: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    ping: ReturnType<typeof vi.fn>;
    terminate: ReturnType<typeof vi.fn>;
    readyState: number;
    bufferedAmount: number;
    OPEN: number;
    principal?: { iss: string; sub: string };
  };
  ws.send = vi.fn();
  ws.close = vi.fn();
  ws.ping = vi.fn();
  ws.terminate = vi.fn();
  ws.readyState = 1;
  ws.bufferedAmount = 0;
  ws.OPEN = 1;
  if (principal) ws.principal = principal;
  return ws;
}

/** Frames a fake socket received, parsed. */
const frames = (ws: ReturnType<typeof makeFakeWs>) =>
  ws.send.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, any>);

async function deliver(ws: EventEmitter, msg: unknown) {
  ws.emit("message", Buffer.from(JSON.stringify(msg)));
  await new Promise((r) => setImmediate(r));
}

const CAPABLE = { btw: 1 } as const;

function makeGateway(opts: { resolverActive?: boolean } = {}) {
  const sendToSession = vi.fn(() => true);
  const piGateway = {
    start: vi.fn(),
    stop: vi.fn(),
    sendToSession,
    getConnectedSessionIds: vi.fn(() => []),
    isSessionConnected: vi.fn(() => true),
    hasSession: vi.fn(() => false),
    onEvent: vi.fn(),
  } as unknown as PiGateway;
  const sessionManager = createMemorySessionManager();
  const eventStore = createMemoryEventStore(() => false);
  const reg = (id: string, extra: Record<string, unknown> = {}) =>
    sessionManager.register({ id, cwd: "/p", source: "cli", ...extra } as never);
  const skip = new Array(21).fill(undefined);
  const gateway = (createBrowserGateway as unknown as (...a: unknown[]) => ReturnType<typeof createBrowserGateway>)(
    sessionManager,
    eventStore,
    piGateway,
    ...skip,
    () => opts.resolverActive === true,
  );
  /** Prompts / btw commands that reached a bridge (subscribe housekeeping excluded). */
  const forwarded = () =>
    sendToSession.mock.calls
      .map((c) => c as unknown as [string, { type: string; text?: string }])
      .filter(([, m]) => m.type === "send_prompt" || m.type === "btw_command");
  const feedback = (sid: string) =>
    eventStore
      .getEvents(sid, 1)
      .map((e) => e.event as { eventType: string; data: { message?: string; status?: string; command?: string } })
      .filter((e) => e.eventType === "command_feedback");
  return { gateway, sessionManager, eventStore, sendToSession, forwarded, feedback, reg };
}

describe("btw gate — browser senders", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it("E10: ACP-backed session refuses btw_command and `/btw hello` with side-thread-unavailable feedback; 0 forwarded", async () => {
    const h = makeGateway();
    h.reg("acp1", { driver: "acp", acpAgentId: "agent" });
    const ws = makeFakeWs();
    h.gateway.wss.emit("connection", ws, {});
    await deliver(ws, { type: "subscribe", sessionId: "acp1" });

    await deliver(ws, { type: "btw_command", sessionId: "acp1", op: "ask", text: "hello" });
    await deliver(ws, { type: "send_prompt", sessionId: "acp1", text: "/btw hello" });

    expect(h.forwarded()).toHaveLength(0);
    const fb = h.feedback("acp1");
    expect(fb).toHaveLength(2);
    for (const f of fb) {
      expect(f.data.status).toBe("error");
      expect(f.data.message).toMatch(/side thread unavailable/i);
    }
    expect(fb.map((f) => f.data.command)).toEqual(["btw_command", "send_prompt"]);
    // The sender (subscribed) sees both refusals live.
    const seen = frames(ws).filter((m) => m.type === "event" && m.event?.eventType === "command_feedback");
    expect(seen).toHaveLength(2);
  });

  it("E10: a non-btw prompt to a capability-less pi session is unaffected", async () => {
    const h = makeGateway();
    h.reg("plain1");
    const ws = makeFakeWs();
    h.gateway.wss.emit("connection", ws, {});
    await deliver(ws, { type: "send_prompt", sessionId: "plain1", text: "hello /btw" });
    await deliver(ws, { type: "send_prompt", sessionId: "plain1", text: "/btwx not a command" });
    expect(h.forwarded().map(([, m]) => m.text)).toEqual(["hello /btw", "/btwx not a command"]);
  });

  it("E13: browser-origin `/btw:inject` and `/btw:summarize` are refused with 'update the dashboard'; 0 forwarded", async () => {
    const h = makeGateway();
    h.reg("cap1", { capabilities: CAPABLE });
    const ws = makeFakeWs();
    h.gateway.wss.emit("connection", ws, {});
    await deliver(ws, { type: "send_prompt", sessionId: "cap1", text: "/btw:inject" });
    await deliver(ws, { type: "send_prompt", sessionId: "cap1", text: "/btw:summarize focus on risks" });
    expect(h.forwarded()).toHaveLength(0);
    const fb = h.feedback("cap1");
    expect(fb).toHaveLength(2);
    for (const f of fb) expect(f.data.message).toMatch(/update the dashboard/i);
  });

  it("E14: browser-origin `/btw hello` to a capable session is forwarded unchanged (1 message)", async () => {
    const h = makeGateway();
    h.reg("cap2", { capabilities: CAPABLE });
    const ws = makeFakeWs();
    h.gateway.wss.emit("connection", ws, {});
    await deliver(ws, { type: "send_prompt", sessionId: "cap2", text: "/btw hello" });
    expect(h.forwarded()).toHaveLength(1);
    expect(h.forwarded()[0]?.[1]).toMatchObject({ type: "send_prompt", sessionId: "cap2", text: "/btw hello" });
    expect(h.feedback("cap2")).toHaveLength(0);
  });

  it("forwards a btw_command verbatim (whitelisted fields) to a capable session", async () => {
    const h = makeGateway();
    h.reg("cap3", { capabilities: CAPABLE });
    const ws = makeFakeWs();
    h.gateway.wss.emit("connection", ws, {});
    await deliver(ws, { type: "btw_command", sessionId: "cap3", op: "handoff_prepare", mode: "summarize", instructions: "tight", junk: 1 });
    await deliver(ws, { type: "btw_command", sessionId: "cap3", op: "ask", text: "why?" });
    await deliver(ws, { type: "btw_command", sessionId: "cap3", op: "not-an-op" });
    const sent = h.forwarded().map(([, m]) => m);
    expect(sent).toEqual([
      { type: "btw_command", sessionId: "cap3", op: "handoff_prepare", mode: "summarize", instructions: "tight" },
      { type: "btw_command", sessionId: "cap3", op: "ask", text: "why?" },
    ]);
  });

  it("E17: unknown and ended sessions are rejected; 0 forwarded", async () => {
    const h = makeGateway();
    h.reg("ended1", { capabilities: CAPABLE });
    h.sessionManager.unregister("ended1");
    expect(h.sessionManager.get("ended1")?.status).toBe("ended");
    const ws = makeFakeWs();
    h.gateway.wss.emit("connection", ws, {});
    await deliver(ws, { type: "btw_command", sessionId: "ghost", op: "ask", text: "hi" });
    await deliver(ws, { type: "btw_command", sessionId: "ended1", op: "ask", text: "hi" });
    await deliver(ws, { type: "send_prompt", sessionId: "ended1", text: "/btw hi" });
    expect(h.forwarded()).toHaveLength(0);
    // The ended `/btw` prompt was not queued for an auto-resume either.
    expect(h.sessionManager.get("ended1")?.resuming).toBeFalsy();
    expect(h.feedback("ended1").map((f) => f.data.command)).toEqual(["btw_command", "send_prompt"]);
    expect(h.feedback("ended1")[0]?.data.message).toMatch(/side thread unavailable/i);
  });

  it("E17: a client not allowed to prompt the session is dropped before dispatch", async () => {
    const h = makeGateway({ resolverActive: true });
    h.reg("owned", { capabilities: CAPABLE });
    h.sessionManager.update("owned", { principalOwner: owner });
    const intruder = makeFakeWs(other);
    const anon = makeFakeWs();
    const mine = makeFakeWs(owner);
    for (const ws of [intruder, anon, mine]) h.gateway.wss.emit("connection", ws, {});
    await deliver(intruder, { type: "btw_command", sessionId: "owned", op: "ask", text: "hi" });
    await deliver(anon, { type: "btw_command", sessionId: "owned", op: "ask", text: "hi" });
    expect(h.forwarded()).toHaveLength(0);
    expect(h.feedback("owned")).toHaveLength(0);
    // The owner still gets through.
    await deliver(mine, { type: "btw_command", sessionId: "owned", op: "ask", text: "hi" });
    expect(h.forwarded()).toHaveLength(1);
  });

  it("X7/X8 (browser half): two subscribers get btw_state + only newer deltas; a late subscriber gets the cached state", async () => {
    const h = makeGateway();
    h.reg("cap4", { capabilities: CAPABLE });
    const b1 = makeFakeWs();
    const b2 = makeFakeWs();
    for (const ws of [b1, b2]) {
      h.gateway.wss.emit("connection", ws, {});
      await deliver(ws, { type: "subscribe", sessionId: "cap4" });
    }
    const snapshot: BtwStateSnapshot = {
      ...emptyBtwState(),
      busy: true,
      inFlight: { turnId: "T", kind: "turn", question: "why?", partial: "12345678 9", seq: 9, startedAt: 1 },
    };
    h.gateway.btwRelay.onState("cap4", snapshot);
    h.gateway.btwRelay.onDelta({ type: "btw_delta", sessionId: "cap4", threadId: "th", turnId: "T", seq: 8, delta: "x" });
    h.gateway.btwRelay.onDelta({ type: "btw_delta", sessionId: "cap4", threadId: "th", turnId: "T", seq: 10, delta: "!" });

    for (const ws of [b1, b2]) {
      const btw = frames(ws).filter((m) => m.type === "btw_state" || m.type === "btw_delta");
      expect(btw.map((m) => (m.type === "btw_state" ? "state" : `delta${m.seq}`))).toEqual(["state", "delta10"]);
    }

    // Late subscriber: the cached state (seq 10 folded in) follows its replay.
    const late = makeFakeWs();
    h.gateway.wss.emit("connection", late, {});
    await deliver(late, { type: "subscribe", sessionId: "cap4" });
    const lateBtw = frames(late).filter((m) => m.type === "btw_state" || m.type === "btw_delta");
    expect(lateBtw).toHaveLength(1);
    expect(lateBtw[0]?.state.inFlight).toMatchObject({ partial: "12345678 9!", seq: 10 });
    const order = frames(late).map((m) => m.type);
    expect(order.indexOf("btw_state")).toBeGreaterThan(order.indexOf("event_replay"));
  });

  it("btw_state / btw_delta are never stored as chat events", () => {
    const h = makeGateway();
    h.reg("cap5", { capabilities: CAPABLE });
    h.gateway.btwRelay.onState("cap5", emptyBtwState());
    expect(h.eventStore.getEvents("cap5", 1)).toHaveLength(0);
  });
});
