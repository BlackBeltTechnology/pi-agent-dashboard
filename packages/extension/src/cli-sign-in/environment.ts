/**
 * The environment a login runs in: no setting that changes the provider or the
 * registry, no program from the session's project, no project file (the runner
 * starts it in an empty folder). What says where the user's login is kept stays,
 * so that the session's next command finds the same login.
 *
 * See change: add-mid-turn-tool-oauth (D5).
 */
import os from "node:os";
import path from "node:path";
import { whichViaLoginShell } from "@blackbelt-technology/pi-dashboard-shared/platform/binary-lookup.js";
import { normalizeEnvPathKey } from "@blackbelt-technology/pi-dashboard-shared/platform/env-path-key.js";
import { findExecutable } from "@blackbelt-technology/pi-dashboard-shared/platform/find-executable.js";

const REMOVED = /^(npm_config_.*|NODE_OPTIONS|GH_HOST|BROWSER|GH_BROWSER|CLOUDFLARE_.*|WRANGLER_.*|CLOUDSDK_.*|RCLONE_.*)$/i;
const KEPT =
  /^(npm_config_userconfig|CLOUDSDK_CONFIG|CLOUDSDK_ACTIVE_CONFIG_NAME|CLOUDSDK_PYTHON.*|CLOUDSDK_PROXY_.*|RCLONE_CONFIG|RCLONE_CONFIG_PASS|RCLONE_PASSWORD_COMMAND)$/i;
/** Kept settings that name a file or folder; one inside the project is the project's, not the user's. */
const KEPT_PATH = /^(npm_config_userconfig|CLOUDSDK_CONFIG|CLOUDSDK_PYTHON|RCLONE_CONFIG|GH_CONFIG_DIR|XDG_CONFIG_HOME)$/i;

const isInside = (child: string, parent: string): boolean => {
  const rel = path.relative(parent, path.resolve(parent, child));
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

/** A session in the home folder (or above it) has no project to keep out: everything of the user's is inside. */
const projectOf = (projectDir: string, home: string): string | undefined => (isInside(home, projectDir) ? undefined : path.resolve(projectDir));

const isProjectPath = (entry: string, project: string | undefined): boolean =>
  !path.isAbsolute(entry) || /(^|[\\/])node_modules[\\/]\.bin[\\/]?$/.test(entry) || (project !== undefined && isInside(entry, project));

export interface EnvironmentInput {
  env: NodeJS.ProcessEnv;
  projectDir: string;
  home?: string;
}

export function loginEnvironment({ env, projectDir, home = os.homedir() }: EnvironmentInput): NodeJS.ProcessEnv {
  const project = projectOf(projectDir, home);
  const cleaned: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined || (REMOVED.test(name) && !KEPT.test(name))) continue;
    if (project && KEPT_PATH.test(name) && isInside(value, project)) continue;
    cleaned[name] = value;
  }
  const single = normalizeEnvPathKey(cleaned, process.platform);
  const dirs = (single.PATH ?? "").split(path.delimiter).filter((d) => d !== "" && !isProjectPath(d, project));
  return { ...single, PATH: [...new Set(dirs)].join(path.delimiter) };
}

/**
 * The program's path on the cleaned `PATH`, else through the login shell (a bridge
 * started from a desktop app lacks it). Its folder then joins the login's `PATH`.
 */
export function findProgram(
  name: string,
  env: NodeJS.ProcessEnv,
  input: Pick<EnvironmentInput, "projectDir" | "home">,
  loginShell: (name: string) => string | null = whichViaLoginShell,
): string | null {
  const found = findExecutable(name, (env.PATH ?? "").split(path.delimiter));
  if (found || process.platform === "win32") return found; // platform-branch-ok: Windows has no login shell to ask
  const viaShell = loginShell(name);
  if (!viaShell) return null;
  const dir = path.dirname(viaShell);
  if (isProjectPath(dir, projectOf(input.projectDir, input.home ?? os.homedir()))) return null;
  env.PATH = `${env.PATH}${path.delimiter}${dir}`;
  return viaShell;
}
