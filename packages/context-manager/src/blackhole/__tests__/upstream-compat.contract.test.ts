// Part of the pi-blackhole fork; not upstream code.
/**
 * Lossless switching between upstream `pi-blackhole@0.6.0` and the fork (B8, B11), on pi's real
 * `AgentSession` (kernel harness) with the faux provider and the upstream bundle loaded as a path
 * extension in the same temp agent dir (rig: `fork-rig.ts`).
 *   - E27: a session run with upstream (observation entries, pending file, cooldown file) is
 *     resumed with the fork active: the observer continues from the recorded coverage and
 *     `/context memory` lists the upstream observations.
 *   - E28: a session run with the fork (including a boundary compaction) is resumed with upstream:
 *     upstream continues from the coverage, accepts the compaction details and `/blackhole-memory`
 *     lists the fork's observations.
 *   - A fork boundary compaction whose summary carries sticky `mN` aliases: upstream replays it and
 *     its `recall` resolves the alias (change: adopt-pi-blackhole-0-6, #E9).
 *   - E59: a coverage marker anchored at a `custom_message` (upstream < 0.5.19) re-observes its
 *     prefix exactly once.
 * The cooldown file is seeded by hand: upstream writes one only when a worker fails, and a real
 * cooldown on the observer's own model would stop the observer this test needs.
 * See change: context-manager-blackhole-fork (tasks 5.1, 5.2, 5.2a).
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fauxAssistantMessage, fauxToolCall, type Harness } from "../../__tests__/helpers/agent-session.js";
import {
  assistantMessage,
  bigPrompt,
  createFixtureSession,
  customEntries,
  dispatcher,
  type Env,
  forkSide,
  makeEnv,
  OM_CONFIG,
  readEntries,
  startSide,
  stateFiles,
  until,
  upstreamSide,
  userMessage,
} from "./fork-rig.js";

vi.setConfig({ testTimeout: 120_000 });

/** pi keeps little after a compaction, so a few turns leave something to summarize. */
const SMALL_KEEP = { compaction: { enabled: true, reserveTokens: 200, keepRecentTokens: 200 } };

const AUTO = { ...OM_CONFIG, compaction: "auto", compactAfterTokens: 500_000 } as const;

let env: Env;
const open: Harness[] = [];
const keep = (h: Harness): Harness => {
  open.push(h);
  return h;
};
afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
  env?.cleanup();
});

const recorded = (file: string) => customEntries(file, "om.observations.recorded");
const pendingFile = (dir: string): string => stateFiles(dir).find((f) => f.endsWith("-pending.json")) as string;
const read = (dir: string, name: string): string => readFileSync(path.join(dir, "pi-blackhole", name), "utf8");

/** Let the worker that just appended its entry finish its follow-up writes (cursor save, usage log). */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 600));

const COOLDOWN = {
  "other/other-model": { until: new Date(Date.now() + 3_600_000).toISOString(), reason: "429 rate limit", stage: "observer", cause: "transient" },
};

