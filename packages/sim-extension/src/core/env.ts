/**
 * Machine facts: agent dir, git identity of a cwd, scope roots and the
 * machine-local keys of design D2 (project-key = sha1(common dir), draft-key =
 * sha1(toplevel)). Git goes through `pi-dashboard-shared` `checkoutRoots` (it
 * handles submodules, bare and separate-git-dir repos).
 */
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { checkoutRoots, currentBranch, headSha } from "@blackbelt-technology/pi-dashboard-shared/platform/git.js";
import { sha1 } from "./ids.js";

/** `PI_CODING_AGENT_DIR`, else `~/.pi/agent`. */
export function agentDir(env: NodeJS.ProcessEnv = process.env): string {
  const v = env.PI_CODING_AGENT_DIR;
  if (v && v.trim()) {
    const t = v.trim();
    return path.resolve(t === "~" ? homedir() : t.startsWith("~/") ? path.join(homedir(), t.slice(2)) : t);
  }
  return path.join(homedir(), ".pi", "agent");
}

export function realpathOr(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    // Not existing yet: realpath the deepest existing ancestor (macOS /var → /private/var).
    const parent = path.dirname(p);
    if (parent === p) return p;
    return path.join(realpathOr(parent), path.basename(p));
  }
}

export interface GitInfo {
  toplevel: string;
  commonDir: string;
}

const gitCache = new Map<string, { at: number; info: GitInfo | null }>();
const GIT_CACHE_MS = 5_000;

/** Toplevel + common dir of `cwd` (absolute, realpath'd), or null outside a checkout. */
export function gitInfo(cwd: string): GitInfo | null {
  const key = realpathOr(cwd);
  const hit = gitCache.get(key);
  if (hit && Date.now() - hit.at < GIT_CACHE_MS) return hit.info;
  let info: GitInfo | null = null;
  try {
    const roots = checkoutRoots({ cwd: key, timeout: 5_000 });
    if (roots?.thisCheckout) info = { toplevel: realpathOr(roots.thisCheckout), commonDir: realpathOr(roots.commonDir) };
  } catch {
    info = null;
  }
  gitCache.set(key, { at: Date.now(), info });
  return info;
}

export function clearGitCache(): void {
  gitCache.clear();
}

/**
 * Project name = the repository, never the worktree directory: basename of the
 * common dir's parent when it is `<repo>/.git`, else the toplevel's basename;
 * outside git the cwd's basename. All worktrees of one repo share it (design D2).
 */
export function projectNameOf(cwd: string): string {
  const g = gitInfo(cwd);
  if (!g) return path.basename(realpathOr(cwd));
  return path.basename(g.commonDir) === ".git" ? path.basename(path.dirname(g.commonDir)) : path.basename(g.toplevel);
}

export function gitHead(cwd: string): { headSha?: string; branch?: string } {
  const out: { headSha?: string; branch?: string } = {};
  try {
    const sha = headSha({ cwd });
    if (sha.ok && sha.value) out.headSha = sha.value;
    const br = currentBranch({ cwd });
    if (br.ok && br.value) out.branch = br.value;
  } catch {
    /* outside git */
  }
  return out;
}

export const simRoot = (agent: string): string => path.join(agent, "sim");
export const globalScopeRoot = (agent: string): string => simRoot(agent);
export const projectScopeRoot = (toplevel: string): string => path.join(toplevel, ".pi", "sim");
export const stateRoot = (agent: string): string => path.join(simRoot(agent), "state");

/** Machine-local project key: sha1 of the absolute common dir, else of realpath(cwd). */
export function projectKey(cwd: string): string {
  const g = gitInfo(cwd);
  return sha1(g ? g.commonDir : realpathOr(cwd));
}

export const projectKeyOfCommonDir = (commonDir: string): string => sha1(commonDir);

/** Draft key: sha1 of the absolute toplevel (design D6); `global` for global scope. */
export const draftKeyOfToplevel = (toplevel: string): string => sha1(toplevel);
export const GLOBAL_KEY = "global";
