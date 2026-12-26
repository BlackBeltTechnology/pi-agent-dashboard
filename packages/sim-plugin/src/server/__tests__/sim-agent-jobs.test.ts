// @vitest-environment node
/**
 * The life cycle of an agent job: lock, start, end, user decisions, restart.
 * Folded from openspec/changes/redesign-sim-page-and-agent-checks/test-plan.md: #E18 #X2 #X3 #X4 #X5 #X6 #X8 #X9.
 */
import { chmodSync, existsSync } from "node:fs";
import path from "node:path";
import { readJobFile, writeEvent, writeJobFile } from "@blackbelt-technology/pi-dashboard-sim-extension/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentWorld, cleanupAgentWorlds } from "./helpers/agent-harness.js";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }));
afterEach(async () => {
  await cleanupAgentWorlds();
  vi.useRealTimers();
});
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const suggest = (w: ReturnType<typeof agentWorld>, job: string, s: Record<string, unknown>) => writeJobFile(w.dirOf(job), "suggestion", { at: "", ...s } as never);

describe("E18 a retry needs a failed result", () => {
  it.each([
    ["fixed", 422],
    ["reduced", 422],
    ["inconclusive", 422],
    ["missed", 202],
  ])("%s → %i", async (result, code) => {
    const w = agentWorld();
    const a = w.record();
    await w.mark(a, result);
    expect((await w.start(a, "fix")).code).toBe(code);
  });
});

describe("X2 the session never gets its task", () => {
  it("no session for 60 s: the run is stopped by its token, and shut down if it appears later", async () => {
    const w = agentWorld();
    const a = w.record();
    const { job } = (await w.start(a)).body;
    await pass(59_000);
    expect(await w.agentOf(a)).toMatchObject({ phase: "running" });
    await pass(1_500);
    expect(await w.agentOf(a)).toMatchObject({ phase: "stopped", reason: "no-session" });
    expect(w.abort).toHaveBeenCalledWith({ spawnToken: (w.spawn.mock.calls[0][0] as { spawnToken: string }).spawnToken });
    w.resolve("s-late", job);
    expect(w.shutdown).toHaveBeenCalledWith("s-late");
    expect(w.send).not.toHaveBeenCalled();
    expect((await w.start(a)).code).toBe(202);
  });

  it("a session without a claim for 10 s, and one whose tool a folder policy removed", async () => {
    const w = agentWorld();
    const a = w.record();
    const { job } = (await w.start(a)).body;
    w.resolve("s-1", job);
    await pass(10_500);
    expect(await w.agentOf(a)).toMatchObject({ phase: "stopped", reason: "no-extension" });
    expect(w.shutdown).toHaveBeenCalledWith("s-1");

    const second = (await w.start(a)).body.job;
    w.session(second, "s-2", false);
    expect(await w.agentOf(a)).toMatchObject({ phase: "stopped", reason: "tool-removed", sessionId: "s-2" });
    expect(w.shutdown).toHaveBeenCalledWith("s-2");
    expect(w.send).not.toHaveBeenCalled();
    expect((await w.start(a)).code).toBe(202);
  });

  it("a prompt that can't be delivered ends the job", async () => {
    const w = agentWorld();
    const a = w.record();
    w.send.mockReturnValueOnce(false);
    await w.running(a, "s-1");
    expect(await w.agentOf(a)).toMatchObject({ phase: "stopped", reason: "not-connected" });
  });
});

it("a job that can't be ended is logged, and its run is stopped all the same", async () => {
  const w = agentWorld();
  const a = w.record();
  const { job } = (await w.start(a)).body;
  chmodSync(w.dirOf(job), 0o500);
  try {
    await pass(61_000);
    expect(w.lines.join()).toMatch(/could not be ended \(no-session\)/);
    expect(w.abort).toHaveBeenCalledTimes(1);
  } finally {
    chmodSync(w.dirOf(job), 0o700);
  }
});

describe("X3 one agent per problem", () => {
  it("a second start names the running session, also after the problem was merged into another", async () => {
    const w = agentWorld();
    const a = w.record({}, "A");
    const b = w.record({}, "B");
    const started = await w.start(a);
    expect(await w.start(a)).toMatchObject({ code: 409, body: { running: "starting" } });
    w.session(started.body.job, "s-1");
    expect(await w.start(a)).toMatchObject({ code: 409, body: { running: "s-1" } });
    await w.event({ type: "merge", from: a.problemId, into: b.problemId });
    expect(await w.start(b)).toMatchObject({ code: 409, body: { running: "s-1" } });
    w.emit("s-1", "agent_end");
    expect((await w.start(b)).code).toBe(409);
    w.emit("s-1", "agent_settled");
    expect((await w.start(b)).code).toBe(202);
    expect(w.spawn).toHaveBeenCalledTimes(2);
  });
});

