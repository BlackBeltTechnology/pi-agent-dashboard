/**
 * Text guards for the project-init SKILL.md CodeGraph step (Step 3c preview + Step 6c).
 * The skill is prose an agent executes, so the contract is pinned by asserting the
 * load-bearing rules stay present. Covers test-plan #E20, #X18, #X19 of change
 * codegraph-project-config-wizard.
 * See change: codegraph-project-config-wizard.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

const REPO = path.resolve(__dirname, "../../../..");
const SKILL = fs.readFileSync(path.join(REPO, "packages/extension/.pi/skills/project-init/SKILL.md"), "utf-8");

function section(from: string, to: string): string {
  const a = SKILL.indexOf(from);
  const b = SKILL.indexOf(to, a + from.length);
  if (a < 0 || b < 0) throw new Error(`SKILL.md section not found: ${from} .. ${to}`);
  return SKILL.slice(a, b);
}
const STEP_3C = section("### 3c", "## Step 4 ");
const STEP_6C = section("## Step 6c", "## Step 7");
const flat = (s: string) => s.replace(/\s+/g, " ");
const T6C = flat(STEP_6C);

/**
 * @structural-pin SKILL.md is prose an agent executes, so there is no code path to run; the CodeGraph step's placement, profile/mode gates, route usage and never-fails rules are pinned in its text.
 */
describe("project-init SKILL.md — Step 6c CodeGraph config + index", () => {
  it("is its own step placed after Step 6b and before Step 7", () => {
    expect(SKILL.indexOf("## Step 6b")).toBeGreaterThan(-1);
    expect(SKILL.indexOf("## Step 6b")).toBeLessThan(SKILL.indexOf("## Step 6c"));
    expect(SKILL.indexOf("## Step 6c")).toBeLessThan(SKILL.indexOf("## Step 7"));
  });

  it("E20: placement table — repo root and non-git dir apply; subdirectory and linked worktree skip", () => {
    const rows = STEP_6C.split("\n").filter((l) => /^\| (repository root|non-git|repository subdirectory|linked worktree)/i.test(l));
    expect(rows).toHaveLength(4);
    const verdict = (re: RegExp) => rows.filter((l) => re.test(l));
    expect(verdict(/^\| repository root/i)[0]).toMatch(/\| applies \|$/);
    expect(verdict(/^\| non-git/i)[0]).toMatch(/\| applies \|$/);
    expect(verdict(/^\| repository subdirectory/i)[0]).toMatch(/\| skip \|$/);
    expect(verdict(/^\| linked worktree/i)[0]).toMatch(/\| skip \|$/);
    // same placement probes as the OpenSpec step
    expect(STEP_6C).toContain("--is-inside-work-tree");
    expect(STEP_6C).toContain("--show-toplevel");
    expect(STEP_6C).toContain("--git-common-dir");
    expect(T6C).toMatch(/skipped with a note/i);
  });

  it("X19: coding profile only, interactive only — docs and gap-fill skip", () => {
    expect(T6C).toMatch(/profile is `coding`/);
    expect(T6C).toMatch(/never run in gap-fill \(unattended\) mode/i);
    expect(T6C).toMatch(/any other profile|non-coding|not `coding`/i);
    expect(T6C).toMatch(/no `codegraph\.json` is written and no index job is started/i);
  });

  it("X19: Step 3c preview lists the step with no extra question", () => {
    const t = flat(STEP_3C);
    expect(t).toContain("codegraph.json");
    expect(t).toContain("/api/codegraph/init");
    const i = t.indexOf("codegraph.json");
    const para = t.slice(Math.max(0, i - 500), i + 700);
    expect(para).toMatch(/`coding`/);
    expect(para).toMatch(/Step 6c/);
    expect(para).toMatch(/no (separate|extra|additional) question|NOT a separate question|never asks/i);
    // listed before the Idempotency paragraph, after the Step 4c opt-in naming
    expect(STEP_3C.indexOf("codegraph.json")).toBeLessThan(STEP_3C.indexOf("**Idempotency:**"));
  });

  it("uses pi-dashboard api with --port and a URL-encoded ?cwd= on every call", () => {
    expect(STEP_6C).toContain('pi-dashboard api PUT "/api/codegraph/config?cwd=$CWD_ENC"');
    expect(STEP_6C).toContain('pi-dashboard api POST "/api/codegraph/init?cwd=$CWD_ENC"');
    expect(STEP_6C).toContain('pi-dashboard api GET "/api/codegraph/config/preset?cwd=$CWD_ENC"');
    const calls = STEP_6C.split("\n").filter((l) => /^pi-dashboard api /.test(l));
    expect(calls.length).toBeGreaterThanOrEqual(3);
    for (const l of calls) {
      expect(l).toContain("--port");
      expect(l).toContain("?cwd=$CWD_ENC");
    }
    expect(T6C).toMatch(/URL-encode/i);
    expect(T6C).toMatch(/`PORT` is `port` from `~\/\.pi\/dashboard\/config\.json` \(default `8000`\)/);
  });

  it("writes the resolved preset without overwrite, then starts the existing init job", () => {
    expect(T6C).toMatch(/without `overwrite`/);
    expect(T6C).toMatch(/PUT writes the file only/i);
    expect(T6C).toMatch(/Then `POST …\/init` starts the folder's existing `init` job/);
    const at = (s: string) => STEP_6C.indexOf(s);
    expect(at("pi-dashboard api GET")).toBeLessThan(at("pi-dashboard api PUT"));
    expect(at("pi-dashboard api PUT")).toBeLessThan(at("pi-dashboard api POST"));
    expect(T6C).toMatch(/never (sends|passes) `overwrite`|never overwrite[^.]*`codegraph\.json`/i);
  });

  it("X18: binary missing, dashboard unreachable, plugin disabled, 403, 409 each yield a note; 409 keeps the file and still starts init", () => {
    expect(T6C).toMatch(/`codegraph` binary[^.]*(missing|does not resolve|not (found|installed))/i);
    expect(T6C).toMatch(/Code graph panel/);
    expect(T6C).toMatch(/dashboard unreachable[^|]*\| skip the whole step with a note/i);
    expect(T6C).toMatch(/plugin[^.]*disabled/i);
    expect(T6C).toMatch(/403/);
    expect(T6C).toMatch(/cwd-not-allowed|not admitted/);
    const rows = STEP_6C.split("\n").filter((l) => /^\| (binary|dashboard|plugin|403|409)/i.test(l));
    expect(rows.length).toBeGreaterThanOrEqual(5);
    const r409 = rows.find((l) => /^\| 409/.test(l)) as string;
    expect(r409).toMatch(/file (is )?kept|keep/i);
    expect(r409).toMatch(/still (start|POST)/i);
    expect(r409).toMatch(/note/i);
  });

  it("X18: never fails the scaffold; skill never edits codegraph.json itself", () => {
    expect(T6C).toMatch(/do NOT (error|fail)[^.]*(init|scaffold)/i);
    expect(T6C).toMatch(/note/);
    expect(T6C).toMatch(/never writes `codegraph\.json` itself|does not write `codegraph\.json` itself/i);
  });

  it("records the verified cwd admission rule for a freshly created directory", () => {
    expect(T6C).toMatch(/session cwd|known-folder/i);
  });
});
