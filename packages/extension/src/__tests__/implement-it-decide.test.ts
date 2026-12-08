import { describe, expect, it } from "vitest";
import {
  classifyCreate,
  conventionFor,
  createBody,
  isChangeName,
  liveSessionsIn,
  preflightDecision,
  reuseCheck,
  SPAWN_TIMEOUT_CAP_MS,
  spawnTimeoutFor,
  summarizeSessionDiff,
} from "../../.pi/skills/pi-dashboard/scripts/implement-it/decide.js";

const MARK = "\n… [truncated]";

describe("isChangeName (test-plan E1)", () => {
  it("accepts kebab-case OpenSpec change names", () => {
    expect(isChangeName("implement-it")).toBe(true);
    expect(isChangeName("fix-2fa-flow")).toBe(true);
  });
  it("rejects option-like, path-like and empty names", () => {
    for (const bad of ["", "-x", "--force", "a/b", "../x", "A B", "x;rm"]) expect(isChangeName(bad)).toBe(false);
  });
});

describe("conventionFor", () => {
  it("derives .worktrees/os-<change> on os/<change> under the main checkout", () => {
    expect(conventionFor("/repo", "implement-it")).toEqual({
      path: "/repo/.worktrees/os-implement-it",
      branch: "os/implement-it",
    });
  });
});

describe("createBody (test-plan E5)", () => {
  it("forks a new os/<change> branch from the selected base", () => {
    expect(createBody({ mainRoot: "/repo", change: "c", base: "origin/develop" })).toEqual({
      cwd: "/repo",
      base: "origin/develop",
      newBranch: "os/c",
      path: "/repo/.worktrees/os-c",
    });
  });
  it("checks out the existing os/<change> branch when asked (no newBranch)", () => {
    expect(createBody({ mainRoot: "/repo", change: "c", base: "origin/develop", existingBranch: true })).toEqual({
      cwd: "/repo",
      base: "os/c",
      path: "/repo/.worktrees/os-c",
    });
  });
});

describe("classifyCreate (test-plan E3)", () => {
  it("success → created with the returned path and branch", () => {
    expect(classifyCreate(200, { success: true, data: { path: "/r/.worktrees/os-c", branch: "os/c" } })).toEqual({
      kind: "created",
      path: "/r/.worktrees/os-c",
      branch: "os/c",
    });
  });
  it("success without a path is never reported as created", () => {
    expect(classifyCreate(200, { success: true, data: {} })).toMatchObject({ kind: "fatal", code: "no_path" });
  });
  it("409 path_exists on a registered worktree → registered (reuse candidate)", () => {
    expect(classifyCreate(409, { success: false, code: "path_exists", orphanLikely: false }).kind).toBe("registered");
  });
  it("409 path_exists on an orphan dir → orphan (needs cleanup decision)", () => {
    expect(classifyCreate(409, { success: false, code: "path_exists", orphanLikely: true }).kind).toBe("orphan");
  });
  it("409 branch_exists → branch_exists (needs decision)", () => {
    expect(classifyCreate(409, { success: false, code: "branch_exists", error: "exists" }).kind).toBe("branch_exists");
  });
  it.each([
    [400, "base_not_found"],
    [400, "not_a_repo"],
    [409, "branch_in_use"],
    [500, "git_failed"],
  ])("HTTP %s %s → fatal carrying code and message", (status, code) => {
    expect(classifyCreate(status, { success: false, code, error: `msg ${code}` })).toEqual({
      kind: "fatal",
      code,
      message: `msg ${code}`,
    });
  });
  it("a non-JSON / unknown failure → fatal with the HTTP status", () => {
    expect(classifyCreate(502, null)).toEqual({ kind: "fatal", code: "http_502", message: "worktree create failed (HTTP 502)" });
  });
});

