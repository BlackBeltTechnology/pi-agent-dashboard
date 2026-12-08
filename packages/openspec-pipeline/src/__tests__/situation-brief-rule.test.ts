/**
 * Wiring test: the orchestrator skills carry the `ask_user` situation-brief rule
 * (task, why asking, per-option outcome; >= 240 chars) so questions answered from
 * the global question stack need no generated brief.
 * See change: add-pending-question-stack (test-plan task 8.2).
 */
import { describe, expect, it } from "vitest";
import { ORCHESTRATOR_SKILLS, readSkill } from "./helpers/skill-text.ts";

describe("situation-brief rule wiring", () => {
  for (const skill of ORCHESTRATOR_SKILLS) {
    it(`${skill} carries the situation-brief rule`, () => {
      const text = readSkill(skill);
      expect(text).toContain("## Situation brief for `ask_user`");
      // The 240 floor is now the `interactive.minBriefChars` default; the rule still states the number.
      expect(text.replace(/\s+/g, " ")).toMatch(/at least (?:240 characters|`interactive\.minBriefChars` characters \(\s*(?:default )?240)/);
      expect(text).toMatch(/\*\*Task\*\*/);
      expect(text).toMatch(/\*\*Why asking\*\*/);
      expect(text).toMatch(/\*\*Per-option outcome\*\*/);
    });
  }
});
