import type { SimAttempt, SimProblemDetail, SimProblemsResponse } from "../../shared/types.js";

export const attempt = (over: Partial<SimAttempt> = {}): SimAttempt => ({
  id: "a-01jabcdefgh",
  problemId: "p-0123456789ab",
  at: "2026-11-20T10:00:00.000Z",
  what: "Added a verify-before-done rule",
  rationale: "No rule required a passing test run",
  files: [".pi/skills/x/SKILL.md"],
  trust: "agent",
  status: "observed",
  reviewed: false,
  deliverable: true,
  provenance: { projectName: "p", model: "faux-1", provider: "faux" },
  predictions: [{ kind: "signature", value: "err:bash:enoent", result: "fixed", source: "recurrence", localEvidence: true, counts: { nb: 20, cb: 3, na: 20, ca: 0 } }],
  ...over,
});

export const problemsResponse = (over: Partial<SimProblemsResponse> = {}): SimProblemsResponse => ({
  scope: "project",
  problems: [
    { id: "p-0123456789ab", name: "Premature completion", withheld: false, attempts: 2, pending: 1, hitRate: 0.5, latestAt: "2026-11-21T00:00:00Z", latestOutcome: "pending" },
    { id: "p-ba9876543210", name: "Skipped kb lookup", withheld: false, attempts: 1, pending: 0, hitRate: null, latestAt: "2026-11-01T00:00:00Z", latestOutcome: "inconclusive" },
  ],
  pendingQueue: [{ attempt: "a-01jabcdefgi", problemId: "p-0123456789ab", at: "2026-11-21T00:00:00Z", what: "Second try" }],
  withheldQueue: [{ attempt: "a-01jwebwebwe", problemId: "p-0123456789ab", at: "2026-11-22T00:00:00Z", reason: "unreviewed web-derived content", trust: "web-derived" }],
  summary: { problems: 2, pending: 1, unlinked: 1 },
  observer: { running: false },
  ...over,
});

export const detail = (): SimProblemDetail => ({
  ...problemsResponse().problems[0],
  timeline: [
    attempt(),
    attempt({ id: "a-01jabcdefgi", status: "pending", provenance: { projectName: "p", model: "faux-2" }, predictions: [{ kind: "oracle", value: "npm test", result: "pending", source: "none", localEvidence: false }] }),
  ],
});
