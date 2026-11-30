// Observation performance budgets (test-plan P1, P2). Nightly lane only (RUN_BUDGET_TESTS=1).
// See change: add-self-improvement-memory.
import { rmSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createAttempt } from "../core/attempt.js";
import { clearGitCache } from "../core/env.js";
import { runObservation } from "../core/observe/run.js";
import { writeCorpus } from "./helpers/corpus.js";
import { baseRecord, ctxFor, repo, tmp } from "./helpers/fixtures.js";

describe("observation budgets", () => {
  it("P1 6,100-file corpus, empty cache ≤ 15 min; P2 warm cache + 10 new files ≤ 30 s", async () => {
    clearGitCache();
    const r = repo();
    const agent = path.join(tmp(), "agent");
    createAttempt(baseRecord({ predicted: [{ kind: "signature", value: "err:bash:enoent" }, { kind: "oracle", value: "npm test" }] }), ctxFor(r, agent, { now: new Date("2026-03-01T00:00:00Z") }));
    const sessions = path.join(agent, "sessions", "--p--");
    try {
    const bytes = writeCorpus(sessions, r, 6100, 7);
    const t1 = Date.now();
    const full = await runObservation({ agentDir: agent, env: {} });
    const fullMs = Date.now() - t1;
    console.log(`P1 ${full.sessions} sessions, ${(bytes / 1e6).toFixed(0)} MB, ${fullMs} ms`);
    expect(full.filesRead).toBe(6100);
    expect(fullMs).toBeLessThanOrEqual(15 * 60 * 1000);

    writeCorpus(sessions, r, 10, 99, Date.parse("2026-06-01T00:00:00Z"));
    const t2 = Date.now();
    const inc = await runObservation({ agentDir: agent, env: {} });
    const incMs = Date.now() - t2;
    console.log(`P2 ${inc.filesRead} new files, ${incMs} ms`);
    expect(inc.filesRead).toBe(10);
    expect(incMs).toBeLessThanOrEqual(30 * 1000);
    } finally {
      rmSync(path.dirname(agent), { recursive: true, force: true }); // ~6 GB corpus
    }
  }, 40 * 60 * 1000);
});
