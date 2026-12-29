/**
 * Repo-lint: `ci.yml` computes an affected-test selection (change:
 * speed-up-ci-affected-tests, D5; test-plan E30).
 *
 * The `select` job needs full history (`fetch-depth: 0`) for BOTH event kinds:
 * a shallow clone has no merge-base for a PR and no `before` SHA for a push,
 * and either silently degrades every run to `full`. The selection must reach
 * the run page as the `test-selection` artifact — it is the only record of
 * what CI skipped.
 */
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
// @ts-expect-error — untyped .mjs module; only the numeric constant is read.
import { SHARD_COUNT } from "../../../../scripts/test-selection/decide.mjs";

const here = path.dirname(url.fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(here, "..", "..", "..", "..");
const CI_TEXT = fs.readFileSync(path.join(REPO_ROOT, ".github", "workflows", "ci.yml"), "utf8");

type Step = { name?: string; uses?: string; run?: string; if?: string; with?: Record<string, unknown>; id?: string; env?: Record<string, string> };
type Job = { needs?: string | string[]; if?: string; "continue-on-error"?: unknown; steps?: Step[]; strategy?: { matrix?: Record<string, unknown> }; outputs?: Record<string, string>; "runs-on"?: string; "timeout-minutes"?: number; env?: Record<string, string>; defaults?: unknown };
const CI = parseYaml(CI_TEXT) as {
  on: Record<string, unknown>;
  jobs: Record<string, Job>;
  concurrency?: Record<string, unknown>;
  permissions?: Record<string, string>;
};

const steps = (job: string): Step[] => CI.jobs[job]?.steps ?? [];
const runs = (job: string): string => steps(job).map((s) => s.run ?? "").join("\n");
const needsOf = (job: string): string[] => [CI.jobs[job]?.needs ?? []].flat();
/** Non-comment workflow text. */
const CODE = CI_TEXT.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");

const isBootCheck = (s: Step): boolean => /node packages\/client\/scripts\/boot-check\.mjs/.test(s.run ?? "");

/** Why the job's steps are not: build, one Chromium install, then a boot check that always blocks (empty = they are). */
function bootCheckProblems(list: Step[]): string[] {
  const installs = list.filter((s) => /playwright install/.test(s.run ?? ""));
  const checks = list.filter(isBootCheck);
  if (checks.length !== 1) return [`1 boot check expected, found ${checks.length}`];
  if (installs.length !== 1 || !/playwright install chromium/.test(installs[0].run ?? "")) return ["1 Chromium install expected"];
  const problems = ["if", "continue-on-error"].flatMap((key) => [
    ...(key in checks[0] ? [`the boot check has ${key === "if" ? "an" : "a"} \`${key}\``] : []),
    ...(key in installs[0] ? [`the Chromium install has ${key === "if" ? "an" : "a"} \`${key}\``] : []),
  ]);
  const order = [list.findIndex((s) => /pnpm run build\b/.test(s.run ?? "")), list.indexOf(installs[0]), list.indexOf(checks[0])];
  if (order[0] < 0 || order[0] > order[1] || order[1] > order[2]) problems.push("order must be: build, Chromium install, boot check");
  return problems;
}

describe("ci.yml — select job", () => {
  it("exists and checks out full history", () => {
    const checkout = steps("select").find((s) => s.uses?.startsWith("actions/checkout@"));
    expect(checkout, "select must check out the repo").toBeDefined();
    expect(checkout?.with?.["fetch-depth"]).toBe(0);
  });

  it("runs the selector and uploads the test-selection artifact", () => {
    const runs = steps("select").map((s) => s.run ?? "").join("\n");
    expect(runs).toMatch(/node scripts\/select-affected-tests\.mjs/);
    expect(runs).toMatch(/--merge-base/);
    expect(runs).toMatch(/--full/);
    const upload = steps("select").find((s) => s.uses?.startsWith("actions/upload-artifact@"));
    expect(upload?.with?.name).toBe("test-selection");
  });

  it("reads the ci:full label from the pull request, and dispatch is always full", () => {
    expect(CI_TEXT).toMatch(/ci:full/);
    expect(CI_TEXT).toMatch(/workflow_dispatch/);
  });

  it("exposes mode, has_real_process, ci_scenarios and os_pool as job outputs", () => {
    expect(Object.keys(CI.jobs.select.outputs ?? {}).sort()).toEqual(["ci_scenarios", "has_real_process", "mode", "os_pool"]);
  });

  it("the guards job keeps its name `ci`", () => {
    expect(CI.jobs.ci).toBeDefined();
  });
});

describe("ci.yml — parallel, selector-driven test jobs (E30)", () => {
  const TEST_JOBS = ["unit", "real-process", "ci-scenarios"];

  it("ci-result needs EVERY job, including select, runs always and runs check-result", () => {
    const others = Object.keys(CI.jobs).filter((j) => j !== "ci-result").sort();
    expect(needsOf("ci-result").sort()).toEqual(others);
    expect(needsOf("ci-result")).toContain("select");
    expect(CI.jobs["ci-result"].if).toMatch(/always\(\)/);
    expect(runs("ci-result")).toMatch(/scripts\/test-selection\/check-result\.mjs/);
    expect(CI_TEXT).toMatch(/NEEDS_JSON:\s*\$\{\{\s*toJSON\(needs\)\s*\}\}/);
  });

  it("the unit matrix length equals the selector's SHARD_COUNT", () => {
    expect(CI.jobs.unit.strategy?.matrix?.shard as number[] | undefined).toHaveLength(SHARD_COUNT);
  });

  it("every test job needs select, and the guards job `ci` needs no test job", () => {
    for (const j of TEST_JOBS) expect(needsOf(j)).toContain("select");
    for (const j of TEST_JOBS) expect(needsOf("ci")).not.toContain(j);
  });

  it("the pull_request trigger keeps the default types (no `labeled`)", () => {
    const pr = CI.on.pull_request as { types?: string[] } | null;
    expect(pr?.types ?? []).not.toContain("labeled");
  });

  it("concurrency is PR-scoped and never cancels a push", () => {
    expect(String(CI.concurrency?.group)).toMatch(/github\.event\.pull_request\.number/);
    expect(String(CI.concurrency?.["cancel-in-progress"])).toMatch(/github\.event_name == 'pull_request'/);
  });

  it("no job runs an unfiltered `pnpm test` or a bare `test:ci-scenarios`", () => {
    expect(CODE).not.toMatch(/run:\s*pnpm test\s*$/m);
    expect(CODE).not.toMatch(/pnpm run test:ci-scenarios\s*$/m);
    for (const j of ["ci", "docker-plugin-load", "unit-macos", "unit-windows"]) expect(runs(j)).not.toMatch(/pnpm (run )?test\b/);
  });

  it("shards run through test:parallel / test:real-process / test:ci-scenarios with the assigned files", () => {
    expect(runs("unit")).toMatch(/pnpm run test:parallel "\$\{FILES\[@\]\}"/);
    expect(runs("real-process")).toMatch(/pnpm run test:real-process "\$\{FILES\[@\]\}"/);
    expect(runs("ci-scenarios")).toMatch(/pnpm run test:ci-scenarios "\$\{FILES\[@\]\}"/);
  });

  it("each unit shard installs chromium, asserts the built client, and verifies what it executed", () => {
    expect(runs("unit")).toMatch(/playwright install chromium/);
    expect(runs("unit")).toMatch(/packages\/client\/dist\/index\.html/);
    for (const [job, key] of [["unit", "unit-"], ["real-process", "real-process"], ["ci-scenarios", "ci-scenarios"]]) {
      expect(runs(job)).toMatch(new RegExp(`verify-executed\\.mjs selection\\.json "?${key}`));
    }
  });

  // change: add-ticket-api (test-plan E68)
  it("each unit shard has git-lfs before its tests run", () => {
    const list = steps("unit");
    const vitest = list.findIndex((s) => s.name === "vitest (assigned files)");
    const lfs = list.findIndex((s) => /git lfs version/.test(s.run ?? ""));
    expect(lfs, "a unit step checks git-lfs").toBeGreaterThan(-1);
    expect(lfs).toBeLessThan(vitest);
    expect(list[lfs].run).toMatch(/git lfs version \|\| .*apt-get install .*git-lfs/);
    expect(list[lfs].if).toBe("steps.shard.outputs.empty != 'true'");
    expect(list[lfs].if).toBe(list[vitest].if);
  });

  it("real-process and ci-scenarios run only when the selection expects them", () => {
    expect(CI.jobs["real-process"].if).toMatch(/needs\.select\.outputs\.has_real_process == 'true'/);
    expect(CI.jobs["ci-scenarios"].if).toMatch(/needs\.select\.outputs\.ci_scenarios == 'true'/);
  });

  it("the workflow token is read-only by default", () => {
    expect(CI.permissions).toEqual({ contents: "read" });
  });

  // change: upgrade-build-toolchain (test-plan #E2)
  it("the guards job checks the built client in a browser, and runs no test suite", () => {
    expect(bootCheckProblems(steps("ci"))).toEqual([]);
    expect(runs("ci")).not.toMatch(/\btest:(parallel|real-process|ci-scenarios|slow)\b/);
  });

  it("a guards job with a missing, optional or misplaced boot check is reported", () => {
    const list = steps("ci");
    const at = list.findIndex((s) => isBootCheck(s));
    const boot = list[at];
    const without = list.filter((s) => s !== boot);
    const changed = (patch: Record<string, unknown>) => list.map((s) => (s === boot ? { ...s, ...patch } : s));
    expect(bootCheckProblems(without)).toEqual(["1 boot check expected, found 0"]);
    expect(bootCheckProblems(changed({ if: "always()" }))).toEqual(["the boot check has an `if`"]);
    expect(bootCheckProblems(changed({ "continue-on-error": true }))).toEqual(["the boot check has a `continue-on-error`"]);
    expect(bootCheckProblems([boot, ...without])).toEqual(["order must be: build, Chromium install, boot check"]);
  });

  it("a unit shard that runs the boot check's own test installs chromium", () => {
    const pattern = /grep -qE '([^']+)' assigned\.txt; then echo "chromium=true"/.exec(runs("unit"))?.[1];
    expect("packages/client/src/__tests__/boot-check.test.ts").toMatch(new RegExp(pattern ?? "$^"));
    expect("packages/client/src/__tests__/chunk-graph.test.ts").not.toMatch(new RegExp(pattern ?? "$^"));
  });
});

