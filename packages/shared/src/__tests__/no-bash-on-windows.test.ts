/**
 * Repo-level invariant: no GitHub Actions step that can run on a
 * Windows runner SHALL run under `bash`. Bash on Windows runners
 * is provided by Git for Windows' MSYS2 layer, which translates Win32
 * paths to POSIX form (`D:\a\...` → `/d/a/...`) for any bash variable
 * produced by `pwd`, `dirname`, etc. That POSIX-form string is invisible
 * to native binaries (notably `node.exe`) when embedded in arguments,
 * producing a recurring class of `MODULE_NOT_FOUND` / `ENOENT` bugs.
 *
 * Cross-OS build orchestration MUST be expressed in `.mjs` scripts
 * invoked by `node`. POSIX-only steps MAY use `shell: bash` provided
 * they are gated by an `if:` filter that excludes Windows. Windows-only
 * steps MAY use `shell: pwsh`.
 *
 * If this test fails, port the offending step to `node` (cross-OS) or
 * split it per-OS (`bash` for POSIX, `pwsh` for Windows) and gate each
 * arm with an `if:` host filter (`runner.os != 'Windows'` / `== 'Windows'`).
 *
 * See change: eliminate-bash-on-windows-runners, rehearse-runtime-asset-matrix.
 *
 * Model (YAML is parsed with the `yaml` package; block and flow style are
 * therefore identical):
 *
 *   - A job is expanded into matrix "legs" (axes cross product, `exclude`,
 *     `include` merge into ORIGINAL combinations only, else append as a
 *     separate leg). A leg is Windows-reachable when `runs-on` names
 *     `windows-*`, the matrix key `runs-on` references (`${{ matrix.<k> }}`)
 *     matches `windows-*` on that leg, its `os` matches `windows-*`, or its
 *     `platform` is `win32`. A matrix that is an expression (`${{ fromJSON(...) }}`, or a
 *     key of it) cannot be resolved statically and counts as
 *     Windows-reachable with every value unknown.
 *   - Effective shell of a step = step `shell:` else job
 *     `defaults.run.shell` else workflow `defaults.run.shell`.
 *   - A step is exempt when its `if:` is false for EVERY Windows leg
 *     (computed from the job's actual `os` values).
 *
 * Supported `if:` grammar (anything else fails closed → treated as
 * Windows-reachable, forcing the contributor to write a recognised form
 * or extend this evaluator):
 *
 *   - bare boolean       : `true` / `false`
 *   - matrix comparison  : `matrix.(platform|arch|os) ==|!= 'X'`
 *   - runner comparison  : `runner.os ==|!= 'Windows'`
 *   - conjunction        : `<expr> && <expr>`
 *   - disjunction        : `<expr> || <expr>`
 *   - negation           : `!(<expr>)`, `!true`, `!false` (an unparenthesized
 *                          `!a == b` binds as `(!a) == b` in GitHub → fails closed)
 *   - parens             : `(<expr>)`
 *   - optional `${{ … }}` wrapper
 *
 * A matrix key that is unknown (expression matrix) and referenced by an
 * `if:` comparison fails closed.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { LineCounter, isMap, isSeq, parseDocument } from "yaml";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..", "..");

/** Workflow files this lint scans. */
export const WORKFLOW_FILES: readonly string[] = [
  ".github/workflows/publish.yml",
  ".github/workflows/ci.yml",
  // Full-suite nightly (change: speed-up-ci-affected-tests).
  ".github/workflows/nightly-tests.yml",
  // The standalone-install-smoke-windows job moved out of ci.yml into the
  // reusable `_smoke.yml` in change gate-publish-on-smoke-and-tests. Keep
  // the lint pointing at where the Windows runner actually lives.
  ".github/workflows/_smoke.yml",
  // change: rehearse-runtime-asset-matrix
  ".github/workflows/nightly.yml",
  ".github/workflows/_runtime-asset.yml",
  ".github/workflows/_electron-build.yml",
  // change: add-sculta-modelling (D6) — Jolteon build matrix incl. win32-x64
  ".github/workflows/jolteon-runtime.yml",
];

