import { describe, expect, it } from "vitest";
import { timeoutFor } from "../adapters.ts";

// test-plan #E17 (change: make-worktree-add-async): the REST client budgets per path.
describe("#E17 timeoutFor", () => {
  it.each([
    "/api/git/worktree",
    "/api/git/worktree/from-pr",
    "/api/git/worktree/remove",
    "/api/git/worktree/remove-batch",
    "/api/git/worktree/orphan-cleanup",
    "/api/git/worktree/prune",
    "/api/git/worktree/merge",
  ])("%s gets 290 s (under undici's 300 s headersTimeout)", (path) => {
    expect(timeoutFor(path)).toBe(290_000);
  });

  it("the init hook keeps 20 minutes", () => {
    expect(timeoutFor("/api/git/worktree/init")).toBe(1_200_000);
  });

  it.each(["/api/git/worktrees", "/api/git/worktree/init-status", "/api/sessions", "/api/git/worktree/removed"])(
    "%s keeps 60 s (exact path match, not a prefix)",
    (path) => {
      expect(timeoutFor(path)).toBe(60_000);
    },
  );

  it("ignores a query string when matching", () => {
    expect(timeoutFor("/api/git/worktrees?cwd=/x")).toBe(60_000);
  });
});
