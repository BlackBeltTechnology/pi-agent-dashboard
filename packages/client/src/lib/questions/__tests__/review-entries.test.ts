/**
 * deriveReviewEntries: the "To review" predicate, label, reason, time, order.
 * See change: add-review-rows-to-question-stack (test-plan #E8, #E9).
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it } from "vitest";
import { deriveReviewEntries } from "../review-entries.js";

function s(id: string, over: Partial<DashboardSession> = {}): DashboardSession {
  return { id, cwd: "/repo", source: "tui", status: "idle", unread: true, startedAt: 1, tokensIn: 0, tokensOut: 0, cost: 0, ...over } as DashboardSession;
}
const none = { questionSessionIds: new Set<string>(), retrySessionIds: new Set<string>() };
const ids = (sessions: DashboardSession[], opts = none) => deriveReviewEntries(sessions, opts).map((e) => e.sessionId);

describe("inclusion predicate (E8)", () => {
  it("lists exactly the idle, unread, visible sessions with no competing state", () => {
    const sessions = [
      s("idle"),
      s("hidden", { hidden: true }),
      s("ended", { status: "ended" }),
      s("read", { unread: false }),
      s("unset", { unread: undefined }),
      s("streaming", { status: "streaming" }),
      s("resuming", { resuming: true }),
      s("compacting", { compacting: true }),
      s("retry+error"),
      s("ask", { currentTool: "ask_user" }),
      s("fileaccess", { awaitingFileAccess: true }),
      s("tool", { currentTool: "Read" }),
      s("questioned"),
      s("auto-hidden", { kind: "automation", backgroundRun: { visibility: "hidden" }, automationRun: { name: "n", runId: "r", visibility: "hidden" } }),
      s("active", { status: "active" }),
    ];
    const out = ids(sessions, {
      questionSessionIds: new Set(["questioned"]),
      retrySessionIds: new Set(["retry+error"]),
    });
    expect(out.sort()).toEqual(["active", "idle"]);
  });
});

describe("label, reason, time (E9)", () => {
  it("uses the card's display name, maps reasons, and falls back turn_end", () => {
    const sessions = [
      s("a", { firstMessage: "Fix cart flake", unreadReason: "turn_end" }),
      s("b", { firstMessage: "Bump biome", unreadReason: "crash" }),
      s("c", { name: "Named", unreadReason: "input" }),
      s("d"),
    ];
    const by = new Map(deriveReviewEntries(sessions, none).map((e) => [e.sessionId, e]));
    expect(by.get("a")).toMatchObject({ label: "Fix cart flake", reason: "turn_end" });
    expect(by.get("b")).toMatchObject({ label: "Bump biome", reason: "crash" });
    expect(by.get("c")).toMatchObject({ label: "Named", reason: "input" });
    expect(by.get("d")?.reason).toBe("turn_end");
  });

  it("time falls back unreadAt → lastSettledAt → lastActivityAt → undefined", () => {
    const sessions = [
      s("t1", { unreadAt: 300, lastSettledAt: 200, lastActivityAt: 100 }),
      s("t2", { lastSettledAt: 200, lastActivityAt: 100 }),
      s("t3", { lastActivityAt: 100 }),
      s("t4"),
    ];
    const by = new Map(deriveReviewEntries(sessions, none).map((e) => [e.sessionId, e.at]));
    expect(by.get("t1")).toBe(300);
    expect(by.get("t2")).toBe(200);
    expect(by.get("t3")).toBe(100);
    expect(by.get("t4")).toBeUndefined();
  });

  it("sorts newest first with missing times last", () => {
    const sessions = [s("none"), s("old", { unreadAt: 10 }), s("new", { unreadAt: 99 })];
    expect(ids(sessions)).toEqual(["new", "old", "none"]);
  });

  it("carries the change name from openspecChange, else attachedProposal", () => {
    const by = new Map(
      deriveReviewEntries([s("x", { openspecChange: "add-x" }), s("y", { attachedProposal: "add-y" }), s("z")], none).map((e) => [e.sessionId, e.changeName]),
    );
    expect(by.get("x")).toBe("add-x");
    expect(by.get("y")).toBe("add-y");
    expect(by.get("z")).toBeUndefined();
  });

  it("an unknown reason string falls back to turn_end", () => {
    const out = deriveReviewEntries([s("w", { unreadReason: "bogus" as never })], none);
    expect(out[0].reason).toBe("turn_end");
  });
});

describe("malformed persisted time", () => {
  it("a non-finite unreadAt falls through to the next finite timestamp — never NaN", () => {
    const out = deriveReviewEntries([s("n1", { unreadAt: Number.NaN, lastSettledAt: 200 }), s("n2", { unreadAt: Number.NaN })], none);
    const by = new Map(out.map((e) => [e.sessionId, e.at]));
    expect(by.get("n1")).toBe(200);
    expect(by.get("n2")).toBeUndefined();
  });
});

