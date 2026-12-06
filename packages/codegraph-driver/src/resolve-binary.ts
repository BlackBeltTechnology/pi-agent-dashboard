/**
 * CodeGraph binary resolution ladder (design D9).
 *
 *   1. `CODEGRAPH_BIN` override (env, or the `override` option)
 *   2. `codegraph` on `PATH`
 *   3. the npm global prefix — resolved DIRECTLY from `npm prefix -g` (+ the
 *      user-scoped fallback prefix), NOT by re-probing PATH: the global bin
 *      dir is often not on the dashboard server's PATH
 *   4. none → `{ unavailable, installHint }`
 *
 * No bundled rung: Electron does not ship the binary (the per-arch prebuilts are
 * ~300 MB unpacked each — spike 6.1).
 *
 * Every candidate is validated by a bounded `version` probe BEFORE it is trusted;
 * a candidate that fails (any executable merely NAMED `codegraph`) is skipped in
 * favour of the next. `presence()` and the extension share THIS function — one
 * truth source.
 *
 * See change: add-codegraph-code-plane (tasks 2.1, 2.7, 2.9).
 */
import { statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { type Runnable, run } from "./spawn.js";
import type { BinaryRung, RejectedCandidate, ResolvedBinary, ResolveOutcome } from "./types.js";

export const CODEGRAPH_PIN = "1.6.7";
export const CODEGRAPH_NPM_PACKAGE = "@colbymchenry/codegraph";
const PROBE_TIMEOUT_MS = 5_000;
const VERSION_RE = /^\d+\.\d+\.\d+/;

export const INSTALL_HINT = `Install CodeGraph: npm install -g ${CODEGRAPH_NPM_PACKAGE}@${CODEGRAPH_PIN} (or set CODEGRAPH_BIN to an existing binary)`;

export interface ResolveOptions {
  env?: NodeJS.ProcessEnv;
  /** Config-supplied override; wins over `CODEGRAPH_BIN`. */
  override?: string;
  platform?: NodeJS.Platform;
  /** Test seam: the npm global prefix. Default: `npm prefix -g` (bounded). */
  npmPrefix?: () => Promise<string | undefined>;
  /** Extra prefixes searched on rung 3 after the global prefix (the user-scoped install target). */
  extraPrefixes?: string[];
}

/** True when running inside a packaged Electron app (`process.resourcesPath` is set). */
export function isPackagedElectron(): boolean {
  return typeof (process as unknown as { resourcesPath?: unknown }).resourcesPath === "string";
}

/** Writable user-scoped install prefix — never inside a signed application bundle. */
export function userInstallPrefix(home: string = homedir()): string {
  return path.join(home, ".pi", "dashboard", "codegraph");
}

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

/** Probe a candidate: `<bin> version` must exit 0 and print a semver. */
async function probe(bin: Runnable): Promise<{ ok: true; version: string } | { ok: false; reason: string }> {
  const out = await run(bin, ["version"], { timeoutMs: PROBE_TIMEOUT_MS });
  if (out.kind === "spawn-error") return { ok: false, reason: `not executable: ${out.message}` };
  if (out.kind !== "done") return { ok: false, reason: `version probe ${out.kind}` };
  const first = out.stdout.trim().split(/\r?\n/)[0] ?? "";
  if (out.exitCode !== 0 || !VERSION_RE.test(first)) return { ok: false, reason: "version probe failed (not CodeGraph)" };
  return { ok: true, version: first };
}

/** `<dir>/codegraph[.exe]` candidates found on PATH, in PATH order. */
function pathCandidates(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string[] {
  const dirs = (env.PATH ?? env.Path ?? "").split(platform === "win32" ? ";" : ":").filter(Boolean);
  const names = platform === "win32" ? ["codegraph.exe"] : ["codegraph"];
  const out: string[] = [];
  for (const d of dirs) for (const n of names) out.push(path.join(d, n));
  return out.filter(isFile);
}

/** Runnable for a binary under an npm prefix. Windows installs a `.cmd` that cannot be spawned without a shell, so run the shim with node. */
function prefixRunnable(prefix: string, platform: NodeJS.Platform): Runnable | undefined {
  if (platform === "win32") {
    const shim = path.join(prefix, "node_modules", CODEGRAPH_NPM_PACKAGE, "npm-shim.js");
    return isFile(shim) ? { command: process.execPath, prefixArgs: [shim] } : undefined;
  }
  const bin = path.join(prefix, "bin", "codegraph");
  return isFile(bin) ? { command: bin, prefixArgs: [] } : undefined;
}

async function defaultNpmPrefix(): Promise<string | undefined> {
  const npm = process.platform === "win32" ? undefined : "npm"; // platform-branch-ok: standalone package (no shared dependency edge); npm.cmd cannot be spawned without a shell on Windows, so the user-prefix rung carries it
  if (!npm) return undefined;
  const out = await run({ command: npm, prefixArgs: [] }, ["prefix", "-g"], { timeoutMs: PROBE_TIMEOUT_MS });
  if (out.kind !== "done" || out.exitCode !== 0) return undefined;
  return out.stdout.trim() || undefined;
}

type Attempt = (rung: BinaryRung, display: string, runnable: Runnable) => Promise<ResolvedBinary | undefined>;

async function fromPath(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, attempt: Attempt): Promise<ResolvedBinary | undefined> {
  for (const c of pathCandidates(env, platform)) {
    const hit = await attempt("path", c, { command: c, prefixArgs: [] });
    if (hit) return hit;
  }
  return undefined;
}

async function fromPrefixes(prefixes: Array<string | undefined>, platform: NodeJS.Platform, attempt: Attempt): Promise<ResolvedBinary | undefined> {
  for (const prefix of prefixes) {
    const runnable = prefix ? prefixRunnable(prefix, platform) : undefined;
    const hit = runnable ? await attempt("npm-prefix", runnable.prefixArgs[0] ?? runnable.command, runnable) : undefined;
    if (hit) return hit;
  }
  return undefined;
}

export async function resolveBinary(options: ResolveOptions = {}): Promise<ResolveOutcome> {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const rejected: RejectedCandidate[] = [];

  const attempt: Attempt = async (rung, display, runnable) => {
    const p = await probe(runnable);
    if (p.ok) return { command: runnable.command, prefixArgs: runnable.prefixArgs, path: display, rung, version: p.version };
    rejected.push({ path: display, rung, reason: p.reason });
    return undefined;
  };

  const override = options.override ?? env.CODEGRAPH_BIN; // 1. override
  const hit =
    (override ? await attempt("override", override, { command: override, prefixArgs: [] }) : undefined) ??
    (await fromPath(env, platform, attempt)) ?? // 2. PATH
    // 3. npm global prefix (+ user-scoped prefix) — read directly, not via PATH
    (await fromPrefixes([await (options.npmPrefix ?? defaultNpmPrefix)(), ...(options.extraPrefixes ?? [])], platform, attempt));
  if (hit) return { kind: "ok", binary: hit, rejected };
  // 4. none
  return { kind: "unavailable", reason: "codegraph binary not found", installHint: INSTALL_HINT, rejected };
}
