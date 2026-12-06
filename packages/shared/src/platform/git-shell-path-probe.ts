/**
 * probeGitShellPath — `<gitExe> var GIT_SHELL_PATH`, run exactly as
 * pi-coding-agent ≥ 1.6.1's `findGitBashOfGitOnPath` runs it (dist/utils/shell.js:
 * utf-8, 5 s timeout, windowsHide), with an explicit env (the spawn env a real
 * session would get — pi uses its own `process.env`, which is that env).
 *
 * Returns git's raw stdout on exit 0, else null (non-zero exit, timeout, launch
 * failure, or a synchronous throw — pi would propagate a throw; diagnostics must
 * not crash). `onTimeout` fires once when the 5 s budget is exceeded.
 *
 * Its only import is the platform exec wrapper, so the electron build gate
 * (assert-bundled-bash-resolvable.mjs) can jiti-load it from the shipped source
 * without pulling git-source.ts's import graph.
 *
 * See change: sync-pi-shell-git-on-path.
 */
import { spawnSync } from "./exec.js";

/** pi's timeout for `where` and `git var` (ms). */
export const GIT_SHELL_PATH_TIMEOUT_MS = 5000;

export interface ProbeGitShellPathOpts {
  /** Called when the probe hits its 5 s timeout. */
  onTimeout?: () => void;
}

export function probeGitShellPath(
  gitExe: string,
  env: NodeJS.ProcessEnv,
  opts: ProbeGitShellPathOpts = {},
): string | null {
  try {
    const r = spawnSync<string>(gitExe, ["var", "GIT_SHELL_PATH"], {
      encoding: "utf-8",
      timeout: GIT_SHELL_PATH_TIMEOUT_MS,
      windowsHide: true,
      env,
    });
    if ((r.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT") opts.onTimeout?.();
    return r.status === 0 ? (r.stdout ?? "") : null;
  } catch {
    return null;
  }
}
