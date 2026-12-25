/**
 * Affected-test selector — diff, CLI, shard self-verification and the
 * `ci-result` aggregate (change: speed-up-ci-affected-tests).
 *
 * Temporary git repos follow `lint-harness-scoping.test.mjs`; the CLI is run
 * as a child process, the way ci.yml runs it. test-plan rows E20, E21, E32,
 * X2–X8.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

import { loadData, osPoolFlag, renderSummary } from "../select-affected-tests.mjs";
import { assignment } from "../test-selection/assigned.mjs";
import { checkResult } from "../test-selection/check-result.mjs";
import { decide } from "../test-selection/decide.mjs";
import { changedFiles, resolveDiff } from "../test-selection/git-diff.mjs";
import { summarizeReports } from "../test-selection/nightly-report.mjs";
import { assignedFor, verifyExecuted } from "../test-selection/verify-executed.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CLI = path.join(repoRoot, "scripts", "select-affected-tests.mjs");
const scratch = [];
afterAll(() => {
  for (const d of scratch) fs.rmSync(d, { recursive: true, force: true });
});

function tmpDir(prefix) {
  const d = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix));
  scratch.push(d);
  return d;
}

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

/** A temp repo with packages/p/src/a.ts + a fixture, one commit. */
function fixtureRepo() {
  const d = tmpDir("sel-repo-");
  git(d, "init", "-q", "-b", "main");
  git(d, "config", "user.email", "t@example.com");
  git(d, "config", "user.name", "t");
  git(d, "config", "commit.gpgsign", "false");
  fs.mkdirSync(path.join(d, "packages/p/src"), { recursive: true });
  fs.mkdirSync(path.join(d, "packages/p/fixtures"), { recursive: true });
  fs.writeFileSync(path.join(d, "packages/p/src/a.ts"), "export const a = 1;\n");
  fs.writeFileSync(path.join(d, "packages/p/fixtures/f.json"), "{}\n");
  git(d, "add", "-A");
  git(d, "commit", "-q", "-m", "base");
  return d;
}