describe("reuseCheck (test-plan E4)", () => {
  const porcelain = [
    "worktree /repo",
    "HEAD aaa",
    "branch refs/heads/develop",
    "",
    "worktree /repo/.worktrees/os-c",
    "HEAD bbb",
    "branch refs/heads/os/c",
    "",
  ].join("\n");
  it("reusable when the path is registered on os/<change>", () => {
    expect(reuseCheck(porcelain, "/repo/.worktrees/os-c", "os/c")).toEqual({ reusable: true });
  });
  it("not reusable when the path is not in the worktree list", () => {
    const r = reuseCheck(porcelain, "/repo/.worktrees/os-x", "os/x");
    expect(r.reusable).toBe(false);
    expect(r.reusable === false && r.reason).toContain("not a registered worktree");
  });
  it("not reusable when the registered worktree is on another branch", () => {
    const r = reuseCheck(porcelain, "/repo/.worktrees/os-c", "os/other");
    expect(r).toEqual({ reusable: false, reason: "worktree /repo/.worktrees/os-c is on os/c, expected os/other" });
  });
});

describe("liveSessionsIn (test-plan E9)", () => {
  it("returns non-ended sessions whose canonical cwd is the worktree", () => {
    const sessions = [
      { id: "a", cwd: "/w", status: "idle" },
      { id: "b", cwd: "/w", status: "ended" },
      { id: "c", cwd: "/other", status: "streaming" },
      { id: "d", cwd: "/link-to-w", status: "streaming" },
    ];
    const canon = (p: string) => (p === "/link-to-w" ? "/w" : p);
    expect(liveSessionsIn("/w", sessions, canon)).toEqual(["a", "d"]);
  });
});

describe("spawnTimeoutFor — the wait stays below the server's 60 s initial-prompt TTL (PR #1289 review)", () => {
  it("defaults to the cap and never exceeds it", () => {
    expect(SPAWN_TIMEOUT_CAP_MS).toBeLessThan(60_000);
    expect(spawnTimeoutFor(undefined)).toBe(SPAWN_TIMEOUT_CAP_MS);
    expect(spawnTimeoutFor("120000")).toBe(SPAWN_TIMEOUT_CAP_MS);
    expect(spawnTimeoutFor("800")).toBe(800);
  });
  it("falls back to the cap for a non-positive or non-numeric value", () => {
    for (const bad of ["0", "-5", "abc", ""]) expect(spawnTimeoutFor(bad)).toBe(SPAWN_TIMEOUT_CAP_MS);
  });
});

describe("preflightDecision (test-plan E14)", () => {
  const healthy = { status: 200, json: { ok: true } };
  const cfg = (spawnStrategy?: string) => ({ status: 200, json: { success: true, data: spawnStrategy ? { spawnStrategy } : {} } });
  it("ok for a healthy headless dashboard", () => {
    expect(preflightDecision(healthy, cfg("headless"))).toEqual({ ok: true });
  });
  it("refuses a non-headless spawn strategy, naming it", () => {
    const r = preflightDecision(healthy, cfg("tmux"));
    expect(r).toMatchObject({ ok: false, code: "unsupported_spawn_strategy" });
    expect(r.ok === false && r.message).toContain('"tmux"');
  });
  it("refuses a missing spawn strategy, naming it", () => {
    const r = preflightDecision(healthy, cfg());
    expect(r).toMatchObject({ ok: false, code: "unsupported_spawn_strategy" });
    expect(r.ok === false && r.message).toContain("undefined");
  });
  it("refuses an unhealthy dashboard", () => {
    expect(preflightDecision({ status: 503, json: null }, cfg("headless"))).toMatchObject({ ok: false, code: "unhealthy" });
  });
});

const reply = (files: unknown[]) => ({ success: true, data: { isGitRepo: true, files } });
const diffs = (r: ReturnType<typeof summarizeSessionDiff>) => (r.ok ? r.files.map((f) => f.diff) : []);
const total = (r: ReturnType<typeof summarizeSessionDiff>) => diffs(r).reduce((n, d) => n + d.length, 0);

