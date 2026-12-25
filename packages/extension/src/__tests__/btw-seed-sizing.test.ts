/**
 * Side-thread context copy: serialization, safe cut, bounded size.
 * test-plan #E20 #E21 #E22 #E23 #E24 #E25 #E26 #E27 #E28 #E46 #E47 #E48 #E49 #E50 #X12
 * (tasks 3.22–3.30, 3.45–3.49, 3.62). See change: add-btw-side-thread.
 */
import { BTW_ENTRY_TYPE, type BtwSeedRecord, type BtwTurnRecord } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import * as piCodingAgent from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import { answerReserveTokens, BTW_SYSTEM_PROMPT, buildBtwRequest, requestBoundTokens, requestChars } from "../btw-seed.js";
import { type BtwHarness, makeBtwHarness } from "./helpers/btw-harness.js";

const MODEL = { provider: "faux", id: "faux-1", api: "faux-api" };
const W = 32768;
const MAXT = 4096;
const B = W - MAXT; // 28672 tokens

const seedRec = (transcript: string, o: Partial<BtwSeedRecord> = {}): BtwSeedRecord => ({
  v: 1, threadId: "T0", at: "2026-01-01T00:00:00.000Z", kind: "seed",
  copiedAtEntryId: null, copiedUserTurns: 0, mainTurnInProgress: false, truncated: false, transcript, ...o,
});
const turnRec = (turnId: string, question: string, answer: string, o: Partial<BtwTurnRecord> = {}): BtwTurnRecord => ({
  v: 1, threadId: "T0", at: "2026-01-01T00:00:01.000Z", kind: "turn", turnId, question, answer, status: "done", model: "faux/faux-1", ...o,
});
/** Put a record straight into the fake session (as if persisted by an earlier run). */
const persisted = (h: BtwHarness, rec: BtwSeedRecord | BtwTurnRecord): void => {
  h.entries.push({ type: "custom", customType: BTW_ENTRY_TYPE, data: rec, id: `p${h.entries.length}` });
};

/** Chars of everything that is not the seed body for this thread + question. */
function overheadChars(thread: Array<{ question: string; answer: string }>, question: string): number {
  const r = buildBtwRequest({ transcript: "x", thread, question, model: MODEL, boundTokens: 1e9 });
  if (!r.ok) throw new Error("unexpected");
  return requestChars(r.systemPrompt, r.messages) - 1;
}

const OLDEST = "User: OLDEST-LINE";
/** Transcript of exactly `len` chars: the oldest line, optional mid units, then ~1 KB filler units. */
function transcriptOfLength(len: number, mids: string[] = []): string {
  const parts = [OLDEST, ...mids];
  let remaining = len - parts.join("\n\n").length;
  while (remaining - 2 > 2011) {
    parts.push(`Assistant: ${"f".repeat(1000)}`);
    remaining -= 1013;
  }
  parts.push(`Assistant: ${"f".repeat(remaining - 2 - "Assistant: ".length)}`);
  const t = parts.join("\n\n");
  expect(t.length).toBe(len);
  return t;
}

// The worktree resolves pi's types from a stub; the runtime export is the real SessionManager.
const SessionManager = (piCodingAgent as unknown as { SessionManager: { inMemory(): any } }).SessionManager;

