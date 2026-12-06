/**
 * Side-thread controller: state machine, persistence, hydration, abort, busy, logs.
 * test-plan #E34 #E41 #E42 #E43 #E44 #E45 #E52 #X1 #X3 #X6 #X9 #X10 #X11 #X16
 * (tasks 3.33, 3.40–3.44, 3.51, 3.53, 3.55, 3.58–3.61, 3.64). See change: add-btw-side-thread.
 */
import type { BtwHandoffRecord, BtwSeedRecord, BtwTurnRecord } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import * as piCodingAgent from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import { deferred, makeBtwHarness, tick } from "./helpers/btw-harness.js";

const kinds = (h: ReturnType<typeof makeBtwHarness>): string[] => h.records().map((r) => r.kind);

// The worktree resolves pi's types from a stub; the runtime export is the real SessionManager.
const SessionManager = (piCodingAgent as unknown as { SessionManager: { inMemory(): any } }).SessionManager;

describe("one turn at a time (E41, E42)", () => {
  it("E41: ask / new+q / summarize are refused busy while a turn streams; nothing is queued", async () => {
    const h = makeBtwHarness();
    h.addMain("user", "hello main");
    h.ctl.hydrate();
    const hold = deferred();
    h.queue({ deltas: ["abc"], hold });
    const first = h.ask("q1");
    await tick();
    expect(h.lastState().busy).toBe(true);
    expect(h.ctl.snapshot().inFlight).toMatchObject({ kind: "turn", question: "q1", partial: "abc", seq: 1 });

    for (const cmd of [
      { op: "ask", text: "q2" },
      { op: "new", text: "q3" },
      { op: "handoff_prepare", mode: "summarize" },
    ] as const) {
      await h.ctl.handleCommand(cmd);
      expect(h.lastState().busy).toBe(true);
      expect(h.lastState().notice?.code).toBe("busy");
    }
    expect(h.streamSimple).toHaveBeenCalledTimes(1);
    hold.resolve();
    await first;
    await tick();
    expect(h.streamSimple).toHaveBeenCalledTimes(1); // nothing was queued
    expect(h.lastState().busy).toBe(false);
  });

  it("E42: a summary draft in flight also refuses a question", async () => {
    const h = makeBtwHarness();
    h.ctl.hydrate();
    h.queue({ deltas: ["A1"] });
    await h.ask("Q1");
    const hold = deferred();
    h.queue({ deltas: ["summ"], hold });
    const prep = h.ctl.handleCommand({ op: "handoff_prepare", mode: "summarize" });
    await tick();
    expect(h.lastState().inFlight?.kind).toBe("summary");
    await h.ask("q");
    expect(h.lastState().notice?.code).toBe("busy");
    expect(h.streamSimple).toHaveBeenCalledTimes(2);
    hold.resolve();
    await prep;
  });
});

