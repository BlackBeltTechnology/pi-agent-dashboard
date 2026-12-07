/**
 * S118 — no stale path to the moved skills (SEAM-K).
 *
 * `plan-proposal`, `ship-it` and `ship-change` moved from `.pi/skills/` into
 * `packages/openspec-pipeline/.pi/skills/`. No tracked path may still point at
 * the old location, and no repo consumer (tests, scripts, `.pi/**`, other
 * packages) may name it any more. `ship-batch` stays repo-local and keeps its own
 * vitest project (its tests are run by the project config, not nested here).
 * See change: add-portable-openspec-pipeline (test-plan #S118).
 *
 * @structural-pin the moved skills are prose + paths; scanning tracked files for the old location is the only way to catch a stale consumer
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "./helpers/dist.ts";

const tracked = (): string[] =>
  execFileSync("git", ["ls-files", "-z"], { cwd: REPO_ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
    .split("\0")
    .filter(Boolean)
    .filter((f) => !f.startsWith("openspec/changes/archive/"))
    // `git ls-files` lists a path removed from the work tree until the move is staged.
    .filter((f) => fs.existsSync(path.join(REPO_ROOT, f)));

const MOVED = /skills\/(ship-it|plan-proposal|ship-change)/;
const NEW_HOME = /^packages\/openspec-pipeline\/\.pi\/skills\/(ship-it|plan-proposal|ship-change)\//;

describe("S118 no stale path to the moved skills", () => {
  it("every tracked path matching skills/(ship-it|plan-proposal|ship-change) is under the package", () => {
    const matching = tracked().filter((f) => MOVED.test(f));
    expect(matching.length, "guard against a vacuous scan").toBeGreaterThan(0);
    expect(matching.filter((f) => !NEW_HOME.test(f))).toEqual([]);
  });

  it("the three old directories under .pi/skills/ no longer exist", () => {
    for (const n of ["ship-it", "plan-proposal", "ship-change"]) {
      expect(fs.existsSync(path.join(REPO_ROOT, ".pi", "skills", n)), `.pi/skills/${n}`).toBe(false);
    }
  });

  it("ship-batch stays repo-local with its own vitest project, and its contract test names no old path", () => {
    expect(fs.existsSync(path.join(REPO_ROOT, ".pi", "skills", "ship-batch", "vitest.config.ts"))).toBe(true);
    expect(fs.readFileSync(path.join(REPO_ROOT, "vitest.config.ts"), "utf8")).toContain('".pi/skills/ship-batch"');
    expect(fs.readFileSync(path.join(REPO_ROOT, "vitest.config.ts"), "utf8")).not.toMatch(/"\.pi\/skills\/ship-it"/);
    const ct = fs.readFileSync(path.join(REPO_ROOT, ".pi/skills/ship-batch/scripts/__tests__/skill-contract.test.ts"), "utf8");
    expect(ct).not.toMatch(/(?<!openspec-pipeline\/)\.pi\/skills\/(ship-it|plan-proposal|ship-change)/);
  });

  // Content scan (stricter than the spec's path scan): repo consumers outside the package, specs, docs and
  // history must not cite the old location. `docs/` and `openspec/{specs,changes}` are updated by their owners.
  it("no source/test/config consumer outside the package still names .pi/skills/<moved skill>", () => {
    const SCANNED = /\.(?:ts|tsx|mts|mjs|cjs|js|json|ya?ml)$|(?:^|\/)AGENTS\.md$|\.AGENTS\.md$/;
    const EXCLUDED = /^(?:docs\/|openspec\/|Prompt stories\/|packages\/openspec-pipeline\/|scripts\/ab-context\/|scripts\/test-selection\/timings\.json$)/;
    const OLD = /(?<!openspec-pipeline\/)\.pi\/skills\/(?:ship-it|plan-proposal|ship-change)\b/;
    const offenders = tracked()
      .filter((f) => SCANNED.test(f) && !EXCLUDED.test(f))
      .filter((f) => OLD.test(fs.readFileSync(path.join(REPO_ROOT, f), "utf8")));
    expect(offenders).toEqual([]);
  });
});
