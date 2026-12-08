// Part of the pi-blackhole fork; not upstream code.
/**
 * `recall` parity (test-plan E35): the same fixture session, the same call (`#3:text`), once through
 * upstream `pi-blackhole@0.5.20` and once through the fork's `recall` tool (registered by the kernel
 * in an `active` session): the tool results are byte-identical. Real `AgentSession`, faux provider.
 * Both sides run on their own copy of one session file in the same root, so entry ids, timestamps and
 * paths are the same on both.
 * See change: context-manager-blackhole-fork (task 5.8).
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

const LONG = Array.from({ length: 80 }, (_, i) => `line ${i}: the quick brown fox jumps over the lazy dog`).join("\n");

/** One `recall` call on a copy of the fixture session through `side`; returns the tool result. */
async function recallThrough(side: Side, fixture: string, copy: string, query: string): Promise<{ text: string; isError: boolean }> {
  const file = path.join(path.dirname(fixture), copy);
  copyFileSync(fixture, file);
  const script = [fauxAssistantMessage([fauxToolCall("recall", { query }, { id: "r1" })], { stopReason: "toolUse" }), fauxAssistantMessage("done")];
  const h = await startSide(env, side, script, { sessionFile: file });
  open.push(h);
  await h.run("what was said at #3?");
  const [result] = h.toolResults();
  h.dispose();
  expect(result?.tool).toBe("recall");
  return result as { text: string; isError: boolean };
}

describe("recall parity (E35)", () => {
  it("`#3:text` is byte-identical through upstream and through the fork", async () => {
    // memory off: the observer would otherwise take the first scripted turn
    env = makeEnv({ flag: true, config: { ...OM_CONFIG, memory: false } });
    const fixture = createFixtureSession(env, (s) => {
      s.appendMessage(userMessage("first question about the parser"));
      s.appendMessage(assistantMessage("first answer"));
      s.appendMessage(userMessage("second question"));
      s.appendMessage(assistantMessage(LONG));
      s.appendMessage(userMessage("a last remark"));
      s.appendMessage(assistantMessage("closing answer"));
    });

    const upstream = await recallThrough(upstreamSide(), fixture, "upstream.jsonl", "#3:text");
    const fork = await recallThrough(forkSide(), fixture, "fork.jsonl", "#3:text");

    expect(upstream.isError).toBe(false);
    expect(upstream.text).toContain("line 0: the quick brown fox"); // it really expanded entry #3
    expect(fork.text).toBe(upstream.text);
    expect(fork.isError).toBe(upstream.isError);

    // the other query forms agree too: a text search and an entry expansion
    for (const [i, query] of ["fox", "#1"].entries()) {
      const u = await recallThrough(upstreamSide(), fixture, `upstream-${i}.jsonl`, query);
      const f = await recallThrough(forkSide(), fixture, `fork-${i}.jsonl`, query);
      expect(u.text.length).toBeGreaterThan(0);
      expect(f.text).toBe(u.text);
    }
  });
});