function runCli(cwd, args, env = {}) {
  const summary = path.join(tmpDir("sel-sum-"), "summary.md");
  execFileSync(process.execPath, [CLI, ...args, "--cwd", cwd, "--out", "selection.json"], {
    cwd,
    env: { ...process.env, GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: "", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  return {
    selection: JSON.parse(fs.readFileSync(path.join(cwd, "selection.json"), "utf8")),
    summary: fs.readFileSync(summary, "utf8"),
  };
}

describe("diff without rename detection (E20, E21)", () => {
  it("E20: a rename counts both the old and the new path", () => {
    const d = fixtureRepo();
    const base = git(d, "rev-parse", "HEAD");
    git(d, "mv", "packages/p/src/a.ts", "packages/p/src/b.ts");
    git(d, "commit", "-q", "-m", "rename");
    expect(changedFiles(base, "HEAD", d)).toEqual(["packages/p/src/a.ts", "packages/p/src/b.ts"]);
  });

  it("E21: a deletion counts, and fires the package fallback", () => {
    const d = fixtureRepo();
    const base = git(d, "rev-parse", "HEAD");
    git(d, "rm", "-q", "packages/p/fixtures/f.json");
    git(d, "commit", "-q", "-m", "delete");
    const diff = resolveDiff({ base, cwd: d });
    expect(diff.changed).toEqual(["packages/p/fixtures/f.json"]);
    const pt = "packages/p/src/__tests__/p.test.ts";
    const sel = decide({
      changed: diff.changed,
      index: { tests: { [pt]: { deps: ["packages/p/src/a.ts"], phase: "parallel", locations: [], gated: false } } },
      data: { triggers: {}, coveredElsewhere: [], slowTier: [] },
    });
    expect(sel.selected[pt]).toBe("package-fallback");
  });

  it("a pull request diffs from the merge-base, not the moving base tip", () => {
    const d = fixtureRepo();
    git(d, "checkout", "-q", "-b", "feature");
    fs.writeFileSync(path.join(d, "packages/p/src/feature.ts"), "x\n");
    git(d, "add", "-A");
    git(d, "commit", "-q", "-m", "feature");
    git(d, "checkout", "-q", "main");
    fs.writeFileSync(path.join(d, "packages/p/src/main-only.ts"), "y\n");
    git(d, "add", "-A");
    git(d, "commit", "-q", "-m", "main moves");
    git(d, "checkout", "-q", "feature");
    expect(resolveDiff({ base: "main", cwd: d, mergeBase: true }).changed).toEqual(["packages/p/src/feature.ts"]);
  });
});

describe("base resolution fails safe to full (X3–X5)", () => {
  it("X3: the all-zero push base is full", () => {
    const d = fixtureRepo();
    const { selection } = runCli(d, ["--base", "0000000000000000000000000000000000000000"]);
    expect(selection.mode).toBe("full");
    expect(selection.reason).toMatch(/all-zero/);
  });

  it("X4: a base that is not an ancestor of head (force-push) is full, reason names ancestry", () => {
    const d = fixtureRepo();
    git(d, "checkout", "-q", "--orphan", "orphan");
    fs.writeFileSync(path.join(d, "orphan.txt"), "o\n");
    git(d, "add", "-A");
    git(d, "commit", "-q", "-m", "orphan");
    const orphan = git(d, "rev-parse", "HEAD");
    git(d, "checkout", "-q", "main");
    const { selection } = runCli(d, ["--base", orphan]);
    expect(selection.mode).toBe("full");
    expect(selection.reason).toMatch(/ancestor/);
  });

  it("X5: a missing base ref is full and the reason names it", () => {
    const d = fixtureRepo();
    const { selection } = runCli(d, ["--base", "deadbeef"]);
    expect(selection.mode).toBe("full");
    expect(selection.reason).toContain("deadbeef");
  });
});

describe("internal errors fall back to full (X2)", () => {
  it("X2: a forced throw exits 0 with mode full and the error in the reason", () => {
    const d = fixtureRepo();
    const { selection, summary } = runCli(d, ["--full"], { SELECT_AFFECTED_TEST_THROW: "1" });
    expect(selection.mode).toBe("full");
    expect(selection.enumerated).toBe(false);
    expect(selection.reason).toContain("SELECT_AFFECTED_TEST_THROW");
    expect(summary).toContain("NOT enumerated");
  });

  it("an unknown argument still writes a full selection and exits 0", () => {
    const d = fixtureRepo();
    const { selection } = runCli(d, ["--bogus"]);
    expect(selection.mode).toBe("full");
    expect(selection.reason).toContain("--bogus");
  });
});

describe("selection data must load, or the run is full (review B1)", () => {
  function dataDir(files) {
    const d = tmpDir("sel-data-");
    for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(d, name), body);
    return d;
  }
  const good = { "triggers.json": "{}", "covered-elsewhere.json": "[]", "slow-tier.json": "[]", "trigger-only.json": "[]", "os-pool.json": "{}" };

  it("loads valid data, and a missing timings file is tolerated (it only balances shards)", () => {
    expect(loadData(dataDir(good))).toEqual({ triggers: {}, coveredElsewhere: [], slowTier: [], triggerOnly: [], osPool: {} });
  });

  it("X3: a missing trigger-only.json throws naming it, and the CLI falls back to full (fail open)", () => {
    const { "trigger-only.json": _gone, ...noTriggerOnly } = good;
    const dir = dataDir(noTriggerOnly);
    expect(() => loadData(dir)).toThrow(/trigger-only\.json/);
    expect(() => loadData(dataDir({ ...good, "trigger-only.json": "{}" }))).toThrow(/trigger-only\.json/);
    const d = fixtureRepo();
    const base = git(d, "rev-parse", "HEAD");
    const { selection } = runCli(d, ["--base", base], { SELECT_AFFECTED_DATA_DIR: dir });
    expect(selection.mode).toBe("full");
    expect(selection.reason).toContain("trigger-only.json");
  });

  it("throws naming a missing or malformed rule file", () => {
    expect(() => loadData(dataDir({ ...good, "triggers.json": "{not json" }))).toThrow(/triggers\.json/);
    const { "slow-tier.json": _gone, ...noSlow } = good;
    expect(() => loadData(dataDir(noSlow))).toThrow(/slow-tier\.json/);
    expect(() => loadData(dataDir({ ...good, "covered-elsewhere.json": "{}" }))).toThrow(/covered-elsewhere\.json/);
  });

  it("the CLI turns a malformed rule file into mode full naming it, still enumerated", () => {
    const d = fixtureRepo();
    const base = git(d, "rev-parse", "HEAD");
    const bad = dataDir({ ...good, "triggers.json": "{not json" });
    const { selection } = runCli(d, ["--base", base], { SELECT_AFFECTED_DATA_DIR: bad });
    expect(selection.mode).toBe("full");
    expect(selection.reason).toContain("triggers.json");
  });
});

describe("every selection is auditable (E32)", () => {
  it("E32: the summary carries mode, reason, every layer count and each listed file; the JSON carries layers and shards", () => {
    const tests = {
      "packages/p/src/__tests__/g.test.ts": { deps: ["packages/p/src/a.ts", "packages/q/src/open.ts"], phase: "parallel", locations: [], gated: false },
      "packages/z/src/__tests__/z.test.ts": { deps: [], phase: "parallel", locations: [], gated: false },
      "scripts/__tests__/async-semantics-mutation.test.mjs": { deps: ["packages/p/src/a.ts"], phase: "parallel", locations: [], gated: false },
    };
    const affected = decide({
      changed: ["packages/p/src/a.ts"],
      index: {
        tests,
        openModules: ["packages/q/src/open.ts"],
        leafErrors: [["packages/client/src/components/editor-pane/monaco-setup.ts", "Failed to resolve entry"]],
      },
      data: { triggers: {}, coveredElsewhere: [], slowTier: ["scripts/__tests__/async-semantics-mutation.test.mjs"] },
    });
    const md = renderSummary(affected);
    expect(md).toContain("`affected`");
    expect(md).toContain(affected.reason);
    for (const layer of ["global", "graph", "open edge", "always-run", "path literal", "package fallback", "trigger map", "slow-tier deselections", "trigger-only skips"]) {
      expect(md).toContain(`| ${layer} |`);
    }
    expect(md).toContain("monaco-setup.ts");
    expect(md).toContain("packages/q/src/open.ts");
    expect(md).toContain("async-semantics-mutation.test.mjs");
    expect(md).toMatch(/no timing data/);
    expect(affected.selected["packages/p/src/__tests__/g.test.ts"]).toBe("graph");
    expect(affected.shards.flat()).toContain("packages/p/src/__tests__/g.test.ts");

    const unmapped = decide({ changed: ["weird-root.bin"], index: { tests }, data: { triggers: {}, coveredElsewhere: [], slowTier: [] } });
    const md2 = renderSummary(unmapped);
    expect(md2).toContain("`full`");
    expect(md2).toContain("weird-root.bin");
  });
});

describe("trigger-only tests skip the always-run layer (E23, E24, E27)", () => {
  const T = "scripts/__tests__/t.test.mjs";
  const U = "scripts/__tests__/u.test.mjs";
  const V = "scripts/__tests__/v.test.mjs";
  const tests = {
    [T]: { deps: [], phase: "parallel", locations: [], gated: false },
    [U]: { deps: [], phase: "parallel", locations: [], gated: false },
    [V]: { deps: [], phase: "parallel", locations: [], gated: false },
  };
  const data = { triggers: { "packages/**": [T] }, coveredElsewhere: ["docs", "openspec"], slowTier: [], triggerOnly: [T] };
  const run = (changed, extra = {}) => decide({ changed, index: { tests }, data, ...extra });

  it("E23: a trigger-only test runs only when another layer selects it", () => {
    const docs = run(["docs/x.md"]);
    expect(docs.selected[T]).toBeUndefined();
    expect(docs.triggerOnlySkipped).toEqual([T]);

    const plugin = run(["packages/goal-plugin/src/index.tsx"]);
    expect(plugin.selected[T]).toBe("trigger-map");
    expect(plugin.triggerOnlySkipped).toEqual([]);

    const self = run([T]);
    expect(self.selected[T]).toBeDefined();
    expect(self.triggerOnlySkipped).toEqual([]);

    const full = run(["docs/x.md"], { forceFull: "--full requested" });
    expect(full.selected[T]).toBe("full");
    expect(full.triggerOnlySkipped).toEqual([]);
  });

  it("E24: a no-dep test not on the list still runs on every diff", () => {
    const sel = run(["openspec/changes/x/proposal.md"]);
    expect(sel.mode).toBe("affected");
    expect(sel.selected[U]).toBe("always");
  });

  it("inline data without triggerOnly keeps the always-run layer unchanged", () => {
    const { triggerOnly: _t, ...legacy } = data;
    const sel = decide({ changed: ["docs/x.md"], index: { tests }, data: legacy });
    expect(sel.selected[T]).toBe("always");
    expect(sel.triggerOnlySkipped).toEqual([]);
  });

  it("E27: the summary counts trigger-only skips and the selection JSON lists them", () => {
    const sel = decide({ changed: ["docs/x.md"], index: { tests }, data: { ...data, triggerOnly: [T, V] } });
    expect(sel.triggerOnlySkipped).toEqual([T, V]);
    expect(sel.counts.triggerOnlySkipped).toBe(2);
    const summary = path.join(tmpDir("sel-sum-"), "summary.md");
    fs.writeFileSync(summary, renderSummary(sel));
    const md = fs.readFileSync(summary, "utf8");
    expect(md).toContain("| trigger-only skips | 2 |");
    expect(md).toContain(T);
    expect(md).toContain(V);
    expect(JSON.parse(JSON.stringify(sel)).triggerOnlySkipped).toEqual([T, V]);
  });
});

describe("shard self-verification (X6, X7)", () => {
  const root = "/repo";
  const report = (names) => ({ testResults: names.map((n) => ({ name: path.join(root, n) })) });

  it("X6: an assigned file missing from the report fails and is named", () => {
    const r = verifyExecuted(["a.test.ts", "b.test.ts"], report(["a.test.ts"]), root);
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(["b.test.ts"]);
    expect(r.message).toContain("b.test.ts");
  });

  it("an exact match passes", () => {
    expect(verifyExecuted(["a.test.ts", "b.test.ts"], report(["b.test.ts", "a.test.ts"]), root).ok).toBe(true);
  });

  it("a missing report with assigned files fails", () => {
    expect(verifyExecuted(["a.test.ts"], null, root).ok).toBe(false);
  });

  it("review B4: an unenumerated (fallback) shard still requires a non-empty report", () => {
    const d = tmpDir("sel-verify-un-");
    const selPath = path.join(d, "selection.json");
    fs.writeFileSync(selPath, JSON.stringify({ enumerated: false, shards: [[], [], [], []], realProcess: [], ciScenariosFiles: [] }));
    const verify = path.join(repoRoot, "scripts/test-selection/verify-executed.mjs");
    const rep = path.join(d, "report.json");
    expect(() => execFileSync(process.execPath, [verify, selPath, "unit-1", rep], { cwd: d, stdio: "pipe" })).toThrow();
    fs.writeFileSync(rep, JSON.stringify({ testResults: [] }));
    expect(() => execFileSync(process.execPath, [verify, selPath, "unit-1", rep], { cwd: d, stdio: "pipe" })).toThrow();
    fs.writeFileSync(rep, JSON.stringify({ testResults: [{ name: path.join(d, "a.test.ts") }] }));
    expect(() => execFileSync(process.execPath, [verify, selPath, "unit-1", rep], { cwd: d, stdio: "pipe" })).not.toThrow();
  });

  it("X7: an empty assignment passes without any report", () => {
    expect(verifyExecuted([], null, root).ok).toBe(true);
  });

  it("job keys map to shards, real-process and packaging scenarios", () => {
    const sel = { shards: [["s1"], ["s2"], [], []], realProcess: ["rp"], ciScenariosFiles: ["cs"] };
    expect(assignedFor(sel, "unit-2")).toEqual(["s2"]);
    expect(assignedFor(sel, "real-process")).toEqual(["rp"]);
    expect(assignedFor(sel, "ci-scenarios")).toEqual(["cs"]);
  });

  it("the CLI exits non-zero on a missing file and 0 on an exact match", () => {
    const d = tmpDir("sel-verify-");
    const selPath = path.join(d, "selection.json");
    fs.writeFileSync(selPath, JSON.stringify({ shards: [["a.test.ts", "b.test.ts"], [], [], []], realProcess: [], ciScenariosFiles: [] }));
    const rep = path.join(d, "report.json");
    const verify = path.join(repoRoot, "scripts/test-selection/verify-executed.mjs");
    fs.writeFileSync(rep, JSON.stringify({ testResults: [{ name: path.join(d, "a.test.ts") }] }));
    expect(() => execFileSync(process.execPath, [verify, selPath, "unit-1", rep], { cwd: d, stdio: "pipe" })).toThrow();
    fs.writeFileSync(rep, JSON.stringify({ testResults: [{ name: path.join(d, "a.test.ts") }, { name: path.join(d, "b.test.ts") }] }));
    expect(() => execFileSync(process.execPath, [verify, selPath, "unit-1", rep], { cwd: d, stdio: "pipe" })).not.toThrow();
  });
});

describe("ci-result expectation check (X8)", () => {
  const selection = { mode: "affected", enumerated: true, shards: [["a"], [], [], []], realProcess: ["rp"], ciScenarios: true };
  const ok = {
    ci: { result: "success" },
    select: { result: "success" },
    unit: { result: "success" },
    "real-process": { result: "success" },
    "ci-scenarios": { result: "success" },
    "docker-plugin-load": { result: "success" },
    "unit-macos": { result: "skipped" },
    "unit-windows": { result: "skipped" },
  };

  it("X8a: a failed select fails, naming it", () => {
    const r = checkResult(selection, { ...ok, select: { result: "failure" } });
    expect(r.ok).toBe(false);
    expect(r.problems.join()).toContain("select");
  });

  it("X8b: a skipped unit matrix with a non-empty shard fails", () => {
    const r = checkResult(selection, { ...ok, unit: { result: "skipped" } });
    expect(r.ok).toBe(false);
    expect(r.problems.join()).toContain("unit");
  });

  it("X8c: real-process expected but skipped fails", () => {
    const r = checkResult(selection, { ...ok, "real-process": { result: "skipped" } });
    expect(r.ok).toBe(false);
    expect(r.problems.join()).toContain("real-process");
  });

  it("X8d: a cancelled job fails", () => {
    const r = checkResult(selection, { ...ok, "docker-plugin-load": { result: "cancelled" } });
    expect(r.ok).toBe(false);
    expect(r.problems.join()).toContain("docker-plugin-load");
  });

  it("X8e: all expected jobs succeeded and the unexpected ones skipped passes", () => {
    const docsOnly = { mode: "affected", enumerated: true, shards: [["z"], [], [], []], realProcess: [], ciScenarios: false };
    const r = checkResult(docsOnly, { ...ok, "real-process": { result: "skipped" }, "ci-scenarios": { result: "skipped" } });
    expect(r).toEqual({ ok: true, problems: [] });
  });

  it("a missing selection fails even when every job reports success", () => {
    expect(checkResult(null, ok).ok).toBe(false);
  });

  it("an always-expected job (ci) that was skipped fails", () => {
    expect(checkResult(selection, { ...ok, ci: { result: "skipped" } }).ok).toBe(false);
  });
});

describe("assignment for a workflow job", () => {
  const sel = { enumerated: true, shards: [["a"], [], [], []], realProcess: [], ciScenariosFiles: ["g"] };

  it("an empty shard is empty (the job skips vitest and succeeds)", () => {
    expect(assignment(sel, "unit-2")).toEqual({ files: [], empty: true, enumerated: true });
    expect(assignment(sel, "unit-1")).toEqual({ files: ["a"], empty: false, enumerated: true });
  });

  it("an unenumerated selection falls back to --shard for unit/real-process, never to an empty skip", () => {
    const un = { ...sel, enumerated: false };
    expect(assignment(un, "unit-2")).toEqual({ files: [], empty: false, enumerated: false });
    expect(assignment(un, "real-process").empty).toBe(false);
  });

  it("packaging-scenario files stay listed even when the suite was not enumerated", () => {
    expect(assignment({ ...sel, enumerated: false }, "ci-scenarios").files).toEqual(["g"]);
  });
});

// ---------------------------------------------------------------------------------------------
// Budget lane (change: stabilize-blocking-test-lanes, design.md D1–D3; test-plan E17, E18, E20–E22, X9, X10)
// ---------------------------------------------------------------------------------------------

const VERIFY = path.join(repoRoot, "scripts/test-selection/verify-executed.mjs");
const ASSIGNED = path.join(repoRoot, "scripts/test-selection/assigned.mjs");

/** Run `verify-executed.mjs <selection> <key> <report>` in a temp dir; the report names resolve against it. */
function verifyCli(selection, key, resultsFor) {
  const d = tmpDir("sel-budget-verify-");
  const selPath = path.join(d, "selection.json");
  const rep = path.join(d, "report.json");
  fs.writeFileSync(selPath, JSON.stringify(selection));
  fs.writeFileSync(rep, JSON.stringify({ testResults: resultsFor(d) }));
  const r = spawnSync(process.execPath, [VERIFY, selPath, key, rep], { cwd: d, encoding: "utf8" });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

describe("budget lane verification is strict (E20, X9, X10)", () => {
  const f = "packages/kb-plugin/src/server/__tests__/kb-search-perf.budget.test.ts";
  const result = (d, statuses) => [{ name: path.join(d, f), assertionResults: statuses.map((status) => ({ status })) }];
  const sel = { enumerated: true, budgetFiles: [f], shards: [[f], [], [], []], realProcess: [], ciScenariosFiles: [] };

  it("E20 (a): three passed assertions pass", () => {
    expect(verifyCli(sel, "budget", (d) => result(d, ["passed", "passed", "passed"])).status).toBe(0);
  });

  it.each([
    ["(b) zero assertions", []],
    ["(c) one skipped", ["passed", "skipped"]],
    ["(d) one pending", ["passed", "pending"]],
    ["(e) one todo", ["passed", "todo"]],
  ])("E20 %s fails the budget key, naming the file", (_label, statuses) => {
    const r = verifyCli(sel, "budget", (d) => result(d, statuses));
    expect(r.status).toBe(1);
    expect(r.out).toContain(f);
  });

  it("E20 (f): the strict rule applies to the budget key only (the same skipped case passes under unit-1)", () => {
    expect(verifyCli(sel, "unit-1", (d) => result(d, ["passed", "skipped"])).status).toBe(0);
    expect(verifyCli(sel, "unit-1", (d) => result(d, [])).status).toBe(0);
  });

  it("X9: a JSPI probe failure (real-binary P1–P3 skipped) fails the lane, naming the file", () => {
    const blender = "packages/blender/src/__tests__/real-binary.budget.test.ts";
    const r = verifyCli({ ...sel, budgetFiles: [blender] }, "budget", (d) => [
      { name: path.join(d, blender), assertionResults: ["P1", "P2", "P3"].map((title) => ({ title, status: "skipped" })) },
    ]);
    expect(r.status).toBe(1);
    expect(r.out).toContain("real-binary.budget.test.ts");
  });

  it("X10: a tracked budget file the run did not collect fails, naming it", () => {
    const missing = "packages/server/src/access/__tests__/ladder-perf.budget.test.ts";
    const r = verifyCli({ ...sel, budgetFiles: [f, missing] }, "budget", (d) => result(d, ["passed"]));
    expect(r.status).toBe(1);
    expect(r.out).toContain(missing);
    expect(r.out).not.toContain(`  - ${f}`); // the collected file is not blamed
  });

  it("verifyExecuted reports `weak` files only under { strict: true }", () => {
    const rep = { testResults: [{ name: "/repo/a.budget.test.ts", assertionResults: [{ status: "skipped" }] }] };
    expect(verifyExecuted(["a.budget.test.ts"], rep, "/repo").ok).toBe(true);
    const strict = verifyExecuted(["a.budget.test.ts"], rep, "/repo", { strict: true });
    expect(strict.ok).toBe(false);
    expect(strict.weak.map((w) => w.file)).toEqual(["a.budget.test.ts"]);
  });

  it("the `budget` key maps to budgetFiles", () => {
    expect(assignedFor({ budgetFiles: ["b"] }, "budget")).toEqual(["b"]);
    expect(assignedFor({}, "budget")).toEqual([]);
  });
});

describe("an empty budget lane is green (E21)", () => {
  it("empty budgetFiles + empty testResults: verify exits 0, the summary is green, `budget` is not 'no report'", () => {
    const emptySel = { enumerated: true, budgetFiles: [], shards: [[], [], [], []], realProcess: [], ciScenariosFiles: [] };
    expect(verifyCli(emptySel, "budget", () => []).status).toBe(0);
    // Also when the selector fell back (the budget list is a filename scan, not an enumeration).
    expect(verifyCli({ ...emptySel, enumerated: false }, "budget", () => []).status).toBe(0);
    const summary = summarizeReports({ expected: ["budget"], reports: { budget: { testResults: [] } }, root: "/repo", needs: { budget: { result: "success" } } });
    expect(summary.noReport).toEqual([]);
    expect(summary.red).toBe(false);
  });
});

describe("fallback selection keeps the scanned budget list (E22)", () => {
  it("assigned.mjs budget prints the scanned list, not an empty one", () => {
    const d = tmpDir("sel-budget-assigned-");
    const selPath = path.join(d, "selection.json");
    const out = path.join(d, "assigned.txt");
    const files = ["a/x.budget.test.ts", "b/y.budget.test.mjs"];
    fs.writeFileSync(selPath, JSON.stringify({ enumerated: false, shards: [[], [], [], []], realProcess: [], ciScenariosFiles: [], budgetFiles: files }));
    const r = spawnSync(process.execPath, [ASSIGNED, selPath, "budget", out], { cwd: d, encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: "" } });
    expect(r.status).toBe(0);
    expect(fs.readFileSync(out, "utf8")).toBe(`${files.join("\n")}\n`);
    expect(assignment({ enumerated: false, budgetFiles: files }, "budget")).toEqual({ files, empty: false, enumerated: true });
    // ...while unit/real-process still fall back to `--shard`.
    expect(assignment({ enumerated: false, budgetFiles: files }, "unit-1").enumerated).toBe(false);
  });
});

describe("budget files in a real selector run (E17, E18)", () => {
  // Fixture lives in the gitignored install cache: on macOS `vitest` under /var/folders is ~150x slower.
  const FIXTURE_BASE = path.join(repoRoot, "node_modules", ".cache", "budget-selector-fixtures");
  const WORKERS = fs.readFileSync(path.join(repoRoot, "vitest.workers.ts"), "utf8");
  const BUDGET_EXCLUDE = fs.readFileSync(path.join(repoRoot, "vitest.budget-exclude.ts"), "utf8"); // re-exported by vitest.workers.ts
  const BUDGETS = ["packages/p/src/__tests__/zeta.budget.test.ts", "packages/p/src/__tests__/alpha.budget.test.ts"];
  const SNAP = "packages/p/src/__tests__/__snapshots__/alpha.budget.test.ts.snap";
  const TEST = 'import { it } from "vitest";\nit("x", () => {});\n';

  const workspaces = [];
  afterAll(() => {
    for (const d of workspaces) fs.rmSync(d, { recursive: true, force: true });
    try {
      fs.rmdirSync(FIXTURE_BASE);
    } catch {
      /* not empty or gone */
    }
  });

  function budgetWorkspace() {
    fs.mkdirSync(FIXTURE_BASE, { recursive: true });
    const d = fs.realpathSync(fs.mkdtempSync(path.join(FIXTURE_BASE, "ws-")));
    workspaces.push(d);
    const w = (rel, content) => {
      fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true });
      fs.writeFileSync(path.join(d, rel), content);
    };
    w("vitest.config.ts", 'import { defineConfig } from "vitest/config";\nexport default defineConfig({ test: { projects: ["packages/*/vitest.config.ts"] } });\n');
    w("vitest.workers.ts", WORKERS);
    w("vitest.budget-exclude.ts", BUDGET_EXCLUDE);
    w(
      "packages/p/vitest.config.ts",
      'import { configDefaults, defineConfig } from "vitest/config";\nimport { BUDGET_TEST_EXCLUDE } from "../../vitest.workers";\nexport default defineConfig({ test: { include: ["src/**/__tests__/**/*.test.ts"], exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE] } });\n',
    );
    w("packages/p/src/a.ts", "export const a = 1;\n");
    w("packages/p/src/__tests__/a.test.ts", 'import { a } from "../a";\nimport { it } from "vitest";\nit("a", () => { void a; });\n');
    for (const b of BUDGETS) w(b, TEST);
    w(SNAP, "// snapshot\n");
    fs.symlinkSync(path.join(repoRoot, "node_modules"), path.join(d, "node_modules"));
    w(".gitignore", "node_modules\n");
    git(d, "init", "-q", "-b", "main");
    git(d, "config", "user.email", "t@example.com");
    git(d, "config", "user.name", "t");
    git(d, "config", "commit.gpgsign", "false");
    git(d, "add", "-A");
    git(d, "commit", "-q", "-m", "base");
    return d;
  }

  const lists = (sel) => [...sel.shards.flat(), ...sel.realProcess, ...sel.ciScenariosFiles];

  it("E17: the same tree and base twice give identical selections (budgetFiles order included)", () => {
    const d = budgetWorkspace();
    const base = git(d, "rev-parse", "HEAD");
    fs.appendFileSync(path.join(d, "packages/p/src/a.ts"), "export const b = 2;\n");
    git(d, "commit", "-q", "-am", "edit");
    const strip = (sel) => {
      // `graphMs` is the graph build's wall-clock; every other field must repeat exactly.
      const { graphMs, ...rest } = sel;
      expect(typeof graphMs).toBe("number");
      return JSON.stringify(rest);
    };
    const one = runCli(d, ["--base", base]).selection;
    const two = runCli(d, ["--base", base]).selection;
    expect(strip(one)).toBe(strip(two));
    expect(one.mode).toBe("affected");
    expect(one.budgetFiles).toEqual([...BUDGETS].sort());
    expect(runCli(d, ["--full"]).selection.budgetFiles).toEqual([...BUDGETS].sort());
  }, 120_000);

  it("E18: a PR that only edits a budget file runs none of its cases in a PR job, and lists every budget file", () => {
    const d = budgetWorkspace();
    const base = git(d, "rev-parse", "HEAD");
    fs.appendFileSync(path.join(d, BUDGETS[1]), "// touched\n");
    git(d, "commit", "-q", "-am", "edit a budget file");
    const { selection, summary } = runCli(d, ["--base", base]);
    expect(selection.mode).toBe("affected");
    for (const b of BUDGETS) expect(lists(selection)).not.toContain(b);
    expect(lists(selection).some((f) => f.includes(".budget.test."))).toBe(false);
    expect(selection.budgetFiles).toEqual([...BUDGETS].sort());
    expect(selection.budgetFiles).not.toContain(SNAP);
    expect(summary).toMatch(/budget 2/);
    // The workflow never reads the field and has no budget job.
    const ci = fs.readFileSync(path.join(repoRoot, ".github/workflows/ci.yml"), "utf8");
    expect(ci).not.toMatch(/budgetFiles/);
    expect(ci).not.toMatch(/^  budget:/m);
  }, 120_000);
});