describe("X4 the dashboard restarts", () => {
  it("both jobs stay locked while sessions reconnect; then only the working one does", async () => {
    const w = agentWorld();
    const [busy, done] = [w.record({}, "Busy"), w.record({}, "Done")];
    await w.running(busy, "s-busy");
    const doneJob = await w.running(done, "s-done");
    w.sessions.set("s-done", { status: "idle", connected: true });
    w.restart();
    await pass(30_000);
    expect((await w.start(busy)).code).toBe(409);
    expect((await w.start(done)).code).toBe(409);
    await pass(31_000);
    expect(await w.start(busy)).toMatchObject({ code: 409, body: { running: "s-busy" } });
    expect(await w.agentOf(done)).toMatchObject({ phase: "stopped", reason: "restart" });
    expect((await w.start(done)).code).toBe(202);
    // The user chats in the finished session: its job stays over.
    w.sessions.set("s-done", { status: "streaming", connected: true });
    w.resolve("s-done", doneJob);
    expect(readJobFile(w.dirOf(doneJob), "end")).toMatchObject({ reason: "restart" });
    expect(w.send).toHaveBeenCalledTimes(2);
    // The surviving one still ends on its own.
    w.emit("s-busy", "agent_settled");
    expect((await w.start(busy)).code).toBe(202);
  });

  it("a run that never claimed its job is stopped; ended jobs are deleted after 90 days", async () => {
    const w = agentWorld();
    const [a, old] = [w.record({}, "A"), w.record({}, "Old")];
    const oldJob = await w.running(old, "s-old");
    w.emit("s-old", "agent_settled");
    await pass(91 * 24 * 60 * 60 * 1000);
    await w.start(a);
    w.restart();
    await pass(61_000);
    expect(await w.agentOf(a)).toMatchObject({ reason: "restart" });
    expect(w.abort).toHaveBeenCalled();
    expect(existsSync(w.dirOf(oldJob))).toBe(false);
    expect(w.jobs()).toHaveLength(1);
  });
});

describe("X5 the user decides while a check runs", () => {
  it.each(["answer", "decline", "undo", "ignore"])("%s: stored, the session is shut down, nothing is suggested afterwards", async (how) => {
    const w = agentWorld();
    const a = w.record();
    if (how === "decline") {
      w.edit(a, { trust: "web-derived" });
      await w.event({ type: "review", attempt: a.id, decision: "approve" });
    }
    const hash = (await w.detail(a)).timeline[0].contentHash;
    const { job } = (await w.start(a, "check", hash)).body;
    w.session(job, "s-1");
    const act = {
      answer: () => w.mark(a, "fixed"),
      decline: () => w.event({ type: "review", attempt: a.id, decision: "decline" }),
      undo: () => w.event({ type: "revert", attempt: a.id }),
      ignore: () => w.inject("POST", `/api/sim/agent/${job}/ignore`),
    }[how as "answer"];
    expect((await act()).code).toBe(how === "ignore" ? 204 : 201);
    expect(w.shutdown).toHaveBeenCalledWith("s-1");
    expect(existsSync(path.join(w.dirOf(job), "decision.json"))).toBe(true); // `sim_job suggest` refuses on this file
    suggest(w, job, { verdict: "missed", reason: "late" });
    expect(await w.agentOf(a)).toBeUndefined();
    const p = (await w.detail(a)).timeline[0].predictions[0];
    expect(p.result).toBe(how === "answer" ? "fixed" : "pending");
  });

  it("an answer before the session appeared stops the run by its token", async () => {
    const w = agentWorld();
    const a = w.record();
    const { job } = (await w.start(a)).body;
    await w.mark(a, "fixed");
    expect(w.abort).toHaveBeenCalledTimes(1);
    w.session(job, "s-late");
    expect(w.shutdown).toHaveBeenCalledWith("s-late");
    expect(w.send).not.toHaveBeenCalled();
  });

  it("an answer to another prediction leaves the check alone", async () => {
    const w = agentWorld();
    const a = w.record({ predicted: [{ kind: "oracle", value: "npm test" }, { kind: "oracle", value: "npm run lint" }] });
    await w.running(a, "s-1");
    await w.mark(a, "fixed", 1);
    expect(w.shutdown).not.toHaveBeenCalled();
    expect(await w.agentOf(a)).toMatchObject({ phase: "running" });
  });
});

