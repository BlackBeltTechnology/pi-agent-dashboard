import { describe, expect, it } from "vitest";
import { assessEpisode, complexityScore, hasRecovery, trimCorrectionTail } from "../quality.js";
import { asst, episode, recoveryTurns, result, user } from "./helpers.js";

describe("quality filter (terminal-state success detector)", () => {
  it("keeps an error->same-tool->fix recovery episode", () => {
    const v = assessEpisode(episode(recoveryTurns()));
    expect(v.keep).toBe(true);
    expect(v.label).toBe("recovery");
    expect(hasRecovery(recoveryTurns())).toBe(true);
  });

  it("drops an episode that ends on an unresolved tool error", () => {
    const v = assessEpisode(
      episode([user("do it"), asst("go", [{ id: "c1", name: "bash" }]), result("c1", "bash", "boom", true)]),
    );
    expect(v.keep).toBe(false);
    expect(v.reason).toBe("unverified-terminal");
  });

  it("drops a correction-terminated tail action (and keeps the verified prefix)", () => {
    const turns = [
      user("refactor"),
      asst("step 1", [{ id: "c1", name: "edit" }]),
      result("c1", "edit", "ok"),
      asst("step 2", [{ id: "c2", name: "bash" }]),
      result("c2", "bash", "ok"),
      user("no, don't do that"),
    ];
    const trimmed = trimCorrectionTail(turns);
    expect(trimmed.trimmed).toBe(true);
    expect(trimmed.turns).toHaveLength(3);
    const v = assessEpisode(episode(turns));
    expect(v.keep).toBe(true);
    expect(v.turns.flatMap((t) => t.toolCalls.map((c) => c.id))).toEqual(["c1"]);
  });

  it("drops the episode when the only action was corrected", () => {
    const v = assessEpisode(episode([user("x"), asst("a", [{ id: "c1", name: "bash" }]), result("c1", "bash", "ok"), user("wrong, stop")]));
    expect(v.keep).toBe(false);
    expect(v.reason).toBe("correction-tail");
  });

  it("marks a mid-episode corrected action as a non-target", () => {
    const turns = [
      user("go"),
      asst("bad", [{ id: "c1", name: "bash" }]),
      result("c1", "bash", "ok"),
      user("actually use another way"),
      asst("better", [{ id: "c2", name: "bash" }]),
      result("c2", "bash", "ok"),
    ];
    expect([...assessEpisode(episode(turns)).badTargets]).toEqual([1]);
  });

  it("drops an episode with no leading user prompt", () => {
    expect(assessEpisode(episode([asst("a", [{ id: "c1", name: "bash" }]), result("c1", "bash", "ok")])).reason).toBe("no-prompt");
  });

  it("applies the operator's quality threshold", () => {
    const turns = [user("hi"), asst("a", [{ id: "c1", name: "bash" }]), result("c1", "bash", "ok")];
    expect(complexityScore(turns)).toBe(1);
    expect(assessEpisode(episode(turns), 2).reason).toBe("low-score");
    expect(assessEpisode(episode(turns), 1).keep).toBe(true);
  });
});