// change: purge-low-signal-tests (design D4; test-plan E18, E19, E21, X2, X3). The slow tier under `--full`:
// a PR-scoped full run (`ci:full` label) resolves the diff and keeps only the slow files the PR edits;
// `--include-slow-tier` (nightly, workflow_dispatch) keeps all; a selector failure keeps all (fail open).
describe("slow tier under --full (E18, E19, E21, X2, X3)", () => {
  // Fixture lives in the gitignored install cache: on macOS `vitest` under /var/folders is ~150x slower.
  const FIXTURE_BASE = path.join(repoRoot, "node_modules", ".cache", "slow-tier-selector-fixtures");
  const SLOW = ["packages/p/src/__tests__/slow1.test.ts", "packages/p/src/__tests__/slow2.test.ts"];
  const FAST = "packages/p/src/__tests__/fast.test.ts";
  const TEST = 'import { it } from "vitest";\nit("x", () => {});\n';

  const workspaces = [];
  afterAll(() => {
    for (const d of workspaces) fs.rmSync(d, { recursive: true, force: true });
    try {
      fs.rmdirSync(FIXTURE_BASE);
    } catch {
      /* not empty or gone */
    }
  });

  /** Git workspace with one fast and two slow tests; returns { d, base, dataDir }. */
  function slowWorkspace() {
    fs.mkdirSync(FIXTURE_BASE, { recursive: true });
    const d = fs.realpathSync(fs.mkdtempSync(path.join(FIXTURE_BASE, "ws-")));
    workspaces.push(d);
    const w = (rel, content) => {
      fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true });
      fs.writeFileSync(path.join(d, rel), content);
    };
    w("vitest.config.ts", 'import { defineConfig } from "vitest/config";\nexport default defineConfig({ test: { projects: ["packages/*/vitest.config.ts"] } });\n');
    w("packages/p/vitest.config.ts", 'import { defineConfig } from "vitest/config";\nexport default defineConfig({ test: { include: ["src/**/__tests__/**/*.test.ts"] } });\n');
    w("packages/p/src/a.ts", "export const a = 1;\n");
    for (const f of [FAST, ...SLOW]) w(f, TEST);
    fs.symlinkSync(path.join(repoRoot, "node_modules"), path.join(d, "node_modules"));
    w(".gitignore", "node_modules\n");
    git(d, "init", "-q", "-b", "main");
    git(d, "config", "user.email", "t@example.com");
    git(d, "config", "user.name", "t");
    git(d, "config", "commit.gpgsign", "false");
    git(d, "add", "-A");
    git(d, "commit", "-q", "-m", "base");
    const base = git(d, "rev-parse", "HEAD");
    const dataDir = tmpDir("sel-slow-data-");
    fs.writeFileSync(path.join(dataDir, "triggers.json"), "{}");
    fs.writeFileSync(path.join(dataDir, "covered-elsewhere.json"), "[]");
    fs.writeFileSync(path.join(dataDir, "slow-tier.json"), JSON.stringify(SLOW));
    fs.writeFileSync(path.join(dataDir, "trigger-only.json"), "[]");
    fs.writeFileSync(path.join(dataDir, "os-pool.json"), JSON.stringify({ packages: [], alsoWhenChanged: [] }));
    return { d, base, dataDir };
  }

  const commitEdit = (d, rel) => {
    fs.appendFileSync(path.join(d, rel), "// edit\n");
    git(d, "commit", "-q", "-am", `edit ${rel}`);
  };
  const files = (sel) => Object.keys(sel.selected).sort();

  it("E18: --full with a resolvable base selects the slow file the PR edits and deselects the others", () => {
    const { d, base, dataDir } = slowWorkspace();
    commitEdit(d, SLOW[0]);
    const { selection } = runCli(d, ["--full", "--base", base, "--merge-base", "--reason", "label"], { SELECT_AFFECTED_DATA_DIR: dataDir });
    expect(selection.mode).toBe("full");
    expect(files(selection)).toEqual([FAST, SLOW[0]].sort());
    expect(selection.slowTierDeselected).toEqual([SLOW[1]]);
  }, 120_000);

  it("E19: --full with a resolvable base and no slow edit selects no slow file, and the audit lists every one", () => {
    const { d, base, dataDir } = slowWorkspace();
    commitEdit(d, "packages/p/src/a.ts");
    const { selection, summary } = runCli(d, ["--full", "--base", base, "--merge-base", "--reason", "label"], { SELECT_AFFECTED_DATA_DIR: dataDir });
    expect(selection.mode).toBe("full");
    expect(files(selection)).toEqual([FAST]);
    expect(selection.slowTierDeselected).toEqual([...SLOW].sort());
    expect(summary).toContain(SLOW[0]);
    expect(summary).toContain(SLOW[1]);
  }, 120_000);

  it("E21: --full --include-slow-tier selects every slow file", () => {
    const { d, dataDir } = slowWorkspace();
    const { selection } = runCli(d, ["--full", "--include-slow-tier", "--reason", "workflow_dispatch"], { SELECT_AFFECTED_DATA_DIR: dataDir });
    expect(selection.mode).toBe("full");
    expect(files(selection)).toEqual([FAST, ...SLOW].sort());
    expect(selection.slowTierDeselected).toEqual([]);
  }, 120_000);

  it("a bare --full (no --base, no opt-in) deselects the tier: only the workflows' --include-slow-tier keeps it", () => {
    const { d, dataDir } = slowWorkspace();
    const { selection } = runCli(d, ["--full", "--reason", "x"], { SELECT_AFFECTED_DATA_DIR: dataDir });
    expect(files(selection)).toEqual([FAST]);
    expect(selection.slowTierDeselected).toEqual([...SLOW].sort());
  }, 120_000);

  it("X2: --full with an unresolvable base fails open: full, the reason names the ref, every slow file is selected", () => {
    const { d, dataDir } = slowWorkspace();
    const { selection } = runCli(d, ["--full", "--base", "origin/missing", "--merge-base", "--reason", "label"], { SELECT_AFFECTED_DATA_DIR: dataDir });
    expect(selection.mode).toBe("full");
    expect(selection.reason).toContain("origin/missing");
    expect(files(selection)).toEqual([FAST, ...SLOW].sort());
    expect(selection.slowTierDeselected).toEqual([]);
  }, 120_000);

  it("X2: the affected path's unresolvable base keeps the tier too", () => {
    const { d, dataDir } = slowWorkspace();
    const { selection } = runCli(d, ["--base", "deadbeef"], { SELECT_AFFECTED_DATA_DIR: dataDir });
    expect(selection.mode).toBe("full");
    expect(files(selection)).toEqual([FAST, ...SLOW].sort());
  }, 120_000);

  it("X3: a graph-build failure forces full and keeps every slow file", () => {
    const { d, base, dataDir } = slowWorkspace();
    commitEdit(d, "packages/p/src/a.ts");
    const { selection } = runCli(d, ["--base", base], { SELECT_AFFECTED_DATA_DIR: dataDir, SELECT_AFFECTED_GRAPH_THROW: "1" });
    expect(selection.mode).toBe("full");
    expect(selection.enumerated).toBe(true);
    expect(selection.reason).toMatch(/graph build failed/);
    expect(files(selection)).toEqual([FAST, ...SLOW].sort());
    expect(selection.slowTierDeselected).toEqual([]);
  }, 120_000);

  it("a malformed rule file (selector failure) keeps the tier as well", () => {
    const { d, base } = slowWorkspace();
    const bad = tmpDir("sel-slow-bad-");
    fs.writeFileSync(path.join(bad, "triggers.json"), "{not json");
    fs.writeFileSync(path.join(bad, "covered-elsewhere.json"), "[]");
    fs.writeFileSync(path.join(bad, "slow-tier.json"), JSON.stringify(SLOW));
    const { selection } = runCli(d, ["--base", base], { SELECT_AFFECTED_DATA_DIR: bad });
    expect(selection.mode).toBe("full");
    expect(selection.reason).toContain("triggers.json");
    // Nothing was deselected as slow: with the data unusable the tier list is empty, so all three files run.
    expect(files(selection)).toEqual([FAST, ...SLOW].sort());
  }, 120_000);
});

