import type { SimAttempt, SimPrediction, SimProblemDetail, SimProblemSummary, SimProblemsResponse } from "../../shared/types.js";

export const P1 = "p-0123456789ab";
export const P2 = "p-ba9876543210";

export const prediction = (over: Partial<SimPrediction> = {}): SimPrediction => ({ kind: "oracle", value: "npm test", result: "pending", source: "none", localEvidence: false, ...over });

export const attempt = (over: Partial<SimAttempt> = {}): SimAttempt => ({
  id: "a-01jabcdefgh",
  problemId: P1,
  at: "2026-11-20T10:00:00.000Z",
  what: "Added a verify-before-done rule",
  rationale: "No rule required a passing test run",
  files: [".pi/skills/x/SKILL.md"],
  trust: "agent",
  status: "pending",
  reviewed: false,
  deliverable: true,
  recordedHere: true,
  contentHash: "a".repeat(64),
  problemName: "Premature completion",
  provenance: { projectName: "p", model: "faux-1", provider: "faux" },
  predictions: [prediction()],
  ...over,
});

const problem = (over: Partial<SimProblemSummary>): SimProblemSummary => ({
  id: P1, name: "Premature completion", group: "waiting", state: "pending", checked: 0, total: 1, withheld: false, attempts: 1, pending: 1, hitRate: null,
  latestAt: "2026-11-21T00:00:00Z", latestOutcome: "pending", ...over,
});

export const problemsResponse = (over: Partial<SimProblemsResponse> = {}): SimProblemsResponse => ({
  scope: "project",
  problems: [problem({}), problem({ id: P2, name: "stale-worktree-modules", group: "finished", state: "checked", checked: 1, result: "fixed", latestAt: "2026-11-01T00:00:00Z" })],
  pendingQueue: [],
  withheldQueue: [],
  summary: { problems: 2, pending: 1, unlinked: 1 },
  needsYou: 1,
  observer: { running: false },
  ...over,
});

/** Details of the first problem; the current attempt is the last one unless given. */
export const detail = (timeline: SimAttempt[] = [attempt()], current = timeline[timeline.length - 1].id): SimProblemDetail => ({
  ...problem({ attempts: timeline.length }), current, timeline,
});