/** Why a `ci` job step is not the blocking budget assertion guard step (empty = it is). */
function guardStepProblems(names: (string | undefined)[], ciSteps: Step[]): string[] {
  const fixedTick = names.indexOf("Fixed-tick wait guard");
  const problems: string[] = [];
  if (names[fixedTick + 2] !== "Budget assertion guard") problems.push(`name is ${JSON.stringify(names[fixedTick + 2])}`);
  const guard = ciSteps[fixedTick + 2];
  if (guard?.run?.trim() !== "node scripts/check-budget-assertions.mjs") problems.push(`run is ${JSON.stringify(guard?.run?.trim())}`);
  if (guard && "continue-on-error" in guard) problems.push("continue-on-error");
  if (guard && "if" in guard) problems.push("if");
  if (/warn/i.test(guard?.name ?? "")) problems.push("name says warn");
  return problems;
}

/** `strict` = the command with no `--warn`; `warn` = the command with `--warn`; `absent`; `mixed` = both forms. */
function classifyGuardCommand(text: string): "strict" | "warn" | "absent" | "mixed" {
  const lines = text.split("\n").filter((l) => /node scripts\/check-budget-assertions\.mjs\b/.test(l) && !/^\s*#/.test(l));
  const warn = lines.filter((l) => l.includes("--warn")).length;
  if (lines.length === 0) return "absent";
  if (warn === 0) return "strict";
  return warn === lines.length ? "warn" : "mixed";
}

// ship-it step 4.4 runs the `gates.enforcers` of the pipeline config (`cli exec gates.enforcers.<i>`); the portable
// skill names no repo command. See change: add-portable-openspec-pipeline.
const PIPELINE_TEXT = fs.readFileSync(path.join(REPO_ROOT, ".pi", "openspec-pipeline.json"), "utf8");

describe("ci.yml — budget lane is nightly-only (E11, E108; change: stabilize-blocking-test-lanes)", () => {
  it("E11 / F-26: the `ci` job runs the Budget lane check, then the blocking Budget assertion guard, both after the Fixed-tick wait guard", () => {
    const names = steps("ci").map((s) => s.name);
    const fixedTick = names.indexOf("Fixed-tick wait guard");
    expect(fixedTick).toBeGreaterThanOrEqual(0);
    expect(names[fixedTick + 1]).toBe("Budget lane check");
    expect(names[fixedTick + 2]).toBe("Budget assertion guard");
    const [lane, guard] = [steps("ci")[fixedTick + 1], steps("ci")[fixedTick + 2]];
    expect(lane.run?.trim()).toBe("node scripts/check-budget-lane.mjs");
    expect(guard.run?.trim()).toBe("node scripts/check-budget-assertions.mjs");
    expect(guard.name).not.toMatch(/warn/i);
    for (const step of [lane, guard]) expect(step).not.toHaveProperty("continue-on-error");
    expect(guardStepProblems(names, steps("ci"))).toEqual([]);
  });

  it("F-27: the guard step and the `ci` job carry no `if:` (the guard runs on every PR); ci-result needs `ci`", () => {
    const names = steps("ci").map((s) => s.name);
    const guard = steps("ci")[names.indexOf("Budget assertion guard")];
    expect(guard).toBeDefined();
    expect(guard).not.toHaveProperty("if");
    expect(CI.jobs.ci).not.toHaveProperty("if");
    expect(needsOf("ci-result")).toContain("ci");
  });

  it("F-29: the flip is all-or-nothing: (ci, pipeline enforcers) is (strict, strict) or (warn, absent)", () => {
    const pair = [classifyGuardCommand(CI_TEXT), classifyGuardCommand(PIPELINE_TEXT)];
    const flipped = ["strict", "strict"];
    const unflipped = ["warn", "absent"];
    expect([flipped, unflipped], `got ${JSON.stringify(pair)}`).toContainEqual(pair);
  });

  it("F-31: reverting any single flip artifact leaves a mixed triple or fails the E11 predicate", () => {
    const warnCi = CI_TEXT.replace(/(node scripts\/check-budget-assertions\.mjs)\s*$/m, "$1 --warn");
    expect(classifyGuardCommand(warnCi)).toBe("warn");
    const ok = ["strict", "strict"];
    const revert = (i: number, text: string): string[] => ok.map((v, j) => (j === i ? classifyGuardCommand(text) : v));
    // each artifact reverted alone: the triple is neither fully flipped nor fully unflipped
    for (const triple of [
      revert(0, warnCi),
      revert(1, PIPELINE_TEXT.replace(/^.*node scripts\/check-budget-assertions\.mjs.*\n/m, "")),
      revert(1, PIPELINE_TEXT.replace(/(node scripts\/check-budget-assertions\.mjs)/, "$1 --warn")),
    ]) {
      expect(["strict", "strict"]).not.toEqual(triple);
      expect(["warn", "absent"]).not.toEqual(triple);
    }
    // the E11 predicate rejects the old step (name and flag), a continue-on-error and an `if`
    const base = steps("ci");
    const names = base.map((s) => s.name);
    const idx = names.indexOf("Budget assertion guard");
    const mutate = (patch: Partial<Step> & Record<string, unknown>) => base.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    expect(guardStepProblems(names, base)).toEqual([]);
    expect(guardStepProblems(names, mutate({ run: "node scripts/check-budget-assertions.mjs --warn" })).length).toBeGreaterThan(0);
    expect(guardStepProblems(names, mutate({ "continue-on-error": true })).length).toBeGreaterThan(0);
    expect(guardStepProblems(names, mutate({ if: "always()" })).length).toBeGreaterThan(0);
    const renamed = names.map((n, i) => (i === idx ? "Budget assertion guard (warn" + "-only)" : n));
    expect(guardStepProblems(renamed, base).length).toBeGreaterThan(0);
  });

  it("F-33: no stale non-blocking wording on a line that names the budget guard, in the files the flip touches", () => {
    const STALE = /warn[- ]only|exits 0 what(?:ever)/i;
    const NAMES_GUARD = /budget (assertion )?guard|check-budget-assertions/i;
    const files = [
      ".github/workflows/ci.yml",
      "scripts/check-budget-assertions.mjs",
      "scripts/__tests__/budget-assertions.test.mjs",
      "scripts/check-budget-assertions.mjs.AGENTS.md",
      "scripts/AGENTS.md",
      "scripts/__tests__/AGENTS.md",
      "scripts/__tests__/budget-assertions.test.mjs.AGENTS.md",
      "packages/shared/src/__tests__/ci-affected-selection-contract.test.ts",
      "packages/shared/src/__tests__/ci-affected-selection-contract.test.ts.AGENTS.md",
      ".github/workflows/AGENTS.md",
      "docs/ci.md",
      "docs/ci.agent.md",
    ];
    const hits: string[] = [];
    for (const rel of files) {
      fs.readFileSync(path.join(REPO_ROOT, rel), "utf8").split("\n").forEach((line, i) => {
        if (STALE.test(line) && NAMES_GUARD.test(line)) hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`);
      });
    }
    expect(hits).toEqual([]);
  });

  // change: pool-satellite-ci-jobs (test-plan #E14): the OS-pool jobs replace blender-real; the removed satellite jobs stay gone.
  it("E11: ci-result needs unit-macos, unit-windows and ci-scenarios, and no job sets continue-on-error", () => {
    expect(needsOf("ci-result")).toEqual(expect.arrayContaining(["unit-macos", "unit-windows", "ci-scenarios"]));
    for (const gone of ["blender-real", "music-pytest", "omni-pytest"]) {
      expect(Object.keys(CI.jobs)).not.toContain(gone);
      expect(needsOf("ci-result")).not.toContain(gone);
    }
    for (const [name, job] of Object.entries(CI.jobs)) expect(job, name).not.toHaveProperty("continue-on-error");
  });

  it("E108: ci.yml has no budget job, no test:budget and no RUN_BUDGET_TESTS (the nightly owns the lane)", () => {
    expect(Object.keys(CI.jobs)).not.toContain("budget");
    expect(CODE).not.toMatch(/test:budget/);
    expect(CODE).not.toMatch(/RUN_BUDGET_TESTS/);
    expect(CODE).not.toMatch(/budgetFiles/);
  });
});

describe("publish.yml release gate is the FULL suite", () => {
  const PUB = fs.readFileSync(path.join(REPO_ROOT, ".github", "workflows", "publish.yml"), "utf8");
  it("ci-checks runs `pnpm test` and no longer claims to mirror ci.yml's ci job", () => {
    const pub = parseYaml(PUB) as { jobs: Record<string, Job> };
    expect(pub.jobs["ci-checks"].steps?.map((s) => s.run ?? "").join("\n")).toMatch(/pnpm test/);
    expect(PUB).not.toMatch(/Mirrors `ci\.yml`'s `ci` job/);
  });
});

describe("ci.yml — slow tier is opt-in per path (purge-low-signal-tests: E13, E17, E20, E25)", () => {
  const selectRun = steps("select").find((s) => s.id === "select")?.run ?? "";
  /** The `node scripts/select-affected-tests.mjs …` command of one branch of the select step's if/elif chain. */
  const branch = (condition: RegExp): string => {
    const lines = selectRun.split("\n");
    const at = lines.findIndex((l) => condition.test(l));
    expect(at, `select step has a branch matching ${condition}`).toBeGreaterThanOrEqual(0);
    return lines[at + 1] ?? "";
  };

  it("E17: only the workflow_dispatch branch passes --include-slow-tier", () => {
    expect(branch(/^\s*if \[ "\$EVENT" = "workflow_dispatch"/)).toMatch(/--full --include-slow-tier\b/);
    expect(branch(/FULL_LABEL/)).not.toMatch(/--include-slow-tier/);
    expect(branch(/"\$EVENT" = "pull_request"/)).not.toMatch(/--include-slow-tier/);
    const flagLines = selectRun.split("\n").filter((l) => /--include-slow-tier/.test(l));
    expect(flagLines).toHaveLength(1);
  });

  it("E17: no workflow other than ci.yml (dispatch) and nightly-tests.yml passes --include-slow-tier", () => {
    const dir = path.join(REPO_ROOT, ".github", "workflows");
    const offenders = fs
      .readdirSync(dir)
      .filter((f) => /\.ya?ml$/.test(f) && !["ci.yml", "nightly-tests.yml"].includes(f))
      .filter((f) => fs.readFileSync(path.join(dir, f), "utf8").split("\n").some((l) => !/^\s*#/.test(l) && /--include-slow-tier/.test(l)));
    expect(offenders).toEqual([]);
  });

  it("E20: the ci:full label path resolves the diff (--full with --base origin/$BASE_REF and --merge-base)", () => {
    const cmd = branch(/FULL_LABEL/);
    expect(cmd).toMatch(/--full\b/);
    expect(cmd).toContain('--base "origin/$BASE_REF"');
    expect(cmd).toMatch(/--merge-base\b/);
  });

  it("E13: the unit shard's vitest step sets the lane switch and keeps both its branches", () => {
    const step = steps("unit").find((s) => s.name === "vitest (assigned files)") as (Step & { env?: Record<string, string> }) | undefined;
    expect(step, "unit shard has a `vitest (assigned files)` step").toBeDefined();
    expect(step?.env?.["RUN_SLOW_TESTS"]).toBe("1");
    expect(step?.run).toContain('"${FILES[@]}"');
    expect(step?.run).toContain("--shard=${{ matrix.shard }}/4");
  });

  // change: enforce-plugin-boundary-in-ci (test-plan E28, design D1/D3)
  it("E28: the unit vitest step sets PLUGIN_BOUNDARY_STRICT only on push", () => {
    const step = steps("unit").find((s) => s.name === "vitest (assigned files)") as (Step & { env?: Record<string, string> }) | undefined;
    expect(step?.env?.["PLUGIN_BOUNDARY_STRICT"]).toBe("${{ github.event_name == 'push' && '1' || '' }}");
    for (const [name, job] of Object.entries(CI.jobs)) {
      const others = (job.steps ?? []).filter((s) => !(name === "unit" && s.name === "vitest (assigned files)"));
      expect(JSON.stringify(others), name).not.toMatch(/PLUGIN_BOUNDARY_STRICT/);
    }
  });

  it("E28: on pull requests only, a shard running the real-tree wrapper (or unenumerated) fetches the base and sets PLUGIN_BOUNDARY_BASE", () => {
    const list = steps("unit");
    const i = list.findIndex((s) => /PLUGIN_BOUNDARY_BASE/.test(s.run ?? ""));
    expect(i, "a unit step sets PLUGIN_BOUNDARY_BASE").toBeGreaterThan(-1);
    const step = list[i];
    expect(step.if).toContain("github.event_name == 'pull_request'");
    expect(step.run).toContain('[ "${{ steps.shard.outputs.enumerated }}" != "true" ]');
    expect(step.run).toContain("scripts/__tests__/plugin-boundary-real-tree.test.mjs' assigned.txt");
    // Pinned to the merge commit's first parent (the snapshot this tree was built from), never the moving tip.
    expect(step.run).toContain("git cat-file -p HEAD | awk '/^parent /{print $2; exit}'");
    expect(step.run).toContain('git fetch --no-tags --depth=1 origin "$BASE_SHA"');
    expect(step.run).toContain('echo "PLUGIN_BOUNDARY_BASE=${BASE_SHA}" >> "$GITHUB_ENV"');
    expect(step.run).not.toMatch(/BASE_REF/);
    expect(i).toBeLessThan(list.findIndex((s) => s.name === "vitest (assigned files)"));
    expect(CODE.match(/PLUGIN_BOUNDARY_BASE/g)).toHaveLength(1);
  });

  it("E13: no other ci.yml job sets the lane switch", () => {
    for (const [name, job] of Object.entries(CI.jobs)) {
      if (name === "unit") continue;
      const text = JSON.stringify(job);
      expect(text, name).not.toMatch(/RUN_SLOW_TESTS/);
    }
  });

  it("E25: the ci job runs `node scripts/check-slow-tier-lane.mjs` after the budget lane check, blocking", () => {
    const list = steps("ci");
    const lane = list.findIndex((s) => s.run?.trim() === "node scripts/check-budget-lane.mjs");
    const slow = list.findIndex((s) => s.run?.trim() === "node scripts/check-slow-tier-lane.mjs");
    expect(lane).toBeGreaterThanOrEqual(0);
    expect(slow).toBeGreaterThan(lane);
    expect(list[slow]).not.toHaveProperty("continue-on-error");
  });
});

// change: pool-satellite-ci-jobs (test-plan #E14, #E15; design D3, D4)
describe("ci.yml — macOS / Windows OS pool (E14)", () => {
  /** Manifest package → vitest project; ticket-cycle-extension joined with change: add-ticket-handling-tool. */
  const OS_POOL = [
    ["packages/blender", "@blackbelt-technology/pi-dashboard-blender"],
    ["packages/ticket-cycle-extension", "@blackbelt-technology/pi-dashboard-ticket-cycle-extension"],
  ] as const;

  for (const [job, os] of [["unit-macos", "macos-latest"], ["unit-windows", "windows-latest"]] as const) {
    it(`${job}: gated at job level on select's os_pool, 45 min, no RUN_SLOW_TESTS, no default shell`, () => {
      const j = CI.jobs[job];
      expect(j, job).toBeDefined();
      expect(needsOf(job)).toEqual(["select"]);
      expect(j.if).toBe("needs.select.outputs.os_pool == 'true'");
      expect(j["runs-on"]).toBe(os);
      expect(j["timeout-minutes"]).toBe(45);
      expect(j.env?.NODE_OPTIONS).toBe("--max-old-space-size=6144");
      expect(j).not.toHaveProperty("defaults");
      expect(JSON.stringify(j)).not.toMatch(/RUN_SLOW_TESTS/);
      expect(JSON.stringify(j)).not.toMatch(/"shell"/);
    });

    it(`${job}: downloads test-selection, reads the os-pool assignment, runs vitest directly, verifies, uploads always`, () => {
      const list = steps(job);
      expect(list.find((s) => s.uses?.startsWith("actions/download-artifact@"))?.with?.name).toBe("test-selection");
      expect(runs(job)).toContain("node scripts/test-selection/assigned.mjs selection.json os-pool assigned.txt");
      const vitest = list.find((s) => /node_modules\/vitest\/vitest\.mjs/.test(s.run ?? ""));
      expect(vitest?.run).toContain(`'run',${OS_POOL.flatMap(([, name]) => ["'--project'", `'${name}'`]).join(",")},...files`);
      expect(vitest?.run).toContain("readFileSync('assigned.txt'");
      expect(vitest?.env?.BLENDER_WASM_E2E).toBe("1");
      expect(runs(job)).not.toMatch(/test:parallel/);
      expect(runs(job)).toContain("verify-executed.mjs selection.json os-pool test-results/vitest.json");
      const upload = list.find((s) => s.uses?.startsWith("actions/upload-artifact@"));
      expect(upload?.if).toMatch(/always\(\)/);
    });
  }

  // A job killed by its own timeout lost its log. See change: fix-ci-hang-and-e95.
  it("unit-windows: vitest runs under a deadline shorter than the job's", () => {
    const vitest = steps("unit-windows").find((s) => /node_modules\/vitest\/vitest\.mjs/.test(s.run ?? ""));
    const minutes = Number(/^node scripts\/test-selection\/with-deadline\.mjs (\d+) node /.exec(vitest?.run ?? "")?.[1]);
    expect(minutes).toBeGreaterThan(0);
    expect(minutes).toBeLessThan(Number(CI.jobs["unit-windows"]["timeout-minutes"]) - 10);
  });

  it("the OS-pool manifest's packages match the --project the jobs run", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "scripts/test-selection/os-pool.json"), "utf8"));
    expect(manifest.packages).toEqual(OS_POOL.map(([dir]) => dir));
    for (const [dir, name] of OS_POOL) {
      const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, dir, "package.json"), "utf8"));
      expect(pkg.name).toBe(name);
    }
  });
});

