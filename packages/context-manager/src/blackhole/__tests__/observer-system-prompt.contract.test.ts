// Part of the pi-blackhole fork; not upstream code.
/**
 * The observer ignores pi's persisted `role: "system"` entries (upstream #222; test-plan #E8), on pi's
 * real `AgentSession` with the fork active: a large system prompt does not trigger the observer, a
 * coverage marker that starts at the leading system entry stays valid, and a mid-session `sections`
 * patch is neither delivered nor counted. Unit cases: `observer-system-entry-exclusion.test.ts`.
 * See change: adopt-pi-blackhole-0-6.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Harness } from "../../__tests__/helpers/agent-session.js";
import { assistantMessage, bigPrompt, createFixtureSession, customEntries, dispatcher, type Env, forkSide, makeEnv, OM_CONFIG, readEntries, startSide, until, userMessage } from "./fork-rig.js";

vi.setConfig({ testTimeout: 120_000 });

let env: Env;
const open: Harness[] = [];
afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
  env?.cleanup();
});

/** `auto`: the manual mode of `OM_CONFIG` keeps observations in the pending file instead of the session. */
const AUTO = { ...OM_CONFIG, compaction: "auto", compactAfterTokens: 500_000 } as const;
const recorded = (file: string) => customEntries(file, "om.observations.recorded");
/** Time for a worker that should not start to show up anyway. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 600));
const TOKENS_18K = "instruction ".repeat(6_000); // 72,000 characters
const PATCH = "PATCHED-SECTION ";

/** The faux dispatcher, plus the full text of every observer request. */
function recordingDispatcher(observation?: string) {
  const inner = dispatcher(observation);
  const observerPrompts: string[] = [];
  const script = inner.script().map((entry) => (ctx: { messages: unknown[] }) => {
    const before = inner.workerRequests.length;
    const reply = (entry as (c: unknown) => unknown)(ctx);
    if (inner.workerRequests.length > before) observerPrompts.push(JSON.stringify(ctx.messages));
    return reply;
  });
  return { ...inner, workerRequests: inner.workerRequests, observerPrompts, script };
}

/** Observed exchange (marker from the leading system entry), then a sections patch and a second exchange. */
function patchedSession(patch: string) {
  const ids: Record<string, string> = {};
  const file = createFixtureSession(env, (s) => {
    ids.system = s.appendMessage({ role: "system", content: "You are a coding agent.", timestamp: Date.now() });
    ids.user1 = s.appendMessage(userMessage(bigPrompt("observed turn")));
    ids.answer1 = s.appendMessage(assistantMessage("observed answer"));
    s.appendCustomEntry("om.observations.recorded", {
      observations: [{ id: "aaaaaaaaaaaa", content: "Earlier observation", relevance: "high", timestamp: "2026-01-01 00:00", sourceEntryIds: [ids.user1], tokenCount: 5 }],
      coversFromId: ids.system, // what 0.5.x recorded: it delivered the system entry
      coversUpToId: ids.answer1,
    });
    ids.patch = s.appendMessage({ role: "system", content: "", sections: { extra: patch }, timestamp: Date.now() });
    ids.user2 = s.appendMessage(userMessage("small question"));
    s.appendMessage(assistantMessage("small answer"));
  });
  return { file, ids };
}

describe("the observer and pi's system-prompt entries (E8)", () => {
  it("an 18k-token system prompt plus one small exchange does not run the observer", async () => {
    env = makeEnv({ flag: true, config: { ...AUTO, observeAfterTokens: 5_000 } });
    const fork = recordingDispatcher();
    const h = await startSide(env, forkSide(), fork.script, { projectFiles: { "AGENTS.md": TOKENS_18K } });
    open.push(h);
    await h.run("hello");
    await settle();
    const file = h.sessionFile as string;
    const system = readEntries(file).filter((e) => e.type === "message" && e.message.role === "system");
    expect(JSON.stringify(system).length).toBeGreaterThan(TOKENS_18K.length); // pi really persisted the large prompt
    expect(fork.workerRequests).toHaveLength(0);
    expect(recorded(file)).toHaveLength(0);

    // positive control: the same session observes once the conversation itself crosses the threshold
    await h.run(`${"lorem ipsum dolor sit amet ".repeat(1_000)}`);
    await until(() => recorded(file).length >= 1, "the observation of the large exchange");
    for (const entry of system) expect(fork.workerRequests.flatMap((r) => r.sources)).not.toContain(entry.id);
    expect(fork.observerPrompts.join("\n")).not.toContain("instruction instruction");
  });

  it("a marker starting at the leading system entry is kept, and a later sections patch is not delivered", async () => {
    // `tailBehavior: "unobserved"`: the observer starts at the validated observed prefix
    env = makeEnv({ flag: true, config: { ...AUTO, tailBehavior: "unobserved" } });
    const { file, ids } = patchedSession(PATCH.repeat(20));
    const fork = recordingDispatcher();
    const h = await startSide(env, forkSide(), fork.script, { sessionFile: file });
    open.push(h);
    await h.run(bigPrompt("new turn"));
    await until(() => recorded(file).length >= 2, "the observation of the new turn");
    await settle();

    const sources = fork.workerRequests.flatMap((r) => r.sources);
    expect(sources).toContain(ids.user2); // it continued right after the marker
    for (const id of [ids.system, ids.user1, ids.answer1, ids.patch]) expect(sources).not.toContain(id);
    expect(fork.observerPrompts.join("\n")).not.toContain(PATCH.trim());
  });

  it("the patch's tokens do not count toward the observer threshold", async () => {
    env = makeEnv({ flag: true, config: { ...AUTO, observeAfterTokens: 5_000 } });
    const { file } = patchedSession(TOKENS_18K);
    const fork = recordingDispatcher();
    const h = await startSide(env, forkSide(), fork.script, { sessionFile: file });
    open.push(h);
    await h.run("another small question");
    await settle();
    expect(fork.workerRequests).toHaveLength(0);
    expect(recorded(file)).toHaveLength(1); // only the fixture's marker
  });
});
