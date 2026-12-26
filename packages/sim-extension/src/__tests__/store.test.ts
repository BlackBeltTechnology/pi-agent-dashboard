// Core store + problems (test-plan E1–E5, E8–E12). See change: add-self-improvement-memory.
/**
 * @structural-pin no source text is asserted: the `.ts` paths are entry points spawned as processes; the reads are JSON / JSONL files the test itself produced.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createAttempt } from "../core/attempt.js";
import { problemIdOf } from "../core/ids.js";
import { deriveProblems } from "../core/problems.js";
import { attemptsDir, eventsDir, readScope, writeEvent } from "../core/store.js";
import { SCHEMA } from "../core/types.js";
import { baseRecord, ctxFor, git, repo, tmp } from "./helpers/fixtures.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const list = (d: string) => (existsSync(d) ? readdirSync(d) : []);
const problems = (root: string) => deriveProblems(readScope(root), { screen: {} });

/** Write an attempt file directly (fixture for merge / tamper tests). */
function rawAttempt(root: string, id: string, problemName: string, extra: Record<string, unknown> = {}) {
  mkdirSync(attemptsDir(root), { recursive: true });
  const a = {
    schema: SCHEMA, id, problemId: problemIdOf(problemName), problemName, at: `2026-01-01T00:00:0${id.slice(-1)}.000Z`,
    what: "w", files: [".pi/skills/x/SKILL.md"], rationale: "r", predicted: [{ kind: "signature", value: "err:bash:enoent" }],
    provenance: { projectName: "p" }, trust: "agent", backfilled: false, ...extra,
  };
  writeFileSync(path.join(attemptsDir(root), `${id}.json`), JSON.stringify(a));
  return a;
}
function rawEvent(root: string, id: string, body: Record<string, unknown>) {
  mkdirSync(eventsDir(root), { recursive: true });
  writeFileSync(path.join(eventsDir(root), `${id}.json`), JSON.stringify({ schema: SCHEMA, id, at: "2026-01-02T00:00:00.000Z", ...body }));
}

describe("scope roots (E1, E2)", () => {
  it("E1 project attempt lands under <toplevel>/.pi/sim/attempts, global store untouched", () => {
    const r = repo();
    const agent = path.join(tmp(), "agent");
    const res = createAttempt(baseRecord(), ctxFor(r, agent));
    expect(res.scope).toBe("project");
    expect(list(path.join(r, ".pi/sim/attempts"))).toEqual([`${res.attempt.id}.json`]);
    expect(existsSync(path.join(agent, "sim", "attempts"))).toBe(false);
  });

  it("E2 global attempt lands under <agent-dir>/sim/attempts, nothing inside a repo", () => {
    const r = repo();
    const agent = path.join(tmp(), "agent");
    mkdirSync(path.join(agent, "skills/x"), { recursive: true });
    writeFileSync(path.join(agent, "skills/x/SKILL.md"), "s");
    const res = createAttempt(
      baseRecord({ files: [path.join(agent, "skills/x/SKILL.md")] }),
      ctxFor(r, agent),
    );
    expect(res.scope).toBe("global");
    expect(res.attempt.files).toEqual(["skill:x@global"]);
    expect(list(path.join(agent, "sim/attempts"))).toEqual([`${res.attempt.id}.json`]);
    expect(existsSync(path.join(r, ".pi/sim"))).toBe(false);
  });
});

