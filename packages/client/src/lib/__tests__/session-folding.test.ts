/**
 * Which sessions the sidebar shows inside another session's card (`foldedUnder`), the
 * server round trip of that field, and that folding never touches what question routing
 * and the store see. See change: agent-teams-docked-panel (task 6.2).
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it } from "vitest";
// Deliberate cross-package import: the persisted field must survive the SERVER round trip.
import { sessionFromMeta } from "../../../../server/src/session/session-scanner.js";
import { sessionToMeta } from "../../../../server/src/session/session-to-meta.js";
import { filterSessions, foldedSessionIds } from "../session/session-grouping.js";

const mk = (id: string, over: Partial<DashboardSession> = {}) => ({ id, cwd: "/repo", source: "dashboard", status: "idle", startedAt: 0, ...over }) as DashboardSession;
const under = (sessionId: string) => ({ foldedUnder: { sessionId, sectionId: "team" } });
const always = () => true;
const fold = (sessions: DashboardSession[], renders: Parameters<typeof foldedSessionIds>[1] = always) => [...foldedSessionIds(sessions, renders)];

describe("foldedSessionIds", () => {
  it("folds children of a listed parent whose card renders the section", () => {
    const asked: string[] = [];
    const out = fold([mk("lead"), mk("a", under("lead")), mk("b", under("lead")), mk("x")], (p, s) => {
      asked.push(`${p.id}/${s}`);
      return true;
    });
    expect(out).toEqual(["a", "b"]);
    expect(new Set(asked)).toEqual(new Set(["lead/team"]));
  });

  it("keeps the card when the parent is absent, or does not render the section", () => {
    expect(fold([mk("a", under("gone"))])).toEqual([]);
    expect(fold([mk("lead"), mk("a", under("lead"))], () => false)).toEqual([]);
  });

  it("keeps a live child of an ended parent, folds an ended child of either", () => {
    const ended = { status: "ended" as const };
    expect(fold([mk("lead", ended), mk("a", under("lead"))])).toEqual([]);
    expect(fold([mk("lead", ended), mk("a", { ...under("lead"), ...ended })])).toEqual(["a"]);
    expect(fold([mk("lead"), mk("a", { ...under("lead"), ...ended })])).toEqual(["a"]);
  });

  it("no chain, cycle or self-reference can make a session unreachable", () => {
    expect(fold([mk("a", under("a"))])).toEqual([]);
    expect(fold([mk("a", under("b")), mk("b", under("a"))])).toEqual([]);
    expect(fold([mk("lead"), mk("a", under("lead")), mk("b", under("a"))])).toEqual(["a"]);
  });

  it("a cleared marker is no marker", () => {
    expect(fold([mk("lead"), mk("a", { foldedUnder: null })])).toEqual([]);
  });
});

describe("the marker elsewhere", () => {
  it("does not hide the session from the visibility filter that question routing uses", () => {
    expect(filterSessions([mk("a", under("lead"))], false, false)).toHaveLength(1);
  });

  it("survives the server's meta round trip; a cleared one leaves no key", () => {
    const meta = sessionToMeta(mk("a", under("lead")));
    expect(sessionFromMeta("a", "/nonexistent/a.jsonl", "/repo", JSON.parse(JSON.stringify(meta)), 0).foldedUnder).toEqual({ sessionId: "lead", sectionId: "team" });
    expect(JSON.stringify(sessionToMeta(mk("a", { foldedUnder: null })))).not.toContain("foldedUnder");
  });
});
