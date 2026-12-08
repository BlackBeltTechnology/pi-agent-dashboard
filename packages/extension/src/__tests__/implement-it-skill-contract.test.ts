/**
 * Text guard for the implement-it SKILL.md: the skill is prose an agent executes,
 * so the accepted "one dispatcher per worktree" limit and the retry rule after an
 * unconfirmed spawn are pinned here, along with the absence of the removed
 * lock/reconcile mechanism. Covers test-plan #X6 of change implement-it.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

const REPO = path.resolve(__dirname, "../../../..");
const SKILL = fs.readFileSync(path.join(REPO, ".pi/skills/implement-it/SKILL.md"), "utf-8");

/** From the `spawn_unconfirmed` bullet to the next `###` heading. */
function unconfirmedSection(): string {
  const a = SKILL.search(/^- `spawn_unconfirmed`/m);
  if (a < 0) throw new Error("SKILL.md has no `spawn_unconfirmed` bullet");
  const b = SKILL.indexOf("\n###", a);
  return SKILL.slice(a, b < 0 ? undefined : b);
}

describe("implement-it SKILL.md — unconfirmed spawn contract (test-plan X6)", () => {
  it("states the one-dispatcher limit and the retry precondition", () => {
    const s = unconfirmedSection();
    expect(s).toContain("one dispatcher per worktree");
    expect(s).toContain("may still register");
    expect(s).toContain("necessary but not sufficient");
  });
  it("no longer describes the removed lock / reconcile mechanism", () => {
    expect(SKILL).not.toContain("reconcile");
    expect(SKILL).not.toContain(".lock");
  });
});
