/** Scenario 19.58 (AE58): Agent instructions lists only instruction files. See change: redesign-settings-ux-and-onboarding (task 16.4). */
import { describe, expect, it } from "vitest";
import { filterInstructionCandidates, isInstructionFile } from "../instruction-files.js";

describe("instruction file filter", () => {
  it("AE58: keeps root AGENTS.md / CLAUDE.md and nested AGENTS.md; drops the rest", () => {
    const all = ["AGENTS.md", "CLAUDE.md", "packages/server/AGENTS.md", "packages/x/CLAUDE.md", "README.md", "docs/architecture.md", ".pi/skills/review/SKILL.md"].map((relPath) => ({ relPath }));
    expect(filterInstructionCandidates(all).map((c) => c.relPath)).toEqual(["AGENTS.md", "CLAUDE.md", "packages/server/AGENTS.md"]);
  });

  it("is case-sensitive and ignores look-alikes", () => {
    for (const p of ["agents.md", "MY-AGENTS.md", "AGENTS.md.bak", "CLAUDE.md/x.md", ""]) expect(isInstructionFile(p), p).toBe(false);
  });
});