describe("clear / new (E43, E44, E52)", () => {
  it("E52: clear while a turn runs stops it, saves the partial as stopped BEFORE the cleared record", async () => {
    const h = makeBtwHarness();
    h.ctl.hydrate();
    h.queue({ deltas: ["abc"], hold: deferred() });
    const turn = h.ask("q");
    await tick();
    await h.ctl.handleCommand({ op: "clear" });
    await turn;
    expect(h.streamCalls[0].options.signal.aborted).toBe(true);
    expect(kinds(h)).toEqual(["seed", "turn", "cleared"]);
    const t = h.records()[1] as BtwTurnRecord;
    expect(t).toMatchObject({ status: "stopped", answer: "abc" });
    expect(h.lastState().thread).toBeNull();
    expect(h.lastState().busy).toBe(false);
  });

  it("E43: new + question replaces the thread from a fresh copy (cleared, then a new seed)", async () => {
    const h = makeBtwHarness();
    h.addMain("user", "first");
    h.ctl.hydrate();
    h.queue({ deltas: ["A1"] }, { deltas: ["A2"] }, { deltas: ["B1"] });
    await h.ask("Q1");
    await h.ask("Q2");
    const c1 = (h.records()[0] as BtwSeedRecord).copiedAtEntryId;
    const c2 = h.addMain("user", "main moved on");
    await h.ctl.handleCommand({ op: "new", text: "what about the queue?" });
    const recs = h.records();
    expect(recs.map((r) => r.kind)).toEqual(["seed", "turn", "turn", "cleared", "seed", "turn"]);
    expect((recs[4] as BtwSeedRecord).copiedAtEntryId).not.toBe(c1);
    expect((recs[4] as BtwSeedRecord).copiedAtEntryId).toBe(c2);
    expect(recs[3].threadId).toBe(recs[0].threadId);
    expect(recs[4].threadId).not.toBe(recs[0].threadId);
    const msgs = h.streamCalls[2].context.messages.map((m: any) => (typeof m.content === "string" ? m.content : m.content[0].text));
    expect(msgs).not.toContain("Q1");
    expect(msgs).not.toContain("A2");
    expect((recs[5] as BtwTurnRecord).question).toBe("what about the queue?");
  });

  it("E44: new without a question re-syncs with no model request and no new seed until the next ask", async () => {
    const h = makeBtwHarness();
    h.ctl.hydrate();
    h.queue({ deltas: ["A1"] }, { deltas: ["A2"] });
    await h.ask("Q1");
    await h.ask("Q2");
    const calls = h.streamSimple.mock.calls.length;
    await h.ctl.handleCommand({ op: "new" });
    expect(h.streamSimple.mock.calls.length).toBe(calls);
    expect(kinds(h)).toEqual(["seed", "turn", "turn", "cleared"]);
    expect(h.lastState().thread).toBeNull();
  });
});

describe("failure and abort (X1, X3, X4-controller)", () => {
  it("X1: a provider error is saved as an error exchange (class only) and the next ask is accepted", async () => {
    const h = makeBtwHarness();
    h.ctl.hydrate();
    h.queue({ deltas: ["one ", "two"], error: true }, { deltas: ["fine"] });
    await h.ask("Q1");
    const t = h.records().find((r) => r.kind === "turn") as BtwTurnRecord;
    expect(t.status).toBe("error");
    expect(t.error).toBe("StreamError");
    expect(t.answer).toBe("one two");
    expect(JSON.stringify(h.records())).not.toContain("SECRET-PROVIDER-TEXT");
    expect(h.lastState().busy).toBe(false);
    await h.ask("Q1 again");
    expect(h.streamSimple).toHaveBeenCalledTimes(2);
    expect(h.lastState().thread?.turns.map((x) => x.status)).toEqual(["error", "done"]);
  });

  it("X1: a thrown stream error is saved with its error class", async () => {
    const h = makeBtwHarness();
    h.ctl.hydrate();
    h.queue({ deltas: ["x"], throws: new TypeError("boom SECRET") });
    await h.ask("Q");
    const t = h.records().find((r) => r.kind === "turn") as BtwTurnRecord;
    expect(t).toMatchObject({ status: "error", error: "TypeError" });
  });

  it("X4: Stop answer aborts only the side turn and keeps the partial as stopped", async () => {
    const h = makeBtwHarness();
    h.setStreaming(true); // main streaming too
    h.ctl.hydrate();
    h.queue({ deltas: ["abc"], hold: deferred() });
    const turn = h.ask("q");
    await tick();
    await h.ctl.handleCommand({ op: "abort" });
    await turn;
    expect(h.streamCalls[0].options.signal.aborted).toBe(true);
    expect(h.records().find((r) => r.kind === "turn")).toMatchObject({ status: "stopped", answer: "abc" });
    expect(h.lastState().busy).toBe(false);
  });

  it("X3: stopping a summary draft produces no draft, no marker, and is not busy", async () => {
    const h = makeBtwHarness();
    h.ctl.hydrate();
    await h.ask("Q1");
    h.queue({ deltas: ["partial summary"], hold: deferred() });
    const prep = h.ctl.handleCommand({ op: "handoff_prepare", mode: "summarize" });
    await tick();
    await h.ctl.handleCommand({ op: "abort" });
    await prep;
    expect(h.lastState().draft).toBeNull();
    expect(h.lastState().busy).toBe(false);
    expect(kinds(h)).not.toContain("handoff");
  });

  it("X5: the main session's abort does not touch the side turn (it ends done)", async () => {
    const h = makeBtwHarness();
    h.setStreaming(true);
    h.ctl.hydrate();
    const hold = deferred();
    h.queue({ deltas: ["abc"], hold });
    const turn = h.ask("q");
    await tick();
    h.setStreaming(false); // main abort: the main run ends; the side controller is not told
    hold.resolve();
    await turn;
    expect(h.streamCalls[0].options.signal.aborted).toBe(false);
    expect((h.records().find((r) => r.kind === "turn") as BtwTurnRecord).status).toBe("done");
  });
});

