// Part of the pi-blackhole fork; not upstream code.
/**
 * `recall` parity: the same fixture session, the same call, once through upstream
 * `pi-blackhole@0.6.0` and once through the fork's `recall` tool (registered by the kernel in an
 * `active` session): the tool results are byte-identical. Real `AgentSession` (so pi validates the
 * arguments), faux provider. The fixture compacts `#0`–`#3` away, because recall refuses entries that
 * are still in the model's context window.
 * Both sides run on their own copy of one session file in the same root, so entry ids, timestamps and
 * paths are the same on both.
 * See change: context-manager-blackhole-fork (task 5.8), adopt-pi-blackhole-0-6 (#E4, #E7).
 */
import { copyFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fauxAssistantMessage, fauxToolCall, type Harness } from "../../__tests__/helpers/agent-session.js";
import { assistantMessage, createFixtureSession, type Env, forkSide, makeEnv, OM_CONFIG, type Side, startSide, upstreamSide, userMessage } from "./fork-rig.js";

vi.setConfig({ testTimeout: 120_000 });

let env: Env;
const open: Harness[] = [];
beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
  env?.cleanup();
  vi.restoreAllMocks();
});

const LONG = Array.from({ length: 20 }, (_, i) => `line ${i}: the quick brown fox jumps over the lazy dog`).join("\n");

/** One `recall` call on a copy of the fixture session through `side`; returns the tool result. */
async function recallThrough(side: Side, fixture: string, copy: string, params: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const file = path.join(path.dirname(fixture), copy);
  copyFileSync(fixture, file);
  const script = [fauxAssistantMessage([fauxToolCall("recall", params, { id: "r1" })], { stopReason: "toolUse" }), fauxAssistantMessage("done")];
  const h = await startSide(env, side, script, { sessionFile: file });
  open.push(h);
  await h.run("what was said at #3?");
  const [result] = h.toolResults();
  h.dispose();
  expect(result?.tool).toBe("recall");
  return result as { text: string; isError: boolean };
}

/** The same call through both sides, on identical copies of one session. */
async function both(fixture: string, tag: string, params: Record<string, unknown>) {
  const upstream = await recallThrough(upstreamSide(), fixture, `upstream-${tag}.jsonl`, params);
  const fork = await recallThrough(forkSide(), fixture, `fork-${tag}.jsonl`, params);
  return { upstream, fork };
}

/** `#0`–`#3` were summarized away by a compaction; `#4` and `#5` are still in the context window. */
function compactedFixture(): string {
  // memory off: the observer would otherwise take the first scripted turn
  env = makeEnv({ flag: true, config: { ...OM_CONFIG, memory: false } });
  return createFixtureSession(env, (s) => {
    s.appendMessage(userMessage("first question about the parser"));
    s.appendMessage(assistantMessage("first answer"));
    s.appendMessage(userMessage("second question"));
    s.appendMessage(assistantMessage(LONG));
    const kept = s.appendMessage(userMessage("a last remark"));
    s.appendMessage(assistantMessage("closing answer"));
    s.appendCompaction("summary of the first two exchanges", kept, 5_000);
  });
}

describe("recall parity with pi-blackhole@0.6.0", () => {
  it("`refs: \"#3:text\"` on a compacted entry is byte-identical through upstream and through the fork (E4)", async () => {
    const { upstream, fork } = await both(compactedFixture(), "drill", { refs: "#3:text" });
    expect(upstream.isError).toBe(false);
    expect(upstream.text).toContain("line 0: the quick brown fox"); // it really opened entry #3
    expect(upstream.text).toContain("line 19: the quick brown fox");
    expect(fork).toEqual(upstream);
  });

  it("the other call forms agree: search, scoped search, entry, mixed live refs, all-live refs, touched files, invalid refs", async () => {
    const fixture = compactedFixture();
    const calls: [Record<string, unknown>, string][] = [
      [{ query: "fox" }, "#3"],
      [{ query: "#1-3 fox" }, "Scope: #1-3"],
      [{ refs: "#1" }, "first answer"],
      [{ refs: ["#1", "#4"] }, "1 entry already in the current window (omitted)"],
      [{ refs: "#4" }, "This context is already in the current window (#4)"],
      [{ source: "file" }, "file"],
      [{ refs: "#99" }, "No valid references"],
    ];
    for (const [i, [params, expected]] of calls.entries()) {
      const { upstream, fork } = await both(fixture, `form-${i}`, params);
      expect(upstream.text, JSON.stringify(params)).toContain(expected);
      expect(fork, JSON.stringify(params)).toEqual(upstream);
    }
  });

  it("a former parameter (`mode: \"touched\"`) passes pi's argument validation and is ignored on both sides (E7)", async () => {
    const fixture = compactedFixture();
    const { upstream, fork } = await both(fixture, "former", { query: "fox", mode: "touched" });
    expect(upstream.isError).toBe(false);
    expect(fork).toEqual(upstream);
    const plain = await recallThrough(forkSide(), fixture, "plain.jsonl", { query: "fox" });
    expect(fork).toEqual(plain); // the parameter changed nothing
  });
});
