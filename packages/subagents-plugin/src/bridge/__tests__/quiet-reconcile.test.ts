/**
 * Asking channels in the forward declaration, ask-line parsing, snapshot entry shape and
 * the quiet-row reconcile timer of the subagents bridge entry.
 *
 * See change: background-subagent-ux (test-plan #F5, #E13, #X1–#X3, #X6–#X11).
 * See change: fix-background-subagent-ux-regressions (test-plan #X1–#X4, #X6: spawn identity snapshot).
 */
import {
  BRIDGE_READY_CHANNEL,
  validateDeclaration,
} from "@blackbelt-technology/pi-dashboard-shared/event-forward-declaration.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import activate, {
  LIST_CHANNEL,
  parseAskLine,
  QUIET_AFTER_MS,
  REGISTRY_SNAPSHOT_CHANNEL,
  SUBAGENTS_FORWARD_DECLARATION,
} from "../index.js";

type Handler = (d: unknown) => void;

/** Synchronous pi-like bus; `list` is the producer's current `subagents:list` answer. */
function fakePi(list: () => unknown[] | undefined = () => []) {
  const emitted: Array<{ channel: string; data: unknown }> = [];
  const handlers = new Map<string, Handler[]>();
  const events = {
    emit: (channel: string, data: unknown) => {
      emitted.push({ channel, data });
      if (channel === LIST_CHANNEL) {
        const out = list();
        if (out) (data as { out?: unknown }).out = out;
      }
      for (const h of handlers.get(channel) ?? []) h(data);
    },
    on: (channel: string, h: Handler) => {
      handlers.set(channel, [...(handlers.get(channel) ?? []), h]);
    },
  };
  return { emitted, events };
}
const queries = (pi: ReturnType<typeof fakePi>) => pi.emitted.filter((e) => e.channel === LIST_CHANNEL).length;
const snapshots = (pi: ReturnType<typeof fakePi>) =>
  pi.emitted.filter((e) => e.channel === REGISTRY_SNAPSHOT_CHANNEL).map((e) => e.data as Record<string, unknown>);
const bg = { details: { background: true } };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("forward declaration (#F5)", () => {
  it("forwards question/answer as ordered streams keyed by agentId, and nothing else new", () => {
    const ch = SUBAGENTS_FORWARD_DECLARATION.channels;
    expect(ch["subagents:question"]).toEqual({ as: "subagent_question", delivery: "stream", key: "agentId" });
    expect(ch["subagents:answer"]).toEqual({ as: "subagent_answer", delivery: "stream", key: "agentId" });
    for (const c of ["idle", "disposed", "steer", "mail", "wait"]) expect(ch[`subagents:${c}`]).toBeUndefined();
    const v = validateDeclaration(SUBAGENTS_FORWARD_DECLARATION);
    expect(v.ok).toBe(true);
    expect(v.rejected).toEqual([]);
  });
});

describe("ask-line parsing (#E13)", () => {
  it.each([
    ['⏸asking q3 "Include tests?" (12s) → AgentControl(reply bg-1 q3)', { questionId: "q3", question: "Include tests?" }],
    ['⏸asking q3 "Use "strict" mode?" (2s) → AgentControl(reply bg-1 q3)', { questionId: "q3", question: 'Use "strict" mode?' }],
    ["⏸asking q4 ???", { questionId: "q4" }],
    ["garbage", {}],
  ])("%s", (line, expected) => {
    expect(parseAskLine(line)).toEqual(expected);
  });
});

describe("snapshot entries (#X11)", () => {
  it("carry agentId, bg id, status, parsed asking and kind in the registry slot", () => {
    const pi = fakePi(() => [
      { id: "bg-1", agentId: "A", status: "running", asking: '⏸asking q3 "Include tests?" (1s) → AgentControl(reply bg-1 q3)' },
      { id: "bg-2", agentId: "B", status: "idle" },
    ]);
    activate(pi);
    pi.events.emit(BRIDGE_READY_CHANNEL, {});
    expect(snapshots(pi)).toEqual([
      {
        scope: "registry",
        kind: "init",
        takenAt: 0,
        background: true,
        entries: [
          { agentId: "A", id: "bg-1", status: "running", asking: { questionId: "q3", question: "Include tests?" } },
          { agentId: "B", id: "bg-2", status: "idle" },
        ],
      },
    ]);
  });
});

