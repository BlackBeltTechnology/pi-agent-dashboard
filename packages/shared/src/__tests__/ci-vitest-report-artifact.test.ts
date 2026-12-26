/**
 * Repo-lint: every vitest job in `ci.yml` uploads its JSON report on EVERY run
 * (changes: isolate-real-process-tests D3; speed-up-ci-affected-tests D5).
 *
 * The real-process phase retries once under CI. A retry that is not
 * attributable is a silent pass, so the report must reach the run page —
 * including (especially) on a red run, hence `if: always()`. A retried pass
 * shows there as `status: "passed"` with a retained `failureMessages` entry
 * (vitest 4 has no `retryCount` field).
 *
 * With the suite split across parallel jobs, each job and each unit shard
 * uploads under its OWN name — one shared name would make the uploads collide.
 */
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

const here = path.dirname(url.fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(here, "..", "..", "..", "..");
type Step = { name?: string; uses?: string; run?: string; if?: string; with?: Record<string, unknown>; "continue-on-error"?: boolean };
const CI = parseYaml(fs.readFileSync(path.join(REPO_ROOT, ".github", "workflows", "ci.yml"), "utf8")) as {
  jobs: Record<string, { steps?: Step[] }>;
};

function reportUpload(job: string): Step {
  const step = (CI.jobs[job]?.steps ?? []).find(
    (s) => s.uses?.startsWith("actions/upload-artifact@") && String(s.with?.name).startsWith("vitest-report"),
  );
  expect(step, `${job} must upload its vitest JSON report`).toBeDefined();
  return step as Step;
}

describe("ci.yml — vitest JSON report artifact per job and shard", () => {
  const cases = [
    ["unit", /^vitest-report-unit-\$\{\{\s*matrix\.shard\s*\}\}$/, /test-results\/vitest\.json/],
    ["real-process", /^vitest-report-real-process$/, /test-results\/vitest-real-process\.json/],
    ["ci-scenarios", /^vitest-report-ci-scenarios$/, /test-results\/vitest\.json/],
    // change: pool-satellite-ci-jobs (test-plan #E16): the macOS / Windows OS-pool jobs.
    ["unit-macos", /^vitest-report-unit-macos$/, /test-results\/vitest\.json/],
    ["unit-windows", /^vitest-report-unit-windows$/, /test-results\/vitest\.json/],
  ] as const;

  for (const [job, name, file] of cases) {
    it(`${job} uploads under its own name`, () => {
      expect(String(reportUpload(job).with?.name)).toMatch(name);
    });

    it(`${job} uploads on failure too (\`if: always()\`)`, () => {
      expect(reportUpload(job).if, "the artifact must be attached on a RED run").toMatch(/always\(\)/);
    });

    it(`${job} uploads the vitest JSON report path`, () => {
      expect(String(reportUpload(job).with?.path)).toMatch(file);
    });
  }
});

// change: prevent-flaky-tests (test-plan E10)
describe("ci.yml — machine load of the unit shards", () => {
  const unit = CI.jobs.unit.steps ?? [];

  it("both branches of the shard run through the load recorder", () => {
    const run = unit.find((s) => s.name === "vitest (assigned files)")?.run ?? "";
    const calls = run.split("\n").filter((l) => l.includes("pnpm run test:parallel"));
    expect(calls).toHaveLength(2);
    for (const call of calls) expect(call).toContain("node scripts/test-run.mjs pnpm run test:parallel");
  });

  it("uploads the load record on green and red runs; a missing record never fails the shard", () => {
    const upload = unit.find((s) => s.uses?.startsWith("actions/upload-artifact@") && s.with?.path === "test-results/host-load.json");
    expect(upload?.if).toMatch(/always\(\)/);
    expect(upload?.["continue-on-error"]).toBe(true);
    expect(String(upload?.with?.name)).toMatch(/matrix\.shard.*github\.run_attempt/);
  });

  it("every other upload replaces the artifact of an earlier attempt", () => {
    const uploads = Object.values(CI.jobs).flatMap((j) => (j.steps ?? []).filter((s) => s.uses?.startsWith("actions/upload-artifact@")));
    const fixed = uploads.filter((s) => !String(s.with?.name).includes("github.run_attempt"));
    expect(fixed.length).toBeGreaterThan(5);
    for (const s of fixed) expect(s.with?.overwrite, String(s.with?.name)).toBe(true);
  });
});
