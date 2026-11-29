/**
 * Harness path classification + normalisation (design D2, D3).
 *
 * A path is normalised to ONE string form so drafts, records and delivery tier
 * 1 compare by equality: project scope → relative to the toplevel; global
 * scope → relative to the agent dir, except skill files, which become a skill
 * key (`skill:<name>@global` / `skill:<name>@project`) so both edit routes
 * (`edit` on the file, `skill_manage`) match.
 */
import path from "node:path";
import { loadGlobalConfig, loadProjectConfig } from "./config.js";
import { gitInfo, globalScopeRoot, projectScopeRoot, realpathOr } from "./env.js";
import { matchesGlob } from "./glob.js";

export type Classified =
  | { scope: "project"; key: string; scopeRoot: string; toplevel: string }
  | { scope: "global"; key: string; scopeRoot: string }
  /** A project harness path in a cwd that is not inside a git checkout. */
  | { scope: "project"; key: string; scopeRoot: null; toplevel: null };

const SKILL_KEY_RE = /^skill:([^@/\s]+)@(global|project)$/;
const SKILL_MANAGE_WRITES = new Set(["create", "patch", "update", "edit", "delete"]);

const toPosix = (p: string): string => p.split(path.sep).join("/");
const isUnder = (rel: string): boolean => rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);

/** Any `AGENTS.md` / `*.AGENTS.md` except the root one is a DOX row file, never harness. */
function isDoxFile(rel: string): boolean {
  const base = rel.split("/").pop() ?? rel;
  return (base === "AGENTS.md" || base.endsWith(".AGENTS.md")) && rel !== "AGENTS.md";
}

/** Global-scope rel path → skill key when it is a skill file, else the rel path. */
function globalKey(rel: string): string {
  let m = rel.match(/^(?:pi-hermes-memory\/)?skills\/([^/]+)\//);
  if (m) return `skill:${m[1]}@global`;
  m = rel.match(/^projects-memory\/[^/]+\/skills\/([^/]+)\//);
  if (m) return `skill:${m[1]}@project`;
  return rel;
}

/** Classify one file path (or skill key) for an attempt / draft. Null = not harness. */
export function classifyFile(file: string, cwd: string, agent: string): Classified | null {
  const skill = file.match(SKILL_KEY_RE);
  if (skill) return { scope: "global", key: file, scopeRoot: globalScopeRoot(agent) };
  const real = realpathOr(path.resolve(cwd, file));
  const agentReal = realpathOr(agent);
  const relAgent = toPosix(path.relative(agentReal, real));
  if (isUnder(relAgent)) {
    if (isDoxFile(relAgent)) return null;
    if (relAgent.startsWith("sim/")) return null; // SIM's own store is never harness
    const cfg = loadGlobalConfig(agent);
    if (!cfg.harnessGlobs.some((g) => matchesGlob(relAgent, g))) return null;
    return { scope: "global", key: globalKey(relAgent), scopeRoot: globalScopeRoot(agent) };
  }
  const git = gitInfo(nearestDir(real)) ?? gitInfo(cwd);
  if (!git) {
    const rel = toPosix(path.relative(realpathOr(cwd), real));
    if (!isUnder(rel) || isDoxFile(rel)) return null;
    // No repository: default globs only (no project config to read).
    const globs = loadProjectConfig(realpathOr(cwd)).harnessGlobs;
    return globs.some((g) => matchesGlob(rel, g)) ? { scope: "project", key: rel, scopeRoot: null, toplevel: null } : null;
  }
  const rel = toPosix(path.relative(git.toplevel, real));
  if (!isUnder(rel) || isDoxFile(rel)) return null;
  if (rel.startsWith(".pi/sim/")) return null;
  const cfg = loadProjectConfig(git.toplevel);
  if (!cfg.harnessGlobs.some((g) => matchesGlob(rel, g))) return null;
  return { scope: "project", key: rel, scopeRoot: projectScopeRoot(git.toplevel), toplevel: git.toplevel };
}

function nearestDir(p: string): string {
  // The edited file exists after a successful edit; its parent dir is the anchor.
  return path.dirname(p);
}

/** Skill key for a successful `skill_manage` write (`name` or `skill_id`). */
export function skillManageKey(input: Record<string, unknown>): string | null {
  const action = String(input.action ?? "");
  if (!SKILL_MANAGE_WRITES.has(action)) return null;
  let name = typeof input.name === "string" ? input.name : undefined;
  let scope = typeof input.scope === "string" ? input.scope : undefined;
  const sid = typeof input.skill_id === "string" ? input.skill_id : undefined;
  if (sid) {
    const parts = sid.split(":");
    scope ??= parts[0];
    name ??= parts[parts.length - 1];
  }
  if (!name || !/^[A-Za-z0-9._-]+$/.test(name)) return null;
  return `skill:${name}@${scope === "project" ? "project" : "global"}`;
}

export interface ToolEdit {
  toolName: string;
  input: Record<string, unknown>;
  isError: boolean;
  cwd: string;
}

/**
 * Classify a tool result as a harness edit. Triggers: successful `edit` /
 * `write` with a `path`, and successful `skill_manage` writes (always global
 * scope: every write lands under the agent dir). Bash is not parsed.
 */
export function classifyHarnessEdit(e: ToolEdit, agent: string): Classified | null {
  if (e.isError) return null;
  if (e.toolName === "skill_manage") {
    const key = skillManageKey(e.input);
    return key ? { scope: "global", key, scopeRoot: globalScopeRoot(agent) } : null;
  }
  if (e.toolName !== "edit" && e.toolName !== "write") return null;
  const p = e.input.path ?? e.input.file_path;
  if (typeof p !== "string" || !p) return null;
  const c = classifyFile(p, e.cwd, agent);
  return c && c.scopeRoot ? c : null;
}