describe("ci.yml — unit shards host the Blender real suites (E15, Blender half)", () => {
  it("the pool step sets blender=true on a packages/blender/ file or an unenumerated selection", () => {
    const pool = steps("unit").find((s) => s.id === "pool");
    expect(pool?.if).toBe("steps.shard.outputs.empty != 'true'");
    expect(pool?.run).toContain("grep -q '^packages/blender/' assigned.txt");
    expect(pool?.run).toContain('echo "blender=true" >> "$GITHUB_OUTPUT"');
    expect(pool?.run).toContain("UNENUMERATED=${{ steps.shard.outputs.enumerated != 'true' }}");
  });

  it("both Blender runtime cache steps are gated on the pool's blender flag", () => {
    const list = steps("unit");
    const locate = list.find((s) => s.name === "Locate the runtime cache");
    expect(locate?.if).toBe("steps.pool.outputs.blender == 'true'");
    expect(locate?.run).toContain("pi-blender-wasm-test-cache");
    const cache = list.find((s) => s.uses?.startsWith("actions/cache@") && String(s.with?.key).startsWith("blender-wasm-"));
    expect(cache?.if).toBe("steps.pool.outputs.blender == 'true'");
  });

  it("the vitest step sets BLENDER_WASM_E2E=1", () => {
    expect(steps("unit").find((s) => s.name === "vitest (assigned files)")?.env?.BLENDER_WASM_E2E).toBe("1");
  });
});