// ---------------------------------------------------------------------------------------------
// OS pool + environment-gated strictness (change: pool-satellite-ci-jobs, D4–D6;
// test-plan #E5, #E8–#E10, #X3, #X4)
// ---------------------------------------------------------------------------------------------

/** A temp repo holding a small packages/blender test tree (two tests, one budget file). */
function blenderRepo() {
  const d = fixtureRepo();
  const dir = path.join(d, "packages/blender/src/__tests__");
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ["jobs.test.ts", "real-binary.test.ts", "real-binary.budget.test.ts"]) fs.writeFileSync(path.join(dir, f), "export {};\n");
  fs.writeFileSync(path.join(d, "packages/blender/src/jobs.ts"), "export const j = 1;\n");
  git(d, "add", "-A");
  git(d, "commit", "-q", "-m", "blender");
  return d;
}
const BLENDER_SCAN = ["packages/blender/src/__tests__/jobs.test.ts", "packages/blender/src/__tests__/real-binary.test.ts"];

function runCliWithOutput(cwd, args, env = {}) {
  const out = path.join(tmpDir("sel-out-"), "github-output");
  fs.writeFileSync(out, "");
  const r = runCli(cwd, args, { ...env, GITHUB_OUTPUT: out });
  return { ...r, output: fs.readFileSync(out, "utf8") };
}