describe("staleness (E34)", () => {
  it("E34: counts main user messages after the copy point; another branch is reported; the seed never changes", async () => {
    const sm = SessionManager.inMemory();
    const h = makeBtwHarness({ sm });
    for (let i = 0; i < 2; i++) {
      h.addMain("user", `u${i}`);
      h.addMain("assistant", `a${i}`);
    }
    const before = h.addMain("user", "u-before-copy");
    const copyPoint = h.addMain("assistant", "a-copy-point");
    h.ctl.hydrate();
    await h.ask("Q");
    const seed = JSON.stringify(h.records()[0]);
    expect((h.records()[0] as BtwSeedRecord).copiedAtEntryId).toBe(copyPoint);
    for (let i = 0; i < 3; i++) {
      h.addMain("user", `later${i}`);
      sm.appendMessage({ role: "assistant", content: [{ type: "toolCall", id: `t${i}`, name: "bash", arguments: {} }], timestamp: 1 } as never);
      sm.appendMessage({ role: "toolResult", toolCallId: `t${i}`, toolName: "bash", content: [{ type: "text", text: "ok" }], isError: false, timestamp: 1 } as never);
      h.addMain("assistant", "done");
    }
    expect(h.ctl.snapshot().staleness).toEqual({ turnsSince: 3 });
    sm.branch(before); // the active branch no longer contains the copy point
    h.addMain("user", "on another branch");
    expect(h.ctl.snapshot().staleness).toEqual({ otherBranch: true });
    expect(JSON.stringify(h.records()[0])).toBe(seed);
  });
});