describe("context copy (E24, E25, E26, E28, X12)", () => {
  it("E24: the copy reflects compaction — summary present, compacted-away text absent", async () => {
    const sm = SessionManager.inMemory();
    const h = makeBtwHarness({ sm });
    h.addMain("user", "OLD-SENTINEL first request");
    h.addMain("assistant", "OLD-SENTINEL first answer");
    const kept = h.addMain("user", "recent request");
    h.addMain("assistant", "recent answer");
    sm.appendCompaction("THE-COMPACTION-SUMMARY", kept, 1000);
    h.ctl.hydrate();
    await h.ask("what is going on?");
    const seed = h.records().find((r) => r.kind === "seed") as BtwSeedRecord;
    expect(seed.transcript).toContain("THE-COMPACTION-SUMMARY");
    expect(seed.transcript).not.toContain("OLD-SENTINEL");
    expect(seed.transcript).toContain("User: recent request");
  });

  it("E25: later questions keep the original copy (byte-identical seed, no later main turns)", async () => {
    const h = makeBtwHarness();
    h.addMain("user", "first main request");
    h.addMain("assistant", "first main answer");
    h.ctl.hydrate();
    h.queue({ deltas: ["A1"] }, { deltas: ["A2"] });
    await h.ask("Q1");
    h.addMain("user", "M1");
    h.addMain("assistant", "M2");
    h.addMain("user", "M3");
    await h.ask("Q2");
    expect(h.streamSimple).toHaveBeenCalledTimes(2);
    expect(h.firstMessageText(1)).toBe(h.firstMessageText(0));
    for (const m of ["M1", "M2", "M3"]) expect(h.firstMessageText(1)).not.toContain(m);
    const msgs = h.streamCalls[1].context.messages;
    expect(msgs.map((m: any) => m.role)).toEqual(["user", "user", "assistant", "user"]);
    expect(msgs[1].content).toBe("Q1");
    expect(msgs[2].content[0].text).toBe("A1");
    expect(msgs[3].content).toBe("Q2");
  });

  it("E26: no tools in the side thread — no tools offered, answer is text only", async () => {
    const h = makeBtwHarness();
    h.ctl.hydrate();
    h.queue({ deltas: ["I cannot read files."] });
    await h.ask("read src/index.ts");
    const call = h.streamCalls[0];
    expect(call.context.tools === undefined || call.context.tools.length === 0).toBe(true);
    expect(call.context.systemPrompt).toBe(BTW_SYSTEM_PROMPT);
    const turn = h.records().find((r) => r.kind === "turn") as BtwTurnRecord;
    expect(turn.answer).toBe("I cannot read files.");
    expect(turn.status).toBe("done");
    expect(call.options.signal).toBeInstanceOf(AbortSignal);
  });

  it("E28: the side thread never enters main context (real SessionManager projection)", async () => {
    const sm = SessionManager.inMemory();
    const h = makeBtwHarness({ sm });
    h.addMain("user", "main request");
    h.addMain("assistant", "main answer");
    h.ctl.hydrate();
    h.queue({ deltas: ["A1"] }, { deltas: ["A2"] });
    await h.ask("Q1");
    await h.ask("Q2");
    // main agent starts its next turn: what pi projects as context
    const projected = JSON.stringify(sm.buildSessionContext().messages);
    for (const t of ["Q1", "A1", "Q2", "A2"]) expect(projected).not.toContain(`"${t}"`);
    expect(projected).not.toContain("dashboard.btw");
    expect(h.sendMessage).not.toHaveBeenCalled();
    expect(h.sendUserMessage).not.toHaveBeenCalled();
    expect(h.appendEntry.mock.calls.every((c) => c[0] === BTW_ENTRY_TYPE)).toBe(true);
  });

  it("X12: compaction after thread start — request seed stays byte-identical, turn done", async () => {
    const sm = SessionManager.inMemory();
    const h = makeBtwHarness({ sm });
    h.addMain("user", "ORIGINAL-LONG-HISTORY request");
    h.addMain("assistant", "ORIGINAL answer");
    h.ctl.hydrate();
    h.queue({ deltas: ["A1"] }, { deltas: ["A2"] });
    await h.ask("Q1");
    const kept = h.addMain("user", "after");
    sm.appendCompaction("COMPACTED", kept, 10);
    await h.ask("Q2");
    expect(h.firstMessageText(1)).toBe(h.firstMessageText(0));
    expect(h.firstMessageText(1)).toContain("ORIGINAL-LONG-HISTORY");
    expect(h.firstMessageText(1)).not.toContain("COMPACTED");
    const turns = h.records().filter((r) => r.kind === "turn") as BtwTurnRecord[];
    expect(turns.map((t) => t.status)).toEqual(["done", "done"]);
  });
});