describe("OS pool when the selector cannot enumerate or read its data (E5, X3)", () => {
  it("E5: an unenumerated selection fills osPool by filename scan, sets os_pool=true, and assigned.mjs lists exactly the pool", () => {
    const d = blenderRepo();
    const { selection, output, summary } = runCliWithOutput(d, ["--base", git(d, "rev-parse", "HEAD")], { SELECT_AFFECTED_TEST_THROW: "1" });
    expect(selection.enumerated).toBe(false);
    expect(selection.osPool).toEqual(BLENDER_SCAN);
    expect(output).toContain("os_pool=true");
    expect(summary).toContain("OS pool");
    expect(assignment(selection, "os-pool")).toEqual({ files: BLENDER_SCAN, empty: false, enumerated: true });
    const outTxt = path.join(d, "assigned.txt");
    execFileSync(process.execPath, [ASSIGNED, path.join(d, "selection.json"), "os-pool", outTxt], { cwd: d, env: { ...process.env, GITHUB_OUTPUT: "" } });
    expect(fs.readFileSync(outTxt, "utf8").trim().split("\n")).toEqual(BLENDER_SCAN);
  });

  it("X3: a malformed os-pool.json makes the run full naming it, os_pool=true, osPool = the scanned blender tests", () => {
    const d = blenderRepo();
    const dir = tmpDir("sel-data-os-");
    for (const [n, b] of Object.entries({ "triggers.json": "{}", "covered-elsewhere.json": "[]", "slow-tier.json": "[]", "trigger-only.json": "[]", "os-pool.json": "{not json" })) {
      fs.writeFileSync(path.join(dir, n), b);
    }
    const { selection, output } = runCliWithOutput(d, ["--base", git(d, "rev-parse", "HEAD")], { SELECT_AFFECTED_DATA_DIR: dir });
    expect(selection.mode).toBe("full");
    expect(selection.reason).toContain("os-pool.json");
    expect(output).toContain("os_pool=true");
    expect(selection.osPool).toEqual(BLENDER_SCAN);
  });

  it("os_pool is false only for an enumerated, data-healthy selection with an empty pool", () => {
    expect(osPoolFlag({ enumerated: true, osPool: [] })).toBe(false);
    expect(osPoolFlag({ enumerated: true, osPool: ["a"] })).toBe(true);
    expect(osPoolFlag({ enumerated: false, osPool: [] })).toBe(true);
    expect(osPoolFlag({ enumerated: true, osPool: [], osPoolForced: true })).toBe(true);
  });
});