// change: prevent-flaky-tests (design decision 4; test-plan E22)
describe("ci.yml — pull request rerun of a unit shard (E22)", () => {
  const list = steps("unit");
  const tests = list.findIndex((s) => s.name === "vitest (assigned files)");
  const isRecord = (s: Step) => s.with?.path === "rerun-record.json";

  it("the rerun is in the same step as the tests, after them, and only on pull requests", () => {
    const lines = (list[tests].run ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
    expect(lines.filter((l) => l.includes("pnpm run test:parallel"))).toEqual([
      expect.stringMatching(/\|\| code=\$\?$/),
      expect.stringMatching(/\|\| code=\$\?$/),
    ]);
    expect(lines.slice(-2)).toEqual([
      'if [ "${{ github.event_name }}" != "pull_request" ]; then exit "$code"; fi',
      'node scripts/rerun-failed-tests.mjs --pull-request --shard ${{ matrix.shard }} --exit-code "$code"',
    ]);
    expect(CODE.match(/rerun-failed-tests\.mjs --pull-request/g)).toHaveLength(1);
  });

  it("uploads an incomplete record before the tests and the final one always after", () => {
    const uploads = list.flatMap((s, i) => (isRecord(s) ? [i] : []));
    expect(uploads).toHaveLength(2);
    expect(uploads[0]).toBeLessThan(tests);
    expect(uploads[1]).toBeGreaterThan(tests);
    expect(list[uploads[0] - 1].run).toContain("rerun-failed-tests.mjs --start-record");
    const condition = "github.event_name == 'pull_request' && steps.shard.outputs.empty != 'true'";
    expect(list[uploads[0]].if).toBe(condition);
    expect(list[uploads[1]].if).toBe(`always() && ${condition}`);
    for (const i of uploads) {
      expect(list[i].with).toMatchObject({
        name: "rerun-record-unit-${{ matrix.shard }}-attempt-${{ github.run_attempt }}",
        "retention-days": 90,
        overwrite: true,
      });
      expect(list[i]).not.toHaveProperty("continue-on-error");
    }
  });

  it("ci-result reads the records on pull requests, one folder per artifact, and knows the event", () => {
    const download = steps("ci-result").find((s) => s.with?.pattern === "rerun-record-unit-*");
    expect(download?.if).toBe("github.event_name == 'pull_request'");
    expect(download?.with).not.toHaveProperty("merge-multiple");
    const check = steps("ci-result").find((s) => /check-result\.mjs/.test(s.run ?? ""));
    expect(check?.run).toContain(`check-result.mjs selection.json ${download?.with?.path}`);
    expect(check?.env?.EVENT_NAME).toBe("${{ github.event_name }}");
  });
});

// change: prevent-flaky-tests (design decision 5; test-plan E30)
describe("ci.yml — stress check of changed unit tests (E30)", () => {
  const job = CI.jobs.stress as Job & { permissions?: Record<string, string> };

  it("runs only on pull requests, reports to ci-result, and ends within 25 minutes", () => {
    expect(job.if).toBe("github.event_name == 'pull_request'");
    expect(needsOf("stress")).toEqual(["select"]);
    expect(needsOf("ci-result")).toContain("stress");
    expect(job["timeout-minutes"]).toBe(25);
    expect(job).not.toHaveProperty("continue-on-error");
    for (const s of steps("stress")) expect(s).not.toHaveProperty("continue-on-error");
  });

  it("may read the code and the pull request, nothing else; only the planning step gets the token", () => {
    expect(job.permissions).toEqual({ contents: "read", "pull-requests": "read" });
    const withToken = steps("stress").filter((s) => JSON.stringify(s).includes("github.token"));
    expect(withToken.map((s) => s.id)).toEqual(["plan"]);
    expect(withToken[0].env?.PR_NUMBER).toBe("${{ github.event.pull_request.number }}");
  });

  it("decides first, then runs, and uploads the vitest reports in any case", () => {
    const list = steps("stress");
    const plan = list.findIndex((s) => s.id === "plan");
    expect(list[plan].run).toBe("node scripts/stress-tests.mjs --plan --selection selection.json");
    expect(list[plan]).not.toHaveProperty("if");
    for (const s of list.slice(plan + 1)) expect(s.if).toContain("steps.plan.outputs.work == 'true'");
    // Calibrated (task 4.15): a failed round fails the check, so `--report-only` must not come back.
    expect(runs("stress")).toMatch(/node scripts\/stress-tests\.mjs --selection selection\.json\n?$/);
    const upload = list.at(-1);
    expect(upload?.uses).toMatch(/^actions\/upload-artifact@/);
    expect(upload?.if).toMatch(/^always\(\)/);
    expect(upload?.with).toMatchObject({ name: "vitest-report-stress", path: "test-results/stress" });
  });
});
