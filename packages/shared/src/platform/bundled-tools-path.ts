/**
 * PATH handling for the agent CLI tools (rg, fd, jq, uv) the desktop app ships
 * in `<resources>/tools/bin`.
 *
 * The server names the folder to each pi session through `PI_DASHBOARD_TOOLS_DIR`;
 * the bridge extension appends it to the session's own PATH, LAST, so a copy the
 * user already has always wins. (Bundled git goes first on Windows because pi
 * needs a known shell; these tools have no such need.) A dashboard server removes
 * both at start-up, so nothing it spawns inherits them.
 *
 * See change: bundle-agent-cli-tools (design D6).
 */
import { statSync } from "node:fs";
import path from "node:path";

export const TOOLS_DIR_ENV = "PI_DASHBOARD_TOOLS_DIR";

export interface BundledToolsPathOpts {
  /** Override `process.platform` for tests. */
  platform?: NodeJS.Platform;
  /** Override the directory probe for tests. */
  isDirectory?: (p: string) => boolean;
}

function defaultIsDirectory(p: string): boolean {
  return statSync(p, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

/** The tools folder under the desktop app's resources (`electronResourcesPath()`), or undefined. */
export function bundledToolsDir(resourcesPath: string | undefined): string | undefined {
  if (!resourcesPath) return undefined;
  const dir = path.join(resourcesPath, "tools", "bin");
  return defaultIsDirectory(dir) ? dir : undefined;
}

/** The PATH key in effect: Windows plain-object envs may spell it `Path`. */
function pathKeyOf(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string {
  if (platform !== "win32") return "PATH";
  return Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
}

/** PATH entries other than `dir`. Windows ignores case, slash direction and a trailing separator. */
function otherEntries(value: string | undefined, dir: string, platform: NodeJS.Platform): string[] {
  if (!value) return [];
  const isWin = platform === "win32";
  const key = (e: string) => (isWin ? e.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase() : e);
  return value.split(isWin ? ";" : ":").filter((e) => key(e) !== key(dir));
}

/**
 * Append the folder named by `PI_DASHBOARD_TOOLS_DIR` to `env`'s PATH, in place:
 * one entry, last. No-op when the variable is empty or the folder does not exist
 * (an AppImage that has closed). Never throws.
 */
export function appendBundledTools(env: NodeJS.ProcessEnv, opts: BundledToolsPathOpts = {}): void {
  const platform = opts.platform ?? process.platform;
  const dir = env[TOOLS_DIR_ENV];
  try {
    if (!dir || !(opts.isDirectory ?? defaultIsDirectory)(dir)) return;
  } catch {
    return;
  }
  const key = pathKeyOf(env, platform);
  env[key] = [...otherEntries(env[key], dir, platform), dir].join(platform === "win32" ? ";" : ":");
}

/** Undo `appendBundledTools` and drop the variable, in place. */
export function removeBundledTools(env: NodeJS.ProcessEnv, opts: Pick<BundledToolsPathOpts, "platform"> = {}): void {
  const platform = opts.platform ?? process.platform;
  const dir = env[TOOLS_DIR_ENV];
  delete env[TOOLS_DIR_ENV];
  if (!dir) return;
  const key = pathKeyOf(env, platform);
  if (env[key] !== undefined) {
    env[key] = otherEntries(env[key], dir, platform).join(platform === "win32" ? ";" : ":");
  }
}