describe("ci-result treats the OS-pool jobs as conditional (E8)", () => {
  const base = { mode: "affected", enumerated: true, shards: [["a"], [], [], []], realProcess: [], ciScenarios: false };
  const needs = (macos, windows = macos) => ({
    select: { result: "success" },
    unit: { result: "success" },
    "unit-macos": { result: macos },
    "unit-windows": { result: windows },
  });
  const pool = ["b1", "b2", "b3"];

  it("empty pool, both skipped → ok", () => {
    expect(checkResult({ ...base, osPool: [] }, needs("skipped"))).toEqual({ ok: true, problems: [] });
  });

  it("pool of 3, unit-macos skipped → problem naming it", () => {
    const r = checkResult({ ...base, osPool: pool }, needs("skipped", "success"));
    expect(r.problems).toEqual(["unit-macos: skipped but the selection expected it to run"]);
  });

  it("pool of 3, unit-macos failed → problem naming it", () => {
    expect(checkResult({ ...base, osPool: pool }, needs("failure", "success")).problems).toEqual(["unit-macos: failure"]);
  });

  it("unenumerated, skipped → problem naming unit-macos", () => {
    const r = checkResult({ ...base, enumerated: false, osPool: [] }, needs("skipped"));
    expect(r.ok).toBe(false);
    expect(r.problems.join("\n")).toContain("unit-macos");
  });
});

