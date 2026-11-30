/**
 * SIM config (design D3, D9). Project: `<toplevel>/.pi/sim/config.json`
 * (team-shared, `harnessGlobs` only). Global: `<agent-dir>/sim/config.json`
 * (globs, delivery budget, window N, auto-observe, web tool list). Re-read on
 * mtime change, so a saved change applies to the next edit of a running
 * session. Invalid globs are ignored and reported: no config can turn broad
 * source edits (`src/**`, `**`) into harness edits.
 */
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { globalScopeRoot, projectScopeRoot } from "./env.js";
import { hasGlobChars } from "./glob.js";

export const DEFAULT_PROJECT_GLOBS: readonly string[] = [
  "AGENTS.md",
  "**/.pi/skills/**",
  "**/.pi/agents/**",
  "**/.pi/prompts/**",
  ".pi/settings.json",
];

export const DEFAULT_GLOBAL_GLOBS: readonly string[] = [
  "AGENTS.md",
  "skills/**",
  "agents/**",
  "settings.json",
  "pi-hermes-memory/skills/**",
  "projects-memory/**/skills/**",
];

export const DEFAULT_WEB_TOOLS: readonly string[] = [
  "fetch_content",
  "web_search",
  "source_check",
  "ctx_fetch_and_index",
  "codemode",
  "*browser*",
];

export const DEFAULT_BUDGET = 12 * 1024;
export const DEFAULT_WINDOW_N = 20;

export interface GlobCheck {
  valid: string[];
  invalid: Array<{ glob: string; reason: string }>;
}

/** Bound matcher cost (glob → RegExp backtracking): ≤ 256 chars, ≤ 2 `*` per segment besides `**`. */
const MAX_GLOB_LENGTH = 256;
const MAX_STARS_PER_SEGMENT = 2;

function baseChecks(glob: string): string | null {
  if (typeof glob !== "string" || !glob.trim()) return "empty";
  if (glob.length > MAX_GLOB_LENGTH) return `longer than ${MAX_GLOB_LENGTH} characters`;
  if (glob.split("/").some((seg) => seg !== "**" && (seg.match(/\*/g)?.length ?? 0) > MAX_STARS_PER_SEGMENT))
    return `more than ${MAX_STARS_PER_SEGMENT} wildcards in one segment`;
  if (path.isAbsolute(glob) || /^[A-Za-z]:[\\/]/.test(glob)) return "must be relative";
  if (glob.split("/").includes("..")) return "must not escape its root";
  return null;
}

/** Project globs: relative, inside toplevel, and a literal `.pi/` segment or a single toplevel file. */
export function checkProjectGlobs(globs: readonly unknown[]): GlobCheck {
  const out: GlobCheck = { valid: [], invalid: [] };
  for (const g of globs) {
    const glob = String(g);
    const base = baseChecks(glob);
    if (base) {
      out.invalid.push({ glob, reason: base });
      continue;
    }
    const segs = glob.split("/");
    const singleFile = segs.length === 1 && !hasGlobChars(glob);
    if (singleFile || segs.slice(0, -1).includes(".pi")) out.valid.push(glob);
    else out.invalid.push({ glob, reason: "needs a literal .pi/ segment or a single toplevel file" });
  }
  return out;
}

/** Global globs: relative to the agent dir and starting with a literal segment. */
export function checkGlobalGlobs(globs: readonly unknown[]): GlobCheck {
  const out: GlobCheck = { valid: [], invalid: [] };
  for (const g of globs) {
    const glob = String(g);
    const base = baseChecks(glob);
    if (base) {
      out.invalid.push({ glob, reason: base });
      continue;
    }
    if (hasGlobChars(glob.split("/")[0])) out.invalid.push({ glob, reason: "must start with a literal path segment" });
    else out.valid.push(glob);
  }
  return out;
}

export interface ProjectConfig {
  harnessGlobs: string[];
  invalid: GlobCheck["invalid"];
}

export interface GlobalConfig {
  harnessGlobs: string[];
  invalid: GlobCheck["invalid"];
  deliveryBudget: number;
  windowN: number;
  autoObserve: boolean;
  webTools: string[];
}

export const projectConfigPath = (toplevel: string): string => path.join(projectScopeRoot(toplevel), "config.json");
export const globalConfigPath = (agent: string): string => path.join(globalScopeRoot(agent), "config.json");

const cache = new Map<string, { mtimeMs: number; size: number; raw: Record<string, unknown> }>();

/** Raw JSON object of a config file (empty when absent / malformed); cached by mtime. */
export function readRawConfig(file: string): Record<string, unknown> {
  let st: { mtimeMs: number; size: number };
  try {
    st = statSync(file);
  } catch {
    cache.delete(file);
    return {};
  }
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.raw;
  let raw: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) raw = parsed;
  } catch {
    raw = {};
  }
  cache.set(file, { mtimeMs: st.mtimeMs, size: st.size, raw });
  return raw;
}

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const posInt = (v: unknown, d: number): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : d);

export function loadProjectConfig(toplevel: string): ProjectConfig {
  const raw = readRawConfig(projectConfigPath(toplevel));
  const check = checkProjectGlobs(arr(raw.harnessGlobs));
  return { harnessGlobs: [...DEFAULT_PROJECT_GLOBS, ...check.valid], invalid: check.invalid };
}

export function loadGlobalConfig(agent: string): GlobalConfig {
  const raw = readRawConfig(globalConfigPath(agent));
  const check = checkGlobalGlobs(arr(raw.harnessGlobs));
  const web = arr(raw.webTools).filter((x): x is string => typeof x === "string" && x.length > 0);
  return {
    harnessGlobs: [...DEFAULT_GLOBAL_GLOBS, ...check.valid],
    invalid: check.invalid,
    deliveryBudget: posInt(raw.deliveryBudget, DEFAULT_BUDGET),
    windowN: posInt(raw.windowN, DEFAULT_WINDOW_N),
    autoObserve: raw.autoObserve !== false,
    webTools: web.length ? web : [...DEFAULT_WEB_TOOLS],
  };
}

/**
 * Merge `patch` into a config file atomically, preserving unknown keys. Globs
 * are validated first; an invalid glob refuses the whole write.
 */
export function writeConfigPatch(
  file: string,
  patch: Record<string, unknown>,
  scope: "project" | "global",
): { ok: true; config: Record<string, unknown> } | { ok: false; error: string } {
  if ("harnessGlobs" in patch) {
    const check = (scope === "project" ? checkProjectGlobs : checkGlobalGlobs)(arr(patch.harnessGlobs));
    if (!Array.isArray(patch.harnessGlobs)) return { ok: false, error: "harnessGlobs must be an array" };
    if (check.invalid.length)
      return { ok: false, error: `invalid globs: ${check.invalid.map((i) => `${i.glob} (${i.reason})`).join(", ")}` };
  }
  if (scope === "project") {
    const extra = Object.keys(patch).filter((k) => k !== "harnessGlobs");
    if (extra.length) return { ok: false, error: `project config accepts harnessGlobs only (got ${extra.join(", ")})` };
  }
  const current = { ...readRawConfig(file) };
  const next = { ...current, ...patch };
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`);
  renameSync(tmp, file);
  cache.delete(file);
  return { ok: true, config: next };
}