describe("quiet-row reconcile", () => {
  it("queries once a live agent has been silent 30 s (#X1)", () => {
    const pi = fakePi(() => [{ id: "bg-1", agentId: "A", status: "running" }]);
    activate(pi);
    pi.events.emit("subagents:started", { id: "A", ...bg });
    vi.advanceTimersByTime(29_000);
    expect(queries(pi)).toBe(0);
    vi.advanceTimersByTime(1_000);
    expect(queries(pi)).toBe(1);
    expect(snapshots(pi).at(-1)).toMatchObject({ kind: "quiet", scope: "registry" });
  });

  it("never treats a streaming agent as quiet (#X2)", () => {
    const pi = fakePi();
    activate(pi);
    pi.events.emit("subagents:started", { id: "A", ...bg });
    for (let t = 0; t < 120_000; t += 5_000) {
      vi.advanceTimersByTime(5_000);
      pi.events.emit("subagents:delta", { agentId: "A", blockId: 0, offset: 0, kind: "text", text: "x" });
    }
    expect(queries(pi)).toBe(0);
  });

  it("costs at most one query per 30 s for a silent agent (#X3)", () => {
    const pi = fakePi(() => [{ id: "bg-1", agentId: "A", status: "running" }]);
    activate(pi);
    pi.events.emit("subagents:started", { id: "A", ...bg });
    vi.advanceTimersByTime(300_000);
    expect(queries(pi)).toBeGreaterThan(0);
    expect(queries(pi)).toBeLessThanOrEqual(300_000 / QUIET_AFTER_MS);
  });

  it("runs no interval while no live agent is tracked (#X6)", () => {
    const pi = fakePi();
    activate(pi);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(120_000);
    expect(queries(pi)).toBe(0);
  });

  it("never treats an asking agent as quiet (#X7)", () => {
    const pi = fakePi(() => [
      { id: "bg-1", agentId: "A", status: "running", asking: '⏸asking q1 "Ship it?" (0s) → AgentControl(reply bg-1 q1)' },
    ]);
    activate(pi);
    pi.events.emit("subagents:started", { id: "A", ...bg });
    pi.events.emit("subagents:question", { id: "bg-1", agentId: "A", question_id: "q1", run: 1 });
    // One refresh fetches the question text; the silent asking agent costs nothing after it.
    expect(queries(pi)).toBe(1);
    expect(snapshots(pi).at(-1)).toMatchObject({ entries: [{ agentId: "A", asking: { questionId: "q1", question: "Ship it?" } }] });
    vi.advanceTimersByTime(120_000);
    expect(queries(pi)).toBe(1);
  });

  it("stops the interval when the session shuts down", () => {
    const handlers = new Map<string, (e: unknown, c: unknown) => void>();
    const pi = fakePi(() => [{ id: "bg-1", agentId: "A", status: "running" }]);
    activate({ events: pi.events, on: (ev: string, h: (e: unknown, c: unknown) => void) => handlers.set(ev, h) });
    pi.events.emit("subagents:started", { id: "A", ...bg });
    expect(vi.getTimerCount()).toBe(1);
    handlers.get("session_shutdown")?.({}, {});
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(120_000);
    expect(queries(pi)).toBe(0);
  });

  it("a reload does not multiply the timer; old handlers are inert (#X8)", () => {
    const pi = fakePi(() => [{ id: "bg-1", agentId: "A", status: "running" }]);
    activate(pi);
    activate(pi);
    pi.events.emit("subagents:started", { id: "A", ...bg });
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(60_000);
    expect(queries(pi)).toBeLessThanOrEqual(2);
    expect(queries(pi)).toBeGreaterThan(0);
  });

  it("a child session on its own bus does not disable the parent's tracking", () => {
    const parent = fakePi(() => [{ id: "bg-1", agentId: "A", status: "running" }]);
    activate(parent);
    parent.events.emit("subagents:started", { id: "A", ...bg });
    activate(fakePi()); // the subagent's in-process session loads the bridge too
    vi.advanceTimersByTime(30_000);
    expect(queries(parent)).toBe(1);
  });

  it.each([
    ["not_alive, tracked", "A", "not_alive", 1],
    ["not_alive, untracked", "Z", "not_alive", 0],
    ["ok, tracked", "A", "ok", 0],
  ])("steer ghost signal: %s (#X9)", (_label, agentId, result, expected) => {
    const pi = fakePi(() => []);
    activate(pi);
    pi.events.emit("subagents:started", { id: "A", ...bg });
    pi.events.emit("subagents:steer", { id: "bg-1", agentId, mode: "followUp", result });
    expect(queries(pi)).toBe(expected);
  });

  it("re-checks an ended agent once, so a lost end frame heals (#X12 unit)", () => {
    let finished = false;
    const pi = fakePi(() => [{ id: "bg-1", agentId: "A", status: finished ? "idle" : "running" }]);
    activate(pi);
    pi.events.emit("subagents:started", { id: "A", ...bg });
    vi.advanceTimersByTime(10_000);
    finished = true;
    pi.events.emit("subagents:completed", { id: "A", ...bg });
    vi.advanceTimersByTime(29_000);
    expect(queries(pi)).toBe(0);
    vi.advanceTimersByTime(16_000);
    expect(queries(pi)).toBe(1);
    expect(snapshots(pi).at(-1)).toMatchObject({ kind: "quiet", entries: [{ agentId: "A", status: "idle" }] });
    // Listed finished → untracked: no further queries, no interval.
    vi.advanceTimersByTime(120_000);
    expect(queries(pi)).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("logs one debug line per quiet reconcile (#X10)", () => {
    const debugLog = vi.fn();
    const pi = fakePi(() => [
      { id: "bg-1", agentId: "A", status: "running" },
      { id: "bg-2", agentId: "B", status: "running" },
    ]);
    activate({ events: pi.events, sessionId: "sess-1", debugLog });
    pi.events.emit("subagents:started", { id: "A", ...bg });
    pi.events.emit("subagents:started", { id: "B", ...bg });
    vi.advanceTimersByTime(30_000);
    expect(debugLog).toHaveBeenCalledTimes(1);
    expect(debugLog.mock.calls[0][1]).toEqual({ sessionId: "sess-1", quietAgents: 2, answered: true });
  });
});

describe("spawn identity snapshot", () => {
  const linked = () => [{ id: "bg-1", agentId: "A", status: "running" }];

  it("publishes one quiet snapshot with the bg id one macrotask after the created frame (fix #X1)", () => {
    const pi = fakePi(linked);
    activate(pi);
    pi.events.emit("subagents:created", { id: "A", ...bg });
    expect(snapshots(pi)).toHaveLength(0);
    vi.advanceTimersByTime(0);
    const snaps = snapshots(pi);
    expect(snaps).toHaveLength(1);
    expect(snaps[0]).toMatchObject({ kind: "quiet", entries: [{ agentId: "A", id: "bg-1", status: "running" }] });
  });

  it("queries once per agent across repeated lifecycle frames (fix #X2)", () => {
    const pi = fakePi(linked);
    activate(pi);
    pi.events.emit("subagents:created", { id: "A", ...bg });
    pi.events.emit("subagents:started", { id: "A", ...bg });
    pi.events.emit("subagents:created", { id: "A", ...bg });
    vi.advanceTimersByTime(0);
    expect(queries(pi)).toBe(1);
  });

  it("queries once even when the producer does not list the agent (fix #X3)", () => {
    const pi = fakePi(() => []);
    activate(pi);
    pi.events.emit("subagents:created", { id: "A", ...bg });
    vi.advanceTimersByTime(0);
    pi.events.emit("subagents:created", { id: "A", ...bg });
    vi.advanceTimersByTime(0);
    expect(queries(pi)).toBe(1);
  });

  it("a session shutdown cancels a pending spawn snapshot", () => {
    const handlers = new Map<string, (e: unknown, c: unknown) => void>();
    const pi = fakePi(linked);
    activate({ events: pi.events, on: (ev: string, h: (e: unknown, c: unknown) => void) => handlers.set(ev, h) });
    pi.events.emit("subagents:created", { id: "A", ...bg });
    handlers.get("session_shutdown")?.({}, {});
    vi.advanceTimersByTime(0);
    expect(queries(pi)).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("never queries for a foreground spawn (fix #X4)", () => {
    const pi = fakePi(() => []);
    activate(pi);
    pi.events.emit("subagents:created", { id: "F", details: {} });
    vi.advanceTimersByTime(0);
    expect(queries(pi)).toBe(0);
  });

  it("a bridge-ready retry does not swallow the spawn link (fix #X6)", () => {
    let answer = false;
    const pi = fakePi(() => (answer ? linked() : undefined));
    activate(pi);
    pi.events.emit(BRIDGE_READY_CHANNEL, {});
    expect(snapshots(pi)).toHaveLength(0);
    answer = true;
    pi.events.emit("subagents:created", { id: "A", ...bg });
    expect(snapshots(pi).map((s) => s.kind)).toEqual(["init"]);
    vi.advanceTimersByTime(0);
    const snaps = snapshots(pi);
    expect(snaps.map((s) => s.kind)).toEqual(["init", "quiet"]);
    expect(snaps[1]).toMatchObject({ entries: [{ agentId: "A", id: "bg-1" }] });
  });
});

describe("running subagents as background work (change: fix-reload-during-run)", () => {
  const PROBE = "dashboard:background-work";
  const CHANGED = "dashboard:background-work-changed";
  const probe = (pi: ReturnType<typeof fakePi>) => {
    const p = { entries: [] as unknown[] };
    pi.events.emit(PROBE, p);
    return p.entries;
  };
  const changes = (pi: ReturnType<typeof fakePi>) => pi.emitted.filter((e) => e.channel === CHANGED).length;
  const count = (pi: ReturnType<typeof fakePi>) => {
    const e = probe(pi)[0] as { count: number } | undefined;
    return e?.count ?? 0;
  };

  it("E28: 2 running → 1 (finished excluded) → asking counted → ghost pruned by reconcile (test-plan #E28)", () => {
    let list: unknown[] = [];
    const pi = fakePi(() => list);
    activate({ pi: { events: pi.events } });
    expect(probe(pi)).toEqual([]);

    pi.events.emit("subagents:created", { id: "a", ...bg });
    pi.events.emit("subagents:created", { id: "b", ...bg });
    expect(count(pi)).toBe(2);
    expect(probe(pi)).toEqual([{ kind: "subagent", count: 2 }]);
    const afterStart = changes(pi);
    expect(afterStart).toBeGreaterThanOrEqual(2);

    // a completes: still in lastSeen (confirmation pending) but not running.
    pi.events.emit("subagents:completed", { id: "a" });
    expect(count(pi)).toBe(1);
    expect(changes(pi)).toBe(afterStart + 1);

    // b asks (the question frame triggers a registry refresh that lists b asking): still counted.
    list = [{ agentId: "b", status: "running", asking: '⏸asking q1 "?" (1s) → AgentControl(reply bg-b q1)' }];
    pi.events.emit("subagents:question", { agentId: "b", id: "q1" });
    expect(count(pi)).toBe(1);

    // A reconcile that no longer lists b drops the ghost.
    list = [];
    pi.events.emit("dashboard:bridge-ready", {});
    expect(count(pi)).toBe(0);
    expect(probe(pi)).toEqual([]);
    expect(changes(pi)).toBe(afterStart + 2);
  });

  it("E28: a reconcile snapshot seeds running agents, asking included (test-plan #E28)", () => {
    const pi = fakePi(() => [
      { agentId: "x", status: "running" },
      { agentId: "y", status: "running", asking: '⏸asking q1 "?" (1s) → AgentControl(reply bg-y q1)' },
      { agentId: "z", status: "completed" },
    ]);
    activate({ pi: { events: pi.events } });
    pi.events.emit("dashboard:bridge-ready", {});
    expect(count(pi)).toBe(2);
  });
});
