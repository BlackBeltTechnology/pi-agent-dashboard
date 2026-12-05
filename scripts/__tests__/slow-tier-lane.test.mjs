/**
 * Slow-tier lane: collection on the real tree, the switch's assignment sites, and the blocking structural check
 * `scripts/check-slow-tier-lane.mjs` (change: purge-low-signal-tests, design D1, D5, D6).
 *
 * (a) real tree: `vitest list --filesOnly $(node scripts/slow-tier-args.mjs)` drops exactly the manifest entries,
 *     and with the switch on drops nothing (E8, E9); no vitest config reads the manifest (E11); the switch is
 *     assigned in exactly the allowed places (E12).
 * (b) fixture workspaces (`--root`) drive the check through each failure mode (E22–E24, E26, X4).
 *
 * The switch's name is assembled below, never written literally: the assignment scan (E12) must find no
 * assignment of it in this file, only deletions from an env object.
 *
 * Test-plan: E8, E9, E11, E12, E22–E24, E26, X4.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CHECK = path.join(repoRoot, "scripts", "check-slow-tier-lane.mjs");
const ARGS_SCRIPT = path.join(repoRoot, "scripts", "slow-tier-args.mjs");
const SWITCH = ["RUN", "SLOW", "TESTS"].join("_");
const VITEST_BIN = path.join(path.dirname(createRequire(import.meta.url).resolve("vitest/package.json")), "vitest.mjs");
const MANIFEST_REL = "scripts/test-selection/slow-tier.json";

/** The parent's environment without the switch and without any VITEST* variable (we run in a worker). */
function cleanEnv(extra = {}) {
  const env = { ...process.env };
  delete env[SWITCH];
  for (const k of Object.keys(env)) if (k.startsWith("VITEST")) delete env[k];
  delete env.GITHUB_ACTIONS;
  return { ...env, ...extra };
}

const posix = (p) => p.split(path.sep).join("/");
const manifest = () => JSON.parse(fs.readFileSync(path.join(repoRoot, MANIFEST_REL), "utf8"));

function vitestList(extraArgs, env) {
  const r = spawnSync(process.execPath, [VITEST_BIN, "list", "--filesOnly", ...extraArgs], { cwd: repoRoot, env, encoding: "utf8", timeout: 170_000, maxBuffer: 64 * 1024 * 1024 });
  const files = r.stdout
    .split("\n")
    .map((l) => l.trim().replace(/^\[[^\]]*\]\s+/, ""))
    .filter((l) => l && !/\s/.test(l))
    .map((l) => posix(path.isAbsolute(l) ? path.relative(repoRoot, l) : l));
  return { status: r.status, files: [...new Set(files)].sort() };
}

/** `node scripts/slow-tier-args.mjs` output as an argv fragment (what `$SLOW_ARGS` word-splits into). */
function slowArgs(env) {
  const r = spawnSync(process.execPath, [ARGS_SCRIPT], { cwd: repoRoot, env, encoding: "utf8" });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.split("\n").filter(Boolean);
}

describe("real tree: the lane switch decides whether the manifest files are collected (E8, E9)", () => {
  it("E8: with the switch unset, the manifest entries are absent from `vitest list` and nothing else is", () => {
    const entries = manifest();
    expect(entries).toContain("scripts/__tests__/async-semantics-mutation.test.mjs");
    const plain = vitestList([], cleanEnv());
    const lane = vitestList(slowArgs(cleanEnv()), cleanEnv());
    expect(plain.status).toBe(0);
    expect(lane.status).toBe(0);
    for (const e of entries) expect(lane.files).not.toContain(e);
    expect(lane.files).toEqual(plain.files.filter((f) => !entries.includes(f)));
    for (const e of entries) expect(plain.files).toContain(e);
  }, 300_000);

  it("E9: with the switch on, the args are empty and the manifest entries are collected", () => {
    const on = cleanEnv({ [SWITCH]: "1" });
    expect(slowArgs(on)).toEqual([]);
    const listed = vitestList([], on);
    expect(listed.status).toBe(0);
    expect(listed.files).toContain("scripts/__tests__/async-semantics-mutation.test.mjs");
  }, 200_000);
});

