// Part of the pi-blackhole fork; not upstream code.
/**
 * Contract tests (real pi `AgentSession`, faux provider) for threshold compaction on the boundary
 * API: tasks 4.1 (E1), 4.2 (E2), 4.3 (E3), 4.4 (E4), 4.8 (E8), 4.15 (E15), 4.16a (E60), review r1 B1 (off-mode multi-run).
 * Design B5, B12. The kernel and the compaction half of the fork load through `forkRig`.
 */
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Harness } from "../../__tests__/helpers/agent-session.js";
import { useKernelEnv } from "../../__tests__/helpers/chassis-fixtures.js";
import { REGISTRY_KEY } from "../../registry.js";
import { getSessionState } from "../../state.js";
import { projectAppendOnlyContext } from "../core/compaction-chain.js";
import { buildCompactionResult } from "../hooks/before-compact.js";
import { getCompactionSettings } from "../pi-vendor/compaction-settings.js";
import { prepareCompaction } from "../pi-vendor/prepare-compaction.js";
import { BIG_OUTPUT, baselinePlus, bigPrompt, branchOf, compactionsOf, eventNames, startFork, TINY_KEEP, textTurn, toolTurn } from "./helpers/load-fork.js";

// The vendored preparation passes through; E60 overrides one call to force a "compact everything" cut.
vi.mock("../pi-vendor/prepare-compaction.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../pi-vendor/prepare-compaction.js")>();
  return { ...actual, prepareCompaction: vi.fn(actual.prepareCompaction) };
});

vi.setConfig({ testTimeout: 60_000 });
const env = useKernelEnv();
const open: Harness[] = [];