describe("upstream state read by the fork (E27)", () => {
  it("continues from upstream's coverage and lists its observations", async () => {
    env = makeEnv({ flag: true, config: AUTO });
    writeFileSync(path.join(env.agentDir, "pi-blackhole", "pi-blackhole-cooldown.json"), `${JSON.stringify(COOLDOWN, null, 2)}\n`);
    const config = read(env.agentDir, "pi-blackhole-config.json");

    // 1. upstream alone: one turn, one observation (let its worker finish before the session is dropped).
    const up = dispatcher("Upstream observation: the user compares forks");
    const a = keep(await startSide(env, upstreamSide(), up.script()));
    await a.run(bigPrompt("first"));
    const file = a.sessionFile as string;
    await until(() => recorded(file).length === 1, "upstream's observation");
    await settle();
    const upstreamSources = up.workerRequests[0]?.sources ?? [];
    const upstreamEntry = recorded(file)[0] as { data: { coversUpToId: string; observations: unknown[] } };
    expect(upstreamSources.length).toBeGreaterThan(0);
    expect(pendingFile(env.agentDir)).toBeDefined();
    a.dispose();
    const pendingBefore = JSON.parse(read(env.agentDir, pendingFile(env.agentDir)));

    // 2. the fork resumes the same session in the same agent dir.
    const printed: string[] = [];
    const fork = dispatcher("Fork observation: continued after the switch");
    const b = keep(await startSide(env, forkSide(), fork.script(), { sessionFile: file, notify: (m) => printed.push(m) }));
    await b.run("/context memory view");
    expect(printed.join("\n")).toContain("Upstream observation: the user compares forks");

    await b.run(bigPrompt("third"));
    await until(() => recorded(file).length === 2, "the fork's observation");

    // The observer continued from upstream's coverage: it saw only entries after it, never the old ones.
    expect(fork.workerRequests).toHaveLength(1);
    const sources = fork.workerRequests[0]?.sources ?? [];
    expect(sources.length).toBeGreaterThan(0);
    for (const id of upstreamSources) expect(sources).not.toContain(id);
    const forkEntry = recorded(file)[1] as { data: { coversFromId?: string; coversUpToId: string } };
    expect(forkEntry.data.coversUpToId).not.toBe(upstreamEntry.data.coversUpToId);
    // upstream's entry is untouched, its pending file still parses and kept its cursors' shape
    expect(recorded(file)[0]).toEqual(upstreamEntry);
    const pendingAfter = JSON.parse(read(env.agentDir, pendingFile(env.agentDir)));
    expect(Object.keys(pendingAfter).sort()).toEqual(expect.arrayContaining(Object.keys(pendingBefore)));
    // the fork never writes config; the cooldown file it did not need to touch is as seeded
    expect(read(env.agentDir, "pi-blackhole-config.json")).toBe(config);
    expect(JSON.parse(read(env.agentDir, "pi-blackhole-cooldown.json"))).toEqual(COOLDOWN);
  });
});

describe("fork state read by upstream (E28)", () => {
  it("upstream continues from the fork's coverage, accepts its compaction details and lists its observations", async () => {
    // A low compaction threshold: the fork compacts at the end of a run (boundary draft, no `session_compact`).
    env = makeEnv({ flag: true, config: { ...OM_CONFIG, compaction: "auto", compactAfterTokens: 1500, observeAfterTokens: 300 } });
    const fork = dispatcher("Fork observation: written before the compaction");
    const a = keep(await startSide(env, forkSide(), fork.script(), { settings: SMALL_KEEP }));
    await a.run(bigPrompt("first"));
    await until(() => recorded(a.sessionFile as string).length >= 1, "the fork's observation");
    await a.run(bigPrompt("second"));
    const file = a.sessionFile as string;
    await until(() => readEntries(file).some((e) => e.type === "compaction"), "the fork's boundary compaction");
    const compaction = readEntries(file).find((e) => e.type === "compaction") as { details?: Record<string, unknown>; fromHook?: boolean };
    expect(compaction.details?.compactor).toBe("blackhole");
    expect(compaction.details?.["om.folded"]).toBeDefined(); // the marker
    await until(() => recorded(file).length >= 2, "the fork's observation of the second turn"); // not lost in flight
    await settle();
    const coverage = recorded(file).length;
    a.dispose();

    // upstream resumes the session: its validator accepts the entry, its memory command lists the fork's observation.
    const printed: string[] = [];
    const up = dispatcher("Upstream observation: continued after the switch");
    const b = keep(await startSide(env, upstreamSide(), up.script(), { sessionFile: file, notify: (m) => printed.push(m), settings: SMALL_KEEP }));
    await b.run("/blackhole-memory view");
    expect(printed.join("\n")).toContain("Fork observation: written before the compaction");
    await b.run(bigPrompt("third"));
    await until(() => recorded(file).length === coverage + 1, "upstream's observation");
    // continues after the fork's coverage, not before it
    const forkSources = new Set(fork.workerRequests.flatMap((r) => r.sources));
    for (const id of up.workerRequests[0]?.sources ?? []) expect(forkSources.has(id)).toBe(false);
    expect(printed.join("\n")).not.toContain("invalid");
  });
});

