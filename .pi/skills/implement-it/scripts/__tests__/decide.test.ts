import { describe, expect, it } from "vitest";
import { classifyCreate, conventionFor, createBody, isChangeName } from "../decide.ts";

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
