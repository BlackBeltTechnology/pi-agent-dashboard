/**
 * Budget lane structural check + vitest wrapper (change: stabilize-blocking-test-lanes, design.md D1).
 *
 * `scripts/check-budget-lane.mjs` is the blocking check that keeps `*.budget.test.*` files out of
 * every blocking vitest run and refuses a budget file the nightly lane would not run. This file
 * (a) is the wrapper `npm test` runs on the REAL tree, spawning the check with the lane variable and
 * every `VITEST*` variable removed (E11), and (b) drives the check against fixture mini-workspaces
 * (`--root`) for each failure mode (E6–E8, E10, E12, E13, E9).
 *
 * The lane variable's name is assembled below, never written literally: this file must hold no
 * assignment of it (E4 greps for one), only deletions from an env object.
 *
 * Test-plan: E2–E13, X4 (the `real-tree` blocks need the eight A9 budget files only for their
 * counts; every assertion here is derived from `git ls-files`, so they hold before and after the move).
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { driftFindings } from "../check-budget-lane.mjs";
import { scanBudgetFiles } from "../select-affected-tests.mjs";
import { isBudgetFile } from "../test-selection/decide.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CHECK = path.join(repoRoot, "scripts", "check-budget-lane.mjs");
const LANE_VAR = ["RUN", "BUDGET", "TESTS"].join("_");
const VITEST_BIN = path.join(path.dirname(createRequire(import.meta.url).resolve("vitest/package.json")), "vitest.mjs");

/** The parent's environment without the lane variable and without any VITEST* variable (we run in a worker). */
function cleanEnv(extra = {}) {
  const env = { ...process.env };
  delete env[LANE_VAR];
  for (const k of Object.keys(env)) if (k.startsWith("VITEST")) delete env[k];
  delete env.GITHUB_ACTIONS;
  return { ...env, ...extra };
}

