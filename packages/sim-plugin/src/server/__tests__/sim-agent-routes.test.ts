// @vitest-environment node
/**
 * Starting an agent from the SIM page: who may, on what content, where, and what a refusal leaves behind.
 * Folded from openspec/changes/redesign-sim-page-and-agent-checks/test-plan.md: #E13 #E14 #E16 #E17 #X1 #X10.
 */
import { mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createAttempt, readJobFile, writeJobFile } from "@blackbelt-technology/pi-dashboard-sim-extension/core";
import { afterEach, describe, expect, it } from "vitest";
import { agentWorld, cleanupAgentWorlds } from "./helpers/agent-harness.js";

afterEach(cleanupAgentWorlds);
const hashOf = async (w: ReturnType<typeof agentWorld>, a: Parameters<typeof w.detail>[0]) => (await w.detail(a)).timeline[0].contentHash;

describe("E13 confirmation", () => {
  it("a note recorded here starts; a pulled, an edited and an older one ask first", async () => {
    const w = agentWorld();
    const local = path.join(w.agentDir, "sim/state");
    const [here, pulled, edited] = [w.record({}, "Here"), w.record({}, "Pulled"), w.record({}, "Edited")];
    // Pulled and older notes look the same: this computer has no hash for them.
    for (const f of readdirSync(local, { recursive: true }) as string[]) if (f.endsWith(`${pulled.id}.json`)) rmSync(path.join(local, f));
    w.edit(edited, { what: "something else" });
    expect((await w.detail(here)).timeline[0].recordedHere).toBe(true);
    expect((await w.start(here)).code).toBe(202);
    for (const a of [pulled, edited]) {
      expect((await w.detail(a)).timeline[0].recordedHere).toBe(false);
      const r = await w.start(a);
      expect(r.code).toBe(428);
      expect(JSON.stringify(r.body)).not.toContain(await hashOf(w, a)); // the page must not confirm with it
    }
    expect(w.spawn).toHaveBeenCalledTimes(1);
  });

  it("formatting and key order don't change the origin", async () => {
    const w = agentWorld();
    const a = w.record();
    const f = path.join(w.root, ".pi/sim/attempts", `${a.id}.json`);
    writeFileSync(f, JSON.stringify(Object.fromEntries(Object.entries(a).reverse())));
    expect((await w.start(a)).code).toBe(202);
  });
});

describe("E14 the content changes between display and confirmation", () => {
  it("the old hash is refused without a spawn; the new one starts", async () => {
    const w = agentWorld();
    const a = w.record();
    w.edit(a, { what: "A" });
    const shown = await hashOf(w, a);
    w.edit(a, { what: "B" });
    expect((await w.start(a, "check", shown)).code).toBe(428);
    expect(w.spawn).not.toHaveBeenCalled();
    expect((await w.start(a, "check", await hashOf(w, a))).code).toBe(202);
  });
});

describe("E16 notes no agent may check", () => {
  it("undecided, declined, screened, undone, global and error predictions are refused without a spawn", async () => {
    const w = agentWorld();
    const undecided = w.record({}, "Undecided");
    const declined = w.record({}, "Declined");
    const screened = w.record({}, "Screened");
    const undone = w.record({}, "Undone");
    const error = w.record({ predicted: [{ kind: "signature", value: "err:bash:enoent" }] }, "Error");
    for (const a of [undecided, declined]) w.edit(a, { trust: "web-derived" });
    w.edit(screened, { rationale: "token sk-abcdefgh1234 here" });
    await w.event({ type: "review", attempt: declined.id, decision: "decline" });
    await w.event({ type: "revert", attempt: undone.id });
    const global = createAttempt(
      { problem: { name: "Global" }, what: "w", files: [path.join(w.agentDir, "skills/g/SKILL.md")], rationale: "r", predicted: [{ kind: "signature", value: "err:bash:enoent" }] },
      { cwd: w.root, agentDir: w.agentDir, trust: "agent", provenance: {} },
    );
    expect(global.scope).toBe("global");
    for (const a of [undecided, declined, screened, undone, global.attempt, error]) expect((await w.start(a)).code, a.problemName).toBe(422);
    expect((await w.start(error, "check", undefined, 3)).code).toBe(422);
    expect(w.spawn).not.toHaveBeenCalled();
    expect(w.jobs()).toEqual([]);
    expect((await w.inject("POST", "/api/sim/agent", { kind: "run", attempt: error.id, prediction: 0 })).code).toBe(400);
  });
});