describe("a suggestion", () => {
  it("is shown with its reason, survives the end of the session and a restart, and goes away with an answer", async () => {
    const w = agentWorld();
    const a = w.record();
    const job = await w.running(a, "s-1");
    suggest(w, job, { verdict: "missed", reason: "Still fails.", next: "Name the command." });
    w.emit("s-1", "agent_settled");
    w.restart();
    await pass(61_000);
    expect(await w.agentOf(a)).toEqual({ job, kind: "check", sessionId: "s-1", phase: "suggested", suggestion: { verdict: "missed", reason: "Still fails.", next: "Name the command." } });
    expect((await w.detail(a)).timeline[0].predictions[0].result).toBe("pending");
    await w.mark(a, "fixed");
    expect(await w.agentOf(a)).toBeUndefined();
  });

  it("is hidden by an answer that arrived as a file, for example through git", async () => {
    const w = agentWorld();
    const a = w.record();
    const job = await w.running(a, "s-1");
    suggest(w, job, { verdict: "fixed", reason: "ok" });
    w.emit("s-1", "agent_settled");
    writeEvent(path.join(w.root, ".pi/sim"), { type: "manual-outcome", attempt: a.id, prediction: 0, result: "missed" });
    expect(await w.agentOf(a)).toBeUndefined();
  });
});

describe("the end of a session", () => {
  it("a reload keeps the job; a closed session ends it", async () => {
    const w = agentWorld();
    const a = w.record();
    await w.running(a, "s-1");
    w.ended("s-1"); // the bridge unregisters on a reload too
    await pass(16_000);
    expect(await w.agentOf(a)).toMatchObject({ phase: "running" });
    w.sessions.delete("s-1");
    w.ended("s-1");
    await pass(16_000);
    expect(await w.agentOf(a)).toMatchObject({ phase: "stopped", reason: "session-ended" });
  });
});

describe("the waits of a starting session don't cut into each other", () => {
  it("a session that was ready at once may work longer than the 60 s limit for appearing", async () => {
    const w = agentWorld();
    const a = w.record();
    await w.running(a, "s-1");
    await pass(10 * 60_000);
    expect(await w.agentOf(a)).toMatchObject({ phase: "running", sessionId: "s-1" });
    expect(w.shutdown).not.toHaveBeenCalled();
  });

  it("a reload before the extension is ready still ends in a prompt", async () => {
    const w = agentWorld();
    const a = w.record();
    const { job } = (await w.start(a)).body;
    w.sessions.set("s-1", { status: "streaming", connected: true });
    w.resolve("s-1", job);
    await pass(1_000);
    w.ended("s-1");
    writeJobFile(w.dirOf(job), "ready", { active: true, at: "" });
    await pass(20_000);
    expect(w.send).toHaveBeenCalledExactlyOnceWith("s-1", expect.any(String));
    expect(await w.agentOf(a)).toMatchObject({ phase: "running" });
  });

  it("a reload before the extension is ready, which never comes, ends with that reason", async () => {
    const w = agentWorld();
    const a = w.record();
    const { job } = (await w.start(a)).body;
    w.sessions.set("s-1", { status: "streaming", connected: true });
    w.resolve("s-1", job);
    await pass(1_000);
    w.ended("s-1");
    await pass(20_000);
    expect(await w.agentOf(a)).toMatchObject({ phase: "stopped", reason: "no-extension" });
  });
});

describe("X6 a retry goes on when the first attempt is undone", () => {
  it("keeps its session and its lock until it ends", async () => {
    const w = agentWorld();
    const a = w.record();
    const other = w.record(); // the same problem
    await w.mark(a, "missed");
    await w.running(a, "s-fix", "fix");
    await w.event({ type: "revert", attempt: a.id });
    expect(w.shutdown).not.toHaveBeenCalled();
    expect((await w.start(other)).code).toBe(409);
    w.emit("s-fix", "agent_settled");
    expect((await w.start(other)).code).toBe(202);
  });
});

describe("X8 a retry that records nothing", () => {
  it("is shown as stopped, with its session; the first result is unchanged; one that recorded is not", async () => {
    const w = agentWorld();
    const a = w.record();
    await w.mark(a, "missed");
    await w.running(a, "s-1", "fix");
    w.emit("s-1", "agent_settled");
    expect(await w.agentOf(a)).toEqual({ job: expect.any(String), kind: "fix", sessionId: "s-1", phase: "stopped", reason: "settled" });
    expect((await w.detail(a)).timeline[0].predictions[0].result).toBe("missed");
    const second = await w.running(a, "s-2", "fix");
    writeJobFile(w.dirOf(second), "recorded", { attempt: "a-00000000", at: "" });
    w.emit("s-2", "agent_settled");
    expect(await w.agentOf(a)).toBeUndefined();
  });
});

describe("X9 the reason reaches the retry", () => {
  it("the job file holds what the accepted check suggested", async () => {
    const w = agentWorld();
    const a = w.record();
    const job = await w.running(a, "s-1");
    suggest(w, job, { verdict: "missed", reason: "The rule is never read.", next: "Move it up." });
    await w.mark(a, "missed"); // accepting ends the check, so the retry can start at once
    const retry = await w.start(a, "fix");
    expect(retry.code).toBe(202);
    expect(readJobFile(w.dirOf(retry.body.job), "job")?.lastSuggestion).toEqual({ verdict: "missed", reason: "The rule is never read.", next: "Move it up." });
  });
});