describe("hydration and restart (X9, X10, X11, X16)", () => {
  it("X9: after a restart the new controller continues the SAME thread with its earlier exchanges", async () => {
    const sm = SessionManager.inMemory();
    const h1 = makeBtwHarness({ sm });
    h1.addMain("user", "main request");
    h1.addMain("assistant", "main answer");
    h1.ctl.hydrate();
    h1.queue({ deltas: ["A1"] }, { deltas: ["A2"] });
    await h1.ask("Q1");
    await h1.ask("Q2");
    const seed = h1.records()[0] as BtwSeedRecord;

    const h2 = makeBtwHarness({ sm }); // new process, same session file
    h2.ctl.hydrate(); // session_start (resume)
    await h2.ask("Q3");
    expect(h2.firstMessageText()).toBe(h1.firstMessageText(0));
    expect(h2.firstMessageText()).toContain(seed.transcript);
    const texts = h2.streamCalls[0].context.messages.map((m: any) => (typeof m.content === "string" ? m.content : m.content[0].text));
    expect(texts.slice(1)).toEqual(["Q1", "A1", "Q2", "A2", "Q3"]);
    const turns = h2.records().filter((r) => r.kind === "turn") as BtwTurnRecord[];
    expect(turns.at(-1)?.threadId).toBe(seed.threadId);
    expect(turns).toHaveLength(3);
  });

  it("X16: the capability is reported only after the thread is rebuilt; before that nothing is accepted", async () => {
    const sm = SessionManager.inMemory();
    const h1 = makeBtwHarness({ sm });
    h1.addMain("user", "m");
    h1.ctl.hydrate();
    h1.queue({ deltas: ["A1"] }, { deltas: ["A2"] });
    await h1.ask("Q1");
    await h1.ask("Q2");
    const seed = h1.records()[0] as BtwSeedRecord;

    const h2 = makeBtwHarness({ sm });
    expect(h2.ctl.capabilities()).toBeUndefined(); // resuming: hydration not done
    await h2.ask("too early");
    expect(h2.streamSimple).not.toHaveBeenCalled();
    h2.ctl.hydrate();
    expect(h2.ctl.capabilities()).toEqual({ btw: 1 });
    await h2.ask("Q3");
    const texts = h2.streamCalls[0].context.messages.map((m: any) => (typeof m.content === "string" ? m.content : m.content[0].text));
    expect(texts).toEqual(expect.arrayContaining(["Q1", "A1", "Q2", "A2"]));
    expect((h2.records().filter((r) => r.kind === "turn").at(-1) as BtwTurnRecord).threadId).toBe(seed.threadId);
  });

  it("X10: a thread in an empty session (entries only in memory) survives a WS reconnect", async () => {
    const h = makeBtwHarness();
    h.ctl.hydrate(); // 0 main messages
    await h.ask("Q");
    h.setConnected(false);
    h.setConnected(true);
    h.sent.length = 0;
    h.ctl.sendState(); // bridge reconnect
    expect(h.sent[0]).toMatchObject({ type: "btw_state" });
    expect(h.lastState().thread?.turns).toHaveLength(1);
  });

  it("X11: branch navigation keeps the thread — the same threadId continues, a reload shows both exchanges", async () => {
    const sm = SessionManager.inMemory();
    const h = makeBtwHarness({ sm });
    const early = h.addMain("user", "u0");
    h.addMain("assistant", "a0");
    h.addMain("user", "u1");
    h.ctl.hydrate();
    h.queue({ deltas: ["A1"] }, { deltas: ["A2"] });
    await h.ask("Q1");
    sm.branch(early); // the copy point is no longer on the active branch
    h.addMain("assistant", "other branch");
    await h.ask("Q2");
    const texts = h.streamCalls[1].context.messages.map((m: any) => (typeof m.content === "string" ? m.content : m.content[0].text));
    expect(texts).toEqual(expect.arrayContaining(["Q1", "A1"]));
    const turns = h.records().filter((r) => r.kind === "turn");
    expect(new Set(h.records().map((r) => r.threadId)).size).toBe(1);
    expect(turns).toHaveLength(2);
    const reloaded = makeBtwHarness({ sm });
    reloaded.ctl.hydrate();
    expect(reloaded.ctl.snapshot().thread?.turns).toHaveLength(2);
  });

  it("hydrate ignores an unknown record version and flags it", () => {
    const h = makeBtwHarness();
    h.entries.push({ type: "custom", customType: "dashboard.btw", data: { v: 2, kind: "turn" }, id: "x" });
    h.ctl.hydrate();
    expect(h.ctl.snapshot().thread).toBeNull();
    expect(h.ctl.snapshot().unknownVersion).toBe(true);
  });
});

