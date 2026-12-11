/**
 * Golden (SEAM-G): this repository's own `.pi/openspec-pipeline.json` resolves to exactly the
 * literal table below (the values the skills hard-code today — coupling-inventory §4), and the
 * real CLI accepts it. See change: add-portable-openspec-pipeline (test-plan #S46, #S47).
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { toJsonSchema } from "../schema.ts";
import { HASH_RE, cfg, tmpDir } from "./helpers/config-fixture.ts";
import { REPO_ROOT, ensureDist, runCli } from "./helpers/dist.ts";

const home = tmpDir("osp-golden-home-");
afterAll(() => fs.rmSync(home, { recursive: true, force: true }));
beforeAll(() => ensureDist());

const resolvedRepo = () => {
  const r = cfg({ root: REPO_ROOT, home }, ["--json"], REPO_ROOT);
  expect(r.stderr).toBe("");
  expect(r.code).toBe(0);
  return JSON.parse(r.stdout);
};

describe("S46 this repo's resolved config", () => {
  it("equals the literal table", () => {
    const c = resolvedRepo();
    expect(c.git).toMatchObject({
      remote: "origin",
      baseBranch: "develop",
      baseRef: "origin/develop",
      integrate: "merge",
      pushInPlace: false,
      branchTemplate: "os/{change}",
      commitTemplate: "feat({change}): {summary}",
      conflictRecipes: [
        { glob: "**/AGENTS.md", strategy: "checkout-base-then-reapply" },
        { glob: "pnpm-lock.yaml", strategy: "theirs", then: "pnpm install --lockfile-only" },
      ],
    });
    expect(c.isolation).toEqual({ mode: "worktree", worktreeDir: ".worktrees", worktreePrefix: "os-" });
    expect(c.openspec).toEqual({
      changesDir: "openspec/changes",
      archiveDir: "openspec/changes/archive",
      specsDir: "openspec/specs",
    });
    expect(c.tests.framework).toBe("vitest");
    expect(c.tests.levels).toEqual({
      L1: { glob: "packages/*/**/__tests__/*.test.ts", cmd: "npm test", needsHarness: false, category: "L1" },
      L2: { glob: "qa/tests/*.{sh,ps1}", cmd: null, needsHarness: false, category: "L2" },
      L3: { glob: "tests/e2e/*.spec.ts", cmd: "PW_E2E_USE_RUNNING=1 npm run test:e2e", needsHarness: true, category: "L3" },
      electron: { glob: ".github/workflows/{ci-electron,_electron-build}.yml", cmd: null, needsHarness: false, category: "electron" },
      ci: { glob: ".github/workflows/ci.yml", cmd: null, needsHarness: false, category: "ci" },
      android: { glob: "packages/gemini-bridge-android/**/src/test/**/*Test.kt", cmd: "cd packages/gemini-bridge-android && ./gradlew :core:test", needsHarness: false, category: "L1" },
    });
    expect(c.harness).toEqual({
      enabled: true,
      up: "docker/test-up.sh -d --build",
      down: "docker/test-down.sh",
      stateFile: ".pi-test-harness.json",
      portKey: "dashboardPort",
    });
    expect(c.verify).toEqual({ test: "npm test", build: "npm run build", failPattern: "FAIL|Error|✗|✘" });
    expect(c.gates.enforcers).toEqual([
      "node scripts/check-conventions.mjs --base {baseRef}",
      "node scripts/check-plugin-boundary.mjs",
      "node scripts/check-subagent-boundary.mjs",
      "node scripts/check-flows-boundary.mjs",
      "node scripts/check-client-sinks.mjs",
      "node scripts/dox-byte-gate.mjs",
      "node scripts/i18n-lint.mjs --strict",
      "node scripts/i18n-parity.mjs",
      "node scripts/knip-config.mjs",
      "node scripts/knip-ratchet.mjs",
      "node scripts/knip-ratchet.mjs --check-baseline-diff {baseRef}",
      "node scripts/check-budget-assertions.mjs",
    ]);
    expect(c.gates.codeql).toEqual({
      enabled: true,
      cmd: "npm run codeql -- --json",
      script: "node scripts/codeql-local.mjs",
      baselineFile: "codeql-baseline.json",
    });
    expect(c.gates.deps).toEqual({ enabled: true });
    expect(c.gates.specCollateral).toBe("node scripts/spec-collateral.mjs --change {change}");
    expect(c.gates.staleChangeDirs).toBe(true);
    expect(c.review.local).toEqual({
      enabled: true,
      model: "@review",
      agent: "CodeReviewer",
      rubricPath: "packages/eng-disciplines/.pi/skills/review-code/SKILL.md",
      rubricPathSource: "config",
      timeoutMs: 900000,
      maxRounds: 2,
    });
    expect(c.review.planModels).toEqual(["@propose-review-1"]);
    expect(c.review.remote).toEqual({
      engine: "coderabbit",
      enabled: true,
      botLogins: ["coderabbitai", "coderabbit[bot]", "coderabbitai[bot]"],
    });
    expect(c.forge).toEqual({
      kind: "github",
      cli: "gh",
      pr: true,
      mergeStrategy: "squash",
      deleteBranch: true,
      ciTools: {
        listRuns: ".pi/skills/ci-troubleshoot/scripts/list-recent-runs.ts",
        showFailedRun: ".pi/skills/ci-troubleshoot/scripts/show-failed-run.ts",
      },
    });
    expect(c.mockups).toEqual({ enabled: true, indexFile: "mockups/AGENTS.md", cli: "node packages/mockup-loop/src/mock-site/cli.mjs" });
    expect(c.dashboard).toEqual({ url: null });
    expect(c.interactive).toEqual({ minBriefChars: 240 });
    expect(c.defer.legacyKeywords).toEqual(["qa", "manual", "verify", "smoke", "e2e", "acceptance", "test by hand"]);
    expect(c.postShip).toEqual({ faqMine: { envFlag: "RUN_FAQ_MINE" } });
  });

  it("every path the config points at exists in the repo", () => {
    const c = resolvedRepo();
    for (const rel of [
      c.review.local.rubricPath,
      c.forge.ciTools.listRuns,
      c.forge.ciTools.showFailedRun,
      c.mockups.indexFile,
      "docker/test-up.sh",
      "docker/test-down.sh",
      "scripts/codeql-local.mjs",
      "scripts/spec-collateral.mjs",
      ...c.gates.enforcers.map((e: string) => e.split(" ")[1]),
    ]) {
      expect(fs.existsSync(path.join(REPO_ROOT, rel)), rel).toBe(true);
    }
  });
});

describe("S47 repo config valid", () => {
  it("`config --json` (real CLI) exits 0 with a 64-hex commandsHash; the file only uses schema keys", () => {
    const r = runCli(["config", "--json"], { cwd: REPO_ROOT, env: { ...process.env, HOME: home } });
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.commandsHash).toMatch(HASH_RE);
    expect(out.configHash).toMatch(HASH_RE);

    const raw = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, ".pi", "openspec-pipeline.json"), "utf8"));
    const schema = toJsonSchema() as { properties: Record<string, unknown> };
    for (const k of Object.keys(raw)) expect(Object.keys(schema.properties)).toContain(k);
  });
});
