/**
 * Wiring test: plan-proposal pushes the planning commit before the isolation is
 * cut. An unpushed one is absent from the squash diff's base, so the archive
 * move records no deletion and the next pull brings the open change back.
 */
import { describe, expect, it } from "vitest";
import { readSkill } from "./helpers/skill-text.ts";

describe("plan-proposal pushes the planning commit", () => {
  const text = readSkill("plan-proposal");
  const step = text.slice(text.indexOf("#### 4.1"), text.indexOf("## Situation brief"));

  it("pushes the base branch and stops when it cannot", () => {
    expect(step).toContain("git push -- <git.remote> <git.baseBranch>");
    expect(step).toMatch(/STOP/);
    expect(step).toMatch(/never force-push/i);
  });

  it("does not publish unrelated local commits unasked", () => {
    expect(step).toContain("':(exclude)<openspec.changesDir>'");
    expect(step).toContain("ask_user");
  });

  it("skips in-place mode", () => {
    expect(step).toMatch(/in-place/);
  });
});