describe("safe cut (E22, E23)", () => {
  it("E22: an unfinished tool call is dropped from the copy and the turn completes", async () => {
    const sm = SessionManager.inMemory();
    const h = makeBtwHarness({ sm });
    const u1 = h.addMain("user", "U1 run ls");
    sm.appendMessage({
      role: "assistant",
      content: [{ type: "toolCall", id: "t1", name: "bash", arguments: { command: "ls" } }],
      timestamp: 2,
    } as never);
    h.ctl.hydrate();
    await h.ask("what happened?");
    const seed = h.records().find((r) => r.kind === "seed") as BtwSeedRecord;
    expect(seed.transcript).toContain("User: U1 run ls");
    expect(seed.transcript).not.toContain("[tool");
    expect(seed.copiedAtEntryId).toBe(u1); // the copy ends at the entry before the assistant message
    expect((h.records().find((r) => r.kind === "turn") as BtwTurnRecord).status).toBe("done");
  });

  it("E22: a MATCHED tool call is summarized, not dropped", async () => {
    const sm = SessionManager.inMemory();
    const h = makeBtwHarness({ sm });
    h.addMain("user", "run ls");
    sm.appendMessage({ role: "assistant", content: [{ type: "toolCall", id: "t1", name: "bash", arguments: { command: "ls" } }], timestamp: 2 } as never);
    sm.appendMessage({ role: "toolResult", toolCallId: "t1", toolName: "bash", content: [{ type: "text", text: "file.txt" }], isError: false, timestamp: 3 } as never);
    h.ctl.hydrate();
    await h.ask("q");
    const seed = h.records().find((r) => r.kind === "seed") as BtwSeedRecord;
    expect(seed.transcript).toContain('[tool bash: {"command":"ls"}]');
    expect(seed.transcript).toContain("[result: file.txt]");
  });

  it("E23: mainTurnInProgress comes from the bridge's streaming state", async () => {
    const run = async (streaming: boolean): Promise<boolean> => {
      const h = makeBtwHarness();
      h.addMain("user", "a user message is the last recorded entry");
      h.setStreaming(streaming);
      h.ctl.hydrate();
      await h.ask("q");
      return (h.records().find((r) => r.kind === "seed") as BtwSeedRecord).mainTurnInProgress;
    };
    expect(await run(true)).toBe(true);
    expect(await run(false)).toBe(false);
  });
});