describe("summarizeSessionDiff — 60000-char total budget, markers included (test-plan E12)", () => {
  const patch = (n: number) => "y".repeat(n);
  it("(a) a patch of exactly the budget is kept whole", () => {
    const p = patch(60_000);
    expect(summarizeSessionDiff(reply([{ path: "a", changes: [], gitDiff: p }]))).toEqual({
      ok: true,
      truncated: false,
      files: [{ path: "a", changes: 0, diff: p }],
    });
  });
  it("(b) one char over the budget is clipped to exactly the budget, marker last", () => {
    const r = summarizeSessionDiff(reply([{ path: "a", changes: [], gitDiff: patch(60_001) }]));
    expect(r).toMatchObject({ ok: true, truncated: true });
    expect(diffs(r)[0]).toHaveLength(60_000);
    expect(diffs(r)[0]?.endsWith(MARK)).toBe(true);
  });
  it("(c) no per-file cap: the first file whole, the second clipped to the remaining budget", () => {
    const r = summarizeSessionDiff(reply([0, 1].map((i) => ({ path: `f${i}`, changes: [], gitDiff: patch(40_000) }))));
    expect(r).toMatchObject({ ok: true, truncated: true });
    expect(diffs(r)[0]).toBe(patch(40_000));
    expect(diffs(r)[1]?.endsWith(MARK)).toBe(true);
    expect(total(r)).toBe(60_000);
  });
  it("(d) a file past the exhausted budget gets an empty diff", () => {
    const r = summarizeSessionDiff(reply([0, 1, 2].map((i) => ({ path: `f${i}`, changes: [], gitDiff: patch(40_000) }))));
    expect(r).toMatchObject({ ok: true, truncated: true });
    expect(total(r)).toBeLessThanOrEqual(60_000);
    expect(diffs(r)[2]).toBe("");
  });
});

describe("summarizeSessionDiff — every changed-file kind (test-plan E13)", () => {
  it("renders a patch, a write event and an edit event, none flagged as server-truncated", () => {
    const r = summarizeSessionDiff(
      reply([
        { path: "p.ts", changes: [{ type: "edit", timestamp: 1 }], gitDiff: "--- a\n+++ b\n+x" },
        { path: "w.ts", changes: [{ type: "write", timestamp: 2, content: "export const x = 1;" }] },
        { path: "e.ts", changes: [{ type: "edit", timestamp: 3, edits: [{ oldText: "1", newText: "2" }] }] },
      ]),
    );
    expect(r).toEqual({
      ok: true,
      truncated: false,
      files: [
        { path: "p.ts", changes: 1, diff: "--- a\n+++ b\n+x" },
        { path: "w.ts", changes: 1, diff: "[write]\nexport const x = 1;" },
        { path: "e.ts", changes: 1, diff: "[edit]\n- 1\n+ 2" },
      ],
    });
  });
});

describe("summarizeSessionDiff — server-truncated payloads are flagged (test-plan E18)", () => {
  it("flags a payloadless edit, a clipped write and a patch-bearing file", () => {
    const r = summarizeSessionDiff(
      reply([
        { path: "e.ts", changes: [{ type: "edit", timestamp: 1, truncated: true }] },
        { path: "w.ts", changes: [{ type: "write", timestamp: 2, content: "abc…[truncated]", truncated: true }] },
        { path: "p.ts", changes: [{ type: "edit", timestamp: 3, truncated: true }], gitDiff: "--- a\n+++ b\n+x" },
      ]),
    );
    expect(r.ok).toBe(true);
    const files = r.ok ? r.files : [];
    expect(files[0]).toEqual({ path: "e.ts", changes: 1, diff: "[edit] (payload truncated by server)", serverTruncated: true });
    expect(files[1]?.diff).toContain("abc…[truncated]");
    expect(files[1]?.serverTruncated).toBe(true);
    expect(files[2]).toEqual({ path: "p.ts", changes: 1, diff: "--- a\n+++ b\n+x", serverTruncated: true });
  });
});

describe("summarizeSessionDiff — a failed or malformed reply is not an empty diff (test-plan X5)", () => {
  it("carries the server error", () => {
    expect(summarizeSessionDiff({ success: false, error: "nope" })).toEqual({ ok: false, message: "nope" });
  });
  it.each([[null], [{ success: true, data: { files: [null] } }], [{ success: true, data: { files: [{}] } }]])(
    "%j → unavailable",
    (json) => {
      expect(summarizeSessionDiff(json)).toEqual({ ok: false, message: "session diff unavailable" });
    },
  );
});