describe("reconnect snapshot (X6)", () => {
  it("X6: deltas produced while the socket is down arrive in the first btw_state after reconnect; later deltas continue the seq", async () => {
    const h = makeBtwHarness();
    h.ctl.hydrate();
    const gate1 = deferred();
    const gate2 = deferred();
    h.queue({ deltas: ["d1", "d2", "d3", "d4", "d5", gate1, "d6", "d7", "d8", "d9", gate2, "d10"] });
    const turn = h.ask("q");
    await tick();
    expect(h.deltas().map((d) => d.seq)).toEqual([1, 2, 3, 4, 5]);

    h.setConnected(false);
    gate1.resolve();
    await tick();
    expect(h.deltas()).toHaveLength(5); // nothing buffered while down

    h.setConnected(true);
    h.sent.length = 0;
    h.ctl.sendState(); // onReconnect
    expect(h.sent).toHaveLength(1);
    expect(h.lastState().inFlight).toMatchObject({ partial: "d1d2d3d4d5d6d7d8d9", seq: 9, question: "q" });

    gate2.resolve();
    await turn;
    const after = h.deltas();
    expect(after.map((d) => d.seq)).toEqual([10]);
    expect(after[0].delta).toBe("d10");
  });
});

describe("log lines (E45)", () => {
  it("E45: one start and one outcome line per turn with session, thread, duration, outcome; never the question or answer", async () => {
    const h = makeBtwHarness();
    h.ctl.hydrate();
    const gate = deferred();
    h.queue({ deltas: ["SECRET-A"], hold: gate }, { deltas: ["SECRET-A"], error: true }, { deltas: ["SECRET-A"], hold: deferred() });
    const t1 = h.ask("SECRET-Q");
    await tick();
    h.advance(250);
    gate.resolve();
    await t1;
    await h.ask("SECRET-Q"); // error
    const t3 = h.ask("SECRET-Q"); // stopped
    await tick();
    const busyTry = h.ask("SECRET-Q"); // busy-refused
    await busyTry;
    await h.ctl.handleCommand({ op: "abort" });
    await t3;

    const ends = h.logs.filter((l) => l.includes("turn end"));
    expect(ends.map((l) => /outcome=(\w+)/.exec(l)?.[1])).toEqual(["done", "error", "refused_busy", "stopped"]);
    expect(ends[0]).toMatch(/session=S1 thread=\S+ turn=\S+ outcome=done durationMs=250/);
    expect(ends[1]).toContain("error=StreamError");
    expect(h.logs.filter((l) => l.includes("turn start"))).toHaveLength(3);
    for (const line of h.logs) {
      expect(line).not.toContain("SECRET-Q");
      expect(line).not.toContain("SECRET-A");
    }
  });
});

describe("hand-off state refusals used by other suites", () => {
  it("E53: nothing new to send — browser and REST-origin inject are refused; nothing is sent or recorded", async () => {
    const h = makeBtwHarness();
    h.ctl.hydrate();
    h.queue({ deltas: ["A1"] }, { deltas: ["A2"] });
    await h.ask("Q1");
    await h.ask("Q2");
    const last = h.records().filter((r) => r.kind === "turn").at(-1) as BtwTurnRecord;
    h.entries.push({
      type: "custom", customType: "dashboard.btw", id: "hm",
      data: { v: 1, threadId: last.threadId, at: "2026-01-01T00:00:00.000Z", kind: "handoff", handoffId: "h0", mode: "inject", upToTurnId: last.turnId, text: "t", delivery: "sent" } satisfies BtwHandoffRecord,
    });
    h.ctl.hydrate();
    const records = h.records().length;
    await h.ctl.handleCommand({ op: "handoff_prepare", mode: "inject" });
    expect(h.lastState().notice).toMatchObject({ code: "nothing_new", message: "nothing new to send" });
    expect(h.lastState().draft).toBeNull();
    await h.ctl.handlePrompt({ kind: "handoff", mode: "inject", instructions: "" });
    expect(h.feedback.at(-1)).toMatchObject({ status: "error", message: "nothing new to send" });
    expect(h.sendUserMessage).not.toHaveBeenCalled();
    expect(h.buffer.length).toBe(0);
    expect(h.records()).toHaveLength(records);
  });
});
