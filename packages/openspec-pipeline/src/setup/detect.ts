/**
 * `openspec-pipeline detect [--json]` — read-only project detection for the
 * `setup-openspec-pipeline` wizard (design D7).
 *
 * Reads only: `git config` / `rev-parse` / `symbolic-ref` (argv-array calls), lockfile and
 * `package.json` / `.pi/settings.json` contents, PATH directories (presence of an executable —
 * nothing is ever run, so no `gh auth`), `~/.pi/dashboard/worktree-init-trust.json` (only when
 * `GET /api/health` answers) and that health endpoint. It never runs a project script or a
 * `worktreeInit` command, and never throws: every probe degrades to its "unknown" value.
 *
 * Exit codes: 0 ok · 2 usage.
 * See change: add-portable-openspec-pipeline (design D7; test-plan #S120–#S129).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readDashboardFileConfig, resolveDashboardPorts } from "../ports.ts";
import { hookDefHash, normalizeHook } from "../vendored/worktree-init-hook.ts";

export type RemoteKind = "github" | "gitlab" | "none" | "other";
export type Mode = "worktree" | "branch" | "in-place";

export interface DetectResult {
  cwd: string;
  /** Repository root when `cwd` is inside a git work tree, else `null`. */
  repoRoot: string | null;
  remote: { name: string; url: string; kind: RemoteKind } | null;
  defaultBranch: string | null;
  packageManager: "pnpm" | "yarn" | "npm" | null;
  testScript: string | null;
  buildScript: string | null;
  tools: { gh: boolean; glab: boolean; docker: boolean; openspec: boolean };
  worktreeInit: { present: boolean; valid: boolean; trusted: boolean };
  dashboard: boolean;
  recommendation: {
    mode: Mode;
    /** `github` / `gitlab` from the remote, `none` without a forge remote, `null` for an `other` remote (asked, never guessed). */
    forgeKind: "github" | "gitlab" | "none" | null;
    reason: string;
  };
}

export interface DetectOptions {
  /** Environment for PATH scanning, port resolution and HOME. Default `process.env`. */
  env?: NodeJS.ProcessEnv;
  /** Home directory holding `.pi/dashboard/`. Default `env.HOME` / `USERPROFILE` / `os.homedir()`. */
  home?: string;
  /** `/api/health` timeout. Default 1500 ms. */
  healthTimeoutMs?: number;
}

// ------------------------------------------------------------------ git (read-only)

function gitRead(cwd: string, args: string[]): string | null {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" },
    }).trim();
  } catch {
    return null;
  }
}

/** Remote kind by hostname only (no network): github.com → github, `gitlab.` → gitlab, local → none, else other. */
export function classifyRemote(url: string): RemoteKind {
  const u = url.trim();
  if (u === "" || u.startsWith("file:") || u.startsWith("/") || u.startsWith("./") || u.startsWith("../") || u.startsWith("~") || /^[A-Za-z]:[\\/]/.test(u)) {
    return "none";
  }
  let host: string | null = null;
  const scheme = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/([^/]*)/.exec(u);
  if (scheme) {
    host = (scheme[1] as string).replace(/^[^@]*@/, "").replace(/:\d*$/, "");
  } else {
    const scp = /^(?:[^@/]+@)?([^:/]+):/.exec(u);
    host = scp ? (scp[1] as string) : null;
  }
  if (host === null) return "none"; // a bare relative path
  const h = host.toLowerCase();
  if (h === "github.com" || h.endsWith(".github.com")) return "github";
  if (h.startsWith("gitlab.")) return "gitlab";
  return "other";
}

function detectRemote(cwd: string): DetectResult["remote"] {
  let name = "origin";
  let url = gitRead(cwd, ["config", "--get", "remote.origin.url"]);
  if (!url) {
    const all = gitRead(cwd, ["config", "--get-regexp", "^remote\\..*\\.url$"]);
    const first = all?.split("\n")[0]?.match(/^remote\.(.+)\.url (.+)$/);
    if (!first) return null;
    name = first[1] as string;
    url = first[2] as string;
  }
  return { name, url, kind: classifyRemote(url) };
}

const COMMON_DEFAULTS = new Set(["main", "master", "trunk", "develop"]);

