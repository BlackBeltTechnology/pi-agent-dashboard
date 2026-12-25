// Part of the pi-blackhole fork; not upstream code.
/**
 * `recall` latency on a large session (test-plan #P1; design Risks): query search, the no-argument
 * recent list and a `#N:text` drill-down, p95 over 50 calls each. Every recall loads the session file,
 * so the p95 is compared as a multiple of one read + parse pass over that file: that ratio is
 * machine-independent, and the budgets come from the ratios measured on the 0.5.20 fork (`budgetRatio`; the
 * numbers are in the change's design.md). Also the session-thread stall of a catastrophic regex (#X1).
 * A budget file: nightly lane (`RUN_BUDGET_TESTS=1`). See change: adopt-pi-blackhole-0-6.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import * as piCoding from "@earendil-works/pi-coding-agent";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { registerRecallTool } from "../tools/recall.js";
import { assistantMessage, type FixtureSession, userMessage } from "./fork-rig.js";

vi.setConfig({ testTimeout: 120_000 });

const CALLS = 50;
/**
 * `budgetRatio`: p95 / the parse pass. Search: 2x the 0.5.20 fork's ratio (3.6). The two short calls cost
 * about 2x their 0.5.20 time (+2-3 ms on 3,000 entries: 0.6.0 builds the session projection and the alias and
 * index maps on every call), so their budget is that accepted cost plus headroom, not 2x of ~1 ms.
 */
const CASES = {
  search: { params: { query: "parser timeout" }, expected: "why did the parser hit a timeout", budgetRatio: 7.2 },
  recent: { params: {}, expected: "Session history", budgetRatio: 0.4 },
  drilldown: { params: { refs: "#101:text" }, expected: "answer 50", budgetRatio: 0.4 },
} as const;

type Session = FixtureSession & { appendCompaction(summary: string, firstKeptEntryId: string, tokensBefore: number): string };
type Execute = (id: string, params: unknown, signal: undefined, onUpdate: undefined, ctx: unknown) => Promise<{ content: { text: string }[] }>;

const p95 = (times: number[]): number => [...times].sort((a, b) => a - b)[Math.ceil(times.length * 0.95) - 1] ?? 0;
const median = (times: number[]): number => [...times].sort((a, b) => a - b)[times.length >> 1] ?? 0;
const BODY = "the quick brown fox jumps over the lazy dog while the parser reads another token\n".repeat(20);

let root: string;
let session: Session;
let execute: Execute;

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), "cm-recall-perf-"));
  const { SessionManager } = piCoding as unknown as { SessionManager: { create(cwd: string, dir: string): Session } };
  session = SessionManager.create(root, root);
  let kept = "";
  for (let i = 0; i < 1500; i++) {
    session.appendMessage(userMessage(`question ${i}: ${i % 40 === 0 ? "why did the parser hit a timeout" : "next step"}${i === 700 ? `\n${"a".repeat(60)}!` : ""}`));
    kept = session.appendMessage(assistantMessage(`answer ${i}\n${BODY}`));
  }
  session.appendCompaction("summary of the earlier work", kept, 100_000); // everything but the last entry left the window
  registerRecallTool({ registerTool: (tool: { execute: Execute }) => { execute = tool.execute; } } as never);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

async function timings(call: () => unknown, count: number): Promise<number[]> {
  const times: number[] = [];
  for (let i = 0; i < count; i++) {
    const t0 = performance.now();
    await call();
    times.push(performance.now() - t0);
  }
  return times;
}

async function measure(call: () => unknown): Promise<number> {
  await timings(call, 5); // warm
  return p95(await timings(call, CALLS));
}

const run = (params: unknown) => execute("t", params, undefined, undefined, { sessionManager: session });

describe("recall latency (P1)", () => {
  it.each(Object.entries(CASES))("%s: p95 stays within its budget", async (name, { params, expected, budgetRatio }) => {
    const parse = await measure(() => readFileSync(session.getSessionFile() as string, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)));
    expect((await run(params)).content[0]?.text).toContain(expected);
    const ratio = (await measure(() => run(params))) / parse;
    expect(ratio, name).toBeLessThanOrEqual(budgetRatio);
  });
});

describe("regex stall (X1)", () => {
  it("a catastrophic pattern adds less than 100 ms to a search of the same session", async () => {
    const plain = median(await timings(() => run({ query: "nosuchterm" }), 10)); // no hits either: the same work without the regex
    const text = (await run({ query: "(a+)+$" })).content[0]?.text;
    const stall = median(await timings(() => run({ query: "(a+)+$" }), 10)) - plain;
    expect(text).toContain("searched as literal text");
    expect(stall).toBeLessThan(100);
  });
});