describe("E17 where the session starts", () => {
  it.each([
    ["packages/kb", "packages/kb"],
    ["../other-repo", ""],
    ["/tmp", ""],
    ["link-out", ""],
    ["missing", ""],
  ])("recorded in %s", async (cwdRel, want) => {
    const w = agentWorld();
    mkdirSync(path.join(w.root, "packages/kb"), { recursive: true });
    mkdirSync(path.join(w.root, "../other-repo"));
    symlinkSync(path.join(w.root, "../other-repo"), path.join(w.root, "link-out"));
    const a = w.record();
    w.edit(a, { provenance: { ...a.provenance, cwdRel } });
    expect((await w.start(a, "check", await hashOf(w, a))).code).toBe(202);
    expect(w.spawn.mock.calls[0][0].cwd).toBe(path.join(w.root, want));
  });
});

describe("what a session gets", () => {
  it("a check: a tool allowlist without edit tools, no MCP, no skills; no note text in name, argv or prompt", async () => {
    const w = agentWorld();
    const a = w.record({ what: "NOTE-TEXT" });
    await w.running(a, "s-1");
    const o = w.spawn.mock.calls[0][0] as { scope: { tools: string[] } };
    expect(o.scope).toMatchObject({ tools: ["read", "bash", "grep", "find", "ls", "sim_job"], noMcp: true, noSkills: true });
    expect(JSON.stringify([o, w.send.mock.calls, w.lines])).not.toMatch(/NOTE-TEXT|npm test/);
    expect(w.send).toHaveBeenCalledExactlyOnceWith("s-1", expect.stringContaining("sim_job"));
  });

  it("a retry: the normal tools", async () => {
    const w = agentWorld();
    const a = w.record();
    await w.mark(a, "missed");
    expect((await w.start(a, "fix")).code).toBe(202);
    expect(Object.keys((w.spawn.mock.calls[0][0] as { scope: object }).scope)).toEqual(["extensionConfig"]);
  });
});

describe("X1 the start fails", () => {
  it.each([
    ["is refused", async () => ({ success: false, message: "no pi found" })],
    ["throws", async () => Promise.reject(new Error("no pi found"))],
  ])("the host %s → 502 with the reason; an immediate second start is accepted", async (_n, fail) => {
    const w = agentWorld();
    const a = w.record();
    w.spawn.mockImplementationOnce(fail as never);
    const r = await w.start(a);
    expect(r).toMatchObject({ code: 502, body: { error: "no pi found" } });
    expect(await w.agentOf(a)).toMatchObject({ phase: "stopped", reason: "start-failed", detail: "no pi found" });
    expect((await w.start(a)).code).toBe(202);
  });
});

describe("X10 a suggestion the server doesn't trust", () => {
  it.each([
    ["a wrong shape", { verdict: "great", reason: 7 }],
    ["a next step without a failure", { verdict: "fixed", reason: "ok", next: "x" }],
    ["a secret", { verdict: "fixed", reason: "token sk-abcdefgh1234 here" }],
  ])("%s is not returned", async (_n, suggestion) => {
    const w = agentWorld();
    const a = w.record();
    const { job } = (await w.start(a)).body;
    writeJobFile(w.dirOf(job), "suggestion", { ...suggestion, at: "" } as never);
    expect(readJobFile(w.dirOf(job), "suggestion")).toBeTruthy();
    const detail = JSON.stringify(await w.detail(a));
    expect(detail).toContain('"phase":"running"');
    expect(detail).not.toMatch(/"suggestion"|sk-abcdefgh1234/);
    writeJobFile(w.dirOf(job), "end", { reason: "settled", at: "" });
    expect(await w.agentOf(a)).toMatchObject({ phase: "stopped" });
  });
});

describe("ignoring", () => {
  it("an unknown or malformed job id is refused", async () => {
    const w = agentWorld();
    expect((await w.inject("POST", `/api/sim/agent/j-${"0".repeat(26)}/ignore`)).code).toBe(404);
    expect((await w.inject("POST", "/api/sim/agent/..%2Fx/ignore")).code).toBe(400);
  });
});
