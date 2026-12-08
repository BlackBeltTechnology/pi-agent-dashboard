import { describe, expect, it } from "vitest";
import {
  classifyCreate,
  conventionFor,
  createBody,
  isChangeName,
  liveSessionsIn,
  lockDecision,
  PENDING_GRACE_MS,
  preflightDecision,
  reuseCheck,
  summarizeSessionDiff,
} from "../decide.ts";

describe("isChangeName", () => {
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

describe("createBody", () => {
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

describe("classifyCreate", () => {
  it("success → created with the returned path and branch", () => {
    expect(classifyCreate(200, { success: true, data: { path: "/r/.worktrees/os-c", branch: "os/c" } })).toEqual({
      kind: "created",
      path: "/r/.worktrees/os-c",
      branch: "os/c",
    });
  });
  it("success without a path is never reported as created", () => {
    expect(classifyCreate(200, { success: true, data: {} }).kind).toBe("fatal");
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

describe("reuseCheck", () => {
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
    expect(reuseCheck(porcelain, "/repo/.worktrees/os-x", "os/x").reusable).toBe(false);
  });
  it("not reusable when the registered worktree is on another branch", () => {
    const r = reuseCheck(porcelain, "/repo/.worktrees/os-c", "os/other");
    expect(r).toEqual({ reusable: false, reason: "worktree /repo/.worktrees/os-c is on os/c, expected os/other" });
  });
});

describe("liveSessionsIn", () => {
  it("returns non-ended sessions whose canonical cwd is the worktree", () => {
    const sessions = [
      { id: "a", cwd: "/w", status: "idle" },
      { id: "b", cwd: "/w", status: "ended" },
      { id: "c", cwd: "/other", status: "running" },
      { id: "d", cwd: "/link-to-w", status: "running" },
    ];
    const canon = (p: string) => (p === "/link-to-w" ? "/w" : p);
    expect(liveSessionsIn("/w", sessions, canon)).toEqual(["a", "d"]);
  });
});

describe("lockDecision", () => {
  const now = 1_000_000;
  it("acquires when no lock holder exists", () => {
    expect(lockDecision(null, () => true, now)).toBe("acquire");
  });
  it("busy while the recorded holder is alive (serializes same-worktree dispatches)", () => {
    expect(lockDecision("123", (pid) => pid === 123, now)).toBe("busy");
  });
  it("stale when the holder is dead or the record is unreadable", () => {
    expect(lockDecision("123", () => false, now)).toBe("stale");
    expect(lockDecision("garbage", () => true, now)).toBe("stale");
  });
  it("a pending marker (spawn timed out, child may still register) stays busy for the grace period", () => {
    expect(lockDecision(`pending ${now - 1000}`, () => false, now)).toBe("busy");
    expect(lockDecision(`pending ${now - PENDING_GRACE_MS - 1}`, () => false, now)).toBe("stale");
  });
});

describe("preflightDecision", () => {
  const healthy = { status: 200, json: { ok: true } };
  it("ok for a healthy headless dashboard", () => {
    expect(preflightDecision(healthy, { status: 200, json: { success: true, data: { spawnStrategy: "headless" } } })).toEqual({ ok: true });
  });
  it("rejects a non-headless spawn strategy before any worktree is created", () => {
    expect(preflightDecision(healthy, { status: 200, json: { success: true, data: { spawnStrategy: "tmux" } } })).toEqual({
      ok: false,
      code: "unsupported_spawn_strategy",
      message: 'spawnStrategy must be "headless" (got "tmux"); bus spawn correlation needs it',
    });
  });
  it("rejects an unhealthy dashboard", () => {
    expect(preflightDecision({ status: 503, json: null }, { status: 200, json: {} }).ok).toBe(false);
  });
});

describe("summarizeSessionDiff", () => {
  it("returns each file with its actual diff content", () => {
    const json = {
      success: true,
      data: { isGitRepo: true, files: [{ path: "a.ts", changes: [{}, {}], gitDiff: "--- a\n+++ b\n+x" }, { path: "b.ts", changes: [] }] },
    };
    expect(summarizeSessionDiff(json)).toEqual({
      ok: true,
      truncated: false,
      files: [
        { path: "a.ts", changes: 2, diff: "--- a\n+++ b\n+x" },
        { path: "b.ts", changes: 0, diff: "" },
      ],
    });
  });
  it("renders write/edit actions for a file without a git patch", () => {
    const json = {
      success: true,
      data: {
        files: [
          {
            path: "new.ts",
            changes: [
              { type: "write", timestamp: 1, content: "export const x = 1;" },
              { type: "edit", timestamp: 2, edits: [{ oldText: "1", newText: "2" }] },
            ],
          },
        ],
      },
    };
    expect(summarizeSessionDiff(json)).toEqual({
      ok: true,
      truncated: false,
      files: [{ path: "new.ts", changes: 2, diff: "[write]\nexport const x = 1;\n[edit]\n- 1\n+ 2" }],
    });
  });
  it("bounds each file and the total, flagging truncation", () => {
    const big = "y".repeat(50);
    const json = { success: true, data: { files: [{ path: "a", changes: [], gitDiff: big }, { path: "b", changes: [], gitDiff: big }] } };
    const r = summarizeSessionDiff(json, { perFile: 30, total: 40 });
    expect(r).toEqual({
      ok: true,
      truncated: true,
      files: [
        { path: "a", changes: 0, diff: `${"y".repeat(30)}\n… [truncated]` },
        { path: "b", changes: 0, diff: `${"y".repeat(10)}\n… [truncated]` },
      ],
    });
  });
  it("a failed or malformed reply is not an empty diff", () => {
    expect(summarizeSessionDiff({ success: false, error: "nope" })).toEqual({ ok: false, message: "nope" });
    expect(summarizeSessionDiff(null)).toEqual({ ok: false, message: "session diff unavailable" });
  });
});
