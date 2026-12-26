// Folded from openspec/changes/redesign-sim-page-and-agent-checks/test-plan.md: #E10.
import { describe, expect, it } from "vitest";
import { currentAttempt, problemStatus } from "../core/grouping.js";
import type { AttemptView } from "../core/problems.js";

const attempt = (results: string[], over: Partial<AttemptView> = {}): AttemptView =>
  ({ status: "pending", deliverable: true, reviewed: false, outcomes: results.map((result) => ({ result, source: "none" })), ...over }) as AttemptView;
const withheld = (withheldKind: AttemptView["withheldKind"], results = ["pending"]) => attempt(results, { deliverable: false, withheldKind });
const reverted = (results = ["pending"]) => attempt(results, { status: "reverted" });

describe("E10 group of a problem, from its current attempt", () => {
  it.each([
    ["undecided web-derived", [withheld("unreviewed")], "needs", "undecided"],
    ["missed plus pending", [attempt(["missed", "pending"])], "needs", "missed"],
    ["pending", [attempt(["fixed", "pending"])], "waiting", "pending"],
    ["all fixed", [attempt(["fixed", "fixed"])], "finished", "checked"],
    ["declined", [withheld("declined")], "finished", "declined"],
    ["screened plus pending", [withheld("screen")], "finished", "hidden"],
    ["latest reverted over a missed one", [attempt(["missed"]), reverted()], "needs", "missed"],
    ["all reverted", [reverted(["missed"]), reverted()], "finished", "undone"],
    ["an undecided attempt under a newer one", [withheld("unreviewed"), attempt(["fixed"])], "needs", "undecided"],
    ["a new try after a missed one", [attempt(["missed"]), attempt(["pending"])], "waiting", "pending"],
    ["an undecided attempt that was undone", [attempt(["fixed"]), attempt(["pending"], { deliverable: false, withheldKind: "unreviewed", status: "reverted" })], "finished", "checked"],
  ] as Array<[string, AttemptView[], string, string]>)("%s", (_n, attempts, group, state) => {
    expect(problemStatus({ attempts })).toMatchObject({ group, state });
  });

  it("reports how many predictions have a result and the least favourable one", () => {
    expect(problemStatus({ attempts: [attempt(["fixed", "reduced", "pending"])] })).toMatchObject({ checked: 2, total: 3, result: "reduced" });
    expect(problemStatus({ attempts: [attempt(["pending"])] }).result).toBeUndefined();
  });

  it("the current attempt is the latest one that was not undone, else the latest", () => {
    const [a, b, c] = [attempt(["missed"]), reverted(), reverted()];
    expect(currentAttempt({ attempts: [a, b, c] })).toBe(a);
    expect(currentAttempt({ attempts: [b, c] })).toBe(c);
  });
});