function runCheck(args = [], env = cleanEnv()) {
  const r = spawnSync(process.execPath, [CHECK, ...args], { cwd: repoRoot, env, encoding: "utf8", timeout: 170_000 });
  return { status: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

function vitestList(args, env) {
  const r = spawnSync(process.execPath, [VITEST_BIN, "list", "--filesOnly", ...args], { cwd: repoRoot, env, encoding: "utf8", timeout: 170_000, maxBuffer: 64 * 1024 * 1024 });
  const files = r.stdout
    .split("\n")
    .map((l) => l.trim().replace(/^\[[^\]]*\]\s+/, ""))
    .filter((l) => l && !/\s/.test(l));
  return { status: r.status, files };
}

const trackedBudgetFiles = () =>
  execFileSync("git", ["ls-files"], { cwd: repoRoot, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
    .split("\n")
    .filter((f) => f && isBudgetFile(f) && fs.existsSync(path.join(repoRoot, f)))
    .sort();

describe("real tree: the budget lane is off in every blocking run", () => {
  it("E2: with the lane variable unset, neither command `npm test` runs lists a budget file", () => {
    for (const [args, minimum] of [[[], 1000], [["--config", "packages/server/vitest.real-process.config.ts"], 1]]) {
      const { status, files } = vitestList(args, cleanEnv());
      expect(status, `vitest list ${args.join(" ")}`).toBe(0);
      expect(files.length).toBeGreaterThanOrEqual(minimum);
      expect(files.filter((f) => /\.budget\.test\./.test(f))).toEqual([]);
    }
  }, 180_000);

  it("E3: with the lane on, `vitest list --filesOnly .budget.test.` lists exactly the tracked budget files", () => {
    const { status, files } = vitestList([".budget.test."], cleanEnv({ [LANE_VAR]: "1" }));
    expect(status).toBe(0);
    expect(files.every((f) => /\.budget\.test\./.test(f))).toBe(true);
    expect([...new Set(files)].sort()).toEqual(trackedBudgetFiles());
  }, 120_000);

  // L-38 (migrate-budget-assertions): an extracted helper is never collected as a test. Helper
  // modules sit under `helpers/` or `test-support/`; none may carry `.test.` or `.budget.` in its
  // name, and none is listed by the blocking `vitest list` (lane unset) or the budget lane.
  it("L-38: no helper / test-support module is named or collected as a test", () => {
    const helpers = execFileSync("git", ["ls-files", "--", "*/helpers/*", "*/test-support/*"], { cwd: repoRoot, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
      .split("\n")
      .filter((f) => /\/(helpers|test-support)\/[^/]+\.(ts|tsx|mts|js|mjs)$/.test(f));
    expect(helpers.length).toBeGreaterThan(0);
    expect(helpers.filter((f) => /\.(test|budget)\./.test(path.basename(f)))).toEqual([]);
    expect(helpers.filter((f) => isBudgetFile(f))).toEqual([]);
    const { status, files } = vitestList([], cleanEnv());
    expect(status).toBe(0);
    const listed = new Set(files);
    expect(helpers.filter((f) => listed.has(f))).toEqual([]);
  }, 180_000);
});

describe("lane variable is assigned in exactly one place (E4)", () => {
  const ASSIGN = new RegExp(`${LANE_VAR}["']?\\s*(?:=(?!=)|:)`);
  const walk = (dir, accept, out = []) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === "__tests__") continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, accept, out);
      else if (accept(e.name)) out.push(p);
    }
    return out;
  };
  const rel = (p) => path.relative(repoRoot, p).split(path.sep).join("/");
  /** Lines that assign the variable; YAML/JS comment-only lines are prose, not assignments. */
  const assignments = (file) =>
    fs
      .readFileSync(file, "utf8")
      .split("\n")
      .filter((l) => !/^\s*(#|\/\/|\*|\/\*)/.test(l) && ASSIGN.test(l));

  it("only the test:budget script in package.json assigns it", () => {
    const scripts = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8")).scripts;
    expect(Object.entries(scripts).filter(([, cmd]) => ASSIGN.test(cmd)).map(([name]) => name)).toEqual(["test:budget"]);
    expect(scripts["test:budget"]).toMatch(new RegExp(`^${LANE_VAR}=1 `));
  });

  it("no vitest config, workflow, script or selector file assigns it", () => {
    const packagesDir = path.join(repoRoot, "packages");
    const configs = [
      ...fs.readdirSync(repoRoot).filter((f) => /^vitest[^/]*\.(ts|mjs)$/.test(f)).map((f) => path.join(repoRoot, f)),
      ...fs.readdirSync(packagesDir).flatMap((pkg) =>
        fs
          .readdirSync(path.join(packagesDir, pkg))
          .filter((f) => /^vitest[^/]*\.(ts|mjs)$/.test(f))
          .map((f) => path.join(packagesDir, pkg, f)),
      ),
    ];
    const workflows = walk(path.join(repoRoot, ".github", "workflows"), (n) => /\.ya?ml$/.test(n));
    // scripts/__tests__ is skipped by `walk`: test sources quote the variable as data, they run nowhere in CI.
    const scripts = walk(path.join(repoRoot, "scripts"), (n) => n.endsWith(".mjs"));
    const offenders = [...configs, ...workflows, ...scripts].filter((f) => assignments(f).length > 0).map(rel);
    expect(offenders).toEqual([]);
    for (const required of ["scripts/select-affected-tests.mjs", "scripts/test-selection/decide.mjs", ".github/workflows/ci.yml", ".github/workflows/publish.yml"]) {
      expect(fs.existsSync(path.join(repoRoot, required)), `${required} is scanned`).toBe(true);
    }
  });

  it("the check and this wrapper hold no assignment; the check deletes it from its own and its children's env", () => {
    for (const f of ["scripts/check-budget-lane.mjs", "scripts/__tests__/budget-lane.test.mjs"]) {
      expect(assignments(path.join(repoRoot, f)), f).toEqual([]);
    }
    const checkSrc = fs.readFileSync(CHECK, "utf8");
    expect(checkSrc).toContain(`delete process.env.${LANE_VAR}`);
    expect(checkSrc).toContain(`delete env.${LANE_VAR}`);
  });
});

describe("check-budget-lane.mjs on the real tree", () => {
  it("E11 wrapper: with the lane and every VITEST* variable removed the check exits 0", () => {
    const { status, out } = runCheck();
    expect(out).toMatch(/budget-lane finding\(s\)/);
    expect(status, out).toBe(0);
  }, 180_000);

  it("E5: a parent shell exporting the lane variable changes nothing (it is removed before both `vitest list` calls)", () => {
    const { status, out } = runCheck([], { ...cleanEnv(), [LANE_VAR]: "1" });
    expect(status, out).toBe(0);
    expect(out).not.toMatch(/\.budget\.test\./);
  }, 180_000);
});

// ---------------------------------------------------------------------------------------------
// Fixture mini-workspaces
// ---------------------------------------------------------------------------------------------

const fixtureDirs = [];
afterAll(() => {
  for (const d of fixtureDirs) fs.rmSync(d, { recursive: true, force: true });
  try {
    fs.rmdirSync(FIXTURE_BASE); // only when empty: a concurrent run may own another workspace
  } catch {
    /* not empty or already gone */
  }
});

const WORKERS_COPY = fs.readFileSync(path.join(repoRoot, "vitest.workers.ts"), "utf8");
const BUDGET_EXCLUDE_COPY = fs.readFileSync(path.join(repoRoot, "vitest.budget-exclude.ts"), "utf8"); // re-exported by vitest.workers.ts
const TEST_SRC = 'import { it } from "vitest";\nit("passes", () => {});\n';

/** A project config that spreads the lane exclusion exactly like the real ones. */
const withSpread = (include, extraExclude = "") => `import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE } from "../../vitest.workers";
export default defineConfig({ test: { include: ${JSON.stringify(include)}, exclude: [...configDefaults.exclude${extraExclude}, ...BUDGET_TEST_EXCLUDE] } });
`;
const withoutSpread = (include) => `import { defineConfig } from "vitest/config";
export default defineConfig({ test: { include: ${JSON.stringify(include)} } });
`;

/**
 * Fixtures live in the gitignored install cache, not `os.tmpdir()`: on macOS `vitest list` under
 * `/var/folders/...` takes ~23 s per call (observed), here ~0.15 s.
 */
const FIXTURE_BASE = path.join(repoRoot, "node_modules", ".cache", "budget-lane-fixtures");

/**
 * Build a git-initialised mini workspace under FIXTURE_BASE. `files` maps relative path → content;
 * `untracked` lists paths left out of the index. node_modules is a symlink to this checkout's install.
 */
function makeFixture(files, { untracked = [], projects = ["packages/*/vitest.config.ts"] } = {}) {
  fs.mkdirSync(FIXTURE_BASE, { recursive: true });
  const root = fs.realpathSync(fs.mkdtempSync(path.join(FIXTURE_BASE, "ws-")));
  fixtureDirs.push(root);
  const all = {
    "vitest.config.ts": `import { defineConfig } from "vitest/config";\nexport default defineConfig({ test: { projects: ${JSON.stringify(projects)} } });\n`,
    "vitest.workers.ts": WORKERS_COPY,
    "vitest.budget-exclude.ts": BUDGET_EXCLUDE_COPY,
    ...files,
  };
  for (const [rel, content] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  }
  fs.symlinkSync(path.join(repoRoot, "node_modules"), path.join(root, "node_modules"));
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
  git("init", "-q");
  fs.writeFileSync(path.join(root, ".gitignore"), "node_modules\n");
  git("add", "-A");
  for (const u of untracked) git("rm", "-q", "--cached", u);
  return root;
}

const check = (root, env = cleanEnv()) => runCheck(["--root", root], env);

describe("fixture workspaces (--root)", () => {
  const CLIENT_BUDGET = "packages/client/src/__tests__/zz.budget.test.ts";

  it("E6: a budget file collected by a project without the spread fails, naming the file and the root config (part 1)", () => {
    const root = makeFixture({
      "packages/client/vitest.config.ts": withoutSpread(["src/**/__tests__/**/*.test.ts"]),
      [CLIENT_BUDGET]: TEST_SRC,
    });
    const { status, out } = check(root);
    expect(status).toBe(1);
    expect(out).toContain(CLIENT_BUDGET);
    expect(out).toMatch(/root config/);
  }, 180_000);

  it("E7: a tracked budget file outside every project's include fails as 'runs nowhere' (part 2)", () => {
    const root = makeFixture({
      "packages/scripts/vitest.config.ts": withSpread(["__tests__/**/*.test.mjs"]),
      "packages/scripts/zz.budget.test.mjs": TEST_SRC,
    });
    const { status, out } = check(root);
    expect(status).toBe(1);
    expect(out).toContain("packages/scripts/zz.budget.test.mjs");
    expect(out).toMatch(/no lane would run it/);
  }, 180_000);

  it("E8: a budget file listed in a server-like project's real-process list fails; only root-config projects count", () => {
    const BUDGET = "packages/server/src/access/__tests__/ladder-perf.budget.test.ts";
    const listed = "src/access/__tests__/ladder-perf.budget.test.ts";
    const root = makeFixture({
      // Main phase: excludes the real-process list literally AND the budget glob (as the real server config does).
      "packages/server/vitest.config.ts": withSpread(["src/**/__tests__/**/*.test.ts"], `, ${JSON.stringify(listed)}`),
      // The real-process config is not in the root `projects`, so it never counts for lane membership.
      "packages/server/vitest.real-process.config.ts": `import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE } from "../../vitest.workers";
export default defineConfig({ test: { root: __dirname, include: [${JSON.stringify(listed)}], exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE] } });
`,
      [BUDGET]: TEST_SRC,
    });
    const { status, out } = check(root);
    expect(status).toBe(1);
    expect(out).toContain(BUDGET);
    expect(out).toMatch(/no lane would run it/);
    // The real-process listing itself is clean: the failure is part 2 only.
    expect(out).not.toMatch(/collected by `vitest list --filesOnly`/);
  }, 180_000);

  it("E10: an UNtracked budget file in a project lacking the spread still fails (part 1) yet is not in budgetFiles", () => {
    const root = makeFixture(
      {
        "packages/client/vitest.config.ts": withoutSpread(["src/**/__tests__/**/*.test.ts"]),
        [CLIENT_BUDGET]: TEST_SRC,
      },
      { untracked: [CLIENT_BUDGET] },
    );
    const { status, out } = check(root);
    expect(status).toBe(1);
    expect(out).toContain(CLIENT_BUDGET);
    expect(scanBudgetFiles(root)).not.toContain(CLIENT_BUDGET);
  }, 180_000);

  it("E12: a `.budget.test.ts.snap` snapshot is not a budget file (owner decision C3)", () => {
    const BASE = "packages/kb-plugin/src/server/__tests__";
    const root = makeFixture({
      "packages/kb-plugin/vitest.config.ts": withSpread(["src/**/__tests__/**/*.test.ts"]),
      [`${BASE}/kb-search-perf.budget.test.ts`]: TEST_SRC,
      [`${BASE}/__snapshots__/kb-search-perf.budget.test.ts.snap`]: "// vitest snapshot\n",
    });
    const snap = `${BASE}/__snapshots__/kb-search-perf.budget.test.ts.snap`;
    expect(isBudgetFile(snap)).toBe(false);
    expect(isBudgetFile(`${BASE}/kb-search-perf.budget.test.ts`)).toBe(true);
    expect(scanBudgetFiles(root)).toEqual([`${BASE}/kb-search-perf.budget.test.ts`]);
    const { status, out } = check(root);
    expect(status, out).toBe(0);
    expect(out).not.toContain(".snap");
  }, 180_000);

  it("X4: a project config that throws makes `vitest list` fail, so the check fails closed with an ::error line", () => {
    const root = makeFixture({
      "packages/client/vitest.config.ts": 'throw new Error("config exploded on import");\n',
      "packages/client/src/__tests__/a.test.ts": TEST_SRC,
    });
    const { status, out } = check(root, cleanEnv({ GITHUB_ACTIONS: "true" }));
    expect(status).toBe(1);
    expect(out).toMatch(/::error::/);
    expect(out).toMatch(/vitest list --filesOnly` failed/);
  }, 180_000);

  it("a compliant fixture (budget file excluded by its project's spread, inside its include) exits 0", () => {
    const root = makeFixture({
      "packages/client/vitest.config.ts": withSpread(["src/**/__tests__/**/*.test.ts"]),
      [CLIENT_BUDGET]: TEST_SRC,
      "packages/client/src/__tests__/a.test.ts": TEST_SRC,
    });
    const { status, out } = check(root);
    expect(status, out).toBe(0);
    expect(out).toMatch(/1 budget file\(s\)/);
  }, 180_000);

  it("GITHUB_ACTIONS prints `::error file=<path>::` for a finding", () => {
    const root = makeFixture({
      "packages/client/vitest.config.ts": withoutSpread(["src/**/__tests__/**/*.test.ts"]),
      [CLIENT_BUDGET]: TEST_SRC,
    });
    const { status, out } = check(root, cleanEnv({ GITHUB_ACTIONS: "true" }));
    expect(status).toBe(1);
    expect(out).toContain(`::error file=${CLIENT_BUDGET}::`);
  }, 180_000);
});

describe("drift comparator (part 3)", () => {
  it("E9: a static-only path is one finding naming it", () => {
    const findings = driftFindings(["a.test.ts", "b.test.ts"], ["a.test.ts"]);
    expect(findings).toHaveLength(1);
    expect(findings[0].file).toBe("b.test.ts");
    expect(findings[0].message).toContain("b.test.ts");
  });

  it("a listed-only path is a finding too, and equal sets are clean", () => {
    expect(driftFindings(["a.test.ts"], ["a.test.ts", "c.test.ts"]).map((f) => f.file)).toEqual(["c.test.ts"]);
    expect(driftFindings(["a.test.ts", "b.test.ts"], ["b.test.ts", "a.test.ts"])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// Lane plumbing (change: migrate-budget-assertions, design D9 / O7; test-plan L-4, L-9..L-13, L-20, L-29)
// ---------------------------------------------------------------------------------------------

/** A project whose `include` is a hand-listed array (the client node-config shape). */
const withListInclude = (list, { spread }) => `import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE } from "../../vitest.workers";
export default defineConfig({ test: { include: ${JSON.stringify(list)}${spread ? ", exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE]" : ""} } });
`;

/** `vitest list --filesOnly` the way the check runs it, but in an arbitrary cwd; lines keep their `[project]` prefix. */
function listIn(cwd, env, args = []) {
  const r = spawnSync(process.execPath, [VITEST_BIN, "list", "--filesOnly", ...args], { cwd, env, encoding: "utf8", timeout: 170_000, maxBuffer: 64 * 1024 * 1024 });
  const lines = r.stdout
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^(?:stderr|stdout)\b/i.test(l));
  return { status: r.status, lines, files: lines.map((l) => l.replace(/^\[[^\]]*\]\s+/, "")), err: r.stderr ?? "" };
}

describe("lane plumbing: fixtures (L-4, L-9)", () => {
  const LISTED = "packages/client/src/__tests__/a.budget.test.ts";

  it("L-4: a hand-listed include naming a budget file without an exclude fails part 1; the spread fixes it", () => {
    const bad = makeFixture({
      "packages/client/vitest.config.ts": withListInclude(["src/__tests__/a.budget.test.ts"], { spread: false }),
      [LISTED]: TEST_SRC,
    });
    const failing = check(bad);
    expect(failing.status).toBe(1);
    expect(failing.out).toContain(LISTED);
    expect(failing.out).toMatch(/collected by `vitest list --filesOnly`/);

    const good = makeFixture({
      "packages/client/vitest.config.ts": withListInclude(["src/__tests__/a.budget.test.ts"], { spread: true }),
      [LISTED]: TEST_SRC,
    });
    const passing = check(good);
    expect(passing.status, passing.out).toBe(0);
  }, 180_000);

  it("L-9: a project that includes only budget files and spreads the exclusion lists no file, exits 0, and passes the lane check", () => {
    const only = makeFixture({
      "packages/electron/vitest.config.ts": withListInclude(["src/**/*.budget.test.ts"], { spread: true }),
      "packages/electron/src/__tests__/zz.budget.test.ts": TEST_SRC,
    });
    const listed = listIn(only, cleanEnv());
    expect(listed.status, listed.err).toBe(0);
    expect(listed.files).toEqual([]);
    const lane = check(only);
    expect(lane.status, lane.out).toBe(0);

    const mixed = makeFixture({
      "packages/electron/vitest.config.ts": withListInclude(["src/**/*.budget.test.ts"], { spread: true }),
      "packages/electron/src/__tests__/zz.budget.test.ts": TEST_SRC,
      "packages/client/vitest.config.ts": withSpread(["src/**/__tests__/**/*.test.ts"]),
      "packages/client/src/__tests__/a.test.ts": TEST_SRC,
    });
    const mixedListed = listIn(mixed, cleanEnv());
    expect(mixedListed.status, mixedListed.err).toBe(0);
    expect(mixedListed.files).toEqual(["packages/client/src/__tests__/a.test.ts"]);
    const mixedLane = check(mixed);
    expect(mixedLane.status, mixedLane.out).toBe(0);
  }, 180_000);
});

describe("lane plumbing: electron-budget on the real tree (L-10, L-11, L-13)", () => {
  const TEE = "packages/electron/src/lib/browser-host/__tests__/tee.budget.test.ts";
  const electronBudgetFiles = () => trackedBudgetFiles().filter((f) => f.startsWith("packages/electron/"));

  it("L-10: with the lane off no electron budget file is listed; with the lane on each one is attributed to `electron-budget`", () => {
    const off = listIn(repoRoot, cleanEnv());
    expect(off.status, off.err).toBe(0);
    expect(off.files.filter((f) => /\.budget\.test\./.test(f))).toEqual([]);

    const on = listIn(repoRoot, cleanEnv({ [LANE_VAR]: "1" }), [".budget.test."]);
    expect(on.status, on.err).toBe(0);
    const electronLines = on.lines.filter((l) => l.replace(/^\[[^\]]*\]\s+/, "").startsWith("packages/electron/"));
    expect(electronLines.map((l) => l.replace(/^\[[^\]]*\]\s+/, "")).sort()).toEqual(electronBudgetFiles());
    for (const line of electronLines) expect(line, "attributed to the electron-budget project").toMatch(/^\[electron-budget\]/);
    if (fs.existsSync(path.join(repoRoot, TEE))) expect(electronLines.some((l) => l.endsWith(TEE))).toBe(true);
  }, 240_000);

  it("L-10 (R6): the electron-budget project, selected on its own with the lane on, lists exactly its files and exits 0 even when empty", () => {
    const only = listIn(repoRoot, cleanEnv({ [LANE_VAR]: "1" }), ["--project", "electron-budget"]);
    expect(only.status, only.err).toBe(0);
    expect(only.files.sort()).toEqual(electronBudgetFiles());
  }, 120_000);

  it("L-11: `cd packages/electron && vitest list` with the lane off lists tests but no budget file", () => {
    const { status, files, err } = listIn(path.join(repoRoot, "packages", "electron"), cleanEnv());
    expect(status, err).toBe(0);
    expect(files.length).toBeGreaterThan(10);
    expect(files.filter((f) => /\.budget\.test\./.test(f))).toEqual([]);
    const config = fs.readFileSync(path.join(repoRoot, "packages/electron/vitest.config.ts"), "utf8");
    expect(config).toContain("...BUDGET_TEST_EXCLUDE");
  }, 120_000);

  it("L-13: both hand-listed electron projects are named in the root config and the collection-completeness reason, budget right after build-contract", () => {
    const root = fs.readFileSync(path.join(repoRoot, "vitest.config.ts"), "utf8");
    const contract = root.indexOf('"packages/electron/vitest.build-contract.config.ts",');
    expect(contract).toBeGreaterThan(-1);
    const after = root.slice(contract).split("\n").slice(1).find((l) => l.trim() && !l.trim().startsWith("//"));
    expect(after?.trim()).toBe('"packages/electron/vitest.budget.config.ts",');

    const completeness = fs.readFileSync(path.join(repoRoot, "packages/shared/src/__tests__/test-collection-completeness.test.ts"), "utf8");
    const reason = /^\s*electron:\s*\n?\s*(["'`])(.*?)\1/ms.exec(completeness)?.[2] ?? "";
    expect(reason).toContain("vitest.build-contract.config.ts");
    expect(reason).toContain("vitest.budget.config.ts");
  });
});

describe("lane plumbing: variable assignment and script contract (L-20, L-29)", () => {
  const ASSIGN = new RegExp(`${LANE_VAR}["']?\\s*(?:=(?!=)|:)`);
  const readLines = (rel) =>
    fs
      .readFileSync(path.join(repoRoot, rel), "utf8")
      .split("\n")
      .filter((l) => !/^\s*(#|\/\/|\*|\/\*)/.test(l) && ASSIGN.test(l));

  it("L-20: the root exclude module, the electron budget config and the test helpers only READ the variable", () => {
    const helperDir = path.join(repoRoot, "scripts", "__tests__", "helpers");
    const helpers = fs.existsSync(helperDir) ? fs.readdirSync(helperDir).map((f) => `scripts/__tests__/helpers/${f}`) : [];
    for (const rel of ["vitest.budget-exclude.ts", "packages/electron/vitest.budget.config.ts", ...helpers]) {
      expect(fs.existsSync(path.join(repoRoot, rel)), `${rel} exists`).toBe(true);
      // helpers may DELETE it from a child env (`env.X = undefined`-style is allowed only here); the two lane modules may not assign at all
      if (!rel.startsWith("scripts/__tests__/helpers/")) expect(readLines(rel), rel).toEqual([]);
    }
    expect(fs.readFileSync(path.join(repoRoot, "vitest.budget-exclude.ts"), "utf8")).toMatch(new RegExp(`process\\.env\\.${LANE_VAR} === "1"`));
  });

  it("L-20 falsifier: the E4 pattern flags an assignment form and leaves the read form alone", () => {
    expect(ASSIGN.test(`env.${LANE_VAR} = "1"`)).toBe(true);
    expect(ASSIGN.test(`{ ${LANE_VAR}: undefined }`)).toBe(true);
    expect(ASSIGN.test(`process.env.${LANE_VAR} === "1"`)).toBe(false);
  });

  it("L-29: test:budget runs one file at a time, tolerates an empty selection and filters on `.budget.test.`", () => {
    const cmd = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8")).scripts["test:budget"];
    expect(cmd.startsWith(`${LANE_VAR}=1 `)).toBe(true);
    expect(cmd).toContain("--no-file-parallelism");
    expect(cmd).toContain("--passWithNoTests");
    expect(cmd).toMatch(/\s\.budget\.test\.\s*$/);
  });
});

describe("moved case keeps its threshold: electron tee latency (L-12, task 13.4)", () => {
  const dir = "packages/electron/src/lib/browser-host/__tests__";
  const read = (f) => fs.readFileSync(path.join(repoRoot, dir, f), "utf8");

  it("L-12: tee.test.ts keeps the four E54 cases and no latency bound; tee.budget.test.ts holds the P1 case, bound 50 and p95 form, pure imports", () => {
    const blocking = read("tee.test.ts");
    expect(blocking.match(/^\s*it\(/gm)).toHaveLength(4);
    expect(blocking).not.toMatch(/p95|0\.95|toBeLessThan(?:OrEqual)?\(50\)/);
    const budget = read("tee.budget.test.ts");
    expect(budget.match(/^\s*it\(/gm)).toHaveLength(1);
    expect(budget).toContain("p95 receipt → onFrame ≤ 50 ms");
    expect(budget).toContain("delays[Math.floor(0.95 * delays.length) - 1]!).toBeLessThanOrEqual(50)");
    const specifiers = [...budget.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
    expect(specifiers.sort()).toEqual(["../tee.js", "./fixtures.js", "vitest"]);
  });
});


/**
 * L-17 / L-18 (change: migrate-budget-assertions, design D8, tasks 3.2, 12.1, 12.2): a budget file must not carry an
 * opt-in env gate of its own (the nightly lane IS the opt-in), and the formerly gated files really execute once the
 * gate is gone.
 */
const OPT_IN_GATE_NAMES = ["PI_BENCH", "RUN_CI_SCENARIOS", "CI_SCENARIOS", "KB_MEASURE"];
const GATE_CONDITION_RE = /(?:\.(?:runIf|skipIf|skip)|\bif)\s*\(([^)]*)\)/g;

/** Lines of `src` where an opt-in gate name (exact, not a prefix) sits in a `runIf/skipIf/skip/if` condition. */
export function optInGateFindings(src) {
  const out = [];
  const lines = src.split("\n");
  for (let i = 0; i < lines.length; i++) {
    for (const m of lines[i].matchAll(GATE_CONDITION_RE)) {
      const names = OPT_IN_GATE_NAMES.filter((n) => new RegExp(`process\\.env\\.${n}(?![\\w$])`).test(m[1]));
      if (names.length) out.push({ line: i + 1, names });
    }
  }
  return out;
}

describe("L-17: no opt-in env gate in a budget file", () => {
  it("flags (a) PI_BENCH skipIf, (b) CI_SCENARIOS runIf, (c) RUN_CI_SCENARIOS skipIf; not (d) a sizing knob, (e) a runtime gate, (f) a registration if", () => {
    const flagged = (s) => optInGateFindings(s).length;
    expect(flagged('describe.skipIf(process.env.PI_BENCH !== "1")("x", () => {});')).toBe(1);
    expect(flagged("it.runIf(process.env.CI_SCENARIOS)('x', () => {});")).toBe(1);
    expect(flagged('describe.skipIf(process.env.RUN_CI_SCENARIOS !== "1")("x", () => {});')).toBe(1);
    expect(flagged("const n = Number(process.env.PI_BENCH_LIST_ALL ?? 100);")).toBe(0);
    expect(flagged('describe.skipIf(!hasBlenderRuntime)("x", () => {});')).toBe(0);
    expect(flagged("const adopted = probe();\nif (adopted) it('x', () => {});")).toBe(0);
    expect(optInGateFindings("a\nb\nit.runIf(process.env.KB_MEASURE)('x', () => {});")).toEqual([{ line: 3, names: ["KB_MEASURE"] }]);
  });

  it("real tree: 0 offenders over every tracked *.budget.test.* file", () => {
    const offenders = trackedBudgetFiles().flatMap((f) =>
      optInGateFindings(fs.readFileSync(path.join(repoRoot, f), "utf8")).map((o) => `${f}:${o.line} (${o.names.join(", ")})`),
    );
    expect(offenders).toEqual([]);
  });
});

describe("L-18: the formerly gated budget files execute with the gates unset (strict verify-executed)", () => {
  const FILES = [
    "packages/server/src/__tests__/route-admission.budget.test.ts",
    "packages/server/src/__tests__/provider-auth-fallback.budget.test.ts",
    "scripts/__tests__/client-isolate-gate.budget.test.mjs",
    "scripts/__tests__/coverage-report.budget.test.mjs",
  ];

  it("the .bench.test.ts originals are gone and route-admission still reads PI_BENCH_LIST_ALL", () => {
    for (const f of ["route-admission", "provider-auth-fallback"]) {
      expect(fs.existsSync(path.join(repoRoot, `packages/server/src/__tests__/${f}.bench.test.ts`))).toBe(false);
    }
    expect(fs.readFileSync(path.join(repoRoot, FILES[0]), "utf8")).toContain("PI_BENCH_LIST_ALL");
  });

  it("lane variable set to 1, vitest run: 0 skipped/pending/todo and at least one assertion per file", async () => {
    const { verifyExecuted } = await import("../test-selection/verify-executed.mjs");
    const os = await import("node:os");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "budget-l18-"));
    const outputFile = path.join(dir, "report.json");
    const env = cleanEnv({ [LANE_VAR]: "1" });
    for (const gate of ["PI_BENCH", "RUN_CI_SCENARIOS", "CI_SCENARIOS"]) delete env[gate];
    try {
      spawnSync(process.execPath, [VITEST_BIN, "run", ...FILES, "--reporter=json", `--outputFile=${outputFile}`], {
        cwd: repoRoot,
        env,
        encoding: "utf8",
        timeout: 280_000,
        maxBuffer: 64 * 1024 * 1024,
      });
      const report = fs.existsSync(outputFile) ? JSON.parse(fs.readFileSync(outputFile, "utf8")) : null;
      const verdict = verifyExecuted(FILES, report, repoRoot, { strict: true });
      expect(verdict.message).toMatch(/^all 4 assigned file\(s\) executed/);
      expect(verdict.ok).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 300_000);

  it("falsifier: a skipped assertion makes the strict verify fail", async () => {
    const { verifyExecuted } = await import("../test-selection/verify-executed.mjs");
    const report = { testResults: [{ name: path.join(repoRoot, FILES[0]), assertionResults: [{ status: "passed" }, { status: "skipped" }] }] };
    const v = verifyExecuted([FILES[0]], report, repoRoot, { strict: true });
    expect(v.ok).toBe(false);
    expect(v.weak[0].reason).toMatch(/1 skipped\/pending\/todo/);
  });
});

describe("L-30: the nightly `budget` bucket holds every tracked budget file (selector completeness)", () => {
  it("real tree: the selector's `budgetFiles` equals `git ls-files '*.budget.test.*'` minus snapshots, so `assigned.mjs … budget` runs them all", () => {
    const listed = scanBudgetFiles(repoRoot);
    const tracked = execFileSync("git", ["ls-files", "-z", "--", "*.budget.test.*"], { cwd: repoRoot, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
      .split("\0")
      .filter(Boolean)
      // minus snapshots and the `<file>.AGENTS.md` sidecars that share the budget file's name prefix
      .filter((f) => !f.includes("__snapshots__") && !f.endsWith(".snap") && !f.endsWith(".md"));
    expect(listed.length).toBeGreaterThan(0);
    expect([...listed].sort()).toEqual([...tracked].sort());
    expect(listed.every((f) => isBudgetFile(f))).toBe(true);
    // a snapshot of a budget file is not a budget file (E12 stays)
    expect(listed.some((f) => f.endsWith(".snap"))).toBe(false);
  });
});