describe("bounded copy size (E20, E21, E46–E50)", () => {
  it("E46: one char under the bound — every projected line present, not truncated, estimate = B-1 tokens", async () => {
    const h = makeBtwHarness({ contextWindow: W, maxTokens: MAXT });
    const thread = [{ question: "Q1", answer: "A1" }];
    const Q = "the question";
    persisted(h, seedRec(transcriptOfLength(4 * (B - 1) - overheadChars(thread, Q))));
    persisted(h, turnRec("t1", "Q1", "A1"));
    h.ctl.hydrate();
    await h.ask(Q);
    expect(h.streamSimple).toHaveBeenCalledTimes(1);
    expect(h.firstMessageText()).toContain("OLDEST-LINE");
    expect(h.lastState().thread?.seed.truncated).toBe(false);
    expect(h.chars() / 4).toBe(B - 1);
  });

  it("E47: exactly at the bound fits — oldest line present, not truncated", async () => {
    const h = makeBtwHarness({ contextWindow: W, maxTokens: MAXT });
    const thread = [{ question: "Q1", answer: "A1" }];
    const Q = "the question";
    persisted(h, seedRec(transcriptOfLength(4 * B - overheadChars(thread, Q))));
    persisted(h, turnRec("t1", "Q1", "A1"));
    h.ctl.hydrate();
    await h.ask(Q);
    expect(h.streamSimple).toHaveBeenCalledTimes(1);
    expect(h.firstMessageText()).toContain("OLDEST-LINE");
    expect(h.lastState().thread?.seed.truncated).toBe(false);
    expect(h.chars()).toBe(4 * B);
  });

  it("E48: one char over the bound — oldest lines dropped, exchanges verbatim, truncated marker in the lane", async () => {
    const h = makeBtwHarness({ contextWindow: W, maxTokens: MAXT });
    const thread = [{ question: "Q1", answer: "A1" }];
    const Q = "the question";
    const mid = `User: MID-LINE ${"m".repeat(100)}`;
    persisted(h, seedRec(transcriptOfLength(4 * (B + 1) - overheadChars(thread, Q), [mid])));
    persisted(h, turnRec("t1", "Q1", "A1"));
    h.ctl.hydrate();
    await h.ask(Q);
    expect(h.streamSimple).toHaveBeenCalledTimes(1);
    const seedText = h.chars() > 0 ? h.streamCalls[0].context.messages.map((m: any) => (typeof m.content === "string" ? m.content : m.content[0].text)).join("\n") : "";
    expect(seedText).not.toContain("OLDEST-LINE");
    expect(seedText).not.toContain("MID-LINE");
    expect(h.chars() / 4).toBeLessThanOrEqual(B);
    const msgs = h.streamCalls[0].context.messages;
    expect(msgs.map((m: any) => (typeof m.content === "string" ? m.content : m.content[0].text))).toEqual(expect.arrayContaining(["Q1", "A1", Q]));
    expect(h.lastState().thread?.seed.truncated).toBe(true);
  });

  it("E20: a main context far beyond the window is truncated from the oldest end; both earlier exchanges stay verbatim", async () => {
    const h = makeBtwHarness({ contextWindow: W, maxTokens: MAXT });
    // ≈ 2×W tokens of projected context (chars / 4).
    for (let i = 0; i < 2000; i++) h.addMain(i % 2 === 0 ? "user" : "assistant", `LINE-${String(i).padStart(4, "0")} ${"x".repeat(110)}`);
    h.ctl.hydrate();
    h.queue({ deltas: ["A1"] }, { deltas: ["A2"] }, { deltas: ["A3"] });
    await h.ask("Q1");
    await h.ask("Q2");
    await h.ask("Q3");
    expect(h.streamSimple).toHaveBeenCalledTimes(3);
    const c = h.streamCalls[2].context;
    expect(requestChars(c.systemPrompt, c.messages) / 4).toBeLessThanOrEqual(B);
    const seedText = h.firstMessageText(2);
    expect(seedText).not.toContain("LINE-0000");
    expect(seedText).toContain("LINE-1999");
    // the seed starts right after the oldest projected lines (a contiguous tail)
    const first = Number(/LINE-(\d{4})/.exec(seedText)?.[1]);
    expect(first).toBeGreaterThan(0);
    const texts = c.messages.map((m: any) => (typeof m.content === "string" ? m.content : m.content[0].text));
    expect(texts).toEqual(expect.arrayContaining(["Q1", "A1", "Q2", "A2", "Q3"]));
    const seed = h.records().find((r) => r.kind === "seed") as BtwSeedRecord;
    expect(seed.truncated).toBe(true);
    expect(h.lastState().thread?.seed.truncated).toBe(true);
  });

  it("E49: the reserve is capped at 8192 (not maxTokens 32000) — bound 119808 tokens", async () => {
    const bound = 128000 - 8192;
    const run = async (totalChars: number) => {
      const h = makeBtwHarness({ contextWindow: 128000, maxTokens: 32000 });
      const thread = [{ question: "Q1", answer: "A1" }];
      const Q = "q";
      persisted(h, seedRec(transcriptOfLength(totalChars - overheadChars(thread, Q), ["User: mid"])));
      persisted(h, turnRec("t1", "Q1", "A1"));
      h.ctl.hydrate();
      await h.ask(Q);
      return h;
    };
    const fits = await run(4 * bound);
    expect(fits.lastState().thread?.seed.truncated).toBe(false);
    expect(fits.chars() / 4).toBe(bound);
    expect(fits.chars() / 4).toBeGreaterThan(128000 - 32000); // not cut to 96000
    const over = await run(4 * (bound + 1));
    expect(over.lastState().thread?.seed.truncated).toBe(true);
    expect(over.chars() / 4).toBeLessThanOrEqual(bound);
    expect(over.chars() / 4).toBeGreaterThan(128000 - 32000);
  });

  it("E21/E50: the thread alone exceeds the window — refused, no model request, no turn record, thread unchanged", async () => {
    const h = makeBtwHarness({ contextWindow: W, maxTokens: MAXT });
    const Q = "next question";
    const need = 4 * (B + 1) - BTW_SYSTEM_PROMPT.length - Q.length - "Q1".length;
    persisted(h, seedRec("User: some copy"));
    persisted(h, turnRec("t1", "Q1", "a".repeat(need)));
    h.ctl.hydrate();
    const before = JSON.stringify(h.ctl.snapshot().thread);
    const turnsBefore = h.records().filter((r) => r.kind === "turn").length;
    await h.ask(Q);
    expect(h.streamSimple).not.toHaveBeenCalled();
    expect(h.records().filter((r) => r.kind === "turn")).toHaveLength(turnsBefore);
    const st = h.lastState();
    expect(st.notice?.code).toBe("thread_too_long");
    expect(st.notice?.message).toBe("thread too long; start a new thread");
    expect(st.thread?.turns).toHaveLength(1);
    expect(st.busy).toBe(false);
    expect(JSON.stringify(st.thread)).toBe(before);
  });

  it("E27: an unresolvable session model is refused with the registry error; nothing recorded", async () => {
    const h = makeBtwHarness({ unresolvable: "model 'x/y' not found in registry" });
    h.addMain("user", "hello");
    h.ctl.hydrate();
    await h.ask("q");
    expect(h.streamSimple).not.toHaveBeenCalled();
    expect(h.records()).toEqual([]);
    expect(h.lastState().notice).toMatchObject({ code: "model_unavailable", message: "model 'x/y' not found in registry" });
    expect(h.lastState().thread).toBeNull();
  });

  it("caps answer reserve to half the context window on small-window models (<= 8k) and keeps sizing and streaming aligned", async () => {
    expect(answerReserveTokens(16384, 8192)).toBe(4096);
    expect(requestBoundTokens(8192, 16384)).toBe(4096);
    expect(answerReserveTokens(2048, 8192)).toBe(2048);
    expect(requestBoundTokens(8192, 2048)).toBe(6144);
    expect(answerReserveTokens(undefined, 4096)).toBe(2048);
    expect(requestBoundTokens(4096, undefined)).toBe(2048);
    // Unchanged at >= 16384 and when contextWindow is unknown
    expect(answerReserveTokens(16384, 16384)).toBe(8192);
    expect(requestBoundTokens(16384, 16384)).toBe(8192);
    expect(answerReserveTokens(32000, 128000)).toBe(8192);
    expect(requestBoundTokens(128000, 32000)).toBe(119808);
    expect(answerReserveTokens(16384, undefined)).toBe(8192);
    expect(requestBoundTokens(undefined, 16384)).toBe(128000 - 8192);
    expect(answerReserveTokens(4096, undefined)).toBe(4096);
    expect(requestBoundTokens(undefined, 4096)).toBe(128000 - 4096);

    const h = makeBtwHarness({ contextWindow: 8192, maxTokens: 16384 });
    h.addMain("user", "hello main");
    h.ctl.hydrate();
    h.queue({ deltas: ["short answer"] }, { deltas: ["brief summary"] });
    await h.ask("short question?");
    expect(h.streamSimple).toHaveBeenCalledTimes(1);
    const expectedReserve = answerReserveTokens(16384, 8192);
    expect(expectedReserve).toBe(8192 - requestBoundTokens(8192, 16384));
    expect(h.streamCalls[0].options.maxTokens).toBe(expectedReserve);
    expect(h.lastState().notice).toBeUndefined();
    const turn = h.records().find((r) => r.kind === "turn") as BtwTurnRecord;
    expect(turn).toMatchObject({ status: "done", answer: "short answer" });

    // Summarize hand-off also fits and uses the same window-bounded reserve.
    await h.ctl.handleCommand({ op: "handoff_prepare", mode: "summarize" });
    expect(h.streamSimple).toHaveBeenCalledTimes(2);
    expect(h.streamCalls[1].options.maxTokens).toBe(expectedReserve);
    expect(h.lastState().draft?.text).toContain("brief summary");
  });
});