/** A `matrix.platform` value that means "Windows". */
const WINDOWS_PLATFORMS = new Set(["win32"]);
const WINDOWS_OS_RE = /^windows-/i;

// ---------------------------------------------------------------------------
// Matrix legs
// ---------------------------------------------------------------------------

/** A matrix value that cannot be resolved statically. */
const UNKNOWN = Symbol("unknown");
type Val = string | undefined | typeof UNKNOWN;
interface LegInfo {
  vals: Record<string, Val>;
  /** `runs-on` names a Windows runner, so every leg of the job is Windows. */
  forced: boolean;
  /** Matrix key `runs-on` reads (`${{ matrix.<key> }}`), if any. */
  runsOnKey: string | null;
}

function isExpr(v: unknown): boolean {
  return typeof v === "string" && v.includes("${{");
}

function scalar(v: unknown): Val {
  if (v == null) return undefined;
  if (isExpr(v)) return UNKNOWN;
  if (typeof v === "object") return UNKNOWN;
  return String(v);
}

function axisValues(v: unknown): Val[] {
  return Array.isArray(v) ? v.map(scalar) : [scalar(v)];
}

function runsOnNamesWindows(runsOn: unknown): boolean {
  const labels: unknown[] = Array.isArray(runsOn)
    ? runsOn
    : runsOn && typeof runsOn === "object"
      ? Array.isArray((runsOn as { labels?: unknown }).labels)
        ? ((runsOn as { labels: unknown[] }).labels)
        : [(runsOn as { labels?: unknown }).labels]
      : [runsOn];
  return labels.some((l) => typeof l === "string" && WINDOWS_OS_RE.test(l));
}

/** The matrix key a `runs-on: ${{ matrix.<key> }}` expression reads, if any. */
function runsOnMatrixKey(runsOn: unknown): string | null {
  const m = typeof runsOn === "string" ? runsOn.match(/^\s*\$\{\{\s*matrix\.([\w-]+)\s*\}\}\s*$/) : null;
  return m ? m[1] : null;
}

/** Expand `strategy.matrix` into legs (GitHub semantics, approximated). */
function expandMatrix(matrix: unknown): Record<string, Val>[] {
  if (matrix == null) return [{}];
  const exprLegs = (): Record<string, Val>[] =>
    ["x64", "arm64"].map((arch) => ({
      os: UNKNOWN,
      platform: "win32",
      arch,
    }));
  if (typeof matrix !== "object" || Array.isArray(matrix)) return exprLegs();
  const m = matrix as Record<string, unknown>;
  // The whole matrix, or any key of it, is an expression.
  if (Object.values(m).some((v) => typeof v === "string" && isExpr(v))) {
    return exprLegs();
  }

  const axes = Object.keys(m).filter((k) => k !== "include" && k !== "exclude");
  let legs: Record<string, Val>[] = [];
  if (axes.length > 0) {
    legs = [{}];
    for (const k of axes) {
      const next: Record<string, Val>[] = [];
      for (const leg of legs) {
        for (const v of axisValues(m[k])) next.push({ ...leg, [k]: v });
      }
      legs = next;
    }
  }

  const asList = (v: unknown): Record<string, unknown>[] =>
    (Array.isArray(v) ? v : v == null ? [] : [v]).filter(
      (e): e is Record<string, unknown> => !!e && typeof e === "object",
    );

  for (const ex of asList(m.exclude)) {
    legs = legs.filter(
      (leg) => !Object.entries(ex).every(([k, v]) => leg[k] === scalar(v)),
    );
  }
  // GitHub merges an include entry only into ORIGINAL combinations; appended
  // rows stay separate legs and are never overwritten by a later entry.
  const original = [...legs];
  for (const inc of asList(m.include)) {
    const entry = Object.fromEntries(
      Object.entries(inc).map(([k, v]) => [k, scalar(v)]),
    ) as Record<string, Val>;
    const matches = original.filter((leg) =>
      Object.entries(entry).every(
        ([k, v]) => !axes.includes(k) || leg[k] === v || v === UNKNOWN,
      ),
    );
    if (matches.length === 0) {
      legs.push(entry);
      continue;
    }
    for (const leg of matches) {
      for (const [k, v] of Object.entries(entry)) {
        if (!axes.includes(k)) leg[k] = v;
      }
    }
  }
  return legs.length > 0 ? legs : [{}];
}