describe("os-pool job key (E10)", () => {
  it("assignedFor maps os-pool to osPool; unenumerated still lists the files; an unknown key throws", () => {
    expect(assignedFor({ osPool: ["a", "b"] }, "os-pool")).toEqual(["a", "b"]);
    expect(assignment({ enumerated: false, osPool: ["a", "b"] }, "os-pool")).toEqual({ files: ["a", "b"], empty: false, enumerated: true });
    expect(() => assignedFor({}, "unit-macos")).toThrow(/unknown job key/);
  });

  it("a required OS pool (unenumerated or data error) whose scan found nothing fails instead of reading green", () => {
    expect(() => assignment({ enumerated: false, osPool: [] }, "os-pool")).toThrow(/os-pool/);
    expect(() => assignment({ enumerated: true, osPoolForced: true, osPool: [] }, "os-pool")).toThrow(/os-pool/);
    expect(assignment({ enumerated: true, osPool: [] }, "os-pool")).toEqual({ files: [], empty: true, enumerated: true });
  });

  it("the unenumerated --shard fallback still holds env-gated files in its report to the strict rule", () => {
    const RB = "packages/blender/src/__tests__/real-binary.test.ts";
    const sel = { enumerated: false, shards: [[], [], [], []] };
    const skipped = verifyCli(sel, "unit-1", (d) => [{ name: path.join(d, RB), assertionResults: [{ status: "skipped" }] }]);
    expect(skipped.status).toBe(1);
    expect(skipped.out).toContain("real-binary.test.ts");
    const plain = verifyCli(sel, "unit-1", (d) => [{ name: path.join(d, "a.test.ts"), assertionResults: [{ status: "skipped" }] }]);
    expect(plain.status).toBe(0);
  });

  it("an unenumerated os-pool selection is still checked file by file (no fallback branch)", () => {
    const real = "packages/blender/src/__tests__/jobs.test.ts";
    const sel = { enumerated: false, osPool: [real], shards: [[], [], [], []] };
    const r = verifyCli(sel, "os-pool", (d) => [{ name: path.join(d, "other.test.ts"), assertionResults: [{ status: "passed" }] }]);
    expect(r.status).toBe(1);
    expect(r.out).toContain(real);
  });
});

