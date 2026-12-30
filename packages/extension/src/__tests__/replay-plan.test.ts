/**
 * A reconnecting idle bridge asks the server whether to replay, and holds its
 * other frames until it knows. Driven through the real ConnectionManager.
 * See change: negotiate-bridge-replay.
 */
import { replayEntriesAsEvents } from "@blackbelt-technology/pi-dashboard-shared/state-replay.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectionManager } from "../connection.js";
import { mapEventToProtocol } from "../event-forwarder.js";
import { replayedRowKeys } from "../replay-coverage.js";
import { createReplayPlanLink, REPLAY_PLAN_WAIT_MS, type ReplayPlanLink } from "../replay-plan.js";

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  sent: any[] = [];
  constructor() {
    FakeWebSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  drop() {
    this.readyState = 3;
    this.onclose?.();
  }
  receive(msg: unknown) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

const SID = "s1";
const T0 = 1_700_000_000_000;
const identity = (features: string[]) => ({ type: "dashboard_identity", features });
const plan = (value: string, sessionId = SID) => ({ type: "replay_plan", sessionId, plan: value });

describe("replay plan on reconnect", () => {
  let n: number;
  let branch: any[];
  let idle: boolean;
  let cm: ConnectionManager;
  let link: ReplayPlanLink;
  let postFlush: ReturnType<typeof vi.fn<() => void>>;

  const message = (role: string, text: string) => ({ role, content: [{ type: "text", text }], timestamp: T0 + ++n });
  const persist = (m: any) =>
    branch.push({ type: "message", id: `e${m.timestamp}`, timestamp: new Date(m.timestamp).toISOString(), message: m });
  const live = (type: string, m: any) => cm.send(mapEventToProtocol(SID, { type, message: m }));
  const say = (role: string, text: string) => {
    const m = message(role, text);
    live("message_start", m);
    persist(m);
    live("message_end", m);
  };

  /** Same order as the bridge's `onReconnect`. */
  const onReconnect = () => {
    const entries = [...branch];
    const awaitsReplayPlan = link.shouldAsk(!idle);
    cm.send({ type: "session_register", sessionId: SID, eventCount: entries.length, awaitsReplayPlan });
    const finish = (p: "none" | "full") => {
      if (p === "full") {
        for (const m of replayEntriesAsEvents(SID, entries)) cm.send({ ...m, replay: true });
        cm.discardReplayedRows(SID, replayedRowKeys(entries));
      }
      cm.send({ type: "replay_complete", sessionId: SID });
    };
    if (awaitsReplayPlan) link.wait(cm, SID, finish);
    else finish("full");
  };

  const wire = (ws: FakeWebSocket) =>
    ws.sent.map((m) =>
      m.type === "event_forward"
        ? `${m.replay ? "replay" : "live"}:${m.event.eventType}:${m.event.data?.message?.content?.[0]?.text ?? ""}`
        : m.type,
    );
  const last = () => FakeWebSocket.instances.at(-1)!;

  /** Connect once, learn the server's features, talk one turn, then lose the socket. */
  const connectThenDrop = (features: string[]) => {
    cm.connect();
    last().open();
    last().receive(identity(features));
    say("user", "Q1");
    last().drop();
  };
  const reopen = () => {
    vi.advanceTimersByTime(1_000);
    last().open();
    return last();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    n = 0;
    branch = [];
    idle = true;
    postFlush = vi.fn<() => void>();
    link = createReplayPlanLink();
    cm = new ConnectionManager({
      url: "ws://localhost:9999",
      WebSocketImpl: FakeWebSocket as any,
      watchdogTimeout: 0,
      onMessage: (m) => void link.onServerMessage(m),
      onReconnect,
      onPostFlush: postFlush,
    });
  });
  afterEach(() => {
    cm.disconnect();
    vi.useRealTimers();
  });

  it("sends no history on `none`, then the frames buffered since the drop", () => {
    connectThenDrop(["replay-plan"]);
    cm.send({ type: "model_update", sessionId: SID });
    const ws = reopen();
    expect(wire(ws)).toEqual(["session_register"]);
    expect(ws.sent[0].awaitsReplayPlan).toBe(true);
    expect(postFlush).not.toHaveBeenCalled();

    ws.receive(plan("none"));
    expect(wire(ws)).toEqual(["session_register", "replay_complete", "model_update"]);
    expect(postFlush).toHaveBeenCalledTimes(1);

    // Frames are sent directly again.
    cm.send({ type: "session_heartbeat", sessionId: SID });
    expect(wire(ws).at(-1)).toBe("session_heartbeat");
  });

  it("replays in full on `full`", () => {
    connectThenDrop(["replay-plan"]);
    const ws = reopen();
    ws.receive(plan("full"));
    expect(wire(ws)).toEqual(["session_register", "replay:message_start:Q1", "replay_complete"]);
  });

  it("replays in full at once when the server never announced the feature", () => {
    connectThenDrop(["path-yolo"]);
    const ws = reopen();
    expect(ws.sent[0].awaitsReplayPlan).toBe(false);
    expect(wire(ws)).toContain("replay:message_start:Q1");
    expect(wire(ws).at(-1)).toBe("replay_complete");
  });

  it("does not ask while the agent is running", () => {
    connectThenDrop(["replay-plan"]);
    idle = false;
    expect(wire(reopen()).at(-1)).toBe("replay_complete");
  });

  it("stops asking once a server without the feature answered", () => {
    connectThenDrop(["replay-plan"]);
    const ws = reopen();
    ws.receive(plan("none"));
    ws.receive(identity([]));
    ws.drop();
    expect(reopen().sent[0].awaitsReplayPlan).toBe(false);
  });

  it("replays in full when no plan arrives, and ignores a late one", () => {
    connectThenDrop(["replay-plan"]);
    const ws = reopen();
    vi.advanceTimersByTime(REPLAY_PLAN_WAIT_MS - 1);
    expect(wire(ws)).toEqual(["session_register"]);
    vi.advanceTimersByTime(1);
    const after = wire(ws);
    expect(after).toContain("replay:message_start:Q1");
    expect(after.at(-1)).toBe("replay_complete");

    ws.receive(plan("none"));
    expect(wire(ws)).toEqual(after);
    expect(postFlush).toHaveBeenCalledTimes(1);
  });

  it.each(["full", "timeout"])("a message persisted while waiting goes out once, live (%s)", (how) => {
    connectThenDrop(["replay-plan"]);
    const ws = reopen();
    say("user", "Q2");
    if (how === "full") ws.receive(plan("full"));
    else vi.advanceTimersByTime(REPLAY_PLAN_WAIT_MS);
    expect(wire(ws)).toEqual([
      "session_register",
      "replay:message_start:Q1",
      "replay_complete",
      "live:message_start:Q2",
      "live:message_end:Q2",
    ]);
  });

  it("a message produced while waiting is kept even when it shares a replayed message's timestamp", () => {
    connectThenDrop(["replay-plan"]);
    const ws = reopen();
    n = 0; // the clock was set back: Q2 gets Q1's timestamp
    say("user", "Q2");
    ws.receive(plan("full"));
    expect(wire(ws).slice(-3)).toEqual(["replay_complete", "live:message_start:Q2", "live:message_end:Q2"]);
  });

  it("keeps the buffer when the socket closes while waiting", () => {
    connectThenDrop(["replay-plan"]);
    const first = reopen();
    cm.send({ type: "model_update", sessionId: SID });
    first.drop();
    vi.advanceTimersByTime(REPLAY_PLAN_WAIT_MS); // also redials
    expect(wire(first)).toEqual(["session_register"]);

    const second = last();
    expect(second).not.toBe(first);
    second.open();
    expect(wire(second)).toEqual(["session_register"]);
    second.receive(plan("none"));
    expect(wire(second)).toEqual(["session_register", "replay_complete", "model_update"]);
    expect(postFlush).toHaveBeenCalledTimes(1);
  });

  // `/quit` and a session switch: the server must see the end (or the next session) on this socket.
  it.each(["session_unregister", "session_moved", "session_register"])("%s ends the wait with a full replay and is sent at once", (type) => {
    connectThenDrop(["replay-plan"]);
    const ws = reopen();
    cm.send({ type: "model_update", sessionId: SID });
    cm.send({ type, sessionId: SID });
    expect(wire(ws)).toEqual(["session_register", "replay:message_start:Q1", "replay_complete", "model_update", type]);
    ws.receive(plan("none"));
    expect(wire(ws)).toHaveLength(5);
  });

  it("keeps the buffer when the socket is closing as the wait ends", () => {
    connectThenDrop(["replay-plan"]);
    const ws = reopen();
    cm.send({ type: "model_update", sessionId: SID });
    ws.readyState = 2; // CLOSING: `ws` drops sends silently
    vi.advanceTimersByTime(REPLAY_PLAN_WAIT_MS);
    expect(wire(ws)).toEqual(["session_register"]);
    ws.drop();
    const next = reopen();
    next.receive(plan("none"));
    expect(wire(next)).toEqual(["session_register", "replay_complete", "model_update"]);
  });

  it("an error while finishing is logged and still flushes the buffer", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    connectThenDrop(["replay-plan"]);
    const ws = reopen();
    cm.send({ type: "model_update", sessionId: SID });
    link.wait(cm, SID, () => {
      throw new Error("finish failed");
    });
    expect(() => vi.advanceTimersByTime(REPLAY_PLAN_WAIT_MS)).not.toThrow();
    expect(error).toHaveBeenCalledTimes(1);
    expect(wire(ws)).toEqual(["session_register", "model_update"]);
    error.mockRestore();
  });

  it("ignores a plan for another session and treats an unknown value as `full`", () => {
    connectThenDrop(["replay-plan"]);
    const ws = reopen();
    ws.receive(plan("none", "other"));
    expect(wire(ws)).toEqual(["session_register"]);
    ws.receive(plan("later-invention"));
    expect(wire(ws)).toContain("replay:message_start:Q1");
  });

  it("takes the plan while an earlier inbound handler is still busy", () => {
    const busy = new ConnectionManager({
      url: "ws://localhost:9999",
      WebSocketImpl: FakeWebSocket as any,
      watchdogTimeout: 0,
      onMessage: (m) => ((m as any).type === "slow" ? new Promise<void>(() => {}) : void link.onServerMessage(m)),
      onReconnect: () => link.wait(busy, SID, (p) => busy.send({ type: `finished-${p}` })),
    });
    busy.connect();
    last().open();
    last().drop();
    const ws = reopen();
    ws.receive({ type: "slow" });
    ws.receive(plan("none"));
    expect(wire(ws)).toEqual(["finished-none"]);
    busy.disconnect();
  });
});
