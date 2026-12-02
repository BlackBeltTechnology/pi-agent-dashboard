/**
 * Repo-level invariant for the real-process vitest phase (change:
 * isolate-real-process-tests, D2).
 *
 * Server tests that spawn a REAL operating-system process under test (a
 * keeper, a mock-pi, a bin wrapper, a signal-forwarding CLI, a full server)
 * must not run inside the saturated parallel unit run — they starve and fail
 * on timing, never on the diff under test. They are collected by
 * `packages/server/vitest.real-process.config.ts`, which runs AFTER the
 * parallel projects with `maxWorkers: 2`.
 *
 * `packages/server/vitest.real-process-files.ts` is the single source of
 * truth: the real-process config `include`s it, the main server config
 * `exclude`s it. This lint locks:
 *
 *   (a) every listed file exists;
 *   (b) the main server project excludes exactly the list (one source of
 *       truth — no hand-copied second list), so the two projects are disjoint
 *       and every test still runs exactly once;
 *   (c) every server test matching the spawn predicate is listed, unless it
 *       carries `// real-process-exempt: <reason>` (same opt-out shape as the
 *       `no-direct-*` lints);
 *   (d) no vitest config other than the real-process one sets `retry:` —
 *       retries are scoped to that one project, CI-only, on purpose.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";

const here = path.dirname(url.fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(here, "..", "..", "..", "..");
const SERVER_DIR = path.join(REPO_ROOT, "packages", "server");
const LIST_FILE = path.join(SERVER_DIR, "vitest.real-process-files.ts");
const MAIN_CONFIG = path.join(SERVER_DIR, "vitest.config.ts");
const REAL_PROCESS_CONFIG = path.join(SERVER_DIR, "vitest.real-process.config.ts");

/**
 * The spawn predicate. A server test is a real-process test when it
 * value-imports a long-lived spawner (`spawn` / `spawnSync` / `fork`) from
 * `node:child_process`, or drives one of the repo's real-process helpers.
 *
 * `execSync` / `execFileSync` / `execFile` are deliberately NOT in the
 * predicate. Not because they are all synchronous (`execFile` is not), but
 * because the ~14 git and file-render tests that use them run a short CLI for
 * its OUTPUT and never observe a process under test through the process table,
 * a socket, or a log file — the thing that needs an idle machine.
 */
const NAMED_SPAWN_IMPORT_RE =
  /^import\s+\{([^}]*)\}\s+from\s+["']node:child_process["']/m; // `import type { … }` is not a value import
/**
 * `import * as childProcess from "node:child_process"` — captures the alias.
 * `\S+` not `\w+`: `$` and `_` are legal in an identifier (`child$`).
 */
const NAMESPACE_IMPORT_RE =
  /^import\s+\*\s+as\s+(\S+)\s+from\s+["']node:child_process["']/m;
const SPAWNERS = ["spawn", "spawnSync", "fork"];
const HELPER_RE = /\b(?:spawnKeeper|bootRealServer)\s*\(/;

/**
 * Per-file opt-out marker: a `//` line comment `// real-process-exempt: <reason>` with a non-blank reason ON THE
 * SAME LINE (`[ \t]*\S`, never `\s*`, which would cross a newline). Text inside a string, a template literal or a
 * block comment is not a marker (change: migrate-budget-assertions, design D10).
 */
const OPT_OUT_COMMENT_RE = /^\/\/[ \t]*real-process-exempt:[ \t]*\S/;

/** Every `//` line comment of `source`, skipping strings, template literals and block comments. */
function lineComments(source: string): string[] {
  const out: string[] = [];
  const n = source.length;
  for (let i = 0; i < n; ) {
    const c = source[i];
    const d = source[i + 1];
    if (c === "/" && d === "/") {
      let j = source.indexOf("\n", i);
      if (j < 0) j = n;
      out.push(source.slice(i, j));
      i = j;
    } else if (c === "/" && d === "*") {
      const j = source.indexOf("*/", i + 2);
      i = j < 0 ? n : j + 2;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < n && source[j] !== c && (c === "`" || source[j] !== "\n")) j += source[j] === "\\" ? 2 : 1;
      i = j + 1;
    } else i++;
  }
  return out;
}

function hasOptOut(source: string): boolean {
  return lineComments(source).some((c) => OPT_OUT_COMMENT_RE.test(c));
}

function isRealProcessTest(source: string): boolean {
  const m = source.match(NAMED_SPAWN_IMPORT_RE);
  if (m) {
    const named = m[1]
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      // `type ChildProcess` inside a value import is a type-only specifier.
      .filter((s) => !s.startsWith("type "))
      .map((s) => s.split(/\s+as\s+/)[0].trim());
    if (named.some((n) => SPAWNERS.includes(n))) return true;
  }
  // A namespace import only counts when a SPAWNER is actually called through
  // the alias — the ~8 files that namespace-import for `execSync` alone stay
  // out, same boundary as the named-import branch.
  const ns = source.match(NAMESPACE_IMPORT_RE);
  if (ns) {
    const alias = ns[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // `(?:^|[^\w$])` not `\b`: `\b` fails for an alias starting with `$`.
    if (new RegExp(`(?:^|[^\\w$])${alias}\\.(?:${SPAWNERS.join("|")})\\s*\\(`).test(source))
      return true;
  }
  return HELPER_RE.test(source);
}

/** Every `packages/server/src/**​/__tests__/**​/*.test.ts`, server-relative. */
function serverTestFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist") continue;
      serverTestFiles(full, acc);
    } else if (entry.isFile() && entry.name.endsWith(".test.ts")) {
      const rel = path.relative(SERVER_DIR, full).replace(/\\/g, "/");
      if (/^src\/.*__tests__\/.*\.test\.ts$/.test(rel)) acc.push(rel);
    }
  }
  return acc;
}