describe("environment-gated files are strict in every lane (E9, X4, ported assert-blender-real-executed)", () => {
  const RB = "packages/blender/src/__tests__/real-binary.test.ts";
  const RL = "packages/blender/src/__tests__/real-lifecycle.test.ts";
  const plain = "packages/p/src/__tests__/a.test.ts";
  const entry = (d, f, statuses) => ({ name: path.join(d, f), assertionResults: statuses.map((status) => ({ status })) });

  it("E9: env-gated real-binary.test.ts with 2 skipped cases in unit-2 fails naming it", () => {
    const sel = { enumerated: true, shards: [[], [RB], [], []] };
    const r = verifyCli(sel, "unit-2", (d) => [entry(d, RB, ["passed", "skipped", "skipped"])]);
    expect(r.status).toBe(1);
    expect(r.out).toContain("real-binary.test.ts");
  });

  it("a skipped real encode of footage-redaction.test.ts in unit-3 fails naming it", () => {
    const redaction = "packages/video-production/src/__tests__/footage-redaction.test.ts";
    const sel = { enumerated: true, shards: [[], [], [redaction], []] };
    const r = verifyCli(sel, "unit-3", (d) => [entry(d, redaction, ["passed", "skipped"])]);
    expect(r.status).toBe(1);
    expect(r.out).toContain("footage-redaction.test.ts");
  });

  it("E9: a non-gated file with one skip in unit-2 passes", () => {
    const sel = { enumerated: true, shards: [[], [plain], [], []] };
    expect(verifyCli(sel, "unit-2", (d) => [entry(d, plain, ["passed", "skipped"])]).status).toBe(0);
  });

  it("E9: a skip in the budget lane still fails", () => {
    const f = "packages/x/src/__tests__/y.budget.test.ts";
    expect(verifyCli({ enumerated: true, budgetFiles: [f] }, "budget", (d) => [entry(d, f, ["skipped"])]).status).toBe(1);
  });

  it("X4: os-pool report where real-lifecycle.test.ts executed 0 cases (JSPI unavailable) → exit 1 naming it", () => {
    const sel = { enumerated: true, osPool: [RB, RL] };
    const r = verifyCli(sel, "os-pool", (d) => [entry(d, RB, ["passed"]), entry(d, RL, [])]);
    expect(r.status).toBe(1);
    expect(r.out).toContain("real-lifecycle.test.ts (zero executed assertions)");
  });

  it("ported #E43: both real suites fully passed → exit 0", () => {
    const sel = { enumerated: true, osPool: [RB, RL] };
    expect(verifyCli(sel, "os-pool", (d) => [entry(d, RB, ["passed"]), entry(d, RL, ["passed", "passed"])]).status).toBe(0);
  });

  it("ported #E44: real-lifecycle with a skipped case, or all skipped → exit 1 naming it", () => {
    const sel = { enumerated: true, osPool: [RB, RL] };
    for (const statuses of [["passed", "passed", "passed", "skipped"], ["skipped", "skipped"]]) {
      const r = verifyCli(sel, "os-pool", (d) => [entry(d, RB, ["passed"]), entry(d, RL, statuses)]);
      expect(r.status).toBe(1);
      expect(r.out).toContain("real-lifecycle.test.ts");
    }
  });

  it("ported #E45: a missing real-binary entry → exit 1 naming it", () => {
    const sel = { enumerated: true, osPool: [RB, RL] };
    const r = verifyCli(sel, "os-pool", (d) => [entry(d, RL, ["passed"])]);
    expect(r.status).toBe(1);
    expect(r.out).toContain("real-binary.test.ts");
  });
});
