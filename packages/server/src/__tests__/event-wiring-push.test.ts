/**
 * The unread-trigger site (`stampUnreadIfTriggered`) is the single push hook:
 * it calls `pushDispatcher.fanout(sessionId, {eventType, after, payload,
 * unreadEdge})` on every qualifying live trigger for a known session.
 *
 * Harness: the `wireEvents` dependency stub from
 * `event-wiring-dispatch-tombstone.test.ts`; trigger semantics per
 * `unread-trigger-wiring.test.ts`.
 * See change: add-server-push-notifications (test-plan #E1–#E8, #P1).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PushDispatcher } from "../push/push-dispatcher.js";
import { makeRig } from "./helpers/event-wiring-push-rig.js";


describe("event-wiring → push fan-out", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("read session, no viewer, live crash → unread true + one fanout with unreadEdge:true (test-plan #E1)", () => {
    const { sessionManager, fanoutCalls, event, register } = makeRig();
    register("s1");
    expect(sessionManager.get("s1")?.unread).toBeFalsy();
    event("s1", "agent_end", { error: "boom" });
    expect(sessionManager.get("s1")?.unread).toBe(true);
    expect(fanoutCalls).toHaveLength(1);
    const [sid, ctx] = fanoutCalls[0];
    expect(sid).toBe("s1");
    expect(ctx.unreadEdge).toBe(true);
    expect(ctx.eventType).toBe("agent_end");
    expect(ctx.payload).toEqual({ error: "boom" });
  });

  it("already-unread session → no unread broadcast, one fanout with unreadEdge:false (test-plan #E2)", () => {
    const { sessionManager, browserGateway, fanoutCalls, event, register } = makeRig();
    register("s2");
    sessionManager.update("s2", { unread: true });
    event("s2", "agent_start");
    const broadcast = vi.spyOn(browserGateway, "broadcastSessionUpdated");
    event("s2", "agent_end"); // streaming → idle
    // MODIFIED event-wiring scenario: no `unread` key (not an edge), but the
    // reason/time refresh is broadcast. See change: add-review-rows-to-question-stack.
    const unreadBroadcasts = broadcast.mock.calls.filter((c) => (c[1] as any)?.unread !== undefined);
    expect(unreadBroadcasts).toHaveLength(0);
    expect(fanoutCalls).toHaveLength(1);
    expect(fanoutCalls[0][1].unreadEdge).toBe(false);
    expect(fanoutCalls[0][1].after.status).toBe("idle");
  });

  it("edge: one broadcast {unread, unreadReason:turn_end, unreadAt} and fanout unreadEdge:true (review-rows #E2)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_765_533_600_000);
    const { sessionManager, browserGateway, fanoutCalls, event, register } = makeRig();
    register("a1");
    event("a1", "agent_start");
    const broadcast = vi.spyOn(browserGateway, "broadcastSessionUpdated");
    event("a1", "agent_end"); // streaming → idle
    expect(broadcast.mock.calls.filter((c) => c[0] === "a1" && (c[1] as any)?.unread !== undefined)).toHaveLength(1);
    expect(broadcast).toHaveBeenCalledWith("a1", { unread: true, unreadReason: "turn_end", unreadAt: 1_765_533_600_000 });
    expect(sessionManager.get("a1")).toMatchObject({ unread: true, unreadReason: "turn_end", unreadAt: 1_765_533_600_000 });
    expect(fanoutCalls).toHaveLength(1);
    expect(fanoutCalls[0][1].unreadEdge).toBe(true);
  });

  it("already-unread: next turn end refreshes reason/time with NO unread key (review-rows #E3)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const { sessionManager, browserGateway, fanoutCalls, event, register } = makeRig();
    register("a2");
    sessionManager.update("a2", { unread: true, unreadReason: "input", unreadAt: 500 } as any);
    event("a2", "agent_start");
    vi.setSystemTime(9_000);
    const broadcast = vi.spyOn(browserGateway, "broadcastSessionUpdated");
    event("a2", "agent_end");
    const calls = broadcast.mock.calls.filter((c) => c[0] === "a2" && (c[1] as any)?.unreadAt !== undefined);
    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toEqual({ unreadReason: "turn_end", unreadAt: 9_000 });
    expect(sessionManager.get("a2")).toMatchObject({ unread: true, unreadReason: "turn_end", unreadAt: 9_000 });
    expect(fanoutCalls).toHaveLength(1);
    expect(fanoutCalls[0][1].unreadEdge).toBe(false);
  });

  it("viewed session → no reason/time change, no broadcast, no fanout (review-rows #E4)", () => {
    const { sessionManager, browserGateway, fanoutCalls, event, register } = makeRig();
    register("a3");
    event("a3", "agent_start");
    browserGateway.viewedSessionTracker.view("a3", {} as any);
    const broadcast = vi.spyOn(browserGateway, "broadcastSessionUpdated");
    event("a3", "agent_end");
    expect(broadcast.mock.calls.filter((c) => (c[1] as any)?.unreadAt !== undefined || (c[1] as any)?.unread !== undefined)).toHaveLength(0);
    expect(sessionManager.get("a3")?.unreadReason).toBeUndefined();
    expect(sessionManager.get("a3")?.unreadAt).toBeUndefined();
    expect(fanoutCalls).toHaveLength(0);
  });

  it("viewed session → no fanout, unread stays false (test-plan #E3)", () => {
    const { sessionManager, browserGateway, fanoutCalls, event, register } = makeRig();
    register("s3");
    browserGateway.viewedSessionTracker.view("s3", {} as any);
    event("s3", "tool_execution_start", { toolName: "ask_user" });
    expect(fanoutCalls).toHaveLength(0);
    expect(sessionManager.get("s3")?.unread).toBeFalsy();
  });

  // Test-plan #E4 anticipated TWO fanout calls (one per caller). Measured: the
  // second caller sees `before.currentTool === "ask_user"` already, so
  // `isUnreadTrigger` is false and it never reaches `fanout` — in either order.
  // Asserted here as the stronger invariant: exactly one call, carrying the
  // edge and `after.currentTool === "ask_user"`, so a webhook is never pushed
  // twice for one question even without coalescing.
  it("one ask_user edge via event_forward AND prompt_request → exactly one unreadEdge:true fanout (test-plan #E4)", () => {
    // event_forward first, then the prompt_request for the same question.
    const a = makeRig();
    a.register("s4");
    a.event("s4", "tool_execution_start", { toolName: "ask_user" });
    a.send("s4", { type: "prompt_request", promptId: "p1", prompt: { type: "input", question: "?" } });
    expect(a.fanoutCalls.filter((c) => c[1].unreadEdge === true)).toHaveLength(1);
    expect(a.fanoutCalls).toHaveLength(1);
    expect(a.fanoutCalls.every((c) => c[1].after.currentTool === "ask_user")).toBe(true);

    // prompt_request first (no payload), then the event_forward.
    const b = makeRig();
    b.register("s4b");
    b.send("s4b", { type: "prompt_request", promptId: "p2", prompt: { type: "input", question: "?" } });
    b.event("s4b", "tool_execution_start", { toolName: "ask_user" });
    expect(b.fanoutCalls.filter((c) => c[1].unreadEdge === true)).toHaveLength(1);
    expect(b.fanoutCalls).toHaveLength(1);
    const promptCall = b.fanoutCalls.find((c) => c[1].eventType === "prompt_request");
    expect(promptCall).toBeDefined();
    expect(promptCall![1].after.currentTool).toBe("ask_user");
    expect(promptCall![1].payload).toBeUndefined();
  });

  it("replayed crash → no fanout, unread unchanged (test-plan #E5)", () => {
    const { sessionManager, fanoutCalls, event, register } = makeRig();
    register("s5", false); // no replay_complete yet
    event("s5", "agent_start");
    event("s5", "agent_end", { error: "boom" });
    expect(fanoutCalls).toHaveLength(0);
    expect(sessionManager.get("s5")?.unread).toBeFalsy();
  });

  it("unknown session → no fanout (test-plan #E6)", () => {
    const { fanoutCalls, event } = makeRig();
    event("ghost", "agent_end", { error: "boom" });
    expect(fanoutCalls).toHaveLength(0);
  });

  it("no pushDispatcher → unread set as before, nothing logged (test-plan #E7)", () => {
    const errorSpy = vi.spyOn(console, "error");
    const warnSpy = vi.spyOn(console, "warn");
    const { sessionManager, event, register } = makeRig({ withPush: false });
    register("s7");
    event("s7", "agent_end", { error: "boom" });
    expect(sessionManager.get("s7")?.unread).toBe(true);
    const pushLogs = [...errorSpy.mock.calls, ...warnSpy.mock.calls].filter((c) => /push|dispatcher/i.test(String(c[0])));
    expect(pushLogs).toHaveLength(0);
  });

  it("hanging transports do not delay the session_updated broadcast (test-plan #P1)", async () => {
    const { createPushDispatcher } = await import("../push/push-dispatcher.js");
    const { createPushTokenRegistry } = await import("../push/push-token-registry.js");
    const os = await import("node:os");
    const path = await import("node:path");
    const fs = await import("node:fs");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "push-p1-"));

    function run(withPush: boolean): number[] {
      let pushDispatcher: PushDispatcher | undefined;
      if (withPush) {
        const registry = createPushTokenRegistry({ path: path.join(dir, `tokens-${Math.random()}.json`) });
        for (let i = 0; i < 50; i++) registry.add({ deviceToken: `https://h${i}.example/x`, transport: "webhook" });
        pushDispatcher = createPushDispatcher({
          registry,
          transports: { webhook: { kind: "webhook", send: () => new Promise(() => {}) } },
          coalesceWindowMs: 5_000,
          getSession: () => undefined,
          logger: { info() {}, warn() {}, error() {} },
        });
      }
      const rig = makeRig({ withPush, pushDispatcher });
      const seen: number[] = [];
      const orig = rig.browserGateway.broadcastSessionUpdated.bind(rig.browserGateway);
      vi.spyOn(rig.browserGateway, "broadcastSessionUpdated").mockImplementation((id: string, u: any) => {
        if (u?.unread === true) seen.push(1);
        return orig(id, u);
      });
      for (let i = 0; i < 200; i++) {
        const sid = `p1-${withPush}-${i}`;
        rig.register(sid);
        rig.event(sid, "agent_start");
        rig.event(sid, "agent_end");
      }
      return seen;
    }

    const base = run(false);
    const withPush = run(true);
    expect(base).toHaveLength(200);
    expect(withPush).toHaveLength(200);
    // The p95 delta (< 10 ms) is asserted in `event-wiring-push.budget.test.ts`.
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("server.ts pairs pushDispatcher with viewedSessionTracker (test-plan #E8)", () => {
  afterEach(() => {
    vi.doUnmock("../event-wiring.js");
    vi.resetModules();
  });

  it("createServer with push.enabled passes both deps to wireEvents", async () => {
    vi.resetModules();
    const seen: Array<Record<string, unknown>> = [];
    vi.doMock("../event-wiring.js", async (importOriginal) => {
      const mod = await importOriginal<typeof import("../event-wiring.js")>();
      return {
        ...mod,
        wireEvents: (deps: any) => {
          seen.push(deps);
          return mod.wireEvents(deps);
        },
      };
    });
    const { createTestServer } = await import("../test-support/test-server.js");
    const handle = await createTestServer({ push: { enabled: true, coalesceWindowMs: 30_000 } });
    try {
      expect(seen).toHaveLength(1);
      expect(seen[0].pushDispatcher).toBeDefined();
      expect(typeof (seen[0].pushDispatcher as PushDispatcher).fanout).toBe("function");
      expect(seen[0].viewedSessionTracker).toBeDefined();
    } finally {
      await handle.stop();
    }
  });

  it("createServer without push passes no dispatcher", async () => {
    vi.resetModules();
    const seen: Array<Record<string, unknown>> = [];
    vi.doMock("../event-wiring.js", async (importOriginal) => {
      const mod = await importOriginal<typeof import("../event-wiring.js")>();
      return { ...mod, wireEvents: (deps: any) => { seen.push(deps); return mod.wireEvents(deps); } };
    });
    const { createTestServer } = await import("../test-support/test-server.js");
    const handle = await createTestServer();
    try {
      expect(seen[0].pushDispatcher).toBeUndefined();
    } finally {
      await handle.stop();
    }
  });
});

/**
 * register → `session_state_reset` → replay → exit, with a recording in-process
 * browser subscriber that applies the wire messages the way a view does
 * (reset empties, replay/live append). The final subscriber state must hold
 * every entry of the branch whichever way the replay exits.
 * See change: fix-reload-during-run (test-plan #X1, #X2; D6).
 */
