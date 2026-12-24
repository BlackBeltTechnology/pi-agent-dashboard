/**
 * ship-change PR-body contract (test-plan #S33-#S37): the skill IS the implementation,
 * so its §5 prose is what these assertions pin. The §5 slice is scoped on purpose — the
 * Pitfalls section legitimately contains `--body "$(` as the anti-pattern.
 * See change: refine-eng-disciplines-from-pocock.
 */
import { describe, expect, it } from "vitest";
import { readSkill } from "./helpers/skill-text.ts";

// Relocated from `.pi/skills/ship-it/scripts/__tests__/`; reads the packaged ship-change skill.
const SKILL = readSkill("ship-change");
const AGENT = readSkill("ship-change", "SKILL.agent.md");

function section5(): string {
  const i = SKILL.indexOf("### 5. Push + open PR");
  expect(i, "missing §5 heading").toBeGreaterThan(-1);
  const j = SKILL.indexOf("\n### ", i + 1);
  return SKILL.slice(i, j < 0 ? undefined : j);
}

describe("ship-change §5 — structured PR body", () => {
  it("#S33 body file with Summary, Evidence, Merge Danger in order, plus the footer", () => {
    const s = section5();
    expect(s).toContain("--body-file");
    expect(s).toContain("/tmp/pr-body-<change>.md");
    const at = (h: string) => s.indexOf(h);
    expect(at("## Summary")).toBeGreaterThan(-1);
    expect(at("## Summary")).toBeLessThan(at("## Evidence"));
    expect(at("## Evidence")).toBeLessThan(at("## Merge Danger"));
    expect(s).toMatch(/OpenSpec change: `<change>`/);
    expect(s).toContain("QA/manual tasks deferred to post-merge verification");
  });

  it("#S34 backticks survive: quoted heredoc or Write tool, never printf/unquoted heredoc/append", () => {
    const s = section5();
    expect(s).not.toContain('--body "$(');
    expect(s).not.toMatch(/printf\s+['"%]/); // a printf call; the prose may name it to forbid it
    expect(s).toMatch(/never `printf`/);
    expect(s).not.toMatch(/<<-?\s*EOF/);
    expect(s).toContain("<<'EOF'");
    expect(s).toMatch(/Write tool/);
    expect(s).not.toMatch(/>>\s*\/tmp\/pr-body/);
    expect(s).toMatch(/overwrit/i);
  });

  it("#S35 a section without a source reads n/a — <reason> and is never dropped", () => {
    const s = section5();
    expect(s).toContain("n/a — <reason>");
    expect(s).toMatch(/never (dropped|omitted)/i);
  });

  it("#S36 design.md and test-plan.md are read from the archive, not the active dir", () => {
    const s = section5();
    // The archive / changes directories are config values now (`openspec.archiveDir` / `openspec.changesDir`).
    expect(s).toContain("<openspec.archiveDir>/<date>-<change>/");
    expect(s).toContain("design.md");
    expect(s).toContain("test-plan.md");
    expect(s).toMatch(/not (from )?`<openspec\.changesDir>\/<change>\/`/);
  });

  it("#S36a Evidence lists automated rows whose test task is checked in the archived tasks.md", () => {
    const s = section5();
    expect(s).toMatch(/`automated`/);
    expect(s).toMatch(/checked in the archived `tasks\.md`/);
    expect(s).toMatch(/none[^.]*n\/a — <reason>/i);
  });

  it("#S37 SKILL.agent.md mirrors the contract in condensed form", () => {
    expect(AGENT).toContain("--body-file");
    expect(AGENT.indexOf("## Summary")).toBeGreaterThan(-1);
    expect(AGENT.indexOf("## Summary")).toBeLessThan(AGENT.indexOf("## Evidence"));
    expect(AGENT.indexOf("## Evidence")).toBeLessThan(AGENT.indexOf("## Merge Danger"));
    expect(AGENT).toContain("n/a — <reason>");
    expect(AGENT).toContain("<openspec.archiveDir>/<date>-<change>/");
  });
});

describe("#E23 deferred tasks are closed by `manifest defer --write`", () => {
  it.each([
    ["ship-change", "SKILL.md"],
    ["ship-change", "SKILL.agent.md"],
    ["ship-it", "SKILL.md"],
    ["ship-it", "SKILL.agent.md"],
  ])("%s/%s names the command and never tells the agent to flip boxes by hand", (skill, file) => {
    const text = readSkill(skill, file);
    expect(text).toMatch(/manifest defer --write/);
    expect(text).not.toMatch(/\bflip\b[^.]*- \[[ x]\]/i);
  });
});
