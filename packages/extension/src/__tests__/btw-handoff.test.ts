/**
 * Side-thread hand-off: two-step prepare / confirm, delivery through the follow-up path.
 * test-plan #E35 #E36 #E37 #E38 #E39 #E40 #E51 #X2 (tasks 3.34–3.39, 3.50, 3.54).
 * See change: add-btw-side-thread (design D6).
 */
import type { BtwHandoffRecord, BtwTurnRecord } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import { describe, expect, it } from "vitest";
import { type BtwHarness, deferred, makeBtwHarness, tick } from "./helpers/btw-harness.js";

/** A harness with `n` done exchanges Q1/A1 … Qn/An. */
async function withTurns(n: number, opts: Parameters<typeof makeBtwHarness>[0] = {}): Promise<BtwHarness> {
  const h = makeBtwHarness(opts);
  h.addMain("user", "main request");
  h.ctl.hydrate();
  for (let i = 1; i <= n; i++) {
    h.queue({ deltas: [`A${i}`] });
    await h.ask(`Q${i}`);
  }
  return h;
}

const handoffs = (h: BtwHarness): BtwHandoffRecord[] => h.records().filter((r): r is BtwHandoffRecord => r.kind === "handoff");
const prepareInject = async (h: BtwHarness) => {
  await h.ctl.handleCommand({ op: "handoff_prepare", mode: "inject" });
  return h.lastState().draft!;
};

describe("delivery on the follow-up path", () => {
  it("E35: idle with an empty queue — sent at once via sendUserMessage(followUp); record delivery:sent", async () => {
    const h = await withTurns(2);
    const d = await prepareInject(h);
    expect(d.delivery).toBe("sent");
    await h.ctl.handleCommand({ op: "handoff_confirm", handoffId: d.handoffId });
    expect(h.sendUserMessage).toHaveBeenCalledTimes(1);
    expect(h.sendUserMessage).toHaveBeenCalledWith(d.text, { deliverAs: "followUp" });
    expect(h.buffer.length).toBe(0);
    expect(handoffs(h)).toHaveLength(1);
    expect(handoffs(h)[0]).toMatchObject({ delivery: "sent", mode: "inject", text: d.text, upToTurnId: d.upToTurnId });
    // the thread continues: exchanges marked sent, not cleared
    const st = h.lastState();
    expect(st.thread?.turns.map((t) => t.sentToMain)).toEqual([true, true]);
    expect(st.draft).toBeNull();
  });

  it("E36: idle but follow-ups already queued — the hand-off queues behind them (FIFO), no direct send", async () => {
    const h = await withTurns(1);
    h.buffer.push({ text: "F1" });
    h.buffer.push({ text: "F2" });
    const d = await prepareInject(h);
    expect(d.delivery).toBe("queued");
    await h.ctl.handleCommand({ op: "handoff_confirm", handoffId: d.handoffId });
    expect(h.buffer.entries().map((e) => e.text)).toEqual(["F1", "F2", d.text]);
    expect(h.sendUserMessage).not.toHaveBeenCalled();
    expect(h.queueUpdates).toHaveBeenCalled();
    expect(handoffs(h)[0].delivery).toBe("queued");
  });

  it("E37: queue depth — 19 entries accept the hand-off (20), a full queue refuses with a notice and marks nothing", async () => {
    const run = async (prefill: number) => {
      const h = await withTurns(1);
      const d = await prepareInject(h);
      h.setStreaming(true);
      for (let i = 0; i < prefill; i++) h.buffer.push({ text: `F${i}` });
      await h.ctl.handleCommand({ op: "handoff_confirm", handoffId: d.handoffId });
      return h;
    };
    const ok = await run(19);
    expect(ok.buffer.length).toBe(20);
    expect(handoffs(ok)).toHaveLength(1);

    const full = await run(20);
    expect(full.buffer.length).toBe(20);
    expect(full.lastState().notice?.code).toBe("queue_full");
    expect(full.lastState().notice?.message).toMatch(/full/i);
    expect(handoffs(full)).toHaveLength(0);
    expect(full.lastState().thread?.turns.every((t) => !t.sentToMain)).toBe(true);
    expect(full.sendUserMessage).not.toHaveBeenCalled();
  });

  it("E38: the byte ceiling refuses the hand-off; buffer unchanged; no marker", async () => {
    const h = await withTurns(1, { followup: { maxBytes: 100 } });
    const d = await prepareInject(h);
    h.setStreaming(true);
    h.buffer.push({ text: "a".repeat(30) });
    h.buffer.push({ text: "b".repeat(30) });
    h.buffer.push({ text: "c".repeat(40) }); // total == ceiling
    expect(h.buffer.totalBytes()).toBe(100);
    await h.ctl.handleCommand({ op: "handoff_confirm", handoffId: d.handoffId });
    expect(h.lastState().notice?.code).toBe("queue_full");
    expect(h.buffer.length).toBe(3);
    expect(h.buffer.totalBytes()).toBe(100);
    expect(handoffs(h)).toHaveLength(0);
  });
});