describe("immutable records (E3, E4, E5)", () => {
  it("E3 two processes recording to one problem at once → two files, first never modified", async () => {
    const r = repo();
    const agent = path.join(tmp(), "agent");
    const script = path.join(here, "helpers", "record-child.ts");
    const run = () =>
      new Promise<string>((resolve, reject) => {
        const c = spawn(process.execPath, ["--import", "tsx", script, r, agent], { stdio: ["ignore", "pipe", "pipe"] });
        let out = "";
        let err = "";
        c.stdout.on("data", (d) => (out += d));
        c.stderr.on("data", (d) => (err += d));
        c.on("exit", (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(err))));
      });
    const [a, b] = await Promise.all([run(), run()]);
    expect(a).not.toBe(b);
    const dir = path.join(r, ".pi/sim/attempts");
    expect(list(dir).sort()).toEqual([`${a}.json`, `${b}.json`].sort());
    const first = [a, b].sort()[0];
    const before = statSync(path.join(dir, `${first}.json`)).mtimeMs;
    createAttempt(baseRecord(), ctxFor(r, agent));
    expect(statSync(path.join(dir, `${first}.json`)).mtimeMs).toBe(before);
    const ps = problems(path.join(r, ".pi/sim"));
    expect(ps).toHaveLength(1);
    expect(ps[0].attempts).toHaveLength(3);
  }, 60_000);

  it("E4 attempts added on two branches merge without conflict", () => {
    const r = repo();
    const agent = path.join(tmp(), "agent");
    git(r, "checkout", "-q", "-b", "a");
    createAttempt(baseRecord(), ctxFor(r, agent));
    git(r, "add", "-A");
    git(r, "commit", "-q", "-m", "a");
    git(r, "checkout", "-q", "main");
    git(r, "checkout", "-q", "-b", "b");
    createAttempt(baseRecord({ what: "other fix" }), ctxFor(r, agent));
    git(r, "add", "-A");
    git(r, "commit", "-q", "-m", "b");
    git(r, "checkout", "-q", "a");
    git(r, "merge", "-q", "--no-edit", "b"); // throws on a non-zero exit
    const status = git(r, "status", "--porcelain");
    expect(status).toBe("");
    for (const f of list(path.join(r, ".pi/sim/attempts")))
      expect(readFileSync(path.join(r, ".pi/sim/attempts", f), "utf8")).not.toMatch(/^[<>=]{7}/m);
    const ps = problems(path.join(r, ".pi/sim"));
    expect(ps).toHaveLength(1);
    expect(ps[0].attempts).toHaveLength(2);
  });

  it("E5 a revert event marks the attempt reverted, still readable", () => {
    const r = repo();
    const agent = path.join(tmp(), "agent");
    const { attempt } = createAttempt(baseRecord(), ctxFor(r, agent));
    writeEvent(path.join(r, ".pi/sim"), { type: "revert", attempt: attempt.id });
    const [p] = problems(path.join(r, ".pi/sim"));
    expect(p.attempts[0].attempt.id).toBe(attempt.id);
    expect(p.attempts[0].status).toBe("reverted");
  });
});

describe("same name, one problem (E8–E12)", () => {
  it("E8 problem id normalises case and whitespace, not plurals", () => {
    const ids = ["Premature completion ", "premature  completion", "PREMATURE COMPLETION", "premature completions"].map(problemIdOf);
    expect(ids[0]).toMatch(/^p-[0-9a-f]{12}$/);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).toBe(ids[0]);
    expect(ids[3]).not.toBe(ids[0]);
  });

  const [A, B, C] = ["alpha", "beta", "gamma"].map(problemIdOf);

  it("E9 merge chain A→B→C lists an attempt citing A under C only", () => {
    const root = tmp();
    rawAttempt(root, "a-0000000001", "alpha");
    rawAttempt(root, "a-0000000002", "beta");
    rawAttempt(root, "a-0000000003", "gamma");
    rawEvent(root, "e-0000000001", { type: "merge", from: A, into: B });
    rawEvent(root, "e-0000000002", { type: "merge", from: B, into: C });
    const ps = problems(root);
    expect(ps.map((p) => p.id)).toEqual([C]);
    expect(ps[0].attempts.map((a) => a.attempt.id)).toEqual(["a-0000000001", "a-0000000002", "a-0000000003"]);
    expect(ps[0].name).toBe("gamma");
  });

  it("E10 a merge cycle A↔B resolves to min(A,B) with the union", () => {
    const root = tmp();
    rawAttempt(root, "a-0000000001", "alpha");
    rawAttempt(root, "a-0000000002", "beta");
    rawEvent(root, "e-0000000001", { type: "merge", from: A, into: B });
    rawEvent(root, "e-0000000002", { type: "merge", from: B, into: A });
    const ps = problems(root);
    expect(ps.map((p) => p.id)).toEqual([A < B ? A : B]);
    expect(ps[0].attempts).toHaveLength(2);
  });

  it("E11 two merges of A: the greatest event id wins, on every fresh read", () => {
    const root = tmp();
    rawAttempt(root, "a-0000000001", "alpha");
    rawAttempt(root, "a-0000000002", "beta");
    rawAttempt(root, "a-0000000003", "gamma");
    rawEvent(root, "e-0000000001", { type: "merge", from: A, into: B });
    rawEvent(root, "e-0000000002", { type: "merge", from: A, into: C });
    for (let i = 0; i < 2; i++) {
      const ps = problems(root);
      const c = ps.find((p) => p.id === C);
      expect(c?.attempts.map((a) => a.attempt.id)).toEqual(["a-0000000001", "a-0000000003"]);
    }
  });

  it("E12 a merge that would close a cycle is refused; no file written", () => {
    const root = tmp();
    rawAttempt(root, "a-0000000001", "alpha");
    rawAttempt(root, "a-0000000002", "beta");
    writeEvent(root, { type: "merge", from: A, into: B });
    const before = list(eventsDir(root)).length;
    expect(() => writeEvent(root, { type: "merge", from: B, into: A })).toThrow(/cycle/);
    expect(list(eventsDir(root))).toHaveLength(before);
  });
});