describe("a fork boundary compaction with sticky aliases read by upstream", () => {
  it("upstream replays the entry and its `recall` resolves the alias the fork's summary shows", async () => {
    env = makeEnv({ flag: true, config: { ...OM_CONFIG, compaction: "auto", compactAfterTokens: 1500, observeAfterTokens: 300, compactionSummaryMode: "append" } });
    const observation = "Fork observation: the parser hit a timeout";
    const fork = dispatcher(observation);
    const a = keep(await startSide(env, forkSide(), fork.script(), { settings: SMALL_KEEP }));
    await a.run(bigPrompt("first"));
    const file = a.sessionFile as string;
    await until(() => recorded(file).length >= 1, "the fork's observation");
    await a.run(bigPrompt("second"));
    await until(() => readEntries(file).some((e) => e.type === "compaction"), "the fork's boundary compaction");
    await settle();
    a.dispose();
    const compaction = readEntries(file).find((e) => e.type === "compaction") as { summary: string; details: Record<string, unknown> };
    expect(compaction.details["context-manager.boundary"]).toBe(true);
    // `[m1 @ #0] 2026-… [high] Fork observation: …`: the alias, its source anchor and the observation
    const alias = /\[(m\d+) @ #\d+[^\]]*\] [^\n]*Fork observation: the parser hit a timeout/.exec(compaction.summary)?.[1];
    expect(alias, compaction.summary).toBeDefined();

    const errors: { event: string; error: string }[] = [];
    const up = dispatcher("Upstream observation");
    let asked = false;
    const script = up.script().map((entry) => (ctx: { messages: Record<string, unknown>[] }) => {
      const observers = up.workerRequests.length;
      const reply = (entry as (c: unknown) => unknown)(ctx);
      if (up.workerRequests.length > observers || asked) return reply;
      asked = true;
      return fauxAssistantMessage([fauxToolCall("recall", { refs: alias }, { id: "r1" })], { stopReason: "toolUse" });
    });
    const b = keep(await startSide(env, upstreamSide(), script, { sessionFile: file, settings: SMALL_KEEP, onError: (e) => errors.push(e) }));
    await b.run("open the alias");
    const result = b.toolResults().find((r) => r.tool === "recall");
    expect(result?.isError).toBe(false);
    expect(result?.text).toContain(`[${alias}]`);
    expect(result?.text).toContain(observation);
    expect(JSON.stringify(b.requests[0]?.messages)).toContain(observation); // the replayed summary reached the model
    expect(errors).toEqual([]);
  });
});

describe("a coverage marker anchored at a custom_message (E59)", () => {
  it("re-observes the prefix exactly once", async () => {
    // `tailBehavior: "unobserved"` is where the observer's start is the validated observed prefix (observedPrefixIndex).
    env = makeEnv({ flag: true, config: { ...AUTO, tailBehavior: "unobserved" } });
    let prefix: string[] = [];
    const file = createFixtureSession(env, (s) => {
      const u1 = s.appendMessage(userMessage(bigPrompt("old turn")));
      const a1 = s.appendMessage(assistantMessage("old answer"));
      const injected = s.appendCustomMessageEntry("hindsight-memory", "injected memory", false);
      // as upstream < 0.5.19 wrote it: the coverage marker's anchor is the custom_message
      s.appendCustomEntry("om.observations.recorded", {
        observations: [{ id: "aaaaaaaaaaaa", content: "Legacy observation", relevance: "high", timestamp: "2026-01-01 00:00", sourceEntryIds: [u1], tokenCount: 5 }],
        coversFromId: u1,
        coversUpToId: injected,
      });
      prefix = [u1, a1, injected];
    });
    const legacyEntries = recorded(file).length;
    const fork = dispatcher("Re-observed prefix");
    const b = keep(await startSide(env, forkSide(), fork.script(), { sessionFile: file }));

    await b.run(bigPrompt("turn one"));
    await until(() => recorded(file).length > legacyEntries, "the re-observation");
    await settle();
    const afterTurnOne = fork.workerRequests.length;
    await b.run(bigPrompt("turn two"));
    await until(() => fork.workerRequests.length > afterTurnOne, "an observer request for turn two");
    await settle();

    const covering = (e: { data: { coversFromId?: string } }): boolean => e.data.coversFromId === prefix[0];
    expect(recorded(file).filter((e) => covering(e as never))).toHaveLength(2); // the legacy entry + exactly one re-observation
    expect(fork.workerRequests[0]?.sources).toContain(prefix[0]);
    for (const request of fork.workerRequests.slice(afterTurnOne)) for (const id of prefix) expect(request.sources).not.toContain(id);
  });
});