// `.worktrees` holds full checkouts of THIS repo created by the ship-it flow;
// descending re-reports every config under a `.worktrees/<name>/` prefix and
// charges a local-only branch's `retry:` to the main tree.
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", ".worktrees"]);

/** Every `vitest*.config.ts` in the tree. */
function vitestConfigs(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) vitestConfigs(full, acc);
    else if (/^vitest\..*config\.ts$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

/** Parse the exported string array out of the list module (text, not import). */
function readList(): string[] {
  const src = fs.readFileSync(LIST_FILE, "utf-8");
  const m = src.match(/REAL_PROCESS_TESTS[^=]*=\s*\[([\s\S]*?)\]/);
  if (!m) throw new Error(`REAL_PROCESS_TESTS array not found in ${LIST_FILE}`);
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
}

/**
 * @structural-pin repo lint over vitest config files and the real-process list: collection membership is a config fact
 */
describe("real-process vitest project guard", () => {
  it("(a) every listed file exists", () => {
    const missing = readList().filter(
      (rel) => !fs.existsSync(path.join(SERVER_DIR, rel)),
    );
    expect(
      missing,
      `vitest.real-process-files.ts lists files that do not exist:\n  ${missing.join("\n  ")}`,
    ).toEqual([]);
  });

  it("(b) the main server project excludes exactly the list (one source of truth)", () => {
    const main = fs.readFileSync(MAIN_CONFIG, "utf-8");
    expect(
      /from\s+"\.\/vitest\.real-process-files(?:\.js)?"/.test(main),
      "packages/server/vitest.config.ts must import REAL_PROCESS_TESTS from ./vitest.real-process-files",
    ).toBe(true);
    const excludeBlock = main.match(/exclude:\s*\[([\s\S]*?)\]/);
    expect(
      excludeBlock?.[1].includes("REAL_PROCESS_TESTS"),
      "packages/server/vitest.config.ts must set `exclude` from REAL_PROCESS_TESTS, not a hand-copied list",
    ).toBe(true);

    // A server-test path excluded here but NOT in REAL_PROCESS_TESTS would run
    // in NEITHER phase (the real-process project includes only the list), which
    // silently drops a test while both configs still look well-formed.
    const stray = [...(excludeBlock?.[1] ?? "").matchAll(/"([^"]+)"/g)]
      .map((x) => x[1])
      .filter((p) => /^src\/.*\.test\.ts$/.test(p) && !readList().includes(p));
    expect(
      stray,
      "these server tests are excluded from the main project but not in " +
        "REAL_PROCESS_TESTS, so they run in neither phase:\n  " + stray.join("\n  "),
    ).toEqual([]);

    const realCfg = fs.readFileSync(REAL_PROCESS_CONFIG, "utf-8");
    expect(
      /include:\s*\[?\s*\.{0,3}\s*REAL_PROCESS_TESTS/.test(realCfg),
      "packages/server/vitest.real-process.config.ts must `include` REAL_PROCESS_TESTS",
    ).toBe(true);

    // Disjointness follows only if every listed file would otherwise be
    // collected by the main include glob — i.e. the exclude is load-bearing.
    const collected = new Set(serverTestFiles(path.join(SERVER_DIR, "src")));
    const notCollected = readList().filter((rel) => !collected.has(rel));
    expect(
      notCollected,
      "listed files are outside the main include glob, so the exclude is dead:\n  " +
        notCollected.join("\n  "),
    ).toEqual([]);
  });

  it("(c) every server test that spawns a real process is listed or exempt", () => {
    const listed = new Set(readList());
    const offenders: string[] = [];
    for (const rel of serverTestFiles(path.join(SERVER_DIR, "src"))) {
      if (listed.has(rel)) continue;
      const source = fs.readFileSync(path.join(SERVER_DIR, rel), "utf-8");
      if (!isRealProcessTest(source)) continue;
      if (hasOptOut(source)) continue;
      offenders.push(rel);
    }
    expect(
      offenders,
      "these server tests spawn a real process but run in the parallel unit " +
        "project, where they starve. Add them to " +
        "packages/server/vitest.real-process-files.ts, or annotate the call " +
        "with `// real-process-exempt: <reason>`:\n  " +
        offenders.join("\n  "),
    ).toEqual([]);
  });

  it("(d) only the real-process config configures retries", () => {
    const offenders = vitestConfigs(REPO_ROOT)
      .filter((f) => path.resolve(f) !== path.resolve(REAL_PROCESS_CONFIG))
      .filter((f) => /(^|\s)retry:/m.test(fs.readFileSync(f, "utf-8")))
      .map((f) => path.relative(REPO_ROOT, f));

    expect(
      offenders,
      "retries are scoped to the real-process project only (CI-only, reported). " +
        "Remove `retry:` from:\n  " + offenders.join("\n  "),
    ).toEqual([]);
  });
});

/**
 * The predicate and the marker on fixture texts (change: migrate-budget-assertions, design D10, scenario L-1).
 * A spawner counts only as a VALUE import, and the opt-out is a `//` line comment with a reason on the same line.
 */
describe("real-process predicate and marker on fixtures (D10)", () => {
  const VALUE = 'import { spawn } from "node:child_process";\n';

  it("counts a value import of spawn, spawnSync or fork", () => {
    for (const name of SPAWNERS) expect(isRealProcessTest(`import { ${name} } from "node:child_process";\n`), name).toBe(true);
    expect(isRealProcessTest('import { execFileSync, spawn as sp } from "node:child_process";\n')).toBe(true);
  });

  it.each([
    ['import { execFile, execFileSync, execSync } from "node:child_process";\n', false],
    ['import { spawn } from "node:child_process";\n', true],
    ['import { spawnSync as run } from "node:child_process";\n', true],
    ['import { fork } from "node:child_process";\n', true],
    ['import { type ChildProcess, execFile } from "node:child_process";\n', false],
    ['import * as cp from "node:child_process";\ncp.fork("x");\n', true],
    ['import * as cp from "node:child_process";\ncp.execSync("x");\n', false],
    ['const k = await spawnKeeper({});\nconst s = await bootRealServer();\n', true],
    ['import * as child$ from "node:child_process";\nchild$.spawn("x");\n', true],
  ])("L-22 decision table: %j → %s", (source, expected) => {
    expect(isRealProcessTest(source)).toBe(expected);
  });

  it("does not count `import type { spawn }` or an inline `type` specifier", () => {
    expect(isRealProcessTest('import type { spawn } from "node:child_process";\n')).toBe(false);
    expect(isRealProcessTest('import { type spawn } from "node:child_process";\n')).toBe(false);
    expect(isRealProcessTest('import { execFileSync, type ChildProcess } from "node:child_process";\n')).toBe(false);
  });

  it("accepts a // line comment with a reason on the same line, standalone or trailing", () => {
    expect(hasOptOut(`${VALUE}// real-process-exempt: spawns nothing at runtime\n`)).toBe(true);
    expect(hasOptOut(`${VALUE}const x = 1; // real-process-exempt: short-lived git call\n`)).toBe(true);
  });

  it("rejects an empty reason, a reason only on the next line, and a bare marker at end of file", () => {
    expect(hasOptOut(`${VALUE}// real-process-exempt:\n`)).toBe(false);
    expect(hasOptOut(`${VALUE}// real-process-exempt:   \n`)).toBe(false);
    expect(hasOptOut(`${VALUE}// real-process-exempt:\n// because git is fast\n`)).toBe(false);
    expect(hasOptOut(`${VALUE}// real-process-exempt:`)).toBe(false);
  });

  it("rejects the marker inside a string, a template literal or a block comment", () => {
    expect(hasOptOut(`${VALUE}const s = "// real-process-exempt: reason";\n`)).toBe(false);
    expect(hasOptOut(`${VALUE}const s = \`// real-process-exempt: reason\`;\n`)).toBe(false);
    expect(hasOptOut(`${VALUE}/* // real-process-exempt: reason */\n`)).toBe(false);
    expect(hasOptOut(`${VALUE}/**\n * real-process-exempt: reason\n */\n`)).toBe(false);
  });
});

/**
 * A server `*.budget.test.*` file is in NEITHER phase by design (spec `parallel-test-execution`,
 * change: stabilize-blocking-test-lanes D1): both configs exclude it with the `BUDGET_TEST_EXCLUDE`
 * spread, and only the nightly budget lane (`RUN_BUDGET_TESTS=1`) collects it. The guard above must
 * stay unchanged by that: its "in neither" check flags literal `src/….test.ts` paths only.
 */
describe("server budget files and the real-process guard (E32)", () => {
  const budgetFilesUnder = (dir: string, acc: string[] = []): string[] => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === "dist") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) budgetFilesUnder(full, acc);
      else if (/\.budget\.test\.[cm]?[jt]sx?$/.test(entry.name)) acc.push(path.relative(SERVER_DIR, full).replace(/\\/g, "/"));
    }
    return acc;
  };

  it("both server configs exclude the lane through the BUDGET_TEST_EXCLUDE spread, with no literal budget path", () => {
    const main = fs.readFileSync(MAIN_CONFIG, "utf-8");
    const excludeBlock = main.match(/exclude:\s*\[([\s\S]*?)\]/)?.[1] ?? "";
    expect(excludeBlock).toContain("...BUDGET_TEST_EXCLUDE");
    expect(excludeBlock).toContain("REAL_PROCESS_TESTS");
    // The guard's stray filter (check (b)) sees nothing to flag in the spread.
    expect([...excludeBlock.matchAll(/"([^"]+)"/g)].map((x) => x[1]).filter((p) => /^src\/.*\.test\.ts$/.test(p))).toEqual([]);
    const real = fs.readFileSync(REAL_PROCESS_CONFIG, "utf-8");
    expect(real).toMatch(/exclude:\s*\[[^\]]*\.\.\.BUDGET_TEST_EXCLUDE/);
  });

  it("no server budget file is listed in REAL_PROCESS_TESTS, so it is in neither phase", () => {
    const listed = readList();
    expect(listed.filter((f) => /\.budget\.test\./.test(f))).toEqual([]);
    for (const rel of budgetFilesUnder(path.join(SERVER_DIR, "src"))) expect(listed, rel).not.toContain(rel);
  });

  it("no server budget file is a real-process test (L-25); pi-gateway-socket-transport.budget keeps no `spawn` import", () => {
    const offenders = budgetFilesUnder(path.join(SERVER_DIR, "src")).filter((rel) => {
      const source = fs.readFileSync(path.join(SERVER_DIR, rel), "utf-8");
      return isRealProcessTest(source) && !hasOptOut(source);
    });
    expect(offenders).toEqual([]);
    const gateway = path.join(SERVER_DIR, "src", "__tests__", "pi-gateway-socket-transport.budget.test.ts");
    expect(isRealProcessTest(fs.readFileSync(gateway, "utf-8"))).toBe(false);
  });

  it("the lane check counts every present server budget file in the lane (exit 0)", () => {
    const env = { ...process.env } as Record<string, string | undefined>;
    delete env["RUN_BUDGET_TESTS"];
    for (const k of Object.keys(env)) if (k.startsWith("VITEST")) delete env[k];
    const r = spawnSync(process.execPath, [path.join(REPO_ROOT, "scripts", "check-budget-lane.mjs")], {
      cwd: REPO_ROOT,
      env: env as NodeJS.ProcessEnv,
      encoding: "utf8",
      timeout: 120_000,
    });
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
  }, 150_000);
});

/**
 * Scope pin (change: migrate-budget-assertions, test-plan L-27): guard (c) walks `packages/server/src`
 * only, so a budget file of another package that value-imports `spawnSync` (deck3d's P1 build budget)
 * is not a real-process finding. A future widening of the walk must be a deliberate change.
 */
describe("real-process guard scope: non-server budget files (L-27)", () => {
  const DECK3D_BUDGET = path.join(REPO_ROOT, "packages", "deck3d", "src", "render", "__tests__", "p1-build-budget.budget.test.ts");

  it("a deck3d budget file that value-imports spawnSync matches the predicate, has no opt-out and is outside the walk", () => {
    const src = fs.readFileSync(DECK3D_BUDGET, "utf-8");
    expect(isRealProcessTest(src)).toBe(true);
    expect(hasOptOut(src)).toBe(false);
    const walked = serverTestFiles(path.join(SERVER_DIR, "src"));
    expect(walked.every((rel) => rel.startsWith("src/"))).toBe(true);
    expect(walked.filter((rel) => rel.includes("p1-build-budget"))).toEqual([]);
  });
});
