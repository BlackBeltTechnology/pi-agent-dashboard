/**
 * What a problem needs next (redesign-sim-page-and-agent-checks, design D8): the ONE computation behind the
 * SIM page's list, its details and the sidebar tile.
 */
import type { AttemptView, ProblemView } from "./problems.js";
import type { OutcomeResult } from "./types.js";

/** `needs` = "Needs you", `waiting` = "Did these work?", `finished` = "Finished". */
export type ProblemGroup = "needs" | "waiting" | "finished";

export type ProblemState = "undecided" | "missed" | "pending" | "checked" | "declined" | "hidden" | "undone";

export interface ProblemStatus {
  group: ProblemGroup;
  state: ProblemState;
  /** Predictions of the current attempt: with a result / all. */
  checked: number;
  total: number;
  /** The least favourable result of the current attempt, when it has one. */
  result?: OutcomeResult;
}

const WORST_FIRST: readonly OutcomeResult[] = ["missed", "inconclusive", "reduced", "fixed"];

/** The latest non-reverted attempt, or the latest one when all are reverted. */
export function currentAttempt(p: Pick<ProblemView, "attempts">): AttemptView {
  const { attempts } = p;
  for (let i = attempts.length - 1; i >= 0; i--) if (attempts[i].status !== "reverted") return attempts[i];
  return attempts[attempts.length - 1];
}

/** A web-derived attempt that waits for the user's sharing decision. */
export const awaitsDecision = (a: AttemptView): boolean => a.status !== "reverted" && a.withheldKind === "unreviewed";

function groupAndState(p: Pick<ProblemView, "attempts">, cur: AttemptView): [ProblemGroup, ProblemState] {
  if (p.attempts.some(awaitsDecision)) return ["needs", "undecided"];
  if (cur.status === "reverted") return ["finished", "undone"];
  if (!cur.deliverable) return ["finished", cur.withheldKind === "declined" ? "declined" : "hidden"];
  if (cur.outcomes.some((o) => o.result === "missed")) return ["needs", "missed"];
  if (cur.outcomes.some((o) => o.result === "pending")) return ["waiting", "pending"];
  return ["finished", "checked"];
}

export function problemStatus(p: Pick<ProblemView, "attempts">): ProblemStatus {
  const cur = currentAttempt(p);
  const [group, state] = groupAndState(p, cur);
  const result = WORST_FIRST.find((r) => cur.outcomes.some((o) => o.result === r));
  return { group, state, checked: cur.outcomes.filter((o) => o.result !== "pending").length, total: cur.outcomes.length, ...(result ? { result } : {}) };
}
