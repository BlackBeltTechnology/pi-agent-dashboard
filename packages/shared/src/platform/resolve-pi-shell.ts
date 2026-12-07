/**
 * resolvePiShell — which `bash.exe` pi-coding-agent would pick on Windows, so
 * diagnostics report what the agent will actually run (not what the dashboard
 * would like it to run).
 *
 * Replica of pi-coding-agent 1.7.0 `getShellConfig()` with no `shellPath`
 * (dist/utils/shell.js, identical since 1.6.1 — re-check on every pi bump; the
 * build gate assert-bundled-bash-resolvable.mjs compares this replica to the
 * shipped pi):
 *   1. `%ProgramFiles%\Git\bin\bash.exe`, then `%ProgramFiles(x86)%\Git\bin\bash.exe`
 *      — first that exists;
 *   2. `findGitBashOfGitOnPath`: the first PATH directory holding `git.exe`; its
 *      `git var GIT_SHELL_PATH` output (injected `gitShellPath` probe, raw stdout
 *      on exit 0, else null) is `win32.normalize(trim)`ed; when it ends in
 *      `\usr\bin\sh.exe` (case-insensitive, leading separator included), the
 *      root (that path minus `usr\bin\sh.exe`, original case, trailing `\` kept)
 *      joined with `bin\bash.exe`, if it exists;
 *   3. else the first `where bash.exe` hit that exists — modelled as the first
 *      PATH directory holding `bash.exe` (`where` lists only existing files, in
 *      PATH order);
 *   4. else none (pi throws "No bash shell found").
 * pi never runs `sh.exe` itself.
 *
 * Documented residuals (not modelled): `where` also searches the process cwd first
 * (pi runs it in the session cwd); a rootless `GIT_SHELL_PATH` resolves against the
 * current drive; a synchronous throw from launching git propagates in pi but makes
 * the probe return null here; a user `shellPath` in pi settings wins in pi.
 *
 * Pure: env, fs and the git probe are injected (no spawn). The `usr\bin\sh.exe`
 * suffix is built with `path.win32.join` exactly as pi builds it, so the module
 * stays outside no-hardcoded-bundled-git-paths.test.ts.
 *
 * Existence mirrors pi's `shellPathExists` (`accessSync(F_OK)`, which on Windows
 * also accepts runnable Store aliases that `existsSync` rejects). The WSL-launcher
 * check is pi's `isLegacyWslBashPath` (1.4.0+), `SystemRoot`-aware, classified
 * against the spawn env.
 *
 * See change: fix-windows-bundled-bash-exe, update-pi-core-1-5-adopt-apis,
 * sync-pi-shell-git-on-path.
 */
import { accessSync, constants } from "node:fs";
import path from "node:path";

export interface ResolvedPiShell {
  path: string;
  /** pi treats System32/Sysnative bash.exe as the WSL launcher (stdin transport). */
  isWslLauncher: boolean;
}

export interface ResolvePiShellOpts {
  /** Spawn env the agent process would receive. */
  env: NodeJS.ProcessEnv;
  /** Override the existence check (default: pi's `accessSync(F_OK)`) for tests. */
  exists?: (p: string) => boolean;
  /**
   * Runs `<gitExe> var GIT_SHELL_PATH` and returns its raw stdout on exit 0,
   * else null (non-zero, timeout, launch failure). Required: a caller cannot
   * silently get the pre-1.6.1 order. Diagnostics pass `probeGitShellPath`.
   */
  gitShellPath: (gitExe: string) => string | null;
}

/** pi's `GIT_FOR_WINDOWS_SHELL_SUFFIX`: `win32.join("usr", "bin", "sh.exe")`. */
const GIT_SHELL_SUFFIX = path.win32.join("usr", "bin", "sh.exe");

/** pi's shell existence check (`shellPathExists`): `accessSync(p, F_OK)`, false on any error. */
function piPathExists(p: string): boolean {
  try {
    accessSync(p, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * pi's `isLegacyWslBashPath` (1.4.0+): with `SystemRoot` set (case-insensitive
 * key), only `<SystemRoot>\System32\bash.exe` and `<SystemRoot>\Sysnative\bash.exe`
 * are the launcher, and a `SystemRoot` that is not drive-absolute means "not the
 * launcher". The fixed `<drive>:\windows\(system32|sysnative)\bash.exe` pattern is
 * only the fallback when `SystemRoot` is unset.
 */
export function isWslLauncherBash(p: string, env: NodeJS.ProcessEnv): boolean {
  const win32 = path.win32;
  const normalized = win32.normalize(p).toLowerCase();
  const systemRoot = envGet(env, "SystemRoot");
  if (systemRoot) {
    if (!/^[a-z]:[\\/]/i.test(systemRoot)) return false;
    return ["System32", "Sysnative"].some(
      (dir) => normalized === win32.join(systemRoot, dir, "bash.exe").toLowerCase(),
    );
  }
  return /^[a-z]:\\windows\\(?:system32|sysnative)\\bash\.exe$/.test(normalized);
}

/** Case-insensitive env lookup (Windows env keys are case-insensitive). */
function envGet(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const lower = name.toLowerCase();
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === lower) {
      const v = env[key];
      if (typeof v === "string" && v !== "") return v;
    }
  }
  return undefined;
}

export function resolvePiShell(opts: ResolvePiShellOpts): ResolvedPiShell | null {
  const exists = opts.exists ?? piPathExists;
  const join = path.win32.join;
  const found = (p: string): ResolvedPiShell => ({ path: p, isWslLauncher: isWslLauncherBash(p, opts.env) });

  for (const key of ["ProgramFiles", "ProgramFiles(x86)"]) {
    const root = envGet(opts.env, key);
    if (!root) continue;
    const candidate = `${root}\\Git\\bin\\bash.exe`;
    if (exists(candidate)) return found(candidate);
  }

  const pathDirs = (envGet(opts.env, "PATH") ?? "")
    .split(";")
    .map((raw) => raw.trim().replace(/^"(.*)"$/, "$1"))
    .filter((dir) => dir !== "");
  const firstOnPath = (name: string): string | null => {
    for (const dir of pathDirs) {
      const candidate = join(dir, name);
      if (exists(candidate)) return candidate;
    }
    return null;
  };

  const gitBash = gitBashOfGitOnPath(firstOnPath("git.exe"), opts.gitShellPath, exists);
  if (gitBash) return found(gitBash);

  const bash = firstOnPath("bash.exe");
  return bash ? found(bash) : null;
}

/** pi's `findGitBashOfGitOnPath` after its `where git.exe` lookup. */
function gitBashOfGitOnPath(
  git: string | null,
  probe: (gitExe: string) => string | null,
  exists: (p: string) => boolean,
): string | null {
  if (!git) return null;
  const stdout = probe(git);
  if (stdout === null) return null;
  const gitShell = path.win32.normalize(stdout.trim());
  if (!gitShell.toLowerCase().endsWith(`\\${GIT_SHELL_SUFFIX}`)) return null;
  const bash = path.win32.join(gitShell.slice(0, -GIT_SHELL_SUFFIX.length), "bin", "bash.exe");
  return exists(bash) ? bash : null;
}
