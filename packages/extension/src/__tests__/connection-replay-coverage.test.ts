/**
 * A reconnect replays the whole branch and THEN flushes the frames buffered while
 * the socket was down. Rows the replay already carries must not go out twice.
 * See change: harden-protocol-reconnect.
 */
import { replayEntriesAsEvents } from "@blackbelt-technology/pi-dashboard-shared/state-replay.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectionManager } from "../connection.js";
import { mapEventToProtocol } from "../event-forwarder.js";
import { replayedRowKeys } from "../replay-coverage.js";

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
}

const SID = "s1";
const T0 = 1_700_000_000_000;

describe("buffered rows covered by the reconnect replay", () => {
  let n: number;
  let branch: any[];
  let cm: ConnectionManager;

  const message = (role: string, text: string) => ({
    role,
    content: [{ type: "text", text }],
    timestamp: T0 + ++n,
    ...(role === "toolResult" ? { toolCallId: "tc1", usage: { input: 5, output: 5 } } : {}),
  });
  const persist = (m: any) =>
    branch.push({ type: "message", id: `e${m.timestamp}`, timestamp: new Date(m.timestamp).toISOString(), message: m });
  const live = (type: string, m: any) => cm.send(mapEventToProtocol(SID, { type, message: m }));
  const register = () => cm.send({ type: "session_register", sessionId: SID, eventCount: branch.length });
  const replay = () => {
    for (const m of replayEntriesAsEvents(SID, branch)) cm.send({ ...m, replay: true });
  };
  /** Live (unmarked) events on the wire, as `eventType:text`. */
  const liveRows = (ws: FakeWebSocket) =>
    ws.sent
      .filter((f) => f.type === "event_forward" && !f.replay)
      .map((f) => `${f.event.eventType}:${f.event.data.message?.content?.[0]?.text ?? f.event.data.entryId ?? ""}`);

  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    n = 0;
    branch = [];
    cm = new ConnectionManager({
      url: "ws://localhost:1",
      WebSocketImpl: FakeWebSocket as any,
      watchdogTimeout: 0,
      // Same order as bridge.ts `onReconnect`.
      onReconnect: () => {
        register();
        replay();
        cm.discardReplayedRows(SID, replayedRowKeys(branch));
        cm.send({ type: "replay_complete", sessionId: SID });
      },
    });
    cm.connect();
    FakeWebSocket.instances[0].open();
  });
  afterEach(() => {
    cm.disconnect();
    vi.useRealTimers();
  });

  const reconnect = (): FakeWebSocket => {
    vi.advanceTimersByTime(1_000);
    const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
    ws.open();
    return ws;
  };

  it("does not resend a turn that completed while the socket was down", () => {
    FakeWebSocket.instances[0].drop();
    for (const [role, text] of [["user", "Q2"], ["assistant", "A2"]]) {
      const m = message(role, text);
      live("message_start", m);
      if (role === "assistant") live("message_update", m);
      live("message_end", m);
      persist(m);
    }
    const ws = reconnect();
    expect(liveRows(ws)).toEqual([]);
    expect(ws.sent.filter((f) => f.replay && f.event.eventType === "message_end")).toHaveLength(1);
  });

  it("keeps the frames of a message that is not persisted yet", () => {
    FakeWebSocket.instances[0].drop();
    const done = message("user", "Q2");
    live("message_start", done);
    persist(done);
    const streaming = message("assistant", "half");
    live("message_start", streaming);
    live("message_update", streaming);
    expect(liveRows(reconnect())).toEqual(["message_start:half", "message_update:half"]);
  });

  it("keeps every frame that carries more than a row: tool results, turn_end, agent_end", () => {
    FakeWebSocket.instances[0].drop();
    const result = message("toolResult", "out");
    live("message_end", result); // the server's only live source of tool usage
    persist(result);
    const answer = message("assistant", "A");
    live("message_end", answer);
    persist(answer);
    live("turn_end", answer); // the server's only live source of turn usage
    cm.send(mapEventToProtocol(SID, { type: "agent_end" }));
    expect(liveRows(reconnect())).toEqual(["message_end:out", "turn_end:A", "agent_end:"]);
  });

  it("drops custom rows by entry id", () => {
    FakeWebSocket.instances[0].drop();
    branch.push({ type: "custom", id: "c1", customType: "x", data: {}, timestamp: new Date(T0).toISOString() });
    cm.send(mapEventToProtocol(SID, { type: "custom_entry", customType: "x", data: {}, entryId: "c1" }));
    cm.send(mapEventToProtocol(SID, { type: "custom_entry", customType: "x", data: {}, entryId: "c2" }));
    expect(liveRows(reconnect())).toEqual(["custom_entry:c2"]);
  });

  it("keeps rows buffered after a later register: that register may wipe the replay", () => {
    FakeWebSocket.instances[0].drop();
    const before = message("user", "before");
    live("message_start", before);
    persist(before);
    register(); // e.g. `/reload` while the server was away
    replay();
    const after = message("user", "after");
    live("message_start", after);
    persist(after);
    expect(liveRows(reconnect())).toEqual(["message_start:after"]);
  });

  it("never drops another session's rows", () => {
    FakeWebSocket.instances[0].drop();
    const m = message("user", "forked");
    cm.send(mapEventToProtocol("other", { type: "message_start", message: m }));
    persist(m);
    expect(liveRows(reconnect())).toEqual(["message_start:forked"]);
  });
});