describe("event-wiring → respawn register keeps the whole branch for a subscriber (fix-reload-during-run D6)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `e${from + i}`);

  function recordingRig() {
    const rig = makeRig();
    const view: string[] = [];
    const log: string[] = [];
    const entryOf = (ev: any): string | undefined => ev?.data?.entryId;
    rig.browserGateway.addInProcessSubscriber("r1", (msg: any) => {
      if (msg.type === "session_state_reset") {
        log.push("reset");
        view.length = 0;
      } else if (msg.type === "event_replay") {
        log.push("replay");
        for (const e of msg.events) {
          const id = entryOf(e.event);
          if (id && !view.includes(id)) view.push(id);
        }
      } else if (msg.type === "event") {
        const id = entryOf(msg.event);
        if (id && !view.includes(id)) view.push(id);
      }
    });
    const register = (eventCount: number) => {
      rig.sessionManager.register({ id: "r1", cwd: "/tmp/proj", source: "cli", startedAt: 1 } as any);
      rig.send("r1", { type: "session_register", cwd: "/tmp/proj", source: "cli", eventCount });
    };
    const replayed = (entryId: string) =>
      rig.send("r1", { type: "event_forward", replay: true, event: { eventType: "tool_execution_end", timestamp: 1, data: { entryId } } });
    return { ...rig, view, log, register, replayed };
  }

  it("changed entry count, exit by replay_complete: subscriber ends with every entry (#X2)", async () => {
    const r = recordingRig();
    r.register(5);
    for (const id of ids(1, 5)) r.replayed(id);
    r.send("r1", { type: "replay_complete" });
    await vi.waitFor(() => expect(r.view).toEqual(ids(1, 5)));

    // Respawn after activity: count changed → wipe path.
    r.register(8);
    for (const id of ids(1, 8)) r.replayed(id);
    r.send("r1", { type: "replay_complete" });
    await vi.waitFor(() => expect(r.view).toEqual(ids(1, 8)));
    expect(r.log).toContain("reset");
  });

  it("changed entry count, exit by the idle timer: late events still reach the subscriber (#X1, #X2)", async () => {
    vi.useFakeTimers();
    const r = recordingRig();
    r.register(5);
    for (const id of ids(1, 5)) r.replayed(id);
    r.send("r1", { type: "replay_complete" });
    await vi.advanceTimersByTimeAsync(10);

    r.register(8);
    for (const id of ids(1, 4)) r.replayed(id);
    await vi.advanceTimersByTimeAsync(6_000); // replay idle window passes → idle exit
    for (const id of ids(5, 8)) r.replayed(id); // late replayed events
    r.send("r1", { type: "replay_complete" });
    await vi.advanceTimersByTimeAsync(100);
    expect(r.view).toEqual(ids(1, 8));
  });

  it("late UNMARKED events after an idle exit (old bridge) reach the subscriber (#X1)", async () => {
    vi.useFakeTimers();
    const r = recordingRig();
    r.register(5);
    for (const id of ids(1, 5)) r.replayed(id);
    r.send("r1", { type: "replay_complete" });
    await vi.advanceTimersByTimeAsync(10);

    r.register(8);
    for (const id of ids(1, 4)) r.replayed(id);
    await vi.advanceTimersByTimeAsync(6_000);
    for (const id of ids(5, 8)) {
      r.send("r1", { type: "event_forward", event: { eventType: "tool_execution_end", timestamp: 1, data: { entryId: id } } });
    }
    await vi.advanceTimersByTimeAsync(100);
    expect(r.view).toEqual(ids(1, 8));
  });

  it("real WS subscriber across a wiping register: reset → replay → exit leaves every entry (#X2)", async () => {
    const { EventEmitter } = await import("node:events");
    const r = recordingRig();
    const ws: any = new EventEmitter();
    Object.assign(ws, { send: vi.fn(), close: vi.fn(), ping: vi.fn(), terminate: vi.fn(), readyState: 1, bufferedAmount: 0, OPEN: 1 });
    const tick = () => new Promise((res) => setImmediate(res));
    r.register(5);
    for (const id of ids(1, 5)) r.replayed(id);
    r.send("r1", { type: "replay_complete" });
    r.browserGateway.wss.emit("connection", ws, {});
    ws.emit("message", Buffer.from(JSON.stringify({ type: "subscribe", sessionId: "r1" })));
    await tick();
    await tick();

    const wsView: string[] = [];
    const apply = () => {
      wsView.length = 0;
      for (const c of ws.send.mock.calls) {
        const m = JSON.parse(String(c[0]));
        if (m.type === "session_state_reset") wsView.length = 0;
        else if (m.type === "event_replay") for (const e of m.events) { const id = e.event?.data?.entryId; if (id && !wsView.includes(id)) wsView.push(id); }
        else if (m.type === "event") { const id = m.event?.data?.entryId; if (id && !wsView.includes(id)) wsView.push(id); }
      }
    };
    apply();
    expect(wsView).toEqual(ids(1, 5));

    r.register(8);
    for (const id of ids(1, 8)) r.replayed(id);
    r.send("r1", { type: "replay_complete" });
    await tick();
    await tick();
    await tick();
    apply();
    expect(wsView).toEqual(ids(1, 8));
  });
});
