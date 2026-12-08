/**
 * Every attach path replays the cached `context_breakdown` exactly once:
 * `handleSubscribe` branches (incl. no-events), `replayUiState`, and the
 * gateway's `replayStoreToSubscribers`.
 *
 * Harness: `subscription-handler.test.ts` (`createMockContext`).
 * test-plan #E43 #E44. See change: add-context-breakdown-view (tasks 4.6, 4.7).
 */
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it, vi } from "vitest";
import type { BrowserHandlerContext } from "../browser-handlers/handler-context.js";
import { handleSubscribe, replayUiState } from "../browser-handlers/subscription-handler.js";
import { createBreakdownRelay } from "../context-breakdown-relay.js";
import type { DirectoryService } from "../directory-service.js";
import { createBrowserGateway } from "../pairing/browser-gateway.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { createReplayState } from "../session/hydration-state.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import type { RemoteTranscriptStore } from "../session/remote-transcript-store.js";
import { mkBreakdown } from "./helpers/context-breakdown-fixtures.js";

const tick = () => new Promise<void>((r) => setTimeout(r, 20));
let n = 0;

function rig(overrides: Partial<BrowserHandlerContext> = {}) {
  const sid = `S-A${++n}`;
  const ws = { readyState: 1, OPEN: 1, bufferedAmount: 0 } as any;
  const sent: any[] = [];
  const relay = createBreakdownRelay({ sendToSubscribers: () => {} });
  const stored = mkBreakdown(sid, { measuredAt: 2000 });
  relay.set(sid, stored);
  const sessionManager = createMemorySessionManager();
  const ctx = {
    ws,
    sessionManager,
    eventStore: createMemoryEventStore(() => false),
    piGateway: { sendToSession: vi.fn() } as any,
    headlessPidRegistry: {} as any,
    pendingResumeRegistry: {} as any,
    sendTo: (_w: unknown, m: unknown) => void sent.push(m),
    broadcast: vi.fn(),
    getSubscribers: () => [ws],
    trackUiRequest: vi.fn(),
    replayPendingUiRequests: vi.fn(),
    replayNotifyLog: vi.fn(),
    markReplaying: vi.fn(),
    clearReplaying: vi.fn(),
    breakdownRelay: relay,
    ...overrides,
  } as unknown as BrowserHandlerContext;
  const got = () => sent.filter((m) => m.type === "context_breakdown");
  return { sid, ws, ctx, sent, got, stored, sessionManager };
}

const subscribe = (r: ReturnType<typeof rig>) =>
  handleSubscribe({ type: "subscribe", sessionId: r.sid }, new Set(), r.ctx);

describe("context_breakdown attach paths", () => {
  it("E43: a session with no events still replays the breakdown on subscribe", async () => {
    const r = rig();
    expect(r.ctx.eventStore.hasEvents(r.sid)).toBe(false);
    subscribe(r);
    await tick();
    expect(r.got()).toEqual([r.stored]);
  });

  it("E44 replayUiState", () => {
    const r = rig();
    replayUiState(r.ws, r.sid, r.ctx);
    expect(r.got()).toEqual([r.stored]);
  });

  it("E44 events stored (delta replay → replayUiState)", async () => {
    const r = rig();
    r.ctx.eventStore.insertEvent(r.sid, { eventType: "x", timestamp: 1, data: {} } as DashboardEvent);
    subscribe(r);
    await tick();
    expect(r.got()).toEqual([r.stored]);
  });

  it("E44 fallback: no directory service", async () => {
    const r = rig();
    subscribe(r);
    await tick();
    expect(r.got()).toHaveLength(1);
  });

  it("E44 fallback: transcript file unknown (no hydration source)", async () => {
    const r = rig({ directoryService: { loadSessionEvents: vi.fn() } as unknown as DirectoryService });
    subscribe(r);
    await tick();
    expect(r.got()).toHaveLength(1);
  });

  const withFile = (load: () => Promise<unknown>) => {
    const r = rig();
    r.sessionManager.register({ id: r.sid, cwd: "/p", source: "tui", sessionFile: "/tmp/x.jsonl" } as any);
    (r.ctx as any).directoryService = { loadSessionEvents: vi.fn(load) } as unknown as DirectoryService;
    return r;
  };

  it("E44 worker-load success", async () => {
    const r = withFile(async () => ({ success: true, events: [{ eventType: "x", timestamp: 1, data: {} }] }));
    subscribe(r);
    await tick();
    expect(r.got()).toEqual([r.stored]);
  });

  it("E44 worker-load failure", async () => {
    const r = withFile(async () => ({ success: false, events: [], error: "boom" }));
    subscribe(r);
    await tick();
    expect(r.got()).toEqual([r.stored]);
  });

  it("E44 worker-load rejection (catch)", async () => {
    const r = withFile(async () => {
      throw new Error("boom");
    });
    subscribe(r);
    await tick();
    expect(r.got()).toEqual([r.stored]);
  });

  it("E44 worker-load abandoned (superseded by a register, no events stored)", async () => {
    const replayState = createReplayState();
    const r = withFile(async () => {
      replayState.hydration.bumpRegister(r.sid);
      return { success: true, events: [] };
    });
    (r.ctx as any).replayState = replayState;
    subscribe(r);
    await tick();
    expect(r.got()).toEqual([r.stored]);
  });

  it("E44 retained hydration", async () => {
    const sid = "remote-cb-1";
    const raw = JSON.stringify({ type: "session", id: sid, timestamp: "2025-01-01T00:00:00Z" });
    const rr = rig({
      directoryService: {
        loadRetainedEvents: vi.fn(async () => ({ success: true, events: [] })),
        loadSessionEvents: vi.fn(),
      } as unknown as DirectoryService,
      remoteTranscriptStore: { readRaw: vi.fn(async () => ({ raw, complete: true, retained: true })) } as unknown as RemoteTranscriptStore,
    });
    rr.sessionManager.register({ id: rr.sid, cwd: "/e", source: "tui", originDeviceId: "dev-1" } as any);
    subscribe(rr);
    await tick();
    await tick();
    expect(rr.got()).toEqual([rr.stored]);
  });

  it("E44 browser-gateway replayStoreToSubscribers", async () => {
    const sessionManager = createMemorySessionManager();
    const eventStore = createMemoryEventStore(() => false);
    const piGateway = { start: vi.fn(), stop: vi.fn(), sendToSession: vi.fn(() => true), getConnectedSessionIds: vi.fn(() => []), isSessionConnected: vi.fn(() => true), hasSession: vi.fn(() => false), onEvent: vi.fn() } as any;
    const gateway = createBrowserGateway(sessionManager, eventStore, piGateway);
    sessionManager.register({ id: "S-G", cwd: "/p", source: "cli" } as any);
    const { EventEmitter } = await import("node:events");
    const ws: any = new EventEmitter();
    Object.assign(ws, { send: vi.fn(), close: vi.fn(), ping: vi.fn(), terminate: vi.fn(), readyState: 1, bufferedAmount: 0, OPEN: 1 });
    gateway.wss.emit("connection", ws, {});
    ws.emit("message", Buffer.from(JSON.stringify({ type: "subscribe", sessionId: "S-G" })));
    await tick();
    const m = mkBreakdown("S-G", { measuredAt: 2000 });
    gateway.breakdownRelay.set("S-G", m);
    ws.send.mockClear();
    await gateway.replayStoreToSubscribers("S-G", () => false);
    const got = ws.send.mock.calls.map((c: any[]) => JSON.parse(String(c[0]))).filter((x: any) => x.type === "context_breakdown");
    expect(got).toEqual([m]);
  });
});