function detectDefaultBranch(cwd: string): string | null {
  const originHead = gitRead(cwd, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  if (originHead) return originHead.replace(/^origin\//, "");
  const current = gitRead(cwd, ["symbolic-ref", "--short", "HEAD"]);
  if (!current) return null; // detached HEAD (or no repo)
  const configured = gitRead(cwd, ["config", "--get", "init.defaultBranch"]);
  return current === configured || COMMON_DEFAULTS.has(current) ? current : null;
}

// ------------------------------------------------------------------ files

function readJson(file: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Deterministic lockfile precedence: pnpm > yarn > npm. */
function detectPackageManager(cwd: string): DetectResult["packageManager"] {
  for (const [file, pm] of [
    ["pnpm-lock.yaml", "pnpm"],
    ["yarn.lock", "yarn"],
    ["package-lock.json", "npm"],
  ] as const) {
    if (fs.existsSync(path.join(cwd, file))) return pm;
  }
  return null;
}

function scriptOf(pkg: Record<string, unknown> | null, name: string): string | null {
  const scripts = pkg?.scripts;
  if (typeof scripts !== "object" || scripts === null) return null;
  const v = (scripts as Record<string, unknown>)[name];
  return typeof v === "string" && v !== "" ? v : null;
}

/** Presence check by scanning PATH for an executable file — never spawns the tool. */
function onPath(name: string, env: NodeJS.ProcessEnv): boolean {
  const dirs = (env.PATH ?? env.Path ?? "").split(path.delimiter).filter(Boolean);
  const exts = process.platform === "win32" ? ["", ...(env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";")] : [""];
  for (const dir of dirs) {
    for (const ext of exts) {
      const f = path.join(dir, name + ext);
      try {
        if (!fs.statSync(f).isFile()) continue;
        if (process.platform !== "win32") fs.accessSync(f, fs.constants.X_OK);
        return true;
      } catch {
        /* not here */
      }
    }
  }
  return false;
}

// ------------------------------------------------------------------ dashboard

async function dashboardUp(port: number, timeoutMs: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok;
  } catch {
    return false;
  }
}

/** Trust is read straight from the dashboard store, keyed `repoRoot` NUL `hookDefHash`. */
function trustedInStore(home: string, repoRoot: string, hookHash: string): boolean {
  const store = readJson(path.join(home, ".pi", "dashboard", "worktree-init-trust.json"));
  return store?.[`${path.resolve(repoRoot)}\u0000${hookHash}`] === true;
}

// ------------------------------------------------------------------ detect

function recommend(
  remote: DetectResult["remote"],
  hookTrusted: boolean,
  tools: DetectResult["tools"],
): DetectResult["recommendation"] {
  const forgeKind: DetectResult["recommendation"]["forgeKind"] =
    remote?.kind === "github" || remote?.kind === "gitlab" ? remote.kind : remote?.kind === "other" ? null : "none";
  if (hookTrusted) return { mode: "worktree", forgeKind, reason: "a valid worktreeInit hook is trusted by the dashboard" };
  if (remote?.kind === "github" || remote?.kind === "gitlab") {
    return { mode: "branch", forgeKind, reason: `a ${remote.kind} remote exists` };
  }
  if (remote?.kind === "other" && (tools.gh || tools.glab)) {
    return { mode: "branch", forgeKind, reason: "remote host is unrecognised but a forge CLI is installed; forge.kind must be asked" };
  }
  return { mode: "in-place", forgeKind, reason: remote ? "no usable forge remote" : "no git remote" };
}

export async function detectProject(cwdIn: string, opts: DetectOptions = {}): Promise<DetectResult> {
  const cwd = path.resolve(cwdIn);
  const env = opts.env ?? process.env;
  const home = opts.home ?? env.HOME ?? env.USERPROFILE ?? os.homedir();

  const repoRoot = gitRead(cwd, ["rev-parse", "--show-toplevel"]);
  const remote = repoRoot ? detectRemote(cwd) : null;
  const pkg = readJson(path.join(cwd, "package.json"));
  const tools = { gh: onPath("gh", env), glab: onPath("glab", env), docker: onPath("docker", env), openspec: onPath("openspec", env) };

  const { port } = resolveDashboardPorts(env as Record<string, string | undefined>, readDashboardFileConfig(home));
  const dashboard = await dashboardUp(port, opts.healthTimeoutMs ?? 1500);

  const settings = readJson(path.join(cwd, ".pi", "settings.json"));
  const rawHook = settings !== null && Object.hasOwn(settings, "worktreeInit") ? settings.worktreeInit : undefined;
  const hook = rawHook === undefined ? null : normalizeHook(rawHook);
  const trusted = hook !== null && dashboard && trustedInStore(home, repoRoot ?? cwd, hookDefHash(hook));

  return {
    cwd,
    repoRoot,
    remote,
    defaultBranch: repoRoot ? detectDefaultBranch(cwd) : null,
    packageManager: detectPackageManager(cwd),
    testScript: scriptOf(pkg, "test"),
    buildScript: scriptOf(pkg, "build"),
    tools,
    worktreeInit: { present: rawHook !== undefined, valid: hook !== null, trusted },
    dashboard,
    recommendation: recommend(remote, trusted, tools),
  };
}

export async function main(argv: string[]): Promise<number> {
  const unknown = argv.filter((a) => a !== "--json");
  if (unknown.length > 0) {
    process.stderr.write(`openspec-pipeline detect: unknown argument '${unknown[0]}'\nusage: openspec-pipeline detect [--json]\n`);
    return 2;
  }
  process.stdout.write(`${JSON.stringify(await detectProject(process.cwd()), null, 2)}\n`);
  return 0;
}
