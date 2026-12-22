// Fixtures: the 7 real records of this repo (.pi/sim/attempts, 2026-12-21) in `/api/sim/problems` wire shapes.
// The 4 drafts use the real wire shape with representative paths (drafts are machine-local, not in the repo).
import type { SimDraft, SimProblemDetail, SimProblemsResponse } from "@sim/shared/types.ts";
import records from "./records.json";

export const CWD = "/work/pi-agent-dashboard";
export const PROBLEMS = records as unknown as SimProblemDetail[];
export const WEB_ID = "p-379772753804";
export const MVN_ID = "p-1dee127b806b";
export const PARTIAL_ID = "p-28b8c08d15ae";

export const DATA: SimProblemsResponse = {
  scope: "project",
  problems: PROBLEMS.map(({ timeline: _t, ...p }) => p),
  pendingQueue: PROBLEMS.map((p) => ({ attempt: p.timeline[0].id, problemId: p.id, at: p.latestAt, what: p.timeline[0].what })),
  withheldQueue: PROBLEMS.filter((p) => p.withheld).map((p) => ({
    attempt: p.timeline[0].id, problemId: p.id, at: p.latestAt, reason: "unreviewed web-derived content", trust: "web-derived",
  })),
  summary: { problems: PROBLEMS.length, pending: PROBLEMS.length, unlinked: 4 },
  observer: { running: false, lastRun: { at: "2026-12-21T19:50:00Z", changed: 0, sessions: 4571, filesRead: 12, durationMs: 3900 } },
};

export const DRAFTS: SimDraft[] = [
  { id: "d-01mad7k1", path: ".pi/skills/implement/SKILL.md", scope: "project", tool: "edit", at: "2026-12-21T18:12:00Z", model: "claude-opus-5-5" },
  { id: "d-01mad2c8", path: "AGENTS.md", scope: "project", tool: "edit", at: "2026-12-21T15:40:00Z", model: "claude-sonnet-5-5" },
  { id: "d-01mab9x4", path: ".pi/settings.json", scope: "project", tool: "edit", at: "2026-12-20T09:05:00Z", model: "claude-opus-5-5" },
  { id: "d-01ma8f0z", path: "packages/openspec-pipeline/.pi/skills/ship-it/SKILL.md", scope: "project", tool: "write", at: "2026-12-19T21:31:00Z", model: "claude-opus-5-5" },
];