// Folded from openspec/changes/redesign-sim-page-and-agent-checks/test-plan.md: #E8 #E9, plus the D1 review findings.
describe("a web-derived attempt can be kept from agents", () => {
  const web = (over: Record<string, unknown> = {}) => {
    const root = tmp();
    rawAttempt(root, "a-000000001", "P", { trust: "web-derived", ...over });
    return root;
  };
  const only = (root: string) => problems(root)[0].attempts[0];
  const review = (root: string, decision: "approve" | "decline") => writeEvent(root, { type: "review", attempt: "a-000000001", decision });
  const rawReview = (root: string, id: string, decision: string) => {
    mkdirSync(eventsDir(root), { recursive: true });
    writeFileSync(path.join(eventsDir(root), `${id}.json`), JSON.stringify({ schema: SCHEMA, id, at: "2026-01-01T00:00:00.000Z", type: "review", attempt: "a-000000001", decision }));
  };

  it.each([
    [["decline"], false],
    [["approve", "decline"], false],
    [["decline", "approve"], true],
  ] as Array<[Array<"approve" | "decline">, boolean]>)("E8 %j → deliverable %s", (decisions, deliverable) => {
    const root = web();
    expect(only(root)).toMatchObject({ deliverable: false, withheldKind: "unreviewed" });
    for (const d of decisions) review(root, d);
    expect(only(root)).toMatchObject({ deliverable, reviewed: deliverable });
    expect(only(root).withheldKind).toBe(deliverable ? undefined : "declined");
  });

  it("E9 an unknown decision is counted as unreadable and withholds, also after an approval", () => {
    const root = web();
    rawReview(root, "e-000000001", "later");
    expect(readScope(root).malformed).toHaveLength(1);
    expect(only(root).deliverable).toBe(false);
    const approved = web();
    rawReview(approved, "e-000000001", "approve");
    expect(only(approved).deliverable).toBe(true);
    rawReview(approved, "e-000000002", "later");
    expect(only(approved)).toMatchObject({ deliverable: false, withheldKind: "unreviewed" });
  });

  it("a decision beats an earlier one written by a machine whose clock runs ahead", () => {
    const root = web();
    rawReview(root, "e-7zzzzzzzzz0000000000000000", "approve");
    expect(review(root, "decline").id > "e-7zzzzzzzzz0000000000000000").toBe(true);
    expect(only(root).withheldKind).toBe("declined");
  });

  it("a failed content screen wins over every decision; only web-derived attempts can be declined", () => {
    const root = web({ rationale: "token sk-abcdefgh1234 here" });
    review(root, "approve");
    expect(only(root)).toMatchObject({ deliverable: false, withheldKind: "screen" });
    review(root, "decline");
    expect(only(root).withheldKind).toBe("screen");
    const agent = web({ trust: "agent" });
    expect(() => review(agent, "decline")).toThrow(/web-derived/);
    expect(list(eventsDir(agent))).toEqual([]);
  });
});