afterEach(() => {
  vi.mocked(prepareCompaction).mockReset(); // back to the passthrough
  for (const h of open.splice(0)) h.cleanup();
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

async function start(opts: { config: Record<string, unknown>; script: unknown[]; persist?: boolean; settings?: Record<string, unknown> }) {
  const t = await startFork({ loadCwd: env.loadDir, ...opts });
  open.push(t.h);
  return t;
}

const summaryOf = (entry: { summary: string }): string => entry.summary;
const requestText = (req: { messages: unknown[] }): string => JSON.stringify(req.messages);

describe("E1: end-of-run compaction on agent_before_settle", () => {
  it("adds exactly one compaction entry after the run; the next request carries its summary and nothing before it", async () => {
    const t = await start({
      config: { compactAfterTokens: 20, midRunCompaction: "off" },
      script: [toolTurn("t1"), toolTurn("t2"), textTurn("all done"), textTurn("second answer")],
    });
    expect(getSessionState(t.probe.sessionManager)).toBe("active");

    await t.h.run(bigPrompt("first task"));
    const compactions = compactionsOf(t.probe);
    expect(compactions).toHaveLength(1);
    const entries = branchOf(t.probe);
    expect(entries[entries.length - 1].id).toBe(compactions[0].id); // after the run's last message
    expect(compactions[0].details["context-manager.boundary"]).toBe(true);
    expect(t.compact).not.toHaveBeenCalled();
    // the draft came from agent_before_settle only
    expect(t.probe.boundary.filter((b) => b.result?.entries)).toHaveLength(1);
    expect(t.probe.boundary.find((b) => b.result?.entries)?.hook).toBe("agent_before_settle");

    await t.h.run("a follow-up question");
    const req = t.h.requests[t.h.requests.length - 1];
    // the summary (as the host renders a compaction entry), the messages from `firstKeptEntryId` on, then the new prompt
    const all = branchOf(t.probe);
    const from = all.findIndex((e) => e.id === compactions[0].firstKeptEntryId);
    const kept = all.slice(from, all.indexOf(compactions[0])).filter((e) => e.type === "message");
    expect(from).toBeGreaterThanOrEqual(0);
    expect(requestText({ messages: req.messages.slice(0, 1) })).toContain(JSON.stringify(summaryOf(compactions[0])).slice(1, -1));
    expect(req.messages).toHaveLength(1 + kept.length + 1);
    expect(requestText({ messages: req.messages.slice(1) })).not.toContain("first task"); // the pre-cut prompt survives only inside the summary
    expect(requestText(req)).toContain("a follow-up question");
  });
});

/**
 * The faux model reports a context of `baseline` tokens for an empty session (system prompt + tools + kernel injection;
 * ~2,240 locally, larger on CI: `measureBaseline`) and +~1,000 per `BIG_OUTPUT` tool turn, so `compactAfterTokens` is
 * always `baseline + delta`: the increments are environment independent, the baseline is not.
 */
const D_ONE_BIG = 760; // crossed by the first BIG turn
const D_BIG_THEN_MEDIUM = 1110; // E8/E15: crossed at the MEDIUM turn after the first BIG result, again by a HUGE one
const _D_TWO_BIG = 2060; // crossed by the next BIG turn once the context holds the kept BIG result

describe("E2: resume compacts mid-run", () => {
  it("turn 2's request carries the summary and the kept entries; the run is not aborted", async () => {
    const t = await start({
      config: { compactAfterTokens: await baselinePlus(env.loadDir, D_ONE_BIG), midRunCompaction: "resume" },
      script: [toolTurn("a", BIG_OUTPUT), toolTurn("b"), toolTurn("c"), textTurn("fin")],
    });
    await t.h.run("start the task");
    const compactions = compactionsOf(t.probe);
    expect(compactions.length).toBeGreaterThanOrEqual(1);
    expect(t.probe.boundary.find((b) => b.result?.entries)?.hook).toBe("turn_end");
    const turn2 = t.h.requests[1];
    expect(requestText({ messages: turn2.messages.slice(0, 1) })).toContain("compacted into the following summary");
    expect(turn2.messages.map((m) => m.role)).toEqual(["user", "assistant", "toolResult"]); // summary + the kept tool call and result
    expect(t.h.requests).toHaveLength(4); // all four turns ran: nothing aborted the run
    const settle = t.probe.boundary.filter((b) => b.hook === "agent_before_settle");
    expect(settle[settle.length - 1]?.event.outcome).toBe("completed");
    expect(t.probe.events.find((e) => e.name === "agent_settled")?.event.aborted).toBe(false);
    expect(t.compact).not.toHaveBeenCalled();
  });
});

describe("E3: a non-persisted session compacts on the boundary in every mode", () => {
  for (const mode of ["off", "resume", "pause"] as const) {
    it(`midRunCompaction ${mode}: compaction entry present before agent_settled, ctx.compact never called`, async () => {
      const t = await start({
        config: { compactAfterTokens: await baselinePlus(env.loadDir, D_ONE_BIG), midRunCompaction: mode },
        script: [toolTurn("a", BIG_OUTPUT), toolTurn("b"), textTurn("fin")],
        persist: false,
      });
      expect(t.probe.sessionManager.isPersisted()).toBe(false);
      await t.h.run("start the task");
      const settled = t.probe.events.find((e) => e.name === "agent_settled");
      expect(settled?.compactions).toBeGreaterThanOrEqual(1);
      expect(compactionsOf(t.probe).every((c) => c.details["context-manager.boundary"] === true)).toBe(true);
      expect(t.compact).not.toHaveBeenCalled();
    });
  }
});

describe("E4: pause on a persisted session uses the public ctx.compact() at turn_end", () => {
  it("ctx.compact called once, pi announces session_compact, agent_before_settle returns no draft", async () => {
    const t = await start({
      config: { compactAfterTokens: await baselinePlus(env.loadDir, D_ONE_BIG), midRunCompaction: "pause" },
      script: [toolTurn("a", BIG_OUTPUT), toolTurn("b"), textTurn("fin")],
    });
    await t.h.run("start the task");
    await vi.waitFor(() => expect(eventNames(t.probe)).toContain("session_compact"));
    await t.h.session.waitForIdle();
    expect(t.compact).toHaveBeenCalledTimes(1);
    expect(eventNames(t.probe).filter((n) => n === "session_compact")).toHaveLength(1);
    expect(t.probe.boundary.some((b) => b.hook === "turn_end" && b.result?.entries)).toBe(false); // no boundary draft at turn_end
    expect(t.probe.boundary.filter((b) => b.hook === "agent_before_settle").every((b) => b.result === undefined)).toBe(true);
    const compactions = compactionsOf(t.probe);
    expect(compactions).toHaveLength(1);
    expect(compactions[0].details.compactor).toBe("blackhole");
    expect(compactions[0].details["context-manager.boundary"]).toBeUndefined();
  });
});

describe("E8: repeated mid-run compaction", () => {
  it("a long run crossing the threshold twice gets a draft at both turn_end boundaries and persists two compactions", async () => {
    // Faux numbers (context tokens at turn_end, relative to the empty-session baseline B): turn 2 ~B+1050 with the first
    // BIG result, turn 3 ~B+1170 (+ a MEDIUM result): threshold B+1110 is crossed at turn 3. The kept tail is the MEDIUM
    // turn, so the context drops to ~B+410 and creeps +18 per small turn; a HUGE result (~2,000 tokens) at turn 9 crosses it again.
    const medium = "head -c 400 /dev/zero | tr '\\0' x";
    const huge = "head -c 8000 /dev/zero | tr '\\0' x";
    const small = (n: number) => toolTurn(`s${n}`);
    const t = await start({
      config: { compactAfterTokens: await baselinePlus(env.loadDir, D_BIG_THEN_MEDIUM), midRunCompaction: "resume" },
      script: [small(1), toolTurn("t2", BIG_OUTPUT), toolTurn("t3", medium), small(4), small(5), small(6), small(7), small(8), toolTurn("t9", huge), textTurn("fin")],
    });
    await t.h.run("start the long task");
    const drafts = t.probe.boundary.filter((b) => b.result?.entries);
    expect(drafts.map((b) => [b.hook, b.event.turnIndex])).toEqual([["turn_end", 2], ["turn_end", 8]]); // the third and the ninth turn (0-based)
    expect(compactionsOf(t.probe)).toHaveLength(2);
    expect(t.probe.boundary.filter((b) => b.hook === "agent_before_settle").every((b) => b.result === undefined)).toBe(true); // the run already compacted
  });
});

describe("E15: the second boundary compaction merges the first", () => {
  it("is built by the shared builder with the first compaction's summary as its previous chain", async () => {
    const medium = "head -c 400 /dev/zero | tr '\\0' x";
    const huge = "head -c 8000 /dev/zero | tr '\\0' x";
    const t = await start({
      config: { compactAfterTokens: await baselinePlus(env.loadDir, D_BIG_THEN_MEDIUM), midRunCompaction: "resume" },
      script: [toolTurn("s1"), toolTurn("t2", BIG_OUTPUT), toolTurn("t3", medium), toolTurn("s4"), toolTurn("s5"), toolTurn("t6", huge), textTurn("fin")],
    });
    await t.h.run("start the long task");
    const drafts = t.probe.boundary.filter((b) => b.result?.entries);
    expect(drafts).toHaveLength(2);
    const [first, second] = compactionsOf(t.probe);
    expect(second).toBeDefined();

    // Rebuild the second summary from the branch the consumer saw, with the upstream builder (`compile()` inside).
    const seen = drafts[1]!;
    const preparation = prepareCompaction(seen.branch, getCompactionSettings(TINY_KEEP as never, seen.model));
    expect(preparation?.previousSummary).toBe(first.summary); // the first compaction's summary is the chain's base
    const rebuilt = buildCompactionResult({
      preparation: preparation!,
      branch: seen.branch,
      reason: "threshold",
      config: t.runtime.config,
      ctx: { model: seen.model, cwd: t.h.cwd, isMemoryEnabled: false, sessionManager: t.probe.sessionManager },
      runtime: t.runtime,
      source: "boundary",
    });
    expect(rebuilt && "compaction" in rebuilt && rebuilt.compaction.summary).toBe(second.summary); // byte-equal
    expect(second.details.previousSummaryUsed).toBe(true);
    expect(second.summary).toContain(first.summary.split("\n")[0]); // the first summary's head survives in the merged one
  });
});

describe("review r1 B1: default `off` mode compacts at the settle of every threshold-crossing run", () => {
  it("three consecutive runs each persist one compaction: a compaction in run N does not suppress run N+1", async () => {
    const t = await start({
      config: { compactAfterTokens: 20, midRunCompaction: "off" },
      script: [toolTurn("a1", BIG_OUTPUT), textTurn("one"), toolTurn("b1", BIG_OUTPUT), textTurn("two"), toolTurn("c1", BIG_OUTPUT), textTurn("three")],
    });
    for (const prompt of ["first task", "second task", "third task"]) await t.h.run(bigPrompt(prompt));
    const settleDrafts = t.probe.boundary.filter((b) => b.hook === "agent_before_settle" && b.result?.entries);
    expect(settleDrafts).toHaveLength(3);
    expect(compactionsOf(t.probe)).toHaveLength(3);
    expect(t.compact).not.toHaveBeenCalled();
  });
});

describe("E60: a compact-everything draft as pi persists it", () => {
  it("is a self-retaining entry with systemMessage; the next request, the context replay and the announcement see one chain", async () => {
    // Two mid-run compactions: the second finds no user message after the first, so a preparation whose cut is the first
    // live message makes the builder compact everything (`firstKeptEntryId: ""`, draft `null`). A settle draft cannot be a
    // compact-everything on pi >= 1.8 (the transcript system message is the first live message), the persisted shape is the same.
    const actual = await vi.importActual<typeof import("../pi-vendor/prepare-compaction.js")>("../pi-vendor/prepare-compaction.js");
    let calls = 0;
    vi.mocked(prepareCompaction).mockReset();
    vi.mocked(prepareCompaction).mockImplementation((branch, settings) => {
      const prep = actual.prepareCompaction(branch, settings);
      const previous = branch.filter((e) => e.type === "compaction").at(-1) as { firstKeptEntryId: string } | undefined;
      return ++calls === 2 && prep && previous ? { ...prep, firstKeptEntryId: previous.firstKeptEntryId } : prep;
    });
    const t = await start({
      config: { compactAfterTokens: await baselinePlus(env.loadDir, D_ONE_BIG), midRunCompaction: "resume", compactionSummaryMode: "append" },
      script: [toolTurn("a", BIG_OUTPUT), toolTurn("b"), toolTurn("c"), textTurn("the answer"), textTurn("second answer")],
    });
    // The bridge's usage drain lives in another package (outside this package's tsc rootDir): load it by path.
    const drainModule = fileURLToPath(new URL("../../../../extension/src/usage-drain.ts", import.meta.url));
    const { UsageDrain } = (await import(/* @vite-ignore */ drainModule)) as {
      UsageDrain: new () => { baseline(sm: unknown): unknown; peekCompactions(sm: unknown): void; flushCompactions(sessionId: string, send: (msg: unknown) => void): void };
    };
    const drain = new UsageDrain();
    drain.baseline(t.probe.sessionManager);

    await t.h.run("start the task");
    const compactions = compactionsOf(t.probe);
    expect(compactions).toHaveLength(2);
    const entry = compactions[1];
    expect(entry.firstKeptEntryId).toBe(entry.id); // pi persists the draft's `null` as the entry's own id
    expect(entry.systemMessage?.role).toBe("system");
    expect(entry.fromHook).toBe(true);
    expect(entry.tokensBefore).toBeGreaterThan(0);
    expect(entry.details["context-manager.boundary"]).toBe(true);
    expect(entry.details.segment.coverage.firstKeptEntryId).toBe(""); // upstream's sentinel stays a string (the segment coverage of the append details)

    await t.h.run("a follow-up");
    const req = t.h.requests[t.h.requests.length - 1];
    // the summary chain, then only what followed the compaction ("the answer", the new prompt): nothing from before it
    expect(req.messages.some((m) => m.role === "toolResult")).toBe(false);
    expect(req.messages.filter((m) => m.role === "assistant").map((m) => JSON.stringify(m.content))).toEqual([expect.stringContaining("the answer")]);
    expect(requestText({ messages: req.messages.slice(0, 1) })).toContain("compacted into the following summary");
    expect(req.messages[req.messages.length - 1]?.role).toBe("user");

    // the fork's `context` replay for the persisted entry equals the replay for the same chain with upstream's `firstKeptEntryId: ""`
    const call = t.probe.context[t.probe.context.length - 1]!;
    const withSentinel = call.branch.map((e) => (e.type === "compaction" && e.id === entry.id ? { ...e, firstKeptEntryId: "" } : e));
    expect(call.result ?? call.messages).toEqual(projectAppendOnlyContext(call.messages, withSentinel));

    // the bridge's drain announces each compaction once: two entries, two events, however often it looks
    const sent: unknown[] = [];
    for (let i = 0; i < 2; i++) {
      drain.peekCompactions(t.probe.sessionManager);
      drain.flushCompactions(t.probe.sessionManager.getSessionId(), (m) => sent.push(m));
    }
    expect(sent).toHaveLength(2);
  });
});