const trackedFiles = () => execFileSync("git", ["ls-files"], { cwd: repoRoot, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n").filter((f) => f && fs.existsSync(path.join(repoRoot, f)));
const isCommentLine = (l) => /^\s*(#|\/\/|\*|\/\*)/.test(l);

describe("no vitest config reads the manifest (E11)", () => {
  it("no tracked vitest config mentions slow-tier or slowTier (the selector index must keep every file)", () => {
    const configs = trackedFiles().filter((f) => /(^|\/)vitest[^/]*\.(ts|mts|mjs|js)$/.test(f));
    expect(configs.length).toBeGreaterThan(20);
    const hits = configs.filter((f) => /slow-tier|slowTier/i.test(fs.readFileSync(path.join(repoRoot, f), "utf8")));
    expect(hits).toEqual([]);
  });
});

describe("the switch is assigned in exactly the allowed places (E12)", () => {
  const ASSIGN_ON = new RegExp(`${SWITCH}["']?\\s*[:=]\\s*["']?1\\b`);
  /** file → why it may set the switch. Per-step placement is pinned by the workflow contract tests. */
  const ALLOWED = new Set([".github/workflows/ci.yml", ".github/workflows/nightly-tests.yml", ".github/workflows/publish.yml", "package.json", "scripts/check-slow-tier-lane.mjs"]);

  const scanned = () =>
    trackedFiles().filter(
      (f) =>
        f === "package.json" ||
        /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f) ||
        /(^|\/)vitest[^/]*\.(ts|mts|mjs|js)$/.test(f) ||
        (/^scripts\/.+\.mjs$/.test(f) && !f.split("/").includes("__tests__") && !f.startsWith("scripts/fixtures/")),
    );

  it("only the allowed files assign the switch to 1, and in package.json only test:slow does", () => {
    const offenders = [];
    for (const f of scanned()) {
      const lines = fs.readFileSync(path.join(repoRoot, f), "utf8").split("\n");
      lines.forEach((line, i) => {
        if (isCommentLine(line) || !ASSIGN_ON.test(line)) return;
        if (!ALLOWED.has(f)) offenders.push(`${f}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
    const scripts = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8")).scripts;
    expect(Object.entries(scripts).filter(([, cmd]) => ASSIGN_ON.test(cmd)).map(([name]) => name)).toEqual(["test:slow"]);
  });

  it("the scan itself still sees the real assignment sites (it cannot pass vacuously)", () => {
    const seen = scanned().filter((f) => fs.readFileSync(path.join(repoRoot, f), "utf8").split("\n").some((l) => !isCommentLine(l) && ASSIGN_ON.test(l)));
    expect(seen).toContain("package.json");
    expect(seen).toContain(".github/workflows/ci.yml");
  });
});

// ---------------------------------------------------------------------------------------------
// Fixture workspaces (--root): the blocking check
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

const TEST_SRC = 'import { it } from "vitest";\nit("passes", () => {});\n';
const projectConfig = (include) => `import { defineConfig } from "vitest/config";
export default defineConfig({ test: { include: ${JSON.stringify(include)} } });
`;

/** Fixtures live in the gitignored install cache: `vitest list` under os.tmpdir() is ~150x slower on macOS (budget-lane.test.mjs). */
const FIXTURE_BASE = path.join(repoRoot, "node_modules", ".cache", "slow-tier-lane-fixtures");

/**
 * Git-initialised mini workspace. `files`: relpath → content; `manifest`: the slow-tier entries; `projects`: the
 * root config's literal project dirs; `untracked`: paths left out of the index.
 */
function makeFixture({ files, manifest: entries, projects = ["packages/a", "packages/b"], untracked = [] }) {
  fs.mkdirSync(FIXTURE_BASE, { recursive: true });
  const root = fs.realpathSync(fs.mkdtempSync(path.join(FIXTURE_BASE, "ws-")));
  fixtureDirs.push(root);
  const all = {
    "vitest.config.ts": `import { defineConfig } from "vitest/config";\nexport default defineConfig({ test: { projects: ${JSON.stringify(projects)} } });\n`,
    [MANIFEST_REL]: JSON.stringify(entries),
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

function runCheck(args, env = cleanEnv()) {
  const r = spawnSync(process.execPath, [CHECK, ...args], { cwd: repoRoot, env, encoding: "utf8", timeout: 170_000 });
  return { status: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}
const check = (root, env) => runCheck(["--root", root], env);

const A_TEST = "packages/a/src/__tests__/x.test.ts";
const B_TEST = "packages/b/src/__tests__/x.test.ts";
const SRC_INCLUDE = ["src/**/__tests__/**/*.test.ts"];

describe("fixture workspaces (--root)", () => {
  it("E22: a same-named test in another project would be excluded too, so the check fails naming it", () => {
    const root = makeFixture({
      files: {
        "packages/a/vitest.config.ts": projectConfig(SRC_INCLUDE),
        "packages/b/vitest.config.ts": projectConfig(SRC_INCLUDE),
        [A_TEST]: TEST_SRC,
        [B_TEST]: TEST_SRC,
      },
      manifest: [A_TEST],
    });
    const { status, out } = check(root);
    expect(status).toBe(1);
    expect(out).toContain(B_TEST);
  }, 180_000);

  it("E23: a manifest entry no project collects fails naming the entry", () => {
    const orphan = "packages/a/other/__tests__/q.test.ts";
    const root = makeFixture({
      files: { "packages/a/vitest.config.ts": projectConfig(SRC_INCLUDE), "packages/b/vitest.config.ts": projectConfig(SRC_INCLUDE), [orphan]: TEST_SRC },
      manifest: [orphan],
    });
    const { status, out } = check(root);
    expect(status).toBe(1);
    expect(out).toContain(orphan);
  }, 180_000);

  it("E23: an entry under a directory no root project owns fails naming the entry", () => {
    const orphan = "tools/__tests__/q.test.ts";
    const root = makeFixture({ files: { "packages/a/vitest.config.ts": projectConfig(SRC_INCLUDE), [orphan]: TEST_SRC }, manifest: [orphan], projects: ["packages/a"] });
    const { status, out } = check(root);
    expect(status).toBe(1);
    expect(out).toContain(orphan);
  }, 180_000);

  it("E24: a clean fixture (one entry, unique path) exits 0", () => {
    const root = makeFixture({
      files: { "packages/a/vitest.config.ts": projectConfig(SRC_INCLUDE), "packages/b/vitest.config.ts": projectConfig(["lib/**/*.test.ts"]), [A_TEST]: TEST_SRC },
      manifest: [A_TEST],
    });
    const { status, out } = check(root);
    expect(out).toMatch(/\b0 slow-tier finding/);
    expect(status).toBe(0);
  }, 180_000);

  it("E26: a budget file, a real-process file, a RUN_CI_SCENARIOS reader and an untracked file are each refused with their reason", () => {
    const budget = "packages/a/src/__tests__/a.budget.test.ts";
    const realProcess = "packages/server/src/__tests__/rp.test.ts";
    const gated = "packages/a/src/__tests__/gated.test.ts";
    const untracked = "packages/a/src/__tests__/loose.test.ts";
    const root = makeFixture({
      projects: ["packages/a", "packages/server"],
      files: {
        "packages/a/vitest.config.ts": projectConfig(SRC_INCLUDE),
        "packages/server/vitest.config.ts": projectConfig(SRC_INCLUDE),
        "packages/server/vitest.real-process-files.ts": `export const REAL_PROCESS_TESTS: readonly string[] = [\n  "src/__tests__/rp.test.ts",\n];\n`,
        [budget]: TEST_SRC,
        [realProcess]: TEST_SRC,
        [gated]: `${TEST_SRC}const on = process.env.RUN_CI_SCENARIOS === "1";\n`,
        [untracked]: TEST_SRC,
      },
      manifest: [budget, realProcess, gated, untracked],
      untracked: [untracked],
    });
    const { status, out } = check(root);
    expect(status).toBe(1);
    const reasonOf = (entry) => out.split("\n").filter((l) => l.includes(entry)).join("\n");
    expect(reasonOf(budget)).toMatch(/budget/i);
    expect(reasonOf(realProcess)).toMatch(/real-process/i);
    expect(reasonOf(gated)).toMatch(/RUN_CI_SCENARIOS/);
    expect(reasonOf(untracked)).toMatch(/tracked/i);
  }, 180_000);

  it("X4: a project config that throws makes `vitest list` fail, so the check exits 1 with the child's error, never 0", () => {
    const root = makeFixture({
      files: { "packages/a/vitest.config.ts": 'throw new Error("config exploded on import");\n', "packages/b/vitest.config.ts": projectConfig(SRC_INCLUDE), [B_TEST]: TEST_SRC },
      manifest: [B_TEST],
    });
    const { status, out } = check(root);
    expect(status).toBe(1);
    expect(out).toMatch(/vitest list/);
  }, 180_000);

  it("a broken manifest makes the check exit 1 (the args script fails closed first)", () => {
    const root = makeFixture({ files: { "packages/a/vitest.config.ts": projectConfig(SRC_INCLUDE) }, manifest: ["packages/a/src/__tests__/missing.test.ts"], projects: ["packages/a"] });
    const { status, out } = check(root);
    expect(status).toBe(1);
    expect(out).toContain("missing.test.ts");
  }, 60_000);
});

describe("real repository (E24)", () => {
  it("E24: the check exits 0 on this tree", () => {
    const { status, out } = runCheck([]);
    expect(out).toMatch(/0 slow-tier finding/);
    expect(status).toBe(0);
  }, 400_000);
});