function isWindowsLeg(leg: LegInfo): boolean {
  if (leg.forced) return true;
  if (leg.runsOnKey !== null) {
    const host = leg.vals[leg.runsOnKey];
    if (host === UNKNOWN || (typeof host === "string" && WINDOWS_OS_RE.test(host))) return true;
  }
  const { os, platform } = leg.vals;
  if (os === UNKNOWN || platform === UNKNOWN) return true;
  if (typeof os === "string" && WINDOWS_OS_RE.test(os)) return true;
  return typeof platform === "string" && WINDOWS_PLATFORMS.has(platform);
}

// ---------------------------------------------------------------------------
// `if:` evaluator
// ---------------------------------------------------------------------------

interface EvalCtx {
  matrix: Record<string, Val>;
  runnerOs: string;
}

function lookup(ctx: EvalCtx, ref: string): Val {
  if (ref === "runner.os") return ctx.runnerOs;
  const v = ctx.matrix[ref.slice("matrix.".length)];
  return v;
}

function balanced(s: string): boolean {
  let depth = 0;
  let q: string | null = null;
  for (const c of s) {
    if (q) {
      if (c === q) q = null;
      continue;
    }
    if (c === "'" || c === '"') q = c;
    else if (c === "(") depth += 1;
    else if (c === ")") depth -= 1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

/** Split at the first top-level (outside parens/quotes) occurrence of `op`. */
function splitTop(e: string, op: string): [string, string] | null {
  let depth = 0;
  let q: string | null = null;
  for (let i = 0; i < e.length; i++) {
    const c = e[i];
    if (q) {
      if (c === q) q = null;
      continue;
    }
    if (c === "'" || c === '"') q = c;
    else if (c === "(") depth += 1;
    else if (c === ")") depth -= 1;
    else if (depth === 0 && e.startsWith(op, i)) {
      return [e.slice(0, i).trim(), e.slice(i + op.length).trim()];
    }
  }
  return null;
}

/** Evaluate the small `if:` grammar. Throws on unrecognised input. */
function evaluate(expr: string, ctx: EvalCtx): boolean {
  let e = expr.trim();
  const wrapped = e.match(/^\$\{\{([\s\S]*)\}\}$/);
  if (wrapped) e = wrapped[1].trim();
  if (e === "true") return true;
  if (e === "false") return false;

  const orSplit = splitTop(e, "||");
  if (orSplit) return evaluate(orSplit[0], ctx) || evaluate(orSplit[1], ctx);
  const andSplit = splitTop(e, "&&");
  if (andSplit) return evaluate(andSplit[0], ctx) && evaluate(andSplit[1], ctx);

  if (e.startsWith("(") && e.endsWith(")") && balanced(e.slice(1, -1))) {
    return evaluate(e.slice(1, -1), ctx);
  }
  if (e.startsWith("!")) {
    const operand = e.slice(1).trim();
    // `!` binds tighter than `==`/`!=` in GitHub: only a whole parenthesized
    // group or a bare boolean may follow; anything else fails closed.
    const whole =
      operand === "true" ||
      operand === "false" ||
      (operand.startsWith("(") && operand.endsWith(")") && balanced(operand.slice(1, -1)));
    if (!whole) throw new Error(`unparenthesized negation: ${expr}`);
    return !evaluate(operand, ctx);
  }

  const atom = e.match(
    /^(matrix\.(?:platform|arch|os)|runner\.os)\s*(==|!=)\s*['"]([^'"]*)['"]$/,
  );
  if (atom) {
    const [, ref, op, lit] = atom;
    const v = lookup(ctx, ref);
    if (v === UNKNOWN) throw new Error(`unknown value for ${ref}`);
    // GitHub string comparison is case-insensitive; a missing key is "".
    const eq = (v ?? "").toLowerCase() === lit.toLowerCase();
    return op === "==" ? eq : !eq;
  }

  throw new Error(`unrecognised if-expression: ${expr}`);
}

/**
 * Is the step reachable on ANY Windows leg? An unevaluable `if:` fails
 * closed (reachable).
 */
function reachableOnWindows(ifExpr: string | null, legs: LegInfo[]): boolean {
  if (ifExpr == null || ifExpr === "") return true;
  for (const leg of legs) {
    try {
      if (evaluate(ifExpr, { matrix: leg.vals, runnerOs: "Windows" })) {
        return true;
      }
    } catch {
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Workflow checker
// ---------------------------------------------------------------------------

export interface Violation {
  workflow: string;
  job: string;
  /** Step `name:`, or `<unnamed step>`. */
  step: string;
  /** 1-indexed line of the step's first key. */
  line: number;
  shell: string;
  if_: string | null;
}

function shellOf(node: unknown): string | null {
  if (!node || typeof node !== "object") return null;
  const run = (node as { run?: unknown }).run;
  const shell = run && typeof run === "object" ? (run as { shell?: unknown }).shell : null;
  return typeof shell === "string" ? shell : null;
}

function isBash(shell: string | null): boolean {
  return shell != null && /^\s*bash(\s|$)/i.test(shell);
}

/**
 * Check one workflow's YAML text. Returns one violation per step that runs
 * under bash and is reachable on a Windows leg.
 */
export function checkWorkflowText(workflow: string, text: string): Violation[] {
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { lineCounter });
  if (doc.errors.length > 0) {
    throw new Error(`${workflow}: YAML parse error: ${doc.errors[0].message}`);
  }
  const root = doc.toJS() as {
    defaults?: unknown;
    jobs?: Record<string, Record<string, unknown>>;
  } | null;
  const wfShell = shellOf(root?.defaults);
  const out: Violation[] = [];

  for (const [jobName, job] of Object.entries(root?.jobs ?? {})) {
    if (!job || typeof job !== "object") continue;
    const steps = job.steps;
    if (!Array.isArray(steps)) continue;

    const forced = runsOnNamesWindows(job["runs-on"]);
    const runsOnKey = runsOnMatrixKey(job["runs-on"]);
    const strategy = job.strategy as { matrix?: unknown } | undefined;
    const legs = expandMatrix(strategy?.matrix)
      .map((vals): LegInfo => ({ vals, forced, runsOnKey }))
      .filter(isWindowsLeg);
    if (legs.length === 0) continue;

    const jobShell = shellOf(job.defaults);
    const stepSeq = doc.getIn(["jobs", jobName, "steps"], true);

    steps.forEach((raw, idx) => {
      if (!raw || typeof raw !== "object") return;
      const step = raw as Record<string, unknown>;
      const own = typeof step.shell === "string" ? step.shell : null;
      const effective =
        own ?? (step.run != null ? (jobShell ?? wfShell) : null);
      if (!isBash(effective)) return;

      const ifRaw = step.if;
      const ifExpr = ifRaw == null ? null : String(ifRaw);
      if (!reachableOnWindows(ifExpr, legs)) return;

      let line = 0;
      if (isSeq(stepSeq)) {
        const node = stepSeq.items[idx];
        const offset = isMap(node) ? node.range?.[0] : undefined;
        if (offset != null) line = lineCounter.linePos(offset).line;
      }
      out.push({
        workflow,
        job: jobName,
        step: typeof step.name === "string" ? step.name : "<unnamed step>",
        line,
        shell: effective ?? "",
        if_: ifExpr,
      });
    });
  }
  return out;
}

function formatViolation(v: Violation): string {
  return (
    `  ${v.workflow}:${v.line} job '${v.job}' step '${v.step}' runs under ` +
    `\`${v.shell}\` and is reachable on Windows (if: ${v.if_ ?? "<none>"})`
  );
}

function assertNoViolations(vs: Violation[]): void {
  if (vs.length === 0) return;
  throw new Error(
    `Found ${vs.length} bash-on-Windows step(s).\n` +
      vs.map(formatViolation).join("\n") +
      `\n\nPort each offender to .mjs (cross-OS) OR split per-OS ` +
      "(bash gated by `if: runner.os != 'Windows'` for POSIX, " +
      `pwsh for Windows).\n` +
      `See change: eliminate-bash-on-windows-runners.`,
  );
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("no `shell: bash` step is reachable on a Windows runner", () => {
  for (const wf of WORKFLOW_FILES) {
    it(`${wf}: no bash steps reachable on Windows`, () => {
      const abs = path.join(REPO_ROOT, wf);
      expect(fs.existsSync(abs), `${wf} must exist`).toBe(true);
      assertNoViolations(checkWorkflowText(wf, fs.readFileSync(abs, "utf8")));
    });
  }

  it("E38 real workflow files pass and WORKFLOW_FILES covers all 8 paths", () => {
    expect(WORKFLOW_FILES).toEqual(
      expect.arrayContaining([
        ".github/workflows/publish.yml",
        ".github/workflows/ci.yml",
        ".github/workflows/nightly-tests.yml",
        ".github/workflows/_smoke.yml",
        ".github/workflows/nightly.yml",
        ".github/workflows/_runtime-asset.yml",
        ".github/workflows/_electron-build.yml",
        ".github/workflows/jolteon-runtime.yml",
      ]),
    );
    expect(WORKFLOW_FILES).toHaveLength(8);
    const all = WORKFLOW_FILES.flatMap((wf) =>
      checkWorkflowText(wf, fs.readFileSync(path.join(REPO_ROOT, wf), "utf8")),
    );
    expect(all.map(formatViolation)).toEqual([]);
  });
});

describe("no-bash checker fixtures", () => {
  const WF = "fixture.yml";

  it("E31 flow-style Windows matrix entry with shell: bash fails naming workflow, job, step", () => {
    const vs = checkWorkflowText(
      WF,
      `
jobs:
  build:
    runs-on: \${{ matrix.os }}
    strategy:
      matrix:
        include:
          - { os: ubuntu-latest, platform: linux, arch: x64 }
          - { os: windows-latest, platform: win32, arch: x64 }
    steps:
      - name: Do thing
        shell: bash
        run: echo hi
`,
    );
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ workflow: WF, job: "build", step: "Do thing" });
    expect(formatViolation(vs[0])).toContain("fixture.yml");
  });

  it("E31b appended include rows stay separate legs: Windows first is still reachable", () => {
    // GitHub merges an include entry only into ORIGINAL axis combinations;
    // a later entry never overwrites an earlier appended row.
    const vs = checkWorkflowText(
      WF,
      `
jobs:
  build:
    runs-on: \${{ matrix.os }}
    strategy:
      matrix:
        include:
          - { os: windows-latest, platform: win32, arch: x64 }
          - { os: ubuntu-latest, platform: linux, arch: x64 }
    steps:
      - name: Do thing
        shell: bash
        run: echo hi
`,
    );
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ job: "build", step: "Do thing" });
  });

  it("E31c runs-on from a matrix key makes a windows-* value of that key Windows-reachable", () => {
    const vs = checkWorkflowText(
      WF,
      `
jobs:
  build:
    runs-on: \${{ matrix.runner }}
    strategy:
      matrix:
        runner: [ubuntu-latest, windows-latest]
    steps:
      - name: Do thing
        shell: bash
        run: echo hi
`,
    );
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ job: "build", step: "Do thing" });
  });

  it("E31d an unparenthesized negation binds to the operand (GitHub precedence), parenthesized negation exempts", () => {
    const fixture = (ifExpr: string) => `
jobs:
  build:
    runs-on: \${{ matrix.os }}
    strategy:
      matrix:
        include:
          - { os: windows-latest, platform: win32 }
    steps:
      - name: Bash step
        if: \${{ ${ifExpr} }}
        shell: bash
        run: echo hi
`;
    // GitHub: (!matrix.platform) != 'darwin' → false != 'darwin' → true on win32.
    expect(checkWorkflowText(WF, fixture("!matrix.platform != 'darwin'"))).toHaveLength(1);
    // !(win32 != darwin) → false on win32: exempt.
    expect(checkWorkflowText(WF, fixture("!(matrix.platform != 'darwin')"))).toEqual([]);
  });

  it("E31e the failure message recommends a host guard (runner.os), not a matrix key", () => {
    const vs = checkWorkflowText(
      WF,
      `
jobs:
  win:
    runs-on: windows-latest
    steps:
      - name: Plain
        shell: bash
        run: echo hi
`,
    );
    expect(() => assertNoViolations(vs)).toThrow(/runner\.os != 'Windows'/);
  });

  it("E32 job-level default bash on an os list fails naming the step line", () => {
    const vs = checkWorkflowText(
      WF,
      `
jobs:
  real:
    runs-on: \${{ matrix.os }}
    defaults:
      run:
        shell: bash
    strategy:
      matrix:
        os: [ubuntu-latest, windows-latest]
    steps:
      - run: echo hi
`,
    );
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ job: "real", step: "<unnamed step>", line: 12 });
    expect(formatViolation(vs[0])).toContain("fixture.yml:12");
  });

  it("E33 workflow-level default bash on a windows runs-on job fails", () => {
    const vs = checkWorkflowText(
      WF,
      `
defaults:
  run:
    shell: bash
jobs:
  win:
    runs-on: windows-latest
    steps:
      - name: Plain run
        run: echo hi
`,
    );
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ job: "win", step: "Plain run" });
    // job-level default overrides the workflow-level one
    expect(
      checkWorkflowText(
        WF,
        `
defaults:
  run:
    shell: bash
jobs:
  win:
    runs-on: windows-latest
    defaults:
      run:
        shell: pwsh
    steps:
      - name: Plain run
        run: echo hi
`,
      ),
    ).toEqual([]);
  });

  it("E34 an unnamed step is scanned and named by job and line", () => {
    const vs = checkWorkflowText(
      WF,
      `
jobs:
  win:
    runs-on: windows-2022
    steps:
      - uses: actions/checkout@v4
      - run: node x.js
        shell: bash
`,
    );
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ job: "win", step: "<unnamed step>", line: 7 });
  });

  it("E35 matrix.os exemption holds with 1 Windows label, fails with 2", () => {
    const fixture = (osList: string) => `
jobs:
  build:
    runs-on: \${{ matrix.os }}
    strategy:
      matrix:
        os: [${osList}]
    steps:
      - name: Posix only
        if: matrix.os != 'windows-latest'
        shell: bash
        run: echo hi
`;
    expect(
      checkWorkflowText(WF, fixture("ubuntu-latest, windows-latest")),
    ).toEqual([]);
    const vs = checkWorkflowText(
      WF,
      fixture("ubuntu-latest, windows-latest, windows-2022"),
    );
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ job: "build", step: "Posix only" });
  });

  it("E36 runner.os != 'Windows' exempts a bash step", () => {
    expect(
      checkWorkflowText(
        WF,
        `
jobs:
  win:
    runs-on: windows-latest
    steps:
      - name: Posix only
        if: runner.os != 'Windows'
        shell: bash
        run: echo hi
`,
      ),
    ).toEqual([]);
  });

  it("E37 an expression matrix counts as Windows-reachable (a) without if, (b) cleared by a platform if", () => {
    const fixture = (ifLine: string) => `
jobs:
  build:
    runs-on: \${{ matrix.os }}
    strategy:
      matrix: \${{ fromJSON(needs.x.outputs.m) }}
    steps:
      - name: Bash step
${ifLine}        shell: bash
        run: echo hi
`;
    const a = checkWorkflowText(WF, fixture(""));
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ job: "build", step: "Bash step" });
    expect(
      checkWorkflowText(WF, fixture("        if: matrix.platform == 'darwin'\n")),
    ).toEqual([]);
    // a key of the matrix being an expression behaves the same
    expect(
      checkWorkflowText(
        WF,
        `
jobs:
  build:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        include: \${{ fromJSON(needs.x.outputs.m) }}
    steps:
      - name: Bash step
        shell: bash
        run: echo hi
`,
      ),
    ).toHaveLength(1);
  });
});
