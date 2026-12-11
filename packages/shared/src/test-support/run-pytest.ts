/**
 * Run one package's quick-tier pytest suites from a vitest wrapper test (change: pool-satellite-ci-jobs, D1/D2).
 *
 * The command is `uv run --no-project --python 3.14 --with pytest [--with-requirements <abs> | --with <pkg>…]
 * pytest -q -rs <abs tests dir> [--ignore=<abs deep-tier path>…]`, run from the repo root. `--no-project` keeps a
 * package's own `pyproject.toml` / `uv.lock` out of play, so nothing is written into the tree.
 *
 * Toolchain: a missing `uv` (or `ffmpeg`, when asked) skips with a reason naming it — unless
 * `PI_PYTEST_REQUIRED=1` (set by the CI unit shards), where it throws. A pytest failure throws, and so does any
 * `SKIPPED` line in the `-rs` summary: a skipped quick-tier test must never read as green.
 *
 * `UV_CACHE_DIR` / `UV_PYTHON_INSTALL_DIR` sit under `os.tmpdir()/pi-uv-cache`: `test:parallel` replaces HOME per
 * run, so uv's default cache would be cold every time (CI caches this path with `actions/cache`).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { it } from "vitest";
import { execFileAsync } from "../platform/exec.js";

/** Repo root: this file is `packages/shared/src/test-support/run-pytest.ts`. */
export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");

/** Default per-test timeout of a wrapper (design D1). */
export const PYTEST_TIMEOUT_MS = 10 * 60 * 1000;

export interface PytestOptions {
  /** Absolute tests directory. */
  testsDir: string;
  /** Absolute requirements file (`--with-requirements`). */
  requirements?: string;
  /** Extra packages (`--with <pkg>` each). */
  with?: string[];
  /** Absolute deep-tier paths to deselect (`--ignore=`). */
  ignore?: string[];
  /** The suite needs `ffmpeg` on PATH. */
  ffmpeg?: boolean;
  /** Environment to read PATH / PI_PYTEST_REQUIRED from and to pass to uv (default `process.env`). */
  env?: NodeJS.ProcessEnv;
}

/** Absolute path of `name` on the env's PATH, or null. */
export function findOnPath(name: string, env: NodeJS.ProcessEnv = process.env): string | null {
  // PATHEXT exists only on Windows; elsewhere the bare name is the executable.
  const exts = ["", ...(env.PATHEXT ?? "").split(";").filter(Boolean)];
  for (const dir of (env.PATH ?? env.Path ?? "").split(path.delimiter).filter(Boolean)) {
    for (const ext of exts) {
      const candidate = path.join(dir, name + ext);
      try {
        if (fs.statSync(candidate).isFile()) return candidate;
      } catch {
        /* not here */
      }
    }
  }
  return null;
}

/**
 * Null when the toolchain is present, else the skip reason. Throws instead when `PI_PYTEST_REQUIRED=1`.
 */
export function checkPytestToolchain(opts: Pick<PytestOptions, "ffmpeg" | "env">): string | null {
  const env = opts.env ?? process.env;
  const missing = ["uv", ...(opts.ffmpeg ? ["ffmpeg"] : [])].filter((tool) => !findOnPath(tool, env));
  if (missing.length === 0) return null;
  const reason = `${missing.join(" and ")} not found on PATH`;
  if (env.PI_PYTEST_REQUIRED === "1") throw new Error(`pytest toolchain required (PI_PYTEST_REQUIRED=1): ${reason}`);
  return reason;
}

/** The uv argv (after the `uv` binary), the cwd and the env for one run. */
export function pytestCommand(opts: PytestOptions): { args: string[]; cwd: string; env: NodeJS.ProcessEnv } {
  const deps = [
    ...(opts.requirements ? ["--with-requirements", opts.requirements] : []),
    ...(opts.with ?? []).flatMap((p) => ["--with", p]),
  ];
  const args = [
    "run",
    "--no-project",
    "--python",
    "3.14",
    "--with",
    "pytest",
    ...deps,
    "pytest",
    "-q",
    "-rs",
    opts.testsDir,
    ...(opts.ignore ?? []).map((p) => `--ignore=${p}`),
  ];
  const cache = path.join(os.tmpdir(), "pi-uv-cache");
  const env = {
    ...(opts.env ?? process.env),
    UV_CACHE_DIR: path.join(cache, "cache"),
    UV_PYTHON_INSTALL_DIR: path.join(cache, "python"),
  };
  return { args, cwd: REPO_ROOT, env };
}

/** `SKIPPED …` lines of a pytest `-rs` summary. */
export function skippedLines(output: string): string[] {
  return output.split(/\r?\n/).filter((l) => /^SKIPPED\b/.test(l.trim()));
}

/**
 * Run pytest through uv. Resolves with the output; rejects on a non-zero exit (message carries the
 * `FAILED`/`ERROR` lines and the tail) or on any skipped test (message names each `SKIPPED` line).
 */
export async function runPytest(opts: PytestOptions): Promise<string> {
  const env = opts.env ?? process.env;
  const uv = findOnPath("uv", env);
  if (!uv) throw new Error("uv not found on PATH");
  const { args, cwd, env: runEnv } = pytestCommand(opts);
  let output: string;
  try {
    const r = await execFileAsync(uv, args, { cwd, env: runEnv, maxBuffer: 64 * 1024 * 1024 });
    output = `${r.stdout}${r.stderr}`;
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; code?: number | string };
    const out = `${err.stdout ?? ""}${err.stderr ?? ""}`;
    const failed = out.split(/\r?\n/).filter((l) => /^(FAILED|ERROR)\b/.test(l.trim()));
    throw new Error(`pytest exited ${err.code ?? "non-zero"}:\n${[...failed, "--- tail ---", ...out.split(/\r?\n/).slice(-40)].join("\n")}`);
  }
  const skipped = skippedLines(output);
  if (skipped.length > 0) throw new Error(`pytest reported ${skipped.length} skipped test(s):\n${skipped.join("\n")}`);
  return output;
}

/**
 * Register one vitest case that runs the package's quick-tier pytest suites: skipped with a reason when the
 * toolchain is missing (failing instead under `PI_PYTEST_REQUIRED=1`).
 */
export function pytestQuickTier(title: string, opts: PytestOptions, timeout = PYTEST_TIMEOUT_MS): void {
  it(
    title,
    async (ctx) => {
      const skip = checkPytestToolchain(opts);
      if (skip) {
        ctx.skip(skip);
        return;
      }
      await runPytest(opts);
    },
    timeout,
  );
}