describe("what a hand-off carries", () => {
  it("E39: inject sends only the exchanges since the last hand-off", async () => {
    const h = await withTurns(2);
    const d1 = await prepareInject(h);
    await h.ctl.handleCommand({ op: "handoff_confirm", handoffId: d1.handoffId });
    h.queue({ deltas: ["A3"] });
    await h.ask("Q3");
    const d = await prepareInject(h);
    const t3 = (h.records().filter((r) => r.kind === "turn").at(-1) as BtwTurnRecord).turnId;
    expect(d.text).toContain("Q3");
    expect(d.text).toContain("A3");
    for (const old of ["Q1", "A1", "Q2", "A2"]) expect(d.text).not.toContain(old);
    expect(d.upToTurnId).toBe(t3);
  });

  it("summarize: one no-tools completion over the exchanges; the draft carries the summary", async () => {
    const h = await withTurns(2);
    h.queue({ deltas: ["SUMMARY-", "X"] });
    await h.ctl.handleCommand({ op: "handoff_prepare", mode: "summarize", instructions: "be brief" });
    const d = h.lastState().draft!;
    expect(d.mode).toBe("summarize");
    expect(d.text).toContain("SUMMARY-X");
    const call = h.streamCalls.at(-1)!;
    expect(call.context.tools === undefined || call.context.tools.length === 0).toBe(true);
    expect(JSON.stringify(call.context.messages)).toContain("be brief");
    expect(h.lastState().busy).toBe(false);
  });

  it("X2: a failed summary sends nothing and marks nothing", async () => {
    const h = await withTurns(2);
    h.queue({ deltas: ["partial"], error: true });
    await h.ctl.handleCommand({ op: "handoff_prepare", mode: "summarize" });
    expect(h.lastState().draft).toBeNull();
    expect(h.lastState().notice?.code).toBe("summary_failed");
    expect(h.lastState().busy).toBe(false);
    expect(h.sendUserMessage).not.toHaveBeenCalled();
    expect(h.buffer.length).toBe(0);
    expect(handoffs(h)).toHaveLength(0);
  });
});

describe("preview guards", () => {
  it("E40: a turn completing after the draft refuses the confirm — 'thread changed, review again'", async () => {
    const h = await withTurns(2);
    const d = await prepareInject(h);
    h.queue({ deltas: ["A3"] });
    await h.ask("Q3");
    await h.ctl.handleCommand({ op: "handoff_confirm", handoffId: d.handoffId });
    expect(h.lastState().notice).toMatchObject({ code: "thread_changed", message: "thread changed, review again" });
    expect(h.sendUserMessage).not.toHaveBeenCalled();
    expect(h.buffer.length).toBe(0);
    expect(handoffs(h)).toHaveLength(0);
  });

  it("E51: confirm while a turn runs is refused busy; the turn keeps streaming", async () => {
    const h = await withTurns(2);
    const d = await prepareInject(h);
    const hold = deferred();
    h.queue({ deltas: ["A3"], hold });
    const turn = h.ask("Q3");
    await tick();
    const calls = h.streamSimple.mock.calls.length;
    await h.ctl.handleCommand({ op: "handoff_confirm", handoffId: d.handoffId });
    expect(h.lastState().busy).toBe(true);
    expect(h.lastState().notice?.code).toBe("busy");
    expect(h.sendUserMessage).not.toHaveBeenCalled();
    expect(h.buffer.length).toBe(0);
    expect(handoffs(h)).toHaveLength(0);
    expect(h.streamSimple.mock.calls.length).toBe(calls);
    hold.resolve();
    await turn;
    expect((h.records().filter((r) => r.kind === "turn").at(-1) as BtwTurnRecord).status).toBe("done");
  });

  it("an unknown draft id is refused (no_draft); a cancelled preview sends nothing", async () => {
    const h = await withTurns(1);
    await prepareInject(h);
    await h.ctl.handleCommand({ op: "handoff_confirm", handoffId: "nope" });
    expect(h.lastState().notice?.code).toBe("no_draft");
    expect(h.sendUserMessage).not.toHaveBeenCalled();
    expect(handoffs(h)).toHaveLength(0);
  });
});
